/**
 * Official B3 `.xlsx` import parser — AporteLab v1.2b.
 *
 * Uses exclusively `read-excel-file` (browser `File`/`Blob` and Node
 * `Buffer`/`Uint8Array` via the `universal` entrypoint). Pure, deterministic,
 * zero React/Dexie/Next imports, zero float64 money, zero `new Date`.
 *
 * CVM Res. 19/20: neutral copy only. No "COMPRE/VENDA" or return guarantees.
 */

import type {
  AssetConfig,
  AssetId,
  CivilDate,
  CorporateAction,
  DividendEvent,
  Order,
  PortfolioState,
} from '@/lib/domain/types';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type DecimalString,
} from '@/lib/domain/types';
import {
  B3_TICKER_REGEX,
  GLOBAL_TICKER_REGEX,
  getJcpTaxRate,
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import {
  D,
  isValidCivilDate,
  roundMoney,
  toDecimalString,
  type Decimal,
} from '@/lib/finance/decimal';
import { B3_CATALOG_SEED } from '@/lib/market/b3-catalog-seed';
import readXlsxFile from 'read-excel-file/universal';

export const MAX_FILES = 20;
/** Pre-parse anti-ZIP-bomb guard: reject oversized workbooks before read-excel-file touches them. */
export const MAX_XLSX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_ROWS_PER_SHEET = 20_000;

const FORMULA_INJECTION_PREFIXES = /^[\s\t\r\n]*[=\-+@\t\r\n]+/;
const SANITIZED_MAX_LENGTH = 1000;

const B3_CATALOG_CLASS_MAP: ReadonlyMap<string, AssetConfig['assetClass']> = new Map(
  B3_CATALOG_SEED.map((entry) => [entry.ticker.toUpperCase(), entry.assetClass]),
);

function inferB3AssetClass(ticker: string): AssetConfig['assetClass'] {
  const fromCatalog = B3_CATALOG_CLASS_MAP.get(ticker.toUpperCase());
  if (fromCatalog) return fromCatalog;
  if (ticker.endsWith('11')) return 'FII';
  if (/(?:31|32|33|34|35|39)$/.test(ticker)) return 'BDR';
  return 'STOCK';
}

/** Security limits result. */
export interface B3ImportSecurityError extends Error {
  code: 'TOO_MANY_FILES' | 'FILE_TOO_LARGE' | 'TOO_MANY_ROWS';
}

/** A single importable line item (domain entities are resolved in applyB3ImportBatch). */
export interface B3ImportItem {
  kind: 'ORDER' | 'DIVIDEND' | 'CORPORATE_ACTION' | 'ASSET_CONFIG';
  fingerprint: string;
  /** Ticker symbol used for deduplication and asset resolution. */
  ticker: string;
  order?: Omit<Order, 'id' | 'assetId'> & { assetId?: AssetId };
  dividend?: Omit<DividendEvent, 'id' | 'assetId'> & { assetId?: AssetId };
  corporateAction?: Omit<CorporateAction, 'id' | 'assetId'> & { assetId?: AssetId };
  assetConfig?: Omit<AssetConfig, 'id'>;
}

export type B3ImportSheetType = 'NEGOCIACAO' | 'MOVIMENTACAO' | 'UNKNOWN';

export interface B3ImportSheetResult {
  fileName: string;
  sheet: string;
  sheetType: B3ImportSheetType;
  newItems: B3ImportItem[];
  duplicateItems: B3ImportItem[];
  warnings: string[];
  rowCount: number;
  skippedRows: number;
}

export interface B3ImportPreview {
  /** Concatenated list of source file names. */
  fileName: string;
  sheets: B3ImportSheetResult[];
  /** Items safe to apply (deduplicated vs existingState and across sheets). */
  newItems: B3ImportItem[];
  duplicateItems: B3ImportItem[];
  warnings: string[];
  totalRows: number;
  totalSkipped: number;
}

/** Removes Formula Injection prefixes repeatedly from the start of a string. */
export function sanitizeB3Text(raw: string): string {
  let s = raw;
  let iterations = 0;
  while (iterations++ < 10) {
    const before = s;
    s = s.replace(FORMULA_INJECTION_PREFIXES, '');
    if (s === before) break;
  }
  if (s.length > SANITIZED_MAX_LENGTH) {
    s = s.slice(0, SANITIZED_MAX_LENGTH);
  }
  return s;
}

/**
 * Normalizes a Brazilian-formatted number ("1.234,56", "R$ 1.234,56") or a
 * native Excel number into a DecimalString. Returns null when unparseable.
 */
export function parseB3BrazilianNumber(raw: unknown): DecimalString | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === 'boolean') {
    return null;
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return null;
    }
    return asDecimalString(D(raw).toFixed());
  }
  let s = String(raw).trim();
  // Strip formula injection prefixes while preserving a valid leading minus sign.
  s = s.replace(/^[=+@\t\r\n]+/, '').trim();
  s = s.replace(/R\$/gi, '').replace(/\s/g, '');
  if (s === '') {
    return null;
  }
  if (s.includes(',')) {
    // Brazilian decimal comma; dots are thousand separators.
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s) || /^-?\d+(\.\d{3}){2,}$/.test(s)) {
    // Dots as thousand separators only when the leading group is 1-3 digits
    // starting non-zero (e.g. "1.234", "1.234.567") or there are 2+ .ddd groups;
    // "0.125" and "12.34" stay decimal fractions.
    s = s.replace(/\./g, '');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) {
    return null;
  }
  return asDecimalString(D(s).toFixed());
}

