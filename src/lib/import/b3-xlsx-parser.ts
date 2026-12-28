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
import { normalizeB3Ticker } from '@/lib/domain/constants';
import { getJcpTaxRate } from '@/lib/domain/constants';
import {
  D,
  isValidCivilDate,
  roundMoney,
  toDecimalString,
  type Decimal,
} from '@/lib/finance/decimal';
import readXlsxFile from 'read-excel-file/universal';

export const MAX_FILES = 20;
export const MAX_FILE_SIZE_MB = 10;
export const MAX_ROWS_PER_SHEET = 20_000;

const FORMULA_INJECTION_PREFIXES = /^[=\-+@\t\r\n]+/;
const SANITIZED_MAX_LENGTH = 1000;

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
  let s = sanitizeB3Text(String(raw));
  s = s.replace(/R\$/gi, '').replace(/\s/g, '');
  if (s === '') {
    return null;
  }
  if (s.includes(',')) {
    // Brazilian decimal comma; dots are thousand separators.
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // Dots only as thousand separators (no decimal comma).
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
    const y = raw.getUTCFullYear();
    const m = raw.getUTCMonth() + 1;
    const d = raw.getUTCDate();
    const civil = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return asCivilDate(civil);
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
      const parsed = parseRow(sheetType, headers, row, fileName, existingTickers);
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
  for (const o of state.orders) {
    const ticker = assetById.get(o.assetId) ?? o.assetId;
    orders.add(fpOrder(ticker, o.date, o.side, o.qty, o.unitPrice));
  }
  for (const d of state.dividends) {
    const ticker = assetById.get(d.assetId) ?? d.assetId;
    dividends.add(fpDiv(ticker, d.payDate, d.type, d.netAmount));
  }
  for (const c of state.corporateActions) {
    const ticker = assetById.get(c.assetId) ?? c.assetId;
    corporateActions.add(fpCA(ticker, c.date, c.type, c.factor));
  }
  return { orders, dividends, corporateActions };
}

function fpOrder(
  ticker: string,
  date: CivilDate,
  side: Order['side'],
  qty: DecimalString,
  unitPrice: DecimalString,
): string {
  return `ORDER|${ticker}|${date}|${side}|${roundMoney(D(qty))}|${roundMoney(D(unitPrice))}`;
}
function fpDiv(
  ticker: string,
  payDate: CivilDate,
  type: DividendEvent['type'],
  netAmount: DecimalString,
): string {
  return `DIV|${ticker}|${payDate}|${type}|${roundMoney(D(netAmount))}`;
}
function fpCA(
  ticker: string,
  date: CivilDate,
  type: CorporateAction['type'],
  factor: DecimalString,
): string {
  return `CA|${ticker}|${date}|${type}|${roundMoney(D(factor))}`;
}

interface ParsedRow {
  items: B3ImportItem[];
  warnings: string[];
}

function parseRow(
  sheetType: B3ImportSheetType,
  headers: HeaderMap,
  row: unknown[],
  fileName: string,
  existingTickers: Set<string>,
): ParsedRow | null {
  if (sheetType === 'NEGOCIACAO') {
    return parseNegociacaoRow(headers, row, existingTickers);
  }
  if (sheetType === 'MOVIMENTACAO') {
    return parseMovimentacaoRow(headers, row, existingTickers);
  }
  return null; // unknown sheet: skip
}

function parseNegociacaoRow(
  headers: HeaderMap,
  row: unknown[],
  existingTickers: Set<string>,
): ParsedRow | null {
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
  if (qtyD.lte(D(0)) || priceD.isNegative()) {
    return { items: [], warnings: ['quantidade/preço inválido na negociação'] };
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

  const orderItem: B3ImportItem = {
    kind: 'ORDER',
    fingerprint: fpOrder(ticker, date, side, qty, price),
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
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'GENERIC_DCA',
        valuationRule: { type: 'DCA_ONLY' },
        targetWeightPct: asDecimalString('0'),
      },
    });
  }

  return { items, warnings };
}

function fixedIncomeSubType(produto: string): 'CDB' | 'LCI' | 'LCA' | 'CRI' | 'CRA' | 'DEBENTURE' | 'TESOURO_PREFIXADO' | null {
  const p = produto.toLowerCase();
  if (p.includes('tesouro')) return 'TESOURO_PREFIXADO';
  if (p.includes('cdb')) return 'CDB';
  if (p.includes('rdb')) return 'CDB';
  if (p.includes('lci')) return 'LCI';
  if (p.includes('lca')) return 'LCA';
  if (p.includes('cri')) return 'CRI';
  if (p.includes('cra')) return 'CRA';
  if (p.includes('debênture') || p.includes('debentura')) return 'DEBENTURE';
  return null;
}

function isTaxExemptSubType(subType: string): boolean {
  return ['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA'].includes(subType);
}

function parseMovimentacaoRow(
  headers: HeaderMap,
  row: unknown[],
  existingTickers: Set<string>,
): ParsedRow | null {
  const dateIdx = findHeaderIndex(headers, 'data');
  const movimentoIdx = findHeaderIndex(headers, 'movimentação', 'movimentacao');
  const produtoIdx = findHeaderIndex(headers, 'produto');
  const instituicaoIdx = findHeaderIndex(headers, 'instituição', 'instituicao');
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
  const instituicao = getCell<string>(row, instituicaoIdx) != null ? sanitizeB3Text(String(getCell<string>(row, instituicaoIdx)!)) : undefined;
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

  const items: B3ImportItem[] = [];
  const ticker = produto
    ? asTickerSymbol(produto.replace(/\s+/g, '').toUpperCase())
    : asTickerSymbol('');

  const side = entradaSaida.toLowerCase().includes('saída') || entradaSaida.toLowerCase().includes('saida')
    ? 'SELL'
    : 'BUY';

  const m = movimento;
  if (m.includes('dividendo')) {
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
    const gross = valorD;
    const taxRate = D(getJcpTaxRate(date));
    const withholding = gross.times(taxRate);
    const net = gross.minus(withholding);
    items.push({
      kind: 'DIVIDEND',
      fingerprint: fpDiv(ticker, date, 'JCP', toDecimalString(net)),
      ticker,
      dividend: {
        payDate: date,
        type: 'JCP',
        grossAmount: toDecimalString(gross),
        withholdingTax: roundMoney(withholding),
        netAmount: roundMoney(net),
        taxRate: asDecimalString(taxRate.toFixed(4)),
        currency: 'BRL',
      },
    });
  } else if (m.includes('rendimento')) {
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
  } else if (m.includes('bonificação')) {
    items.push({
      kind: 'CORPORATE_ACTION',
      fingerprint: fpCA(ticker, date, 'BONUS', asDecimalString('1')),
      ticker,
      corporateAction: {
        date,
        type: 'BONUS',
        factor: asDecimalString('1'),
        note: produto ? `Bonificação: ${produto}` : undefined,
        ...(instituicao ? { note: `${produto} (${instituicao})` } : {}),
      },
    });
  } else if (m.includes('desdobro') || m.includes('desdobramento')) {
    const factor = qtdRaw ?? asDecimalString('1');
    items.push({
      kind: 'CORPORATE_ACTION',
      fingerprint: fpCA(ticker, date, 'SPLIT', factor),
      ticker,
      corporateAction: {
        date,
        type: 'SPLIT',
        factor,
        note: produto ? `Desdobro: ${produto}` : undefined,
      },
    });
  } else if (m.includes('grupamento')) {
    items.push({
      kind: 'CORPORATE_ACTION',
      fingerprint: fpCA(ticker, date, 'REVERSE_SPLIT', asDecimalString('1')),
      ticker,
      corporateAction: {
        date,
        type: 'REVERSE_SPLIT',
        factor: asDecimalString('1'),
        note: produto ? `Grupamento: ${produto}` : undefined,
      },
    });
  } else if (m.includes('subscrição') || m.includes('subscricao')) {
    items.push({
      kind: 'ORDER',
      fingerprint: fpOrder(
        ticker,
        date,
        'SUBSCRIPTION',
        toDecimalString(qtdD),
        toDecimalString(precoUnitD),
      ),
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
  } else if (m.includes('amortização') || m.includes('amortizacao')) {
    items.push({
      kind: 'CORPORATE_ACTION',
      fingerprint: fpCA(ticker, date, 'AMORTIZATION', asDecimalString('1')),
      ticker,
      corporateAction: {
        date,
        type: 'AMORTIZATION',
        factor: asDecimalString('1'),
        cashAmount: toDecimalString(valorD),
        note: produto ? `Amortização: ${produto}` : undefined,
      },
    });
  } else {
    const subType = fixedIncomeSubType(produto);
    if (subType) {
      const isExempt = isTaxExemptSubType(subType);
      items.push({
        kind: 'ASSET_CONFIG',
        fingerprint: `ASSET|${ticker}`,
        ticker,
        assetConfig: {
          ticker: asTickerSymbol(ticker),
          tickerHistory: [],
          name: produto,
          assetClass: 'FIXED_INCOME',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
          fixedIncomeSpec: {
            subType,
            indexer: 'PREFIXADO',
            rateMode: 'FIXED',
            ratePct: asDecimalString('0'),
            issueDate: date,
            isTaxExempt: isExempt,
          },
        },
      });
      items.push({
        kind: 'ORDER',
        fingerprint: fpOrder(
          ticker,
          date,
          side,
          toDecimalString(qtdD),
          toDecimalString(precoUnitD),
        ),
        ticker,
        order: {
          date,
          side,
          qty: toDecimalString(qtdD),
          unitPrice: toDecimalString(precoUnitD),
          fees: asDecimalString('0'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
          currency: 'BRL',
        },
      });
    } else {
      return { items: [], warnings: [`movimentação não mapeada: ${movimento}`] };
    }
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
    if (size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      throw new RangeError(`Arquivo "${file.name}" excede o limite de ${MAX_FILE_SIZE_MB} MB.`);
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
      if (seenAssetTickers.has(item.ticker)) {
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
    const id = asAssetId(`asset-import-${item.ticker.toLowerCase()}`);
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

  const safeId = (fingerprint: string) =>
    asAssetId(`b3-import-${fingerprint.replace(/[^a-zA-Z0-9_-]/g, '_')}`);

  for (const item of preview.newItems) {
    const assetId = tickerToAssetId.get(item.ticker);
    if (!assetId) continue;

    if (item.kind === 'ORDER' && item.order) {
      orders.push({ ...item.order, id: safeId(item.fingerprint), assetId } as Order);
    } else if (item.kind === 'DIVIDEND' && item.dividend) {
      dividends.push({ ...item.dividend, id: safeId(item.fingerprint), assetId } as DividendEvent);
    } else if (item.kind === 'CORPORATE_ACTION' && item.corporateAction) {
      corporateActions.push({ ...item.corporateAction, id: safeId(item.fingerprint), assetId } as CorporateAction);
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


