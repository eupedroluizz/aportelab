'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import {
  AlertTriangle,
  Calculator,
  CalendarSearch,
  Loader2,
  Save,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { AssetAutocomplete } from '@/components/shared/AssetAutocomplete';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useZenMode } from '@/hooks/useZenMode';
import { computeJcpWithholding } from '@/lib/finance/tax';
import { getJcpTaxRate } from '@/lib/domain/constants';
import type {
  AssetHistorySeries,
  HistoryBar,
} from '@/lib/market/contracts';
import type { B3CatalogEntry } from '@/lib/market/b3-catalog-seed';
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
  ASSET_CLASS_LABELS,
  CASH_TYPE_LABELS,
  DIVIDEND_TYPE_LABELS,
  FUNDING_LABELS,
  ORDER_SIDE_LABELS,
  cashBalanceOfLedger,
  cloneState,
  createDefaultAsset,
  isValidCivilDate,
  isValidTicker,
  jcpRateLabel,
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

export interface TransactionFormProps {
  open: boolean;
  initialTarget?: TransactionEditTarget | null;
  initialKind?: TransactionKind;
  onClose: () => void;
  onSaved?: () => void;
}

type ManualCashType = Extract<
  CashLedgerEntryType,
  'DEPOSIT' | 'WITHDRAWAL' | 'DIVIDEND_CREDIT'
>;

const MANUAL_CASH_TYPES: ManualCashType[] = [
  'DEPOSIT',
  'WITHDRAWAL',
  'DIVIDEND_CREDIT',
];

/** Standard human funding categories mapped onto the frozen OrderFundingSource enum. */
const DEFAULT_FUNDING_CATEGORIES: ReadonlyArray<{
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

const NEW_CUSTOM_CATEGORY_VALUE = '__new_custom_category__';

const FUNDING_CATEGORY_PREFIX = 'cat:';

interface LookupFeedback {
  loading: boolean;
  error: string | null;
  message: string | null;
  hasSplitAfterStart: boolean;
  ticker: string | null;
  date: string | null;
}

const EMPTY_LOOKUP: LookupFeedback = {
  loading: false,
  error: null,
  message: null,
  hasSplitAfterStart: false,
  ticker: null,
  date: null,
};

function formatBrlAmountForDisplay(decimal: Decimal | null): string {
  if (!decimal) return '0,00';
  return decimal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2).replace('.', ',');
}

interface InitialFormValues {
  kind: TransactionKind;
  editingId: string | null;
  orderAssetId: string;
  newTicker: string;
  orderSide: OrderSide;
  orderDate: string;
  qty: string;
  unitPrice: string;
  closePrice: string;
  fees: string;
  fxRateToBrl: string;
  fundedBy: OrderFundingSource;
  isEstimatedPrice: boolean;
  orderNote: string;
  dividendAssetId: string;
  dividendType: DividendType;
  exDate: string;
  payDate: string;
  grossAmount: string;
  withholdingTax: string;
  dividendFxRateToBrl: string;
  dividendNote: string;
  cashType: ManualCashType;
  cashDate: string;
  cashAmount: string;
  cashNote: string;
}