/**
 * Parses a B3 date: "DD/MM/YYYY", "YYYY-MM-DD", or a JS `Date` (Excel serial
 * converted by read-excel-file) using UTC components.
 */
export function parseB3Date(raw: unknown): CivilDate | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return null;
    }
    const y = raw.getUTCFullYear();
    const m = raw.getUTCMonth() + 1;
    const d = raw.getUTCDate();
    const civil = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return isValidCivilDateString(civil) ? asCivilDate(civil) : null;
  }
  const s = String(raw).trim();
  if (s === '') {
    return null;
  }
  // DD/MM/YYYY
  const mDmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (mDmy) {
    const civil = `${mDmy[3]}-${mDmy[2]}-${mDmy[1]}`;
    return isValidCivilDateString(civil) ? asCivilDate(civil) : null;
  }
  // YYYY-MM-DD
  if (isValidCivilDateString(s)) {
    return asCivilDate(s);
  }
  return null;
}

function isValidCivilDateString(s: string): boolean {
  return isValidCivilDate(s);
}

type HeaderMap = { index: number; name: string }[];

function normalizeHeader(cell: unknown): string {
  return sanitizeB3Text(String(cell ?? ''))
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[àáâãä]/g, 'a')
    .replace(/[êè]/g, 'e')
    .replace(/[íì]/g, 'i')
    .replace(/[ôòóõö]/g, 'o')
    .replace(/[ûùú]/g, 'u')
    .replace(/ç/g, 'c');
}

function findHeaderIndex(
  headers: HeaderMap,
  ...needles: string[]
): number | null {
  for (const needle of needles) {
    const idx = headers.findIndex((h) => h.name.includes(needle));
    if (idx !== -1) {
      return idx;
    }
  }
  return null;
}

function detectSheetType(headers: HeaderMap): B3ImportSheetType {
  const names = headers.map((h) => h.name); // already accent-folded by normalizeHeader
  if (names.some((n) => n.includes('codigo de negociacao'))) {
    return 'NEGOCIACAO';
  }
  if (names.some((n) => n.includes('movimentacao'))) {
    return 'MOVIMENTACAO';
  }
  return 'UNKNOWN';
}

function getCell<T = unknown>(row: unknown[], index: number | null): T | null {
  if (index === null || index < 0 || index >= row.length) {
    return null;
  }
  return (row[index] ?? null) as T;
}

function emptySheetResult(
  fileName: string,
  sheet: string,
): B3ImportSheetResult {
  return {
    fileName,
    sheet,
    sheetType: 'UNKNOWN',
    newItems: [],
    duplicateItems: [],
    warnings: [],
    rowCount: 0,
    skippedRows: 0,
  };
}

/**
 * Parses a sheet's raw rows (row 0 = header) into import items, classified
 * against `existingState` and intra-sheet duplicates.
 */
export function parseB3XlsxRows(
  rows: unknown[][],
  fileName: string,
  existingState: PortfolioState,
): B3ImportSheetResult {
  if (!rows || rows.length === 0) {
    return emptySheetResult(fileName, '(empty)');
  }

  const headerRow = rows[0] as unknown[];
  const headers: HeaderMap = headerRow.map((cell, index) => ({
    index,
    name: normalizeHeader(cell),
  }));
  const sheetType = detectSheetType(headers);

  const existingFps = buildExistingFingerprints(existingState);
  const existingTickers = new Set<string>(existingState.assets.map((a) => String(a.ticker)));

  const newItems: B3ImportItem[] = [];
  const duplicateItems: B3ImportItem[] = [];
  const warnings: string[] = [];
  const seenFps = new Set<string>();
  const seenAssetTickers = new Set<string>();
  const orderOccurrence = new Map<string, number>();

  let rowCount = 0;
  let skippedRows = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i] as unknown[];
    if (!row || row.every((c) => c == null)) {
      continue;
    }
    rowCount += 1;
    if (rowCount > MAX_ROWS_PER_SHEET) {
      warnings.push(`Limite de ${MAX_ROWS_PER_SHEET} linhas por planilha atingido em "${fileName}".`);
      break;
    }

    try {
      const parsed = parseRow(sheetType, headers, row, fileName, existingTickers, orderOccurrence);
      if (!parsed) {
        skippedRows += 1;
        continue;
      }
      for (const item of parsed.items) {
        if (item.kind === 'ASSET_CONFIG') {
          if (existingTickers.has(item.ticker) || seenAssetTickers.has(item.ticker)) {
            duplicateItems.push(item);
            continue;
          }
          seenAssetTickers.add(item.ticker);
          newItems.push(item);
          continue;
        }
        const existingSet =
          item.kind === 'ORDER'
            ? existingFps.orders
            : item.kind === 'DIVIDEND'
              ? existingFps.dividends
              : existingFps.corporateActions;
        if (existingSet.has(item.fingerprint) || seenFps.has(item.fingerprint)) {
          duplicateItems.push(item);
          continue;
        }
        seenFps.add(item.fingerprint);
        newItems.push(item);
      }
      warnings.push(...parsed.warnings);
    } catch (err) {
      skippedRows += 1;
      warnings.push(`Linha ${i + 1} ignorada: ${err instanceof Error ? err.message : 'erro ao parsear'}.`);
    }
  }

  return {
    fileName,
    sheet: String(headerRow[0] ?? '(sem nome)'),
    sheetType,
    newItems,
    duplicateItems,
    warnings,
    rowCount,
    skippedRows,
  };
}

function buildExistingFingerprints(state: PortfolioState): {
  orders: Set<string>;
  dividends: Set<string>;
  corporateActions: Set<string>;
} {
  const orders = new Set<string>();
  const dividends = new Set<string>();
  const corporateActions = new Set<string>();
  const assetById = new Map(state.assets.map((a) => [a.id, a.ticker]));
  const orderOccurrence = new Map<string, number>();
  for (const o of state.orders) {
    const ticker = assetById.get(o.assetId) ?? o.assetId;
    const base = `${ticker}|${o.date}|${o.side}|${D(o.qty).toFixed()}|${D(o.unitPrice).toFixed()}`;
    const occurrence = orderOccurrence.get(base) ?? 0;
    orderOccurrence.set(base, occurrence + 1);
    orders.add(fpOrder(ticker, o.date, o.side, o.qty, o.unitPrice, occurrence));
  }
  for (const d of state.dividends) {
    const ticker = assetById.get(d.assetId) ?? d.assetId;
    dividends.add(fpDiv(ticker, d.payDate, d.type, d.netAmount));
  }
  for (const c of state.corporateActions) {
    const ticker = assetById.get(c.assetId) ?? c.assetId;
    corporateActions.add(fpCA(ticker, c.date, c.type, c.factor, c.cashAmount));
  }
  return { orders, dividends, corporateActions };
}

function fpOrder(ticker: string, date: CivilDate, side: Order['side'], qty: DecimalString, unitPrice: DecimalString, occurrence: number): string {
  return `ORDER|${ticker}|${date}|${side}|${D(qty).toFixed()}|${D(unitPrice).toFixed()}|#${occurrence}`;
}
function fpDiv(
  ticker: string,
  payDate: CivilDate,
  type: DividendEvent['type'],
  netAmount: DecimalString,
): string {
  return `DIV|${ticker}|${payDate}|${type}|${D(netAmount).toFixed()}`;
}
function fpCA(ticker: string, date: CivilDate, type: CorporateAction['type'], factor: DecimalString, cashAmount?: DecimalString): string {
  return `CA|${ticker}|${date}|${type}|${D(factor).toFixed()}|${cashAmount != null ? D(cashAmount).toFixed() : '0'}`;
}

interface ParsedRow {
  items: B3ImportItem[];
  warnings: string[];
}

function parseRow(sheetType: B3ImportSheetType, headers: HeaderMap, row: unknown[], fileName: string, existingTickers: Set<string>, orderOccurrence: Map<string, number>): ParsedRow | null {
  if (sheetType === 'NEGOCIACAO') return parseNegociacaoRow(headers, row, existingTickers, orderOccurrence);
  if (sheetType === 'MOVIMENTACAO') return parseMovimentacaoRow(headers, row, existingTickers, orderOccurrence);
  return null; // unknown sheet: skip
}

function parseNegociacaoRow(headers: HeaderMap, row: unknown[], existingTickers: Set<string>, orderOccurrence: Map<string, number>): ParsedRow | null {
  const dateIdx = findHeaderIndex(headers, 'data do negócio', 'data do negocio');
  const tipoIdx = findHeaderIndex(headers, 'tipo de movimentação', 'tipo de movimentacao');
  const tickerIdx = findHeaderIndex(headers, 'código de negociação', 'codigo de negociacao');
  const qtyIdx = findHeaderIndex(headers, 'quantidade');
  const priceIdx = findHeaderIndex(headers, 'preço', 'preco');

  const date = getCell<CivilDate>(row, dateIdx) != null ? parseB3Date(getCell(row, dateIdx)) : null;
  const tipoRaw = getCell<string>(row, tipoIdx);
  const tipo = tipoRaw != null ? sanitizeB3Text(String(tipoRaw)) : '';
  const tickerRaw = getCell<string>(row, tickerIdx);
  const ticker = tickerRaw != null ? normalizeB3Ticker(sanitizeB3Text(String(tickerRaw))) : '';
  const qty = getCell(row, qtyIdx) != null ? parseB3BrazilianNumber(getCell(row, qtyIdx)) : null;
  const price = getCell(row, priceIdx) != null ? parseB3BrazilianNumber(getCell(row, priceIdx)) : null;

  const warnings: string[] = [];
  if (!date || !ticker || qty === null || price === null) {
    return { items: [], warnings: ['linha de negociação com campos obrigatórios ausentes'] };
  }
  const qtyD = D(qty);
  const priceD = D(price);
  if (qtyD.lte(D(0)) || priceD.lte(D(0))) {
    return { items: [], warnings: ['quantidade/preço inválido na negociação (devem ser positivos)'] };
  }
  if (!GLOBAL_TICKER_REGEX.test(ticker)) {
    return { items: [], warnings: [`ticker inválido na negociação: ${ticker.slice(0, 20)}`] };
  }

  const tipoLower = tipo.toLowerCase();
  const side = tipoLower.includes('venda')
    ? 'SELL'
    : tipoLower.includes('compra')
      ? 'BUY'
      : null;
  if (!side) {
    return { items: [], warnings: ['tipo de movimentação não reconhecido (Compra/Venda)'] };
  }

  const orderBase = `${ticker}|${date}|${side}|${D(qty).toFixed()}|${D(price).toFixed()}`;
  const orderOcc = orderOccurrence.get(orderBase) ?? 0;
  orderOccurrence.set(orderBase, orderOcc + 1);
  const orderItem: B3ImportItem = {
    kind: 'ORDER',
    fingerprint: fpOrder(ticker, date, side, qty, price, orderOcc),
    ticker,
    order: {
      date,
      side,
      qty: asDecimalString(qty),
      unitPrice: asDecimalString(price),
      fees: asDecimalString('0'),
      isEstimatedPrice: false,
      fundedBy: 'NEW_CASH',
      currency: 'BRL',
    },
  };

  const items: B3ImportItem[] = [orderItem];

  // Emit an AssetConfig for brand-new tickers (not already in the portfolio).
  if (!existingTickers.has(ticker)) {
    items.push({
      kind: 'ASSET_CONFIG',
      fingerprint: `ASSET|${ticker}`,
      ticker,
      assetConfig: {
        ticker: asTickerSymbol(ticker),
        tickerHistory: [],
        name: ticker,
        assetClass: inferB3AssetClass(ticker),
        status: 'portfolio',
        valuationProfile: 'GENERIC_DCA',
        valuationRule: { type: 'DCA_ONLY' },
        targetWeightPct: asDecimalString('0'),
      },
    });
  }

  return { items, warnings };
}

type ParsedFixedIncomeSubType =
  | 'TESOURO_SELIC'
  | 'TESOURO_IPCA'
  | 'TESOURO_PREFIXADO'
  | 'TESOURO_RENDA_MAIS'
  | 'TESOURO_EDUCA_MAIS'
  | 'CDB'
  | 'RDB'
  | 'LCI'
  | 'LCA'
  | 'CRI'
  | 'CRA'
  | 'DEBENTURE'
  | 'DEBENTURE_INCENTIVADA';

function normalizeAsciiLower(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function fixedIncomeSubType(produto: string): ParsedFixedIncomeSubType | null {
  const p = normalizeAsciiLower(produto);
  if (/\btesouro\b/.test(p)) {
    if (p.includes('selic')) return 'TESOURO_SELIC';
    if (p.includes('ipca')) return 'TESOURO_IPCA';
    if (p.includes('renda')) return 'TESOURO_RENDA_MAIS';
    if (p.includes('educa')) return 'TESOURO_EDUCA_MAIS';
    return 'TESOURO_PREFIXADO';
  }
  if (/\bcdb\b/.test(p)) return 'CDB';
  if (/\brdb\b/.test(p)) return 'RDB';
  if (/\blci\b/.test(p)) return 'LCI';
  if (/\blca\b/.test(p)) return 'LCA';
  if (/\bcri\b/.test(p)) return 'CRI';
  if (/\bcra\b/.test(p)) return 'CRA';
  if (/\bdebentures?\b/.test(p)) {
    return p.includes('incentivad') ? 'DEBENTURE_INCENTIVADA' : 'DEBENTURE';
  }
  return null;
}

function isTaxExemptSubType(subType: string): boolean {
  return ['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA'].includes(subType);
}

/**
 * Extracts a schema-valid TickerSymbol (matching GLOBAL_TICKER_REGEX, <= 15 chars)
 * from a B3 "Produto" cell (e.g. "PETR4 - PETROLEO BRASILEIRO S.A." -> "PETR4",
 * "Tesouro Selic 2029" -> "TESOURO-SELIC29").
 */
function extractMovimentacaoTicker(
  produto: string,
  isFixedIncome: boolean,
): string | null {
  const trimmed = produto.trim();
  if (!trimmed) return null;

  if (!isFixedIncome) {
    // B3 Movimentação format: "PETR4 - PETROLEO BRASILEIRO S.A." or bare "MXRF11"
    const head = (trimmed.split(/\s+-\s+/)[0] ?? trimmed).trim();
    const firstToken = (head.split(/\s+/)[0] ?? head).trim();
    const normalized = normalizeB3Ticker(
      firstToken
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9.-]/g, ''),
    );
    if (B3_TICKER_REGEX.test(normalized) || GLOBAL_TICKER_REGEX.test(normalized)) {
      return normalized.slice(0, 15);
    }
    return null;
  }

  // Fixed Income slug <= 15 chars matching GLOBAL_TICKER_REGEX
  const ascii = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-');
  const slug = ascii.slice(0, 15).replace(/-+$/, '');
  return GLOBAL_TICKER_REGEX.test(slug) ? slug : null;
}

function deterministicHashHex(input: string): string {
  // 64-bit FNV-1a (two 32-bit lanes) -> 16 hex chars, pure & deterministic
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

const NON_PURCHASE_RF_TOKENS = [
  'resgate', 'vencimento', 'pagamento de juros', 'juros', 'cupom',
  'transferencia', 'atualizacao', 'reembolso', 'emprestimo', 'estorno', 'incorporacao', 'cisao',
] as const;

function isNonPurchaseRfEvent(movement: string): boolean {
  return NON_PURCHASE_RF_TOKENS.some((p) => movement.includes(p));
}

function parseMovimentacaoRow(headers: HeaderMap, row: unknown[], existingTickers: Set<string>, orderOccurrence: Map<string, number>): ParsedRow | null {
  const dateIdx = findHeaderIndex(headers, 'data');
  const movimentoIdx = findHeaderIndex(headers, 'movimentação', 'movimentacao');
  const produtoIdx = findHeaderIndex(headers, 'produto');
  const qtdIdx = findHeaderIndex(headers, 'quantidade');
  const precoIdx = findHeaderIndex(headers, 'preço unitário', 'preco unitario');
  const valorIdx = findHeaderIndex(headers, 'valor da operação', 'valor da operacao');
  const entradaSaidaIdx = findHeaderIndex(headers, 'entrada/saída', 'entrada/saida');

  const dateRaw = getCell(row, dateIdx);
  const date = dateRaw != null ? parseB3Date(dateRaw) : null;
  const movimentoRaw = getCell<string>(row, movimentoIdx);
  const movimento = movimentoRaw != null ? sanitizeB3Text(String(movimentoRaw)).toLowerCase() : '';
  const produtoRaw = getCell<string>(row, produtoIdx);
  const produto = produtoRaw != null ? sanitizeB3Text(String(produtoRaw)) : '';
  const qtdRaw = getCell(row, qtdIdx) != null ? parseB3BrazilianNumber(getCell(row, qtdIdx)) : null;
  const precoUnitRaw = getCell(row, precoIdx) != null ? parseB3BrazilianNumber(getCell(row, precoIdx)) : null;
  const valorRaw = getCell(row, valorIdx) != null ? parseB3BrazilianNumber(getCell(row, valorIdx)) : null;
  const entradaSaida = getCell<string>(row, entradaSaidaIdx) != null ? sanitizeB3Text(String(getCell<string>(row, entradaSaidaIdx)!)) : '';

  const toDec = (v: DecimalString | null): Decimal => (v != null ? D(v) : D(0));
  const qtdD = toDec(qtdRaw);
  const precoUnitD = toDec(precoUnitRaw);
  const valorD = toDec(valorRaw);

  const warnings: string[] = [];
  if (!date || !movimento) {
    return { items: [], warnings: ['linha de movimentação com data/movimentação ausentes'] };
  }

  const subType = fixedIncomeSubType(produto);
  const m = normalizeAsciiLower(movimento);
  const isFixedIncomeEvent =
    subType !== null &&
    !m.includes('dividendo') &&
    !m.includes('juros sobre capital') &&
    !m.includes('rendimento') &&
    !m.includes('bonificacao') &&
    !m.includes('desdobro') &&
    !m.includes('desdobramento') &&
    !m.includes('grupamento') &&
    !m.includes('subscricao') &&
    !m.includes('amortizacao');

  const extractedTicker = extractMovimentacaoTicker(produto, isFixedIncomeEvent);
  if (!extractedTicker) {
    return {
      items: [],
      warnings: [`não foi possível identificar ticker válido para "${produto.slice(0, 40)}"`],
    };
  }
  const ticker = asTickerSymbol(extractedTicker);

  const items: B3ImportItem[] = [];
  const side =
    normalizeAsciiLower(entradaSaida).includes('saida') ? 'SELL' : 'BUY';

  if (m.includes('dividendo')) {
    if (valorD.isNegative()) {
      return { items: [], warnings: [`valor de dividendo negativo ignorado (${ticker})`] };
    }
    items.push({
      kind: 'DIVIDEND',
      fingerprint: fpDiv(ticker, date, 'DIVIDEND', toDecimalString(valorD)),
      ticker,
      dividend: {
        payDate: date,
        type: 'DIVIDEND',
        grossAmount: toDecimalString(valorD),
        withholdingTax: asDecimalString('0'),
        netAmount: toDecimalString(valorD),
        taxRate: asDecimalString('0'),
        currency: 'BRL',
      },
    });
  } else if (m.includes('juros sobre capital')) {
    if (valorD.isNegative()) {
      return { items: [], warnings: [`valor de JCP negativo ignorado (${ticker})`] };
    }
    const gross = valorD;
    const taxRate = D(getJcpTaxRate(date));
    const withholding = gross.times(taxRate);
    const net = gross.minus(withholding);
    const netRounded = roundMoney(net);
    items.push({
      kind: 'DIVIDEND',
      fingerprint: fpDiv(ticker, date, 'JCP', netRounded),
      ticker,
      dividend: {
        payDate: date,
        type: 'JCP',
        grossAmount: toDecimalString(gross),
        withholdingTax: roundMoney(withholding),
        netAmount: netRounded,
        taxRate: asDecimalString(taxRate.toFixed(4)),
        currency: 'BRL',
      },
    });
  } else if (m.includes('rendimento')) {
    if (valorD.isNegative()) {
      return { items: [], warnings: [`valor de rendimento negativo ignorado (${ticker})`] };
    }
    items.push({
      kind: 'DIVIDEND',
      fingerprint: fpDiv(ticker, date, 'FII_YIELD', toDecimalString(valorD)),
      ticker,
      dividend: {
        payDate: date,
        type: 'FII_YIELD',
        grossAmount: toDecimalString(valorD),
        withholdingTax: asDecimalString('0'),
        netAmount: toDecimalString(valorD),
        taxRate: asDecimalString('0'),
        currency: 'BRL',
      },
    });
  } else if (m.includes('bonificacao')) {
    warnings.push(
      `Bonificação detectada para ${ticker} em ${date}: informe o fator e custo atribuído manualmente em Eventos Corporativos.`,
    );
  } else if (m.includes('desdobro') || m.includes('desdobramento')) {
    warnings.push(
      `Desdobramento detectado para ${ticker} em ${date}: informe a razão exata (ex.: 2 para 2:1) manualmente em Eventos Corporativos.`,
    );
  } else if (m.includes('grupamento')) {
    warnings.push(
      `Grupamento detectado para ${ticker} em ${date}: informe o fator exato (ex.: 0.1 para 1:10) manualmente em Eventos Corporativos.`,
    );
  } else if (m.includes('subscricao')) {
    if (qtdD.lte(D(0)) || precoUnitD.lte(D(0))) {
      return {
        items: [],
        warnings: [`subscrição de ${ticker} em ${date} com quantidade/preço inválidos`],
      };
    }
    const subBase = `${ticker}|${date}|SUBSCRIPTION|${D(qtdD).toFixed()}|${D(precoUnitD).toFixed()}`;
    const subOcc = orderOccurrence.get(subBase) ?? 0;
    orderOccurrence.set(subBase, subOcc + 1);
    items.push({
      kind: 'ORDER',
      fingerprint: fpOrder(ticker, date, 'SUBSCRIPTION', toDecimalString(qtdD), toDecimalString(precoUnitD), subOcc),
      ticker,
      order: {
        date,
        side: 'SUBSCRIPTION',
        qty: toDecimalString(qtdD),
        unitPrice: toDecimalString(precoUnitD),
        fees: asDecimalString('0'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        currency: 'BRL',
      },
    });
  } else if (m.includes('amortizacao')) {
    if (valorD.lte(D(0))) {
      return {
        items: [],
        warnings: [`amortização de ${ticker} em ${date} com valor inválido`],
      };
    }
    items.push({
      kind: 'CORPORATE_ACTION',
      fingerprint: fpCA(ticker, date, 'AMORTIZATION', asDecimalString('1'), toDecimalString(valorD)),
      ticker,
      corporateAction: {
        date,
        type: 'AMORTIZATION',
        factor: asDecimalString('1'),
        cashAmount: toDecimalString(valorD),
        note: produto ? `Amortização: ${produto.slice(0, 120)}` : undefined,
      },
    });
  } else if (subType !== null && isNonPurchaseRfEvent(m)) {
    return {
      items: [],
      warnings: [`evento de Renda Fixa não-compra ignorado (${ticker} · ${date} · ${movimento})`],
    };
  } else if (subType) {
    const effectiveQtyD = qtdD.gt(D(0)) ? qtdD : valorD.gt(D(0)) ? D(1) : D(0);
    const effectivePriceD = precoUnitD.gt(D(0))
      ? precoUnitD
      : valorD.gt(D(0)) && effectiveQtyD.gt(D(0))
        ? valorD.div(effectiveQtyD)
        : D(0);
    if (effectiveQtyD.lte(D(0)) || effectivePriceD.lte(D(0))) {
      return {
        items: [],
        warnings: [`lançamento de Renda Fixa (${ticker}) em ${date} com quantidade/PU inválidos`],
      };
    }
    const isExempt = isTaxExemptSubType(subType);
    if (!subType.startsWith('TESOURO_')) {
      warnings.push(
        `Renda Fixa bancária (${ticker}) importada sem taxa contratada em ${date}: informe a taxa manualmente.`,
      );
    }
    if (!existingTickers.has(ticker)) {
      items.push({
        kind: 'ASSET_CONFIG',
        fingerprint: `ASSET|${ticker}`,
        ticker,
        assetConfig: {
          ticker: asTickerSymbol(ticker),
          tickerHistory: [],
          name: produto.slice(0, 160),
          assetClass: 'FIXED_INCOME',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
          fixedIncomeSpec: {
            subType,
            indexer: subType === 'TESOURO_SELIC' ? 'SELIC' : subType === 'TESOURO_IPCA' ? 'IPCA' : 'PREFIXADO',
            rateMode: subType === 'TESOURO_IPCA' ? 'SPREAD' : 'FIXED',
            ratePct: asDecimalString('0'),
            issueDate: date,
            isTaxExempt: isExempt,
          },
        },
      });
    }
    const rfBase = `${ticker}|${date}|${side}|${D(effectiveQtyD).toFixed()}|${D(effectivePriceD).toFixed()}`;
    const rfOcc = orderOccurrence.get(rfBase) ?? 0;
    orderOccurrence.set(rfBase, rfOcc + 1);
    items.push({
      kind: 'ORDER',
      fingerprint: fpOrder(ticker, date, side, toDecimalString(effectiveQtyD), toDecimalString(effectivePriceD), rfOcc),
      ticker,
      order: {
        date,
        side,
        qty: toDecimalString(effectiveQtyD),
        unitPrice: toDecimalString(effectivePriceD),
        fees: asDecimalString('0'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        currency: 'BRL',
      },
    });
  } else {
    return { items: [], warnings: [`movimentação não mapeada: ${movimento}`] };
  }

  return { items, warnings };
}

/** File input accepted by read-excel-file universal. */
export type B3ImportFile = {
  name: string;
  data: File | Blob | ArrayBuffer | Uint8Array | Buffer;
};

function fileSize(file: B3ImportFile): number {
  if (typeof (file.data as Blob | File).size === 'number') {
    return (file.data as Blob | File).size;
  }
  const ab = file.data as ArrayBuffer | Uint8Array | Buffer;
  return ab.byteLength ?? 0;
}

/**
 * Reads multiple `.xlsx` files with read-excel-file and aggregates results into
 * a single preview, enforcing security limits.
 */
export async function parseB3XlsxFiles(
  files: B3ImportFile[],
  existingState: PortfolioState,
): Promise<B3ImportPreview> {
  if (files.length > MAX_FILES) {
    throw new RangeError(`Limite de ${MAX_FILES} arquivos por importação.`);
  }

  const sheets: B3ImportSheetResult[] = [];
  const warnings: string[] = [];
  let totalRows = 0;
  let totalSkipped = 0;

  for (const file of files) {
    const size = fileSize(file);
    if (size > MAX_XLSX_FILE_BYTES) {
      throw new RangeError(
        `Arquivo "${file.name}" excede o limite de ${MAX_XLSX_FILE_BYTES / (1024 * 1024)} MiB (anti-ZIP-bomb).`,
      );
    }
    const result = await readXlsxFile(file.data);
    for (const sheet of result) {
      const rows: unknown[][] = sheet.data as unknown[][];
      const sheetResult = parseB3XlsxRows(rows, file.name, existingState);
      sheets.push(sheetResult);
      totalRows += sheetResult.rowCount;
      totalSkipped += sheetResult.skippedRows;
      warnings.push(...sheetResult.warnings);
    }
  }

  // Aggregate newItems/duplicateItems across sheets with cross-sheet dedup.
  const newItems: B3ImportItem[] = [];
  const duplicateItems: B3ImportItem[] = [];
  const seenFps = new Set<string>();
  const seenAssetTickers = new Set<string>();

  const consider = (item: B3ImportItem, intoDuplicate: boolean) => {
    if (item.kind === 'ASSET_CONFIG') {
      if (intoDuplicate || seenAssetTickers.has(item.ticker)) {
        duplicateItems.push(item);
        return;
      }
      seenAssetTickers.add(item.ticker);
      newItems.push(item);
      return;
    }
    if (seenFps.has(item.fingerprint)) {
      duplicateItems.push(item);
      return;
    }
    seenFps.add(item.fingerprint);
    if (intoDuplicate) {
      duplicateItems.push(item);
    } else {
      newItems.push(item);
    }
  };

  for (const sheet of sheets) {
    for (const item of sheet.newItems) {
      consider(item, false);
    }
    for (const item of sheet.duplicateItems) {
      consider(item, true);
    }
  }

  return {
    fileName: files.map((f) => f.name).join(', '),
    sheets,
    newItems,
    duplicateItems,
    warnings,
    totalRows,
    totalSkipped,
  };
}

/**
 * Pure, deterministic application of a B3 import preview onto a PortfolioState.
 * Does not mutate `state`. Creates missing assets, appends orders/dividends/
 * corporate actions, and returns a new state ready for atomic write + Undo.
 */
export function applyB3ImportBatch(state: PortfolioState, preview: B3ImportPreview): PortfolioState {
  const assets = [...state.assets];
  const tickerToAssetId = new Map<string, AssetId>();
  for (const a of state.assets) {
    tickerToAssetId.set(a.ticker, a.id);
  }

  // Resolve/create assets for ASSET_CONFIG items first.
  for (const item of preview.newItems) {
    if (item.kind !== 'ASSET_CONFIG' || !item.assetConfig) continue;
    if (tickerToAssetId.has(item.ticker)) continue;
    const safeSlug = item.ticker.toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 32);
    const id = asAssetId(`asset-import-${safeSlug}-${deterministicHashHex(item.ticker).slice(0, 8)}`);
    const asset: AssetConfig = {
      id,
      ...item.assetConfig,
      ticker: asTickerSymbol(item.ticker),
      tickerHistory: [],
    };
    assets.push(asset);
    tickerToAssetId.set(item.ticker, id);
  }

  const orders = [...state.orders];
  const dividends = [...state.dividends];
  const corporateActions = [...state.corporateActions];

  const safeId = (prefix: string, fingerprint: string) =>
    asAssetId(`b3-${prefix}-${deterministicHashHex(fingerprint)}`);

  for (const item of preview.newItems) {
    if (item.kind === 'ASSET_CONFIG') continue;
    let assetId = tickerToAssetId.get(item.ticker);
    if (!assetId && GLOBAL_TICKER_REGEX.test(item.ticker)) {
      const safeSlug = item.ticker.toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 32);
      assetId = asAssetId(`asset-import-${safeSlug}-${deterministicHashHex(item.ticker).slice(0, 8)}`);
      assets.push({
        id: assetId,
        ticker: asTickerSymbol(item.ticker),
        tickerHistory: [],
        assetClass: inferB3AssetClass(item.ticker),
        status: 'portfolio',
        valuationProfile: 'GENERIC_DCA',
        valuationRule: { type: 'DCA_ONLY' },
        targetWeightPct: asDecimalString('0'),
      });
      tickerToAssetId.set(item.ticker, assetId);
    }
    if (!assetId) continue;

    if (item.kind === 'ORDER' && item.order) {
      orders.push({ ...item.order, id: safeId('ord', item.fingerprint), assetId } as Order);
    } else if (item.kind === 'DIVIDEND' && item.dividend) {
      dividends.push({ ...item.dividend, id: safeId('div', item.fingerprint), assetId } as DividendEvent);
    } else if (item.kind === 'CORPORATE_ACTION' && item.corporateAction) {
      corporateActions.push({ ...item.corporateAction, id: safeId('ca', item.fingerprint), assetId } as CorporateAction);
    }
  }

  return {
    ...state,
    assets,
    orders,
    dividends,
    corporateActions,
  };
}


