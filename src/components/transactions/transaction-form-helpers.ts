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
import { computeJcpWithholding } from '@/lib/finance/tax';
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
  syncDividendCashEntry,
  syncOrderCashEntry,
} from './utils';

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
    orderAssetId: firstAssetId, newTicker: '',
    orderSide: 'BUY' as OrderSide, orderDate: localCivilDate() as string,
    qty: '', unitPrice: '', closePrice: '', fees: '0',
    fxRateToBrl: '', fundedBy: 'NEW_CASH' as OrderFundingSource,
    isEstimatedPrice: false, orderNote: '',
    dividendAssetId: firstAssetId === '__new__' ? '' : firstAssetId,
    dividendType: 'DIVIDEND' as DividendType, exDate: '',
    payDate: localCivilDate() as string, grossAmount: '', withholdingTax: '0',
    dividendFxRateToBrl: '', dividendNote: '',
    cashType: 'DEPOSIT' as ManualCashType, cashDate: localCivilDate() as string,
    cashAmount: '', cashNote: '',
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

export type DraftBuildResult =
  | { ok: true; draft: PortfolioState }
  | { ok: false; error: string };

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

export interface DividendDraftInput {
  dividendAssetId: string;
  dividendType: DividendType;
  exDate: string;
  payDate: string;
  grossAmount: string;
  withholdingTax: string;
  dividendFxRateToBrl: string;
  dividendNote: string;
  editingId: string | null;
  isDividendUsdOrInternational: boolean;
  dividendAssetCurrency: AssetCurrency;
}

export function buildDividendDraft(
  current: PortfolioState,
  input: DividendDraftInput,
): DraftBuildResult {
  const {
    dividendAssetId,
    dividendType,
    exDate,
    payDate,
    grossAmount,
    withholdingTax,
    dividendFxRateToBrl,
    dividendNote,
    editingId,
    isDividendUsdOrInternational,
    dividendAssetCurrency,
  } = input;

  if (!isValidCivilDate(payDate)) {
    return { ok: false, error: 'Informe uma data de pagamento válida (AAAA-MM-DD).' };
  }
  if (exDate && !isValidCivilDate(exDate)) {
    return { ok: false, error: 'Informe uma data ex válida (AAAA-MM-DD) ou deixe em branco.' };
  }
  if (exDate && exDate > payDate) {
    return { ok: false, error: 'A data ex não pode ser posterior à data de pagamento.' };
  }
  if (!current.assets.some((asset) => asset.id === dividendAssetId)) {
    return { ok: false, error: 'Selecione um ativo para o provento.' };
  }
  const gross = parseDecimalInput(grossAmount);
  if (!gross || !gross.gt(0)) {
    return { ok: false, error: 'Valor bruto deve ser um número positivo.' };
  }

  let withholding = new Decimal(0);
  let net = gross;
  let taxRate = '0';

  if (dividendType === 'JCP') {
    try {
      const result = computeJcpWithholding(gross.toFixed(), asCivilDate(payDate));
      withholding = new Decimal(String(result.withholdingTax));
      net = new Decimal(String(result.netAmount));
      taxRate = String(result.taxRate);
    } catch {
      return {
        ok: false,
        error: 'Não foi possível calcular o IRRF do JCP para a data informada.',
      };
    }
  } else {
    // Para ativos USD/Exterior, o campo de retenção é o imposto retido na
    // fonte EUA (30% padrão); não há IRRF brasileiro sobre esses proventos.
    const totalWithholding = withholdingTax.trim()
      ? (parseDecimalInput(withholdingTax) ?? new Decimal(-1))
      : new Decimal(0);
    if (totalWithholding.isNegative()) {
      return {
        ok: false,
        error: 'Imposto retido deve ser um número maior ou igual a zero.',
      };
    }
    if (totalWithholding.gt(gross)) {
      return { ok: false, error: 'Imposto retido não pode ser maior que o valor bruto.' };
    }
    net = gross.minus(totalWithholding);
    taxRate = totalWithholding.div(gross).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed();
    withholding = totalWithholding;
  }

  if (dividendNote.length > 500) {
    return { ok: false, error: 'A observação deve ter no máximo 500 caracteres.' };
  }

  const draft = cloneState(current);
  const dividendId = editingId ?? createEntityId('dividend');
  const existing = editingId
    ? draft.dividends.find((dividend) => dividend.id === editingId)
    : undefined;
  const note = dividendNote.trim();
  const grossStr = moneyToInput(gross);
  const withholdingStr = moneyToInput(withholding);
  const netStr = moneyToInput(net);
  const taxRateStr = asDecimalString(taxRate);

  let parsedDividendFxRate: Decimal | undefined;
  if (isDividendUsdOrInternational && dividendFxRateToBrl.trim().length > 0) {
    const parsed = parseDecimalInput(dividendFxRateToBrl);
    if (!parsed || !parsed.gt(0)) {
      return { ok: false, error: 'Informe um câmbio USD/BRL válido e maior que zero.' };
    }
    parsedDividendFxRate = parsed;
  }

  const dividendFields = {
    assetId: dividendAssetId as PortfolioState['dividends'][number]['assetId'],
    type: dividendType,
    payDate: asCivilDate(payDate),
    grossAmount: asDecimalString(grossStr),
    withholdingTax: asDecimalString(withholdingStr),
    netAmount: asDecimalString(netStr),
    taxRate: taxRateStr,
    ...(isDividendUsdOrInternational
      ? {
          currency: dividendAssetCurrency,
          ...(parsedDividendFxRate
            ? {
                fxRateToBrl: asDecimalString(
                  parsedDividendFxRate.toFixed(),
                ),
              }
            : {}),
          foreignWithholdingTax: asDecimalString(withholdingStr),
        }
      : {}),
    ...(exDate ? { exDate: asCivilDate(exDate) } : {}),
    ...(note ? { note: note.slice(0, 500) } : {}),
  };

  if (existing) {
    Object.assign(existing, dividendFields);
    if (isDividendUsdOrInternational) {
      if (!parsedDividendFxRate) {
        delete existing.fxRateToBrl;
      }
    } else {
      delete existing.currency;
      delete existing.fxRateToBrl;
      delete existing.foreignWithholdingTax;
    }
    if (!exDate) {
      delete existing.exDate;
    }
    if (!note) {
      delete existing.note;
    }
  } else {
    draft.dividends.push({
      id: dividendId,
      ...dividendFields,
    });
  }

  syncDividendCashEntry(draft, {
    dividendId,
    payDate,
    netAmount: net,
    ...(parsedDividendFxRate ? { fxRateToBrl: parsedDividendFxRate } : {}),
  });

  return { ok: true, draft };
}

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