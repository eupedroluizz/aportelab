import { readFile, stat } from 'node:fs/promises';
import { Decimal } from 'decimal.js';
import { parseBackupJson } from '@/lib/storage/backup';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import type { PortfolioState } from '@/lib/domain/types';
import type { MarketContext, MarketQuote } from '@/lib/market/contracts';

export interface LoaderOptions {
  file?: string;
  demo?: boolean;
  zen?: boolean;
  marketFile?: string;
}

export interface LoaderResult {
  state: PortfolioState;
  zenMode: boolean;
  source: 'file' | 'demo';
  market?: MarketContext;
}

const DECIMAL_STRING_RE = /^-?\d+(\.\d+)?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_INPUT_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

async function assertFileWithinSizeLimit(path: string, label: string): Promise<void> {
  const info = await stat(path);
  if (info.size > MAX_INPUT_FILE_BYTES) {
    throw new Error(
      `${label} excede o limite máximo de 10 MiB (${info.size} bytes): ${path}.`,
    );
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses and validates an offline MarketContext snapshot (the `--market` file).
 * Fail-fast contract: the payload must be a JSON object carrying a `quotes`
 * record; every quote must declare a strictly positive decimal-string `price`.
 * Missing `ticker`/`currency`/`freshness` are filled with safe defaults so a
 * minimal snapshot authored by another MCP/tool remains compatible.
 */
export function parseMarketContextJson(raw: string): MarketContext {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Snapshot de mercado --market inválido: JSON inválido (${(err as Error).message}).`,
    );
  }

  if (!isPlainObject(parsed)) {
    throw new Error(
      'Snapshot de mercado --market inválido: o conteúdo deve ser um objeto JSON com o campo "quotes".',
    );
  }

  const { quotes } = parsed as { quotes?: unknown };
  if (!isPlainObject(quotes)) {
    throw new Error(
      'Snapshot de mercado --market inválido: campo "quotes" ausente ou inválido (esperado um registro de cotações por ticker).',
    );
  }

  for (const optional of ['macro', 'macroSeries', 'fiiCvm', 'tesouroQuotes', 'fundQuotas'] as const) {
    const value = (parsed as Record<string, unknown>)[optional];
    if (value !== undefined && !isPlainObject(value)) {
      throw new Error(`Snapshot de mercado --market inválido: campo "${optional}" deve ser um objeto.`);
    }
  }
  if (
    parsed.asOfDate !== undefined &&
    (typeof parsed.asOfDate !== 'string' || !ISO_DATE_RE.test(parsed.asOfDate))
  ) {
    throw new Error('Snapshot de mercado --market inválido: campo "asOfDate" deve ser uma string YYYY-MM-DD.');
  }

  const normalizedQuotes: Record<string, MarketQuote> = Object.create(null) as Record<
    string,
    MarketQuote
  >;
  for (const [key, quoteRaw] of Object.entries(quotes)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new Error(`Snapshot de mercado --market inválido: chave de cotação proibida "${key}".`);
    }
    if (!isPlainObject(quoteRaw)) {
      throw new Error(`Snapshot de mercado --market inválido: cotação "${key}" deve ser um objeto.`);
    }

    const priceRaw = quoteRaw.price;
    const priceString =
      typeof priceRaw === 'number' && Number.isFinite(priceRaw)
        ? String(priceRaw)
        : typeof priceRaw === 'string'
          ? priceRaw.trim()
          : '';
    if (!DECIMAL_STRING_RE.test(priceString) || !(new Decimal(priceString).greaterThan(0))) {
      throw new Error(
        `Snapshot de mercado --market inválido: cotação "${key}" exige "price" decimal estritamente positivo.`,
      );
    }

    const tickerRaw = quoteRaw.ticker;
    if (tickerRaw !== undefined && (typeof tickerRaw !== 'string' || tickerRaw.trim() === '')) {
      throw new Error(`Snapshot de mercado --market inválido: cotação "${key}" tem "ticker" inválido.`);
    }
    const currencyRaw = quoteRaw.currency;
    if (currencyRaw !== undefined && (typeof currencyRaw !== 'string' || currencyRaw.trim() === '')) {
      throw new Error(`Snapshot de mercado --market inválido: cotação "${key}" tem "currency" inválida.`);
    }

    if (quoteRaw.fxUsdBrl !== undefined && quoteRaw.fxUsdBrl !== null) {
      const fx = typeof quoteRaw.fxUsdBrl === 'number' ? String(quoteRaw.fxUsdBrl) : quoteRaw.fxUsdBrl;
      if (
        typeof fx !== 'string' ||
        !DECIMAL_STRING_RE.test(fx.trim()) ||
        !(new Decimal(fx.trim()).greaterThan(0))
      ) {
        throw new Error(`Snapshot de mercado --market inválido: cotação "${key}" tem "fxUsdBrl" inválido (deve ser > 0).`);
      }
    }

    let freshness = quoteRaw.freshness;
    if (freshness !== undefined && !isPlainObject(freshness)) {
      throw new Error(`Snapshot de mercado --market inválido: cotação "${key}" tem "freshness" inválida.`);
    }
    if (freshness === undefined) {
      freshness = {
        source: 'MANUAL_OVERRIDE',
        fetchedAt: new Date().toISOString(),
        isStale: true,
      };
    } else {
      freshness = {
        source: 'MANUAL_OVERRIDE',
        fetchedAt: new Date().toISOString(),
        isStale: true,
        ...(freshness as Record<string, unknown>),
      };
    }

    normalizedQuotes[key] = {
      ...(quoteRaw as unknown as MarketQuote),
      ticker: ((tickerRaw as string | undefined)?.trim().toUpperCase() ?? key.toUpperCase()) as MarketQuote['ticker'],
      currency: (currencyRaw as string | undefined)?.trim() ?? 'BRL',
      price: priceString as MarketQuote['price'],
      freshness: freshness as MarketQuote['freshness'],
    };
  }

  return { ...(parsed as unknown as MarketContext), quotes: normalizedQuotes };
}

export async function loadMarketContextFile(path: string): Promise<MarketContext> {
  let raw: string;
  try {
    await assertFileWithinSizeLimit(path, 'Arquivo de snapshot --market');
    raw = await readFile(path, 'utf-8');
  } catch (err) {
    throw new Error(
      `arquivo de snapshot --market não encontrado ou ilegível: ${path} (${(err as Error).message}).`,
    );
  }
  return parseMarketContextJson(raw);
}

async function resolveMarketContext(marketFile?: string): Promise<MarketContext | undefined> {
  const path = marketFile ?? process.env.APORTELAB_MARKET_FILE;
  if (!path) {
    return undefined;
  }
  try {
    return await loadMarketContextFile(path);
  } catch (err) {
    console.error(`Erro ao carregar --market: ${(err as Error).message}`);
    process.exit(1);
  }
}

export async function loadPortfolioState(options: LoaderOptions): Promise<LoaderResult> {
  const zenMode = options.zen === true || process.env.APORTELAB_ZEN_MODE === '1';
  const market = await resolveMarketContext(options.marketFile);

  if (options.demo === true) {
    return {
      state: createDemoPortfolioState(),
      zenMode,
      source: 'demo',
      market,
    };
  }

  const filePath = options.file ?? process.env.APORTELAB_BACKUP_FILE;
  if (filePath) {
    try {
      await assertFileWithinSizeLimit(filePath, 'Arquivo de backup');
      const raw = await readFile(filePath, 'utf-8');
      const result = await parseBackupJson(raw);
      if (result.status === 'ok' && result.state) {
        return {
          state: result.state,
          zenMode,
          source: 'file',
          market,
        };
      }
      // Explicit error for invalid/mismatched/checksum backups — never silently fall into demo
      const reason = (result as { reason?: string }).reason || 'unknown error';
      const message = (result as { message?: string }).message || 'Arquivo de backup inválido ou corrompido.';
      console.error(`Erro ao carregar backup: ${reason}`);
      console.error(message);
      process.exit(1);
    } catch (err: any) {
      console.error('Erro ao ler arquivo de backup:', err.message);
      process.exit(1);
    }
  }

  // If no file path provided and no demo flag, show error and exit
  if (!options.demo) {
    console.error('Erro: Nenhum arquivo de backup especificado (use --file ou APORTELAB_BACKUP_FILE) e modo demo não ativado.');
    process.exit(1);
  }

  return {
    state: createDemoPortfolioState(),
    zenMode,
    source: 'demo',
    market,
  };
}
