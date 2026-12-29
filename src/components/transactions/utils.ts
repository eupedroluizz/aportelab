import Decimal from 'decimal.js';

import {
  GLOBAL_TICKER_REGEX,
  getJcpTaxRate,
} from '@/lib/domain/constants';
import {
  asAssetId,
  asDecimalString,
  asTickerSymbol,
  type AssetClass,
  type AssetConfig,
  type CashLedgerEntry,
  type CashLedgerEntryType,
  type DividendType,
  type OrderFundingSource,
  type OrderSide,
  type PortfolioState,
  type ValuationProfile,
} from '@/lib/domain/types';
import { createEntityId } from '@/lib/storage/repository';

export const DECIMAL_INPUT_FRACTION_DIGITS = 8;

export function cloneState(state: PortfolioState): PortfolioState {
  return JSON.parse(JSON.stringify(state)) as PortfolioState;
}

/**
 * Accepts both `1234.56` and Brazilian `1.234,56` style input and returns a
 * canonical non-negative decimal string. Returns null for invalid input.
 */
export function parseDecimalInput(raw: string): Decimal | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let normalized = trimmed.replace(/\s/g, '');
  if (normalized.includes(',')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  }

  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;

  try {
    const decimal = new Decimal(normalized);
    if (!decimal.isFinite() || decimal.isNegative()) return null;
    return decimal;
  } catch {
    return null;
  }
}

export function decimalToInput(decimal: Decimal): string {
  return decimal.toFixed();
}

export function moneyToInput(decimal: Decimal): string {
  return decimal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function roundToMoneyString(decimal: Decimal): string {
  return moneyToInput(decimal);
}

export function localCivilDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidCivilDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function normalizeTickerInput(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidTicker(raw: string): boolean {
  return GLOBAL_TICKER_REGEX.test(raw);
}

export function defaultAssetProfileForClass(assetClass: AssetClass): ValuationProfile {
  if (assetClass === 'FII') return 'FII_PAPER';
  if (assetClass === 'ETF') return 'ETF_ACCUMULATION';
  if (assetClass === 'STOCK') return 'STOCK_DIVIDEND';
  return 'GENERIC_DCA';
}

export function createDefaultAsset(params: {
  ticker: string;
  assetClass?: AssetClass;
  targetWeightPct?: string;
  priorityOrder?: number;
}): AssetConfig {
  const ticker = normalizeTickerInput(params.ticker);
  const assetClass = params.assetClass ?? 'STOCK';
  return {
    id: asAssetId(createEntityId('asset')),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass,
    status: 'portfolio',
    valuationProfile: defaultAssetProfileForClass(assetClass),
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: asDecimalString(params.targetWeightPct ?? '0'),
    ...(params.priorityOrder !== undefined
      ? { priorityOrder: params.priorityOrder }
      : {}),
  };
}

export function cashBalanceOfLedger(entries: ReadonlyArray<CashLedgerEntry>): Decimal {
  let balance = new Decimal(0);
  for (const entry of entries) {
    try {
      const amount = new Decimal(entry.amount);
      switch (entry.type) {
        case 'DEPOSIT':
        case 'DIVIDEND_CREDIT':
        case 'SELL_CREDIT':
          balance = balance.plus(amount);
          break;
        case 'BUY_DEBIT':
        case 'WITHDRAWAL':
          balance = balance.minus(amount);
          break;
      }
    } catch {
      // Ignore malformed entries; repository validation prevents them.
    }
  }
  return balance;
}

export interface LinkedOrderLedgerParams {
  orderId: string;
  date: string;
  side: OrderSide;
  qty: Decimal;
  unitPrice: Decimal;
  fees: Decimal;
  fxRateToBrl?: Decimal;
  note?: string;
}

/**
 * Replaces (or creates) the cash ledger entry linked to an order. Buys debit
 * qty * unitPrice + fees; sells credit qty * unitPrice - fees.
 * Multiplies by `fxRateToBrl` when provided so the BRL cash ledger stays accurate.
 */
export function syncOrderCashEntry(
  state: PortfolioState,
  params: LinkedOrderLedgerParams,
): void {
  const existingIndex = state.cashLedger.findIndex(
    (entry) => entry.orderId === params.orderId,
  );
  const existing = existingIndex >= 0 ? state.cashLedger[existingIndex] : undefined;
  const fxFactor =
    params.fxRateToBrl && params.fxRateToBrl.gt(0)
      ? params.fxRateToBrl
      : new Decimal(1);
  const gross = params.qty.times(params.unitPrice);
  const isSell = params.side === 'SELL';
  const amount = (isSell ? gross.minus(params.fees) : gross.plus(params.fees)).times(
    fxFactor,
  );
  const rounded = amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (!rounded.gt(0)) {
    if (existingIndex >= 0) state.cashLedger.splice(existingIndex, 1);
    return;
  }

  const date = params.date as CashLedgerEntry['date'];
  if (existing) {
    existing.date = date;
    existing.type = isSell ? 'SELL_CREDIT' : 'BUY_DEBIT';
    existing.amount = asDecimalString(rounded.toFixed(2));
    if (params.note) {
      existing.note = params.note;
    } else {
      delete existing.note;
    }
    return;
  }

  state.cashLedger.push({
    id: createEntityId('cash'),
    date,
    type: isSell ? 'SELL_CREDIT' : 'BUY_DEBIT',
    amount: asDecimalString(rounded.toFixed(2)),
    orderId: params.orderId,
    ...(params.note ? { note: params.note } : {}),
  });
}

export function removeOrderCashEntry(state: PortfolioState, orderId: string): void {
  state.cashLedger = state.cashLedger.filter((entry) => entry.orderId !== orderId);
}

export interface LinkedDividendLedgerParams {
  dividendId: string;
  payDate: string;
  netAmount: Decimal;
  fxRateToBrl?: Decimal;
}

/**
 * Keeps the Caixinha credit linked to a DividendEvent in sync.
 */
export function syncDividendCashEntry(
  state: PortfolioState,
  params: LinkedDividendLedgerParams,
): void {
  const existingIndex = state.cashLedger.findIndex(
    (entry) => entry.dividendId === params.dividendId,
  );
  const existing = existingIndex >= 0 ? state.cashLedger[existingIndex] : undefined;
  const fxFactor =
    params.fxRateToBrl && params.fxRateToBrl.gt(0)
      ? params.fxRateToBrl
      : new Decimal(1);
  const rounded = params.netAmount
    .times(fxFactor)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (!rounded.gt(0)) {
    if (existingIndex >= 0) state.cashLedger.splice(existingIndex, 1);
    return;
  }

  if (existing) {
    existing.date = params.payDate as CashLedgerEntry['date'];
    existing.amount = asDecimalString(rounded.toFixed(2));
    existing.type = 'DIVIDEND_CREDIT';
    return;
  }

  state.cashLedger.push({
    id: createEntityId('cash'),
    date: params.payDate as CashLedgerEntry['date'],
    type: 'DIVIDEND_CREDIT',
    amount: asDecimalString(rounded.toFixed(2)),
    dividendId: params.dividendId,
  });
}

export function removeDividendCashEntry(state: PortfolioState, dividendId: string): void {
  state.cashLedger = state.cashLedger.filter((entry) => entry.dividendId !== dividendId);
}

export function jcpRateLabel(payDate: string): string {
  if (!isValidCivilDate(payDate)) {
    return 'Informe a data de pagamento para calcular o IRRF.';
  }
  const rate = getJcpTaxRate(payDate as Parameters<typeof getJcpTaxRate>[0]);
  return rate === '0.175'
    ? 'IRRF de 17,5% (a partir de 01/01/2026).'
    : 'IRRF de 15% (até 31/12/2025).';
}

export const ORDER_SIDE_LABELS: Record<OrderSide, string> = {
  BUY: 'Compra',
  SELL: 'Venda',
  SUBSCRIPTION: 'Subscrição',
};

export const FUNDING_LABELS: Record<OrderFundingSource, string> = {
  NEW_CASH: 'Dinheiro novo',
  CASH_BALANCE: 'Saldo da Caixinha',
  MIXED: 'Misto (novo + Caixinha)',
};

export const DIVIDEND_TYPE_LABELS: Record<DividendType, string> = {
  DIVIDEND: 'Dividendo',
  JCP: 'JCP',
  FII_YIELD: 'Rendimento de FII',
};

export const CASH_TYPE_LABELS: Partial<Record<CashLedgerEntryType, string>> = {
  DEPOSIT: 'Depósito',
  WITHDRAWAL: 'Saque',
  DIVIDEND_CREDIT: 'Crédito de provento',
  BUY_DEBIT: 'Débito de compra',
  SELL_CREDIT: 'Crédito de venda',
};

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  STOCK: 'Ação',
  FII: 'FII',
  ETF: 'ETF',
  BDR: 'BDR',
  FIXED_INCOME: 'Renda fixa',
  FUND: 'Fundo',
  INTERNATIONAL: 'Internacional',
  CRYPTO: 'Cripto',
};

export function assetLabel(
  assets: ReadonlyArray<AssetConfig>,
  assetId: string,
): string {
  return assets.find((asset) => asset.id === assetId)?.ticker ?? 'Ativo removido';
}

export function sortDateDescending(a: string, b: string): number {
  return b.localeCompare(a);
}

export function formatCivilDatePtBr(value: string): string {
  if (!isValidCivilDate(value)) return value;
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

export function formatDateTimePtBr(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