function buildInitialFormValues(
  state: PortfolioState | null,
  initialTarget: TransactionEditTarget | null,
  initialKind: TransactionKind,
): InitialFormValues {
  const assets = state?.assets ?? [];
  const firstAssetId = assets[0]?.id ?? '__new__';
  const values: InitialFormValues = {
    kind: initialKind,
    editingId: null,
    orderAssetId: firstAssetId,
    newTicker: '',
    orderSide: 'BUY',
    orderDate: localCivilDate(),
    qty: '',
    unitPrice: '',
    closePrice: '',
    fees: '0',
    fxRateToBrl: '',
    fundedBy: 'NEW_CASH',
    isEstimatedPrice: false,
    orderNote: '',
    dividendAssetId: firstAssetId === '__new__' ? '' : firstAssetId,
    dividendType: 'DIVIDEND',
    exDate: '',
    payDate: localCivilDate(),
    grossAmount: '',
    withholdingTax: '0',
    dividendFxRateToBrl: '',
    dividendNote: '',
    cashType: 'DEPOSIT',
    cashDate: localCivilDate(),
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

export function TransactionForm(props: TransactionFormProps) {
  const { portfolio } = useAppWorkspace();
  const formKey = [
    props.open ? 'open' : 'closed',
    props.initialTarget?.kind ?? props.initialKind ?? 'new',
    props.initialTarget?.id ?? 'new',
    portfolio.state ? 'ready' : 'empty',
  ].join(':');
  return <TransactionFormContent key={formKey} {...props} />;
}

function TransactionFormContent({
  open,
  initialTarget = null,
  initialKind = 'order',
  onClose,
  onSaved,
}: TransactionFormProps) {
  const { portfolio, market } = useAppWorkspace();
  const { isZenMode } = useZenMode();
  const state = portfolio.state;
  const isDemoMode = portfolio.isDemoMode || portfolio.mode === 'demo';

  const initial = buildInitialFormValues(state, initialTarget, initialKind);

  const [kind, setKind] = React.useState<TransactionKind>(initial.kind);
  const [editingId] = React.useState<string | null>(initial.editingId);
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  // Order fields
  const [orderAssetId, setOrderAssetId] = React.useState(initial.orderAssetId);
  const [newTicker, setNewTicker] = React.useState(initial.newTicker);
  const [newAssetClass, setNewAssetClass] = React.useState<AssetClass>('STOCK');
  const [orderSide, setOrderSide] = React.useState<OrderSide>(initial.orderSide);
  const [orderDate, setOrderDate] = React.useState(initial.orderDate);
  const [qty, setQty] = React.useState(initial.qty);
  const [unitPrice, setUnitPrice] = React.useState(initial.unitPrice);
  const [closePrice, setClosePrice] = React.useState(initial.closePrice);
  const [fees, setFees] = React.useState(initial.fees);
  const [fxRateToBrl, setFxRateToBrl] = React.useState(initial.fxRateToBrl);
  const [fundedBy, setFundedBy] = React.useState<OrderFundingSource>(initial.fundedBy);
  const [fundingCategory, setFundingCategory] = React.useState<string>(
    initial.fundedBy,
  );
  const [showNewCategory, setShowNewCategory] = React.useState(false);
  const [newCategoryName, setNewCategoryName] = React.useState('');
  const [categoryError, setCategoryError] = React.useState<string | null>(null);
  const [isSavingCategory, setIsSavingCategory] = React.useState(false);
  const [isEstimatedPrice, setIsEstimatedPrice] = React.useState(
    initial.isEstimatedPrice,
  );
  const [orderNote, setOrderNote] = React.useState(initial.orderNote);
  const [lookup, setLookup] = React.useState<LookupFeedback>(EMPTY_LOOKUP);

  // Dividend fields
  const [dividendAssetId, setDividendAssetId] = React.useState(initial.dividendAssetId);
  const [dividendType, setDividendType] = React.useState<DividendType>(initial.dividendType);
  const [exDate, setExDate] = React.useState(initial.exDate);
  const [payDate, setPayDate] = React.useState(initial.payDate);
  const [grossAmount, setGrossAmount] = React.useState(initial.grossAmount);
  const [withholdingTax, setWithholdingTax] = React.useState(initial.withholdingTax);
  const [dividendFxRateToBrl, setDividendFxRateToBrl] = React.useState(
    initial.dividendFxRateToBrl,
  );
  const [dividendNote, setDividendNote] = React.useState(initial.dividendNote);

  // Cash ledger fields
  const [cashType, setCashType] = React.useState<ManualCashType>(initial.cashType);
  const [cashDate, setCashDate] = React.useState(initial.cashDate);
  const [cashAmount, setCashAmount] = React.useState(initial.cashAmount);
  const [cashNote, setCashNote] = React.useState(initial.cashNote);

  const jcpDerived = React.useMemo(() => {
    if (dividendType !== 'JCP' || !isValidCivilDate(payDate)) return null;
    const gross = parseDecimalInput(grossAmount);
    if (!gross) return null;
    try {
      const result = computeJcpWithholding(gross.toFixed(), asCivilDate(payDate));
      return {
        taxRate: String(result.taxRate),
        withholdingTax: String(result.withholdingTax),
        netAmount: String(result.netAmount),
      };
    } catch {
      return null;
    }
  }, [dividendType, payDate, grossAmount]);

  const nonJcpDerived = React.useMemo(() => {
    const gross = parseDecimalInput(grossAmount) ?? new Decimal(0);
    const withholding = parseDecimalInput(withholdingTax) ?? new Decimal(0);
    const net = gross.minus(withholding);
    const safeNet = net.isNegative() ? new Decimal(0) : net;
    const rate = gross.gt(0)
      ? withholding.div(gross).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed()
      : '0';
    return {
      netAmount: moneyToInput(safeNet),
      taxRate: rate,
      netNegative: net.isNegative(),
    };
  }, [grossAmount, withholdingTax]);

  const effectiveTaxRate =
    dividendType === 'JCP'
      ? jcpDerived?.taxRate ??
        (isValidCivilDate(payDate)
          ? String(getJcpTaxRate(asCivilDate(payDate)))
          : '0')
      : nonJcpDerived.taxRate;
  const effectiveWithholding =
    dividendType === 'JCP'
      ? jcpDerived?.withholdingTax ?? '0.00'
      : withholdingTax.trim() || '0';
  const normalizedGrossForSummary = React.useMemo(() => {
    const parsed = parseDecimalInput(grossAmount);
    return parsed ? moneyToInput(parsed) : '0.00';
  }, [grossAmount]);
  const normalizedWithholdingForSummary = React.useMemo(() => {
    const parsed = parseDecimalInput(effectiveWithholding);
    return parsed ? moneyToInput(parsed) : '0.00';
  }, [effectiveWithholding]);
  const effectiveNet =
    dividendType === 'JCP' ? jcpDerived?.netAmount ?? '0.00' : nonJcpDerived.netAmount;
  const taxRatePercent = (() => {
    try {
      return new Decimal(effectiveTaxRate).times(100).toDecimalPlaces(4).toNumber();
    } catch {
      return 0;
    }
  })();

  const assets = state?.assets ?? [];
  const selectedOrderAsset =
    orderAssetId !== '__new__'
      ? assets.find((asset) => asset.id === orderAssetId)
      : undefined;
  const selectedDividendAsset =
    dividendAssetId && dividendAssetId !== '__new__'
      ? assets.find((asset) => asset.id === dividendAssetId)
      : undefined;
  const orderAssetClass = selectedOrderAsset?.assetClass ?? newAssetClass;
  const orderAssetCurrency =
    (selectedOrderAsset?.currency as AssetCurrency | undefined) ??
    (orderAssetClass === 'INTERNATIONAL' ? 'USD' : 'BRL');
  const isOrderUsdOrInternational =
    orderAssetCurrency === 'USD' || orderAssetClass === 'INTERNATIONAL';
  const isOrderCrypto = orderAssetClass === 'CRYPTO';

  const dividendAssetClass = selectedDividendAsset?.assetClass;
  const dividendAssetCurrency =
    (selectedDividendAsset?.currency as AssetCurrency | undefined) ??
    (dividendAssetClass === 'INTERNATIONAL' ? 'USD' : 'BRL');
  const isDividendUsdOrInternational =
    dividendAssetCurrency === 'USD' || dividendAssetClass === 'INTERNATIONAL';
  const customFundingCategories = state?.portfolio.customFundingCategories ?? [];

  function resolveFundingSource(): OrderFundingSource {
    if (fundingCategory.startsWith(FUNDING_CATEGORY_PREFIX)) {
      const label = fundingCategory.slice(FUNDING_CATEGORY_PREFIX.length);
      const match = DEFAULT_FUNDING_CATEGORIES.find(
        (item) => item.label === label,
      );
      // Custom categories represent a user-defined source of new money.
      return match ? match.source : 'NEW_CASH';
    }
    return fundedBy;
  }

  if (!open) return null;

  function showSavedToast(message: string) {
    toast.success(message, {
      action: {
        label: 'Desfazer',
        onClick: () => {
          void portfolio.undo().then((restored) => {
            if (restored) toast.success('Alteração desfeita.');
          });
        },
      },
    });
  }

  async function handleLookupClose() {
    if (isDemoMode || lookup.loading) return;

    const ticker = newTicker.trim()
      ? normalizeTickerInput(newTicker)
      : selectedOrderAsset?.ticker ?? '';
    if (!ticker) {
      setLookup({
        ...EMPTY_LOOKUP,
        error: 'Selecione um ativo ou informe um ticker para buscar o fechamento.',
      });
      return;
    }
    if (!isValidCivilDate(orderDate)) {
      setLookup({
        ...EMPTY_LOOKUP,
        error: 'Informe uma data válida (AAAA-MM-DD) antes de buscar o fechamento.',
      });
      return;
    }

    setLookup({ ...EMPTY_LOOKUP, loading: true, ticker, date: orderDate });
    try {
      const response = await fetch(
        `/api/market/history/${encodeURIComponent(ticker)}?range=1y`,
      );
      if (!response.ok) {
        throw new Error('history request failed');
      }
      const data = (await response.json()) as AssetHistorySeries;
      if (!data || !Array.isArray(data.bars)) {
        throw new Error('invalid history payload');
      }
      const hasSplit = Boolean(data.hasSplitAfterStart);
      const bar: HistoryBar | undefined = data.bars.find(
        (candidate) => candidate.date === orderDate,
      );
      if (!bar) {
        setLookup({
          loading: false,
          error: `Não há fechamento registrado para ${ticker} em ${orderDate}.`,
          message: null,
          hasSplitAfterStart: hasSplit,
          ticker,
          date: orderDate,
        });
        return;
      }

      // RF-08: always use the daily `close`, never `adjClose`.
      const close = String(bar.close);
      setClosePrice(close);
      setUnitPrice(close);
      setLookup({
        loading: false,
        error: null,
        message: `Fechamento de ${orderDate} para ${ticker} carregado no campo editável (close diário).`,
        hasSplitAfterStart: hasSplit,
        ticker,
        date: orderDate,
      });
    } catch {
      setLookup({
        loading: false,
        error: 'Não foi possível buscar o fechamento histórico agora.',
        message: null,
        hasSplitAfterStart: false,
        ticker,
        date: orderDate,
      });
    }
  }

  function validateOrderDatesAndNumbers(): {
    date: string;
    qtyDecimal: Decimal;
    unitPriceDecimal: Decimal;
    feesDecimal: Decimal;
  } | null {
    if (!isValidCivilDate(orderDate)) {
      setError('Informe uma data civil válida (AAAA-MM-DD).');
      return null;
    }
    const qtyDecimal = parseDecimalInput(qty);
    if (!qtyDecimal || !qtyDecimal.gt(0)) {
      setError('Quantidade deve ser um número positivo.');
      return null;
    }
    const unitPriceDecimal = parseDecimalInput(unitPrice);
    if (!unitPriceDecimal || !unitPriceDecimal.gt(0)) {
      setError('Preço unitário deve ser um número positivo.');
      return null;
    }
    const feesDecimal = fees.trim() ? parseDecimalInput(fees) : new Decimal(0);
    if (!feesDecimal) {
      setError('Custos e emolumentos devem ser um número maior ou igual a zero.');
      return null;
    }
    if (orderNote.length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return null;
    }
    return {
      date: orderDate,
      qtyDecimal,
      unitPriceDecimal,
      feesDecimal,
    };
  }

  function saveOrder(current: PortfolioState): PortfolioState | null {
    const validated = validateOrderDatesAndNumbers();
    if (!validated || !current) return null;

    const draft = cloneState(current);
    let assetId = asAssetId(orderAssetId);
    const typedTicker = normalizeTickerInput(newTicker);

    if (typedTicker) {
      if (!isValidTicker(typedTicker)) {
        setError(
          'Ticker inválido. Use letras maiúsculas, números, ponto ou hífen (até 15 caracteres).',
        );
        return null;
      }
      const existing = draft.assets.find(
        (asset) => asset.ticker.toUpperCase() === typedTicker,
      );
      if (existing) {
        assetId = existing.id;
      } else {
        const created = createDefaultAsset({
          ticker: typedTicker,
          assetClass: newAssetClass,
          targetWeightPct: '0',
        });
        draft.assets.push(created);
        assetId = created.id;
      }
    } else {
      const existing = draft.assets.find((asset) => asset.id === assetId);
      if (!existing) {
        setError('Selecione um ativo ou informe o ticker de um novo ativo.');
        return null;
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
      if (validated.qtyDecimal.gt(available)) {
        setError(
          isZenMode
            ? 'Quantidade de venda maior que a posição disponível (valor oculto no Modo Zen).'
            : `Quantidade de venda maior que a posição atual (${available.gt(0) ? available.toFixed() : '0'} cotas disponíveis).`,
        );
        return null;
      }
    }

    let parsedOrderFxRate: Decimal | undefined;
    if (isOrderUsdOrInternational && fxRateToBrl.trim().length > 0) {
      const parsed = parseDecimalInput(fxRateToBrl);
      if (!parsed || !parsed.gt(0)) {
        setError('Informe um câmbio USD/BRL válido e maior que zero.');
        return null;
      }
      parsedOrderFxRate = parsed;
    }

    const note = orderNote.trim();
    if (existingOrder) {
      existingOrder.assetId = assetId;
      existingOrder.date = asCivilDate(validated.date);
      existingOrder.side = orderSide;
      existingOrder.qty = asDecimalString(validated.qtyDecimal.toFixed());
      existingOrder.unitPrice = asDecimalString(validated.unitPriceDecimal.toFixed());
      existingOrder.fees = asDecimalString(
        moneyToInput(validated.feesDecimal),
      );
      existingOrder.isEstimatedPrice = isEstimatedPrice;
      existingOrder.fundedBy = resolveFundingSource();
      if (isOrderUsdOrInternational) {
        existingOrder.currency = orderAssetCurrency;
        if (parsedOrderFxRate) {
          existingOrder.fxRateToBrl = asDecimalString(parsedOrderFxRate.toFixed());
        } else {
          delete existingOrder.fxRateToBrl;
        }
      } else {
        delete existingOrder.currency;
        delete existingOrder.fxRateToBrl;
      }
      if (note) {
        existingOrder.note = note.slice(0, 500);
      } else {
        delete existingOrder.note;
      }
    } else {
      draft.orders.push({
        id: orderId,
        assetId,
        date: asCivilDate(validated.date),
        side: orderSide,
        qty: asDecimalString(validated.qtyDecimal.toFixed()),
        unitPrice: asDecimalString(validated.unitPriceDecimal.toFixed()),
        fees: asDecimalString(moneyToInput(validated.feesDecimal)),
        isEstimatedPrice,
        fundedBy: resolveFundingSource(),
        ...(isOrderUsdOrInternational
          ? {
              currency: orderAssetCurrency,
              ...(parsedOrderFxRate
                ? { fxRateToBrl: asDecimalString(parsedOrderFxRate.toFixed()) }
                : {}),
            }
          : {}),
        sequence: draft.orders.length + 1,
        ...(note ? { note: note.slice(0, 500) } : {}),
      });
    }

    syncOrderCashEntry(draft, {
      orderId,
      date: validated.date,
      side: orderSide,
      qty: validated.qtyDecimal,
      unitPrice: validated.unitPriceDecimal,
      fees: validated.feesDecimal,
      ...(parsedOrderFxRate ? { fxRateToBrl: parsedOrderFxRate } : {}),
      note: note || undefined,
    });

    return draft;
  }

  function saveDividend(current: PortfolioState): PortfolioState | null {
    if (!isValidCivilDate(payDate)) {
      setError('Informe uma data de pagamento válida (AAAA-MM-DD).');
      return null;
    }
    if (exDate && !isValidCivilDate(exDate)) {
      setError('Informe uma data ex válida (AAAA-MM-DD) ou deixe em branco.');
      return null;
    }
    if (exDate && exDate > payDate) {
      setError('A data ex não pode ser posterior à data de pagamento.');
      return null;
    }
    const draftPreview = current;
    if (!draftPreview.assets.some((asset) => asset.id === dividendAssetId)) {
      setError('Selecione um ativo para o provento.');
      return null;
    }
    const gross = parseDecimalInput(grossAmount);
    if (!gross || !gross.gt(0)) {
      setError('Valor bruto deve ser um número positivo.');
      return null;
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
        setError('Não foi possível calcular o IRRF do JCP para a data informada.');
        return null;
      }
    } else {
      // Para ativos USD/Exterior, o campo de retenção é o imposto retido na
      // fonte EUA (30% padrão); não há IRRF brasileiro sobre esses proventos.
      const usWithholding = isDividendUsdOrInternational
        ? (withholdingTax.trim()
            ? (parseDecimalInput(withholdingTax) ?? new Decimal(-1))
            : new Decimal(0))
        : new Decimal(0);
      const brWithholding = isDividendUsdOrInternational
        ? new Decimal(0)
        : (withholdingTax.trim()
            ? (parseDecimalInput(withholdingTax) ?? new Decimal(-1))
            : new Decimal(0));
      if (usWithholding.isNegative() || brWithholding.isNegative()) {
        setError('Imposto retido deve ser um número maior ou igual a zero.');
        return null;
      }
      if (usWithholding.gt(gross) || brWithholding.gt(gross)) {
        setError('Imposto retido não pode ser maior que o valor bruto.');
        return null;
      }
      const totalWithholding = isDividendUsdOrInternational
        ? usWithholding
        : brWithholding;
      net = gross.minus(totalWithholding);
      taxRate = totalWithholding
        .div(gross)
        .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        .toFixed();
      withholding = totalWithholding;
    }

    if (dividendNote.length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return null;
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
        setError('Informe um câmbio USD/BRL válido e maior que zero.');
        return null;
      }
      parsedDividendFxRate = parsed;
    }

    if (existing) {
      existing.assetId = dividendAssetId as typeof existing.assetId;
      existing.type = dividendType;
      existing.payDate = asCivilDate(payDate);
      existing.grossAmount = asDecimalString(grossStr);
      existing.withholdingTax = asDecimalString(withholdingStr);
      existing.netAmount = asDecimalString(netStr);
      existing.taxRate = taxRateStr;
      if (isDividendUsdOrInternational) {
        existing.currency = dividendAssetCurrency as AssetCurrency;
        existing.foreignWithholdingTax = asDecimalString(withholdingStr);
        if (parsedDividendFxRate) {
          existing.fxRateToBrl = asDecimalString(parsedDividendFxRate.toFixed());
        } else {
          delete existing.fxRateToBrl;
        }
      } else {
        delete existing.currency;
        delete existing.fxRateToBrl;
        delete existing.foreignWithholdingTax;
      }
      if (exDate) {
        existing.exDate = asCivilDate(exDate);
      } else {
        delete existing.exDate;
      }
      if (note) {
        existing.note = note.slice(0, 500);
      } else {
        delete existing.note;
      }
    } else {
      draft.dividends.push({
        id: dividendId,
        assetId: dividendAssetId as PortfolioState['dividends'][number]['assetId'],
        type: dividendType,
        payDate: asCivilDate(payDate),
        grossAmount: asDecimalString(grossStr),
        withholdingTax: asDecimalString(withholdingStr),
        netAmount: asDecimalString(netStr),
        taxRate: taxRateStr,
        ...(isDividendUsdOrInternational
          ? {
              currency: dividendAssetCurrency as AssetCurrency,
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
      });
    }

    syncDividendCashEntry(draft, {
      dividendId,
      payDate,
      netAmount: net,
      ...(parsedDividendFxRate ? { fxRateToBrl: parsedDividendFxRate } : {}),
    });

    return draft;
  }

  function saveCash(current: PortfolioState): PortfolioState | null {
    if (!isValidCivilDate(cashDate)) {
      setError('Informe uma data civil válida (AAAA-MM-DD).');
      return null;
    }
    const amount = parseDecimalInput(cashAmount);
    if (!amount || !amount.gt(0)) {
      setError('Valor deve ser um número positivo.');
      return null;
    }
    if (cashNote.length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return null;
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
      setError(
        isZenMode
          ? 'Saldo insuficiente na Caixinha (valor oculto no Modo Zen).'
          : `Saldo insuficiente na Caixinha. Disponível: ${formatBrlAmountForDisplay(balanceWithoutCurrent)}.`,
      );
      return null;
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
    return draft;
  }

  async function handleSaveCustomCategory() {
    if (!state || isSavingCategory) return;
    const name = newCategoryName.trim().replace(/\s+/g, ' ');
    setCategoryError(null);
    if (name.length < 1 || name.length > 80) {
      setCategoryError('Use de 1 a 80 caracteres para a categoria.');
      return;
    }
    const reserved = new Set<string>([
      ...DEFAULT_FUNDING_CATEGORIES.map((item) => item.label.toUpperCase()),
      ...(['Dinheiro novo', 'Saldo da Caixinha', 'Misto (novo + Caixinha)'] as const).map(
        (label) => label.toUpperCase(),
      ),
      ...customFundingCategories.map((item) => item.toUpperCase()),
    ]);
    if (reserved.has(name.toUpperCase())) {
      setCategoryError('Essa categoria já existe.');
      return;
    }
    if (customFundingCategories.length >= 50) {
      setCategoryError('Limite de 50 categorias personalizadas atingido.');
      return;
    }

    setIsSavingCategory(true);
    try {
      const draft = cloneState(state);
      draft.portfolio.customFundingCategories = [
        ...(draft.portfolio.customFundingCategories ?? []),
        name,
      ];
      const saved = await portfolio.saveState(draft);
      if (!saved) {
        setCategoryError('Não foi possível salvar a categoria personalizada.');
        return;
      }
      setFundingCategory(`${FUNDING_CATEGORY_PREFIX}${name}`);
      setFundedBy('NEW_CASH');
      setNewCategoryName('');
      setShowNewCategory(false);
      showSavedToast('Categoria personalizada salva.');
    } catch {
      setCategoryError('Não foi possível salvar a categoria personalizada.');
    } finally {
      setIsSavingCategory(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!state || isSaving) return;

    const mutator =
      kind === 'order' ? saveOrder : kind === 'dividend' ? saveDividend : saveCash;

    // Compute on a clone first to surface validation errors before awaiting.
    const probe = mutator(state);
    if (!probe) return;

    setIsSaving(true);
    try {
      const saved = await portfolio.saveState(probe);
      if (!saved) {
        setError('Não foi possível salvar o lançamento no armazenamento local.');
        return;
      }
      const message =
        kind === 'order'
          ? editingId
            ? 'Ordem atualizada.'
            : 'Ordem registrada.'
          : kind === 'dividend'
            ? editingId
              ? 'Provento atualizado.'
              : 'Provento registrado.'
            : editingId
              ? 'Movimento da Caixinha atualizado.'
              : 'Movimento da Caixinha registrado.';
      showSavedToast(message);
      onSaved?.();
      onClose();
    } catch {
      setError('Não foi possível salvar o lançamento. Verifique os dados e tente novamente.');
    } finally {
      setIsSaving(false);
    }
  }

  const heading = editingId
    ? kind === 'order'
      ? 'Editar ordem'
      : kind === 'dividend'
        ? 'Editar provento'
        : 'Editar movimento da Caixinha'
    : 'Novo lançamento';

  const tickerForLookup = newTicker.trim()
    ? normalizeTickerInput(newTicker)
    : selectedOrderAsset?.ticker ?? '';

  return (
    <section
      data-testid="transaction-form"
      aria-labelledby="transaction-form-title"
      className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="transaction-form-title" className="text-base font-semibold tracking-tight sm:text-lg">
            {heading}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Os lançamentos atualizam a Caixinha automaticamente e podem ser
            desfeitos após salvar.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Fechar formulário"
          onClick={onClose}
          disabled={isSaving}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>

      {!editingId ? (
        <div
          role="tablist"
          aria-label="Tipo de lançamento"
          className="mt-4 flex flex-wrap gap-2"
        >
          {(
            [
              ['order', 'Ordem (Compra/Venda)'],
              ['dividend', 'Provento (Dividendos/JCP)'],
              ['cash', 'Caixinha'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              role="tab"
              aria-selected={kind === value}
              variant={kind === value ? 'default' : 'outline'}
              size="sm"
              data-testid={`transaction-kind-${value}`}
              onClick={() => {
                setKind(value);
                setError(null);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      ) : null}

      <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
        {kind === 'order' ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="order-asset-select">Ativo</Label>
                <select
                  id="order-asset-select"
                  data-testid="order-asset-select"
                  value={orderAssetId}
                  onChange={(event) => setOrderAssetId(event.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {assets.length === 0 ? (
                    <option value="__new__">Nenhum ativo cadastrado — informe o ticker</option>
                  ) : null}
                  {assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.ticker} — {ASSET_CLASS_LABELS[asset.assetClass]}
                    </option>
                  ))}
                  {assets.length > 0 ? (
                    <option value="__new__">Cadastrar novo ticker…</option>
                  ) : null}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-new-ticker">
                  Novo ativo — ticker (opcional)
                </Label>
                <AssetAutocomplete
                  id="order-new-ticker"
                  data-testid="order-new-ticker-input"
                  isDemo={isDemoMode}
                  value={newTicker}
                  onChange={setNewTicker}
                  onSelect={(entry: B3CatalogEntry) => {
                    setNewTicker(entry.ticker);
                    setNewAssetClass(entry.assetClass as AssetClass);
                    const existing = assets.find(
                      (asset) => asset.ticker.toUpperCase() === entry.ticker,
                    );
                    if (existing) {
                      setOrderAssetId(existing.id);
                      setNewTicker('');
                    }
                  }}
                  placeholder="Ex.: ITSA4"
                />
                <p className="text-[11px] text-muted-foreground">
                  Selecione um ativo já cadastrado acima ou digite um ticker
                  para cadastrar um novo.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="order-side">Tipo de ordem</Label>
                  <GlossaryHelp termKey="subscricao" />
                </div>
                <select
                  id="order-side"
                  data-testid="order-side-select"
                  value={orderSide}
                  onChange={(event) => setOrderSide(event.target.value as OrderSide)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {(['BUY', 'SELL', 'SUBSCRIPTION'] as const).map((side) => (
                    <option key={side} value={side}>
                      {ORDER_SIDE_LABELS[side]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-date">Data civil</Label>
                <Input
                  id="order-date"
                  data-testid="order-date-input"
                  type="date"
                  value={orderDate}
                  onChange={(event) => setOrderDate(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-qty">Quantidade</Label>
                <Input
                  id="order-qty"
                  data-testid="order-qty-input"
                  value={qty}
                  onChange={(event) => setQty(event.target.value)}
                  inputMode="decimal"
                  step="any"
                  placeholder={
                    isOrderCrypto ? 'Ex.: 0,00251234' : 'Ex.: 10'
                  }
                  required
                />
                {isOrderCrypto ? (
                  <p className="text-[11px] text-muted-foreground">
                    Criptoativos permitem quantidade fracionária com até 8 casas
                    decimais.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-unit-price">
                  {isOrderUsdOrInternational
                    ? 'Preço unitário (US$)'
                    : 'Preço unitário (R$)'}
                </Label>
                <Input
                  id="order-unit-price"
                  data-testid="order-unit-price-input"
                  value={unitPrice}
                  onChange={(event) => setUnitPrice(event.target.value)}
                  inputMode="decimal"
                  placeholder="Ex.: 12,50"
                  required
                />
              </div>
              {isOrderUsdOrInternational ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="order-fx-rate">Câmbio USD/BRL na data</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      id="order-use-current-fx"
                      data-testid="order-use-current-fx"
                      onClick={() => {
                        const usdBrl = market.macro?.usdBrl?.value;
                        if (usdBrl) {
                          setFxRateToBrl(usdBrl);
                        }
                      }}
                      disabled={!market.macro?.usdBrl?.value}
                    >
                      Usar câmbio atual
                    </Button>
                  </div>
                  <Input
                    id="order-fx-rate"
                    data-testid="order-fx-rate-input"
                    value={fxRateToBrl}
                    onChange={(event) => setFxRateToBrl(event.target.value)}
                    inputMode="decimal"
                    placeholder="Ex.: 5,8760"
                    disabled={!market.macro?.usdBrl?.value && fxRateToBrl.length === 0 ? false : false}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Câmbio usado para converter o preço em dólar para reais no
                    lançamento. Fonte dos dados de mercado: {' '}
                    {market.macro?.freshness?.label ?? '—'}.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-border-subtle bg-background p-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1 space-y-1.5">
                  <Label htmlFor="order-close-price">
                    Fechamento do dia (close, editável)
                  </Label>
                  <Input
                    id="order-close-price"
                    data-testid="order-close-input"
                    value={closePrice}
                    onChange={(event) => {
                      const next = event.target.value;
                      setClosePrice(next);
                      setUnitPrice(next);
                    }}
                    inputMode="decimal"
                    placeholder="Use a busca histórica ou digite"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="order-history-lookup-btn"
                  disabled={isDemoMode || lookup.loading}
                  onClick={() => void handleLookupClose()}
                  title={
                    isDemoMode
                      ? 'Busca histórica desabilitada no Modo Demo'
                      : 'Busca fechamento diário em /api/market/history'
                  }
                >
                  {lookup.loading ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <CalendarSearch aria-hidden="true" className="size-4" />
                  )}
                  {lookup.loading ? 'Buscando…' : 'Buscar fechamento nesta data'}
                </Button>
              </div>
              {isDemoMode ? (
                <p
                  data-testid="order-history-demo-note"
                  className="mt-2 text-xs text-muted-foreground"
                >
                  Busca de fechamento indisponível no Modo Demo: nenhuma chamada
                  externa é feita.
                </p>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  Consulta a série diária de 1 ano e usa o campo{' '}
                  <code className="rounded bg-muted px-1">close</code>, nunca{' '}
                  <code className="rounded bg-muted px-1">adjClose</code>. Ticker
                  consultado: {tickerForLookup || '—'}.
                </p>
              )}
              {lookup.error ? (
                <p
                  role="alert"
                  data-testid="order-history-error"
                  className="mt-2 rounded-md border border-negative/30 bg-negative-bg px-2.5 py-2 text-xs text-negative"
                >
                  {lookup.error}
                </p>
              ) : null}
              {lookup.message ? (
                <p
                  role="status"
                  data-testid="order-history-message"
                  className="mt-2 rounded-md border border-positive/30 bg-positive-bg px-2.5 py-2 text-xs text-positive"
                >
                  {lookup.message}
                </p>
              ) : null}
              {lookup.hasSplitAfterStart ? (
                <div
                  role="alert"
                  data-testid="order-split-warning"
                  className="mt-2 flex items-start gap-2 rounded-md border border-warning/30 bg-warning-bg px-2.5 py-2 text-xs text-warning"
                >
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Atenção: há desdobramento ou grupamento após o início da
                    série histórica. O close diário pode refletir ajustes de
                    splits; confira o preço antes de salvar.
                  </span>
                </div>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="order-fees">
                    {isOrderUsdOrInternational
                      ? 'Custos e emolumentos (US$)'
                      : 'Custos e emolumentos (R$)'}
                  </Label>
                  <GlossaryHelp termKey="emolumentos" />
                </div>
                <Input
                  id="order-fees"
                  data-testid="order-fees-input"
                  value={fees}
                  onChange={(event) => setFees(event.target.value)}
                  inputMode="decimal"
                  placeholder="0,00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-funded-by">Fonte do recurso</Label>
                <select
                  id="order-funded-by"
                  data-testid="order-funded-by-select"
                  value={fundingCategory}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === NEW_CUSTOM_CATEGORY_VALUE) {
                      setCategoryError(null);
                      setShowNewCategory(true);
                      return;
                    }
                    setFundingCategory(value);
                    if (!value.startsWith(FUNDING_CATEGORY_PREFIX)) {
                      setFundedBy(value as OrderFundingSource);
                    }
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <optgroup label="Entrada de dinheiro novo">
                    {DEFAULT_FUNDING_CATEGORIES.filter(
                      (item) => item.source === 'NEW_CASH',
                    ).map((item) => (
                      <option
                        key={item.label}
                        value={`${FUNDING_CATEGORY_PREFIX}${item.label}`}
                      >
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Usando o saldo da Caixinha">
                    {DEFAULT_FUNDING_CATEGORIES.filter(
                      (item) => item.source === 'CASH_BALANCE',
                    ).map((item) => (
                      <option
                        key={item.label}
                        value={`${FUNDING_CATEGORY_PREFIX}${item.label}`}
                      >
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Geral">
                    {(['NEW_CASH', 'CASH_BALANCE', 'MIXED'] as const).map(
                      (source) => (
                        <option key={source} value={source}>
                          {FUNDING_LABELS[source]}
                        </option>
                      ),
                    )}
                  </optgroup>
                  {customFundingCategories.length > 0 ? (
                    <optgroup label="Personalizado">
                      {customFundingCategories.map((label) => (
                        <option
                          key={label}
                          value={`${FUNDING_CATEGORY_PREFIX}${label}`}
                        >
                          {label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  <option value={NEW_CUSTOM_CATEGORY_VALUE}>
                    + Nova categoria personalizada…
                  </option>
                </select>

                {showNewCategory ? (
                  <div
                    data-testid="new-funding-category-row"
                    className="mt-2 space-y-1.5 rounded-md border border-border-subtle bg-background p-2"
                  >
                    <Label htmlFor="new-funding-category-name">
                      Nova categoria personalizada
                    </Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="new-funding-category-name"
                        data-testid="new-funding-category-input"
                        value={newCategoryName}
                        onChange={(event) => setNewCategoryName(event.target.value)}
                        placeholder="Ex.: Aporte familiar"
                        maxLength={80}
                        autoComplete="off"
                      />
                      <Button
                        type="button"
                        size="sm"
                        data-testid="new-funding-category-save"
                        disabled={isSavingCategory || portfolio.isLoading}
                        onClick={() => void handleSaveCustomCategory()}
                      >
                        {isSavingCategory ? 'Salvando…' : 'Salvar'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-testid="new-funding-category-cancel"
                        disabled={isSavingCategory}
                        onClick={() => {
                          setShowNewCategory(false);
                          setNewCategoryName('');
                          setCategoryError(null);
                        }}
                      >
                        <X aria-hidden="true" className="size-4" />
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      A categoria fica salva no seu perfil (backup v2) e passa a
                      aparecer nesta lista imediatamente.
                    </p>
                    {categoryError ? (
                      <p
                        role="alert"
                        data-testid="new-funding-category-error"
                        className="text-xs text-negative"
                      >
                        {categoryError}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="flex items-end">
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    data-testid="order-estimated-checkbox"
                    checked={isEstimatedPrice}
                    onChange={(event) => setIsEstimatedPrice(event.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Preço estimado
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="order-note">Observação (opcional)</Label>
              <Textarea
                id="order-note"
                data-testid="order-note-input"
                value={orderNote}
                onChange={(event) => setOrderNote(event.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Notas pessoais sobre esta ordem"
              />
            </div>
          </div>
        ) : null}

        {kind === 'dividend' ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dividend-asset">Ativo</Label>
                <select
                  id="dividend-asset"
                  data-testid="dividend-asset-select"
                  value={dividendAssetId}
                  onChange={(event) => setDividendAssetId(event.target.value)}
                  disabled={assets.length === 0}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none disabled:cursor-not-allowed disabled:opacity-60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {assets.length === 0 ? (
                    <option value="">Cadastre um ativo primeiro</option>
                  ) : null}
                  {assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.ticker} — {ASSET_CLASS_LABELS[asset.assetClass]}
                    </option>
                  ))}
                </select>
                {assets.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Registre uma ordem com um ticker para cadastrar o primeiro ativo.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dividend-type">Tipo de provento</Label>
                <select
                  id="dividend-type"
                  data-testid="dividend-type-select"
                  value={dividendType}
                  onChange={(event) => {
                    const next = event.target.value as DividendType;
                    setDividendType(next);
                    if (next === 'JCP') return;
                    if (isDividendUsdOrInternational) {
                      const gross = parseDecimalInput(grossAmount);
                      setWithholdingTax(
                        gross ? gross.times(0.3).toFixed(2) : '0',
                      );
                    } else {
                      setWithholdingTax('0');
                    }
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {(['DIVIDEND', 'JCP', 'FII_YIELD'] as const).map((type) => (
                    <option key={type} value={type}>
                      {DIVIDEND_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dividend-pay-date">Data de pagamento</Label>
                <Input
                  id="dividend-pay-date"
                  data-testid="dividend-pay-date-input"
                  type="date"
                  value={payDate}
                  onChange={(event) => setPayDate(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dividend-ex-date">Data ex (opcional)</Label>
                <Input
                  id="dividend-ex-date"
                  data-testid="dividend-ex-date-input"
                  type="date"
                  value={exDate}
                  onChange={(event) => setExDate(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dividend-gross">
                  {isDividendUsdOrInternational ? 'Valor bruto (US$)' : 'Valor bruto (R$)'}
                </Label>
                <Input
                  id="dividend-gross"
                  data-testid="dividend-gross-input"
                  value={grossAmount}
                  onChange={(event) => {
                    setGrossAmount(event.target.value);
                    if (
                      isDividendUsdOrInternational &&
                      dividendType !== 'JCP'
                    ) {
                      const gross = parseDecimalInput(event.target.value);
                      setWithholdingTax(
                        gross ? gross.times(0.3).toFixed(2) : '0',
                      );
                    }
                  }}
                  inputMode="decimal"
                  placeholder="Ex.: 100,00"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="dividend-withholding">
                    {isDividendUsdOrInternational
                      ? 'Imposto retido na fonte EUA'
                      : 'IRRF retido (R$)'}
                  </Label>
                  {isDividendUsdOrInternational ? (
                    <GlossaryHelp termKey="lei_14754_offshore" />
                  ) : null}
                </div>
                <Input
                  id="dividend-withholding"
                  data-testid="dividend-withholding-input"
                  value={
                    dividendType === 'JCP'
                      ? moneyToInput(new Decimal(effectiveWithholding || 0))
                      : withholdingTax
                  }
                  onChange={(event) => setWithholdingTax(event.target.value)}
                  readOnly={dividendType === 'JCP'}
                  inputMode="decimal"
                  placeholder="0,00"
                />
                {isDividendUsdOrInternational ? (
                  <p className="text-[11px] text-muted-foreground">
                    Retenção na fonte de 30% sobre dividendos pagos por
                    empresas dos EUA (retenção padrão na fonte nos EUA), aplicada
                    antes do valor líquido ser creditado. Valor editável.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dividend-net">
                  {isDividendUsdOrInternational
                    ? 'Valor líquido (US$)'
                    : 'Valor líquido (R$)'}
                </Label>
                <Input
                  id="dividend-net"
                  data-testid="dividend-net-input"
                  value={moneyToInput(new Decimal(effectiveNet || 0))}
                  readOnly
                  inputMode="decimal"
                />
              </div>
              {isDividendUsdOrInternational ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="dividend-fx-rate">
                      Câmbio USD/BRL na data
                    </Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      id="dividend-use-current-fx"
                      data-testid="dividend-use-current-fx"
                      onClick={() => {
                        const usdBrl = market.macro?.usdBrl?.value;
                        if (usdBrl) {
                          setDividendFxRateToBrl(usdBrl);
                        }
                      }}
                      disabled={!market.macro?.usdBrl?.value}
                    >
                      Usar câmbio atual
                    </Button>
                  </div>
                  <Input
                    id="dividend-fx-rate"
                    data-testid="dividend-fx-rate-input"
                    value={dividendFxRateToBrl}
                    onChange={(event) =>
                      setDividendFxRateToBrl(event.target.value)
                    }
                    inputMode="decimal"
                    placeholder="Ex.: 5,4200"
                  />
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="dividend-tax-rate">Alíquota do IRRF</Label>
                <Input
                  id="dividend-tax-rate"
                  data-testid="dividend-tax-rate-input"
                  value={`${taxRatePercent.toLocaleString('pt-BR', {
                    maximumFractionDigits: 2,
                  })}%`}
                  readOnly
                />
              </div>
            </div>

            {dividendType === 'JCP' ? (
              <div
                data-testid="dividend-jcp-note"
                className="flex items-start gap-2 rounded-md border border-border-subtle bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
              >
                <Calculator aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  {jcpRateLabel(payDate)} O IRRF e o valor líquido são calculados
                  automaticamente conforme a data de pagamento.
                </span>
              </div>
            ) : null}

            <div className="rounded-lg border border-border-subtle bg-background p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Resumo do provento
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-muted-foreground">Bruto</dt>
                  <dd>
                    <MoneyValue
                      value={normalizedGrossForSummary}
                      currency={isDividendUsdOrInternational ? 'USD' : 'BRL'}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">IRRF</dt>
                  <dd>
                    <MoneyValue
                      value={normalizedWithholdingForSummary}
                      currency={isDividendUsdOrInternational ? 'USD' : 'BRL'}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Líquido</dt>
                  <dd>
                    <MoneyValue
                      value={effectiveNet || '0'}
                      currency={isDividendUsdOrInternational ? 'USD' : 'BRL'}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Alíquota</dt>
                  <dd>
                    <MoneyValue value={taxRatePercent} kind="percent" />
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dividend-note">Observação (opcional)</Label>
              <Textarea
                id="dividend-note"
                data-testid="dividend-note-input"
                value={dividendNote}
                onChange={(event) => setDividendNote(event.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Notas pessoais sobre este provento"
              />
            </div>
          </div>
        ) : null}

        {kind === 'cash' ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="cash-type">Tipo de movimento</Label>
                  {cashType === 'DEPOSIT' ? (
                    <GlossaryHelp termKey="caixinha_deposito" />
                  ) : cashType === 'WITHDRAWAL' ? (
                    <GlossaryHelp termKey="caixinha_saque" />
                  ) : null}
                </div>
                <select
                  id="cash-type"
                  data-testid="cash-type-select"
                  value={cashType}
                  onChange={(event) => setCashType(event.target.value as ManualCashType)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {MANUAL_CASH_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {CASH_TYPE_LABELS[type] ?? type}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cash-date">Data civil</Label>
                <Input
                  id="cash-date"
                  data-testid="cash-date-input"
                  type="date"
                  value={cashDate}
                  onChange={(event) => setCashDate(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cash-amount">Valor (R$)</Label>
                <Input
                  id="cash-amount"
                  data-testid="cash-amount-input"
                  value={cashAmount}
                  onChange={(event) => setCashAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="Ex.: 100,00"
                  required
                />
              </div>
            </div>

            {state ? (
              <p className="text-xs text-muted-foreground">
                Saldo atual da Caixinha:{' '}
                <MoneyValue value={cashBalanceOfLedger(state.cashLedger).toFixed(2)} />
              </p>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="cash-note">Observação (opcional)</Label>
              <Textarea
                id="cash-note"
                data-testid="cash-note-input"
                value={cashNote}
                onChange={(event) => setCashNote(event.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Notas pessoais sobre este movimento"
              />
            </div>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            data-testid="transaction-form-error"
            className="rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSaving}
            data-testid="transaction-form-cancel"
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={isSaving || portfolio.isLoading || !state}
            data-testid="transaction-form-submit"
          >
            {isSaving ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Save aria-hidden="true" className="size-4" />
            )}
            {isSaving
              ? 'Salvando…'
              : editingId
                ? 'Salvar alterações'
                : 'Salvar lançamento'}
          </Button>
        </div>
      </form>
    </section>
  );
}

export default TransactionForm;
