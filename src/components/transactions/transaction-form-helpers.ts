import Decimal from 'decimal.js';

import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  type AssetClass,
  type AssetCurrency,
  type CashLedgerEntryType,
  type DividendType,
  type OrderFundingSource,
  type OrderSide,
  type PortfolioState,
} from '@/lib/domain/types';
import { createEntityId } from '@/lib/storage/repository';
import {
  cashBalanceOfLedger,
  cloneState,
  createDefaultAsset,
  isValidCivilDate,
  isValidTicker,
  localCivilDate,
  moneyToInput,
  normalizeTickerInput,
  parseDecimalInput,
  syncOrderCashEntry,
} from './utils';
import type { DraftBuildResult } from './transaction-form-builders';

export type TransactionKind = 'order' | 'dividend' | 'cash';

export interface TransactionEditTarget {
  kind: TransactionKind;
  id: string;
}

export type ManualCashType = Extract<
  CashLedgerEntryType,
  'DEPOSIT' | 'WITHDRAWAL' | 'DIVIDEND_CREDIT'
>;

export const MANUAL_CASH_TYPES: ManualCashType[] = ['DEPOSIT', 'WITHDRAWAL', 'DIVIDEND_CREDIT'];

/** Standard human funding categories mapped onto the frozen OrderFundingSource enum. */
export const DEFAULT_FUNDING_CATEGORIES: ReadonlyArray<{
  label: string;
  source: OrderFundingSource;
}> = [
  { label: 'Salário', source: 'NEW_CASH' },
  { label: 'Freelance / Extras', source: 'NEW_CASH' },
  { label: '13º Salário', source: 'NEW_CASH' },
  { label: 'PLR / Bônus', source: 'NEW_CASH' },
  { label: 'Reinvestimento de Dividendos', source: 'CASH_BALANCE' },
  { label: 'Reserva / Caixinha', source: 'CASH_BALANCE' },
  { label: 'Venda de Ativo', source: 'CASH_BALANCE' },
];

export const NEW_CUSTOM_CATEGORY_VALUE = '__new_custom_category__';

export const FUNDING_CATEGORY_PREFIX = 'cat:';

export interface LookupFeedback {
  loading: boolean;
  error: string | null;
  message: string | null;
  hasSplitAfterStart: boolean;
  ticker: string | null;
  date: string | null;
}

export const EMPTY_LOOKUP: LookupFeedback = {
  loading: false,
  error: null,
  message: null,
  hasSplitAfterStart: false,
  ticker: null,
  date: null,
};

export function formatBrlAmountForDisplay(decimal: Decimal | null): string {
  if (!decimal) return '0,00';
  return decimal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2).replace('.', ',');
}

export function buildInitialFormValues(
  state: PortfolioState | null,
  initialTarget: TransactionEditTarget | null,
  initialKind: TransactionKind,
) {
  const assets = state?.assets ?? [];
  const firstAssetId = assets[0]?.id ?? '__new__';
  const values = {
    kind: initialKind,
    editingId: null as string | null,
    orderAssetId: firstAssetId,
    newTicker: '',
    orderSide: 'BUY' as OrderSide,
    orderDate: localCivilDate() as string,
    qty: '',
    unitPrice: '',
    closePrice: '',
    fees: '0',
    fxRateToBrl: '',
    fundedBy: 'NEW_CASH' as OrderFundingSource,
    isEstimatedPrice: false,
    orderNote: '',
    dividendAssetId: firstAssetId === '__new__' ? '' : firstAssetId,
    dividendType: 'DIVIDEND' as DividendType,
    exDate: '',
    payDate: localCivilDate() as string,
    grossAmount: '',
    withholdingTax: '0',
    dividendFxRateToBrl: '',
    dividendNote: '',
    cashType: 'DEPOSIT' as ManualCashType,
    cashDate: localCivilDate() as string,
    cashAmount: '',
    cashNote: '',
  };

  if (!initialTarget) return values;

  values.kind = initialTarget.kind;
  values.editingId = initialTarget.id;

  if (initialTarget.kind === 'order' && state) {
    const order = state.orders.find((item) => item.id === initialTarget.id);
    if (order) {
      values.orderAssetId = order.assetId;
      values.newTicker = '';
      values.orderSide = order.side;
      values.orderDate = order.date;
      values.qty = order.qty;
      values.unitPrice = order.unitPrice;
      values.closePrice = '';
      values.fees = order.fees;
      values.fxRateToBrl = order.fxRateToBrl ?? '';
      values.fundedBy = order.fundedBy;
      values.isEstimatedPrice = order.isEstimatedPrice;
      values.orderNote = order.note ?? '';
    }
  }

  if (initialTarget.kind === 'dividend' && state) {
    const dividend = state.dividends.find((item) => item.id === initialTarget.id);
    if (dividend) {
      values.dividendAssetId = dividend.assetId;
      values.dividendType = dividend.type;
      values.exDate = dividend.exDate ?? '';
      values.payDate = dividend.payDate;
      values.grossAmount = dividend.grossAmount;
      values.withholdingTax = dividend.withholdingTax;
      values.dividendFxRateToBrl = dividend.fxRateToBrl ?? '';
      values.dividendNote = dividend.note ?? '';
    }
  }

  if (initialTarget.kind === 'cash' && state) {
    const entry = state.cashLedger.find((item) => item.id === initialTarget.id);
    if (entry && !entry.orderId && !entry.dividendId) {
      values.cashType =
        entry.type === 'WITHDRAWAL' || entry.type === 'DIVIDEND_CREDIT'
          ? entry.type
          : 'DEPOSIT';
      values.cashDate = entry.date;
      values.cashAmount = entry.amount;
      values.cashNote = entry.note ?? '';
    }
  }

  return values;
}

export function resolveFundingSource(
  fundingCategory: string,
  fundedBy: OrderFundingSource,
): OrderFundingSource {
  if (fundingCategory.startsWith(FUNDING_CATEGORY_PREFIX)) {
    const label = fundingCategory.slice(FUNDING_CATEGORY_PREFIX.length);
    const match = DEFAULT_FUNDING_CATEGORIES.find((item) => item.label === label);
    // Custom categories represent a user-defined source of new money.
    return match ? match.source : 'NEW_CASH';
  }
  return fundedBy;
}


export interface OrderDraftInput {
  orderAssetId: string;
  newTicker: string;
  newAssetClass: AssetClass;
  orderSide: OrderSide;
  orderDate: string;
  qty: string;
  unitPrice: string;
  fees: string;
  fxRateToBrl: string;
  fundedBy: OrderFundingSource;
  fundingCategory: string;
  isEstimatedPrice: boolean;
  orderNote: string;
  editingId: string | null;
  isZenMode: boolean;
  isOrderUsdOrInternational: boolean;
  orderAssetCurrency: AssetCurrency;
}

export function buildOrderDraft(current: PortfolioState, input: OrderDraftInput): DraftBuildResult {
  const {
    orderAssetId,
    newTicker,
    newAssetClass,
    orderSide,
    orderDate,
    qty,
    unitPrice,
    fees,
    fxRateToBrl,
    fundedBy,
    fundingCategory,
    isEstimatedPrice,
    orderNote,
    editingId,
    isZenMode,
    isOrderUsdOrInternational,
    orderAssetCurrency,
  } = input;

  if (!isValidCivilDate(orderDate)) {
    return { ok: false, error: 'Informe uma data civil válida (AAAA-MM-DD).' };
  }
  const qtyDecimal = parseDecimalInput(qty);
  if (!qtyDecimal || !qtyDecimal.gt(0)) {
    return { ok: false, error: 'Quantidade deve ser um número positivo.' };
  }
  const unitPriceDecimal = parseDecimalInput(unitPrice);
  if (!unitPriceDecimal || !unitPriceDecimal.gt(0)) {
    return { ok: false, error: 'Preço unitário deve ser um número positivo.' };
  }
  const feesDecimal = fees.trim() ? parseDecimalInput(fees) : new Decimal(0);
  if (!feesDecimal) {
    return { ok: false, error: 'Custos e emolumentos devem ser um número maior ou igual a zero.' };
  }
  if (orderNote.length > 500) {
    return { ok: false, error: 'A observação deve ter no máximo 500 caracteres.' };
  }

  const draft = cloneState(current);
  let assetId = asAssetId(orderAssetId);
  const typedTicker = normalizeTickerInput(newTicker);

  if (typedTicker) {
    if (!isValidTicker(typedTicker)) {
      return {
        ok: false,
        error: 'Ticker inválido. Use letras maiúsculas, números, ponto ou hífen (até 15 caracteres).',
      };
    }
    const existing = draft.assets.find((asset) => asset.ticker.toUpperCase() === typedTicker);
    if (existing) {
      assetId = existing.id;
    } else {
      const created = createDefaultAsset({ ticker: typedTicker, assetClass: newAssetClass, targetWeightPct: '0' });
      draft.assets.push(created);
      assetId = created.id;
    }
  } else {
    const existing = draft.assets.find((asset) => asset.id === assetId);
    if (!existing) {
      return { ok: false, error: 'Selecione um ativo ou informe o ticker de um novo ativo.' };
    }
  }

  const orderId = editingId ?? createEntityId('order');
  const existingOrder = editingId
    ? draft.orders.find((order) => order.id === editingId)
    : undefined;

  if (orderSide === 'SELL') {
    let available = new Decimal(0);
    for (const order of draft.orders) {
      if (order.id === orderId || order.assetId !== assetId) continue;
      const orderQty = parseDecimalInput(order.qty) ?? new Decimal(0);
      if (order.side === 'SELL') {
        available = available.minus(orderQty);
      } else {
        available = available.plus(orderQty);
      }
    }
    if (qtyDecimal.gt(available)) {
      return {
        ok: false,
        error: isZenMode
          ? 'Quantidade de venda maior que a posição disponível (valor oculto no Modo Zen).'
          : `Quantidade de venda maior que a posição atual (${available.gt(0) ? available.toFixed() : '0'} cotas disponíveis).`,
      };
    }
  }

  let parsedOrderFxRate: Decimal | undefined;
  if (isOrderUsdOrInternational && fxRateToBrl.trim().length > 0) {
    const parsed = parseDecimalInput(fxRateToBrl);
    if (!parsed || !parsed.gt(0)) {
      return { ok: false, error: 'Informe um câmbio USD/BRL válido e maior que zero.' };
    }
    parsedOrderFxRate = parsed;
  }

  const note = orderNote.trim();
  const orderFields = {
    assetId,
    date: asCivilDate(orderDate),
    side: orderSide,
    qty: asDecimalString(qtyDecimal.toFixed()),
    unitPrice: asDecimalString(unitPriceDecimal.toFixed()),
    fees: asDecimalString(moneyToInput(feesDecimal)),
    isEstimatedPrice,
    fundedBy: resolveFundingSource(fundingCategory, fundedBy),
    ...(isOrderUsdOrInternational
      ? {
          currency: orderAssetCurrency,
          ...(parsedOrderFxRate
            ? { fxRateToBrl: asDecimalString(parsedOrderFxRate.toFixed()) }
            : {}),
        }
      : {}),
    ...(note ? { note: note.slice(0, 500) } : {}),
  };

  if (existingOrder) {
    Object.assign(existingOrder, orderFields);
    if (isOrderUsdOrInternational) {
      if (!parsedOrderFxRate) {
        delete existingOrder.fxRateToBrl;
      }
    } else {
      delete existingOrder.currency;
      delete existingOrder.fxRateToBrl;
    }
    if (!note) {
      delete existingOrder.note;
    }
  } else {
    draft.orders.push({
      id: orderId,
      sequence: draft.orders.length + 1,
      ...orderFields,
    });
  }

  syncOrderCashEntry(draft, {
    orderId,
    date: orderDate,
    side: orderSide,
    qty: qtyDecimal,
    unitPrice: unitPriceDecimal,
    fees: feesDecimal,
    ...(parsedOrderFxRate ? { fxRateToBrl: parsedOrderFxRate } : {}),
    note: note || undefined,
  });

  return { ok: true, draft };
}

export {
  buildDividendDraft,
  type DividendDraftInput,
  type DraftBuildResult,
} from './transaction-form-builders';

export interface CashDraftInput {
  cashType: ManualCashType;
  cashDate: string;
  cashAmount: string;
  cashNote: string;
  editingId: string | null;
  isZenMode: boolean;
}

export function buildCashDraft(
  current: PortfolioState,
  input: CashDraftInput,
): DraftBuildResult {
  const { cashType, cashDate, cashAmount, cashNote, editingId, isZenMode } = input;

  if (!isValidCivilDate(cashDate)) {
    return { ok: false, error: 'Informe uma data civil válida (AAAA-MM-DD).' };
  }
  const amount = parseDecimalInput(cashAmount);
  if (!amount || !amount.gt(0)) {
    return { ok: false, error: 'Valor deve ser um número positivo.' };
  }
  if (cashNote.length > 500) {
    return { ok: false, error: 'A observação deve ter no máximo 500 caracteres.' };
  }

  const draft = cloneState(current);
  const entryId = editingId ?? createEntityId('cash');
  const existing = editingId
    ? draft.cashLedger.find((entry) => entry.id === editingId)
    : undefined;

  const otherEntries = draft.cashLedger.filter((entry) => entry.id !== entryId);
  const balanceWithoutCurrent = cashBalanceOfLedger(otherEntries);
  const balanceAfter =
    cashType === 'WITHDRAWAL'
      ? balanceWithoutCurrent.minus(amount)
      : balanceWithoutCurrent.plus(amount);
  if (balanceAfter.lt(0)) {
    return {
      ok: false,
      error: isZenMode
        ? 'Saldo insuficiente na Caixinha (valor oculto no Modo Zen).'
        : `Saldo insuficiente na Caixinha. Disponível: ${formatBrlAmountForDisplay(balanceWithoutCurrent)}.`,
    };
  }

  const note = cashNote.trim();
  if (existing) {
    existing.type = cashType;
    existing.date = asCivilDate(cashDate);
    existing.amount = asDecimalString(moneyToInput(amount));
    if (note) {
      existing.note = note.slice(0, 500);
    } else {
      delete existing.note;
    }
  } else {
    draft.cashLedger.push({
      id: entryId,
      type: cashType,
      date: asCivilDate(cashDate),
      amount: asDecimalString(moneyToInput(amount)),
      ...(note ? { note: note.slice(0, 500) } : {}),
    });
  }
  return { ok: true, draft };
}