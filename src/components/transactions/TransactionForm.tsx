'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { Loader2, Save, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Button } from '@/components/ui/button';
import { useZenMode } from '@/hooks/useZenMode';
import { computeJcpWithholding } from '@/lib/finance/tax';
import { getJcpTaxRate } from '@/lib/domain/constants';
import {
  asCivilDate,
  type AssetClass,
  type AssetCurrency,
  type DividendType,
  type OrderFundingSource,
  type OrderSide,
  type PortfolioState,
} from '@/lib/domain/types';
import {
  cloneState,
  isValidCivilDate,
  moneyToInput,
  parseDecimalInput,
} from './utils';
import {
  DEFAULT_FUNDING_CATEGORIES,
  EMPTY_LOOKUP,
  FUNDING_CATEGORY_PREFIX,
  buildCashDraft,
  buildDividendDraft,
  buildInitialFormValues,
  buildOrderDraft,
  type LookupFeedback,
  type ManualCashType,
  type TransactionEditTarget,
  type TransactionKind,
} from './transaction-form-helpers';
import { OrderTransactionFields } from './OrderTransactionFields';
import { DividendTransactionFields } from './DividendTransactionFields';
import { CashTransactionFields } from './CashTransactionFields';

export type { TransactionKind, TransactionEditTarget } from './transaction-form-helpers';

export interface TransactionFormProps {
  open: boolean;
  initialTarget?: TransactionEditTarget | null;
  initialKind?: TransactionKind;
  onClose: () => void;
  onSaved?: () => void;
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

  function saveOrder(current: PortfolioState): PortfolioState | null {
    const result = buildOrderDraft(current, {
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
    });
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    return result.draft;
  }

  function saveDividend(current: PortfolioState): PortfolioState | null {
    const result = buildDividendDraft(current, {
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
    });
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    return result.draft;
  }

  function saveCash(current: PortfolioState): PortfolioState | null {
    const result = buildCashDraft(current, {
      cashType,
      cashDate,
      cashAmount,
      cashNote,
      editingId,
      isZenMode,
    });
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    return result.draft;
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
          <OrderTransactionFields
            assets={assets} orderAssetId={orderAssetId} setOrderAssetId={setOrderAssetId}
            newTicker={newTicker} setNewTicker={setNewTicker}
            setNewAssetClass={setNewAssetClass}
            orderSide={orderSide} setOrderSide={setOrderSide}
            orderDate={orderDate} setOrderDate={setOrderDate}
            qty={qty} setQty={setQty} unitPrice={unitPrice} setUnitPrice={setUnitPrice}
            closePrice={closePrice} setClosePrice={setClosePrice}
            fees={fees} setFees={setFees}
            fxRateToBrl={fxRateToBrl} setFxRateToBrl={setFxRateToBrl}
            fundingCategory={fundingCategory} setFundingCategory={setFundingCategory}
            setFundedBy={setFundedBy}
            showNewCategory={showNewCategory} setShowNewCategory={setShowNewCategory}
            newCategoryName={newCategoryName} setNewCategoryName={setNewCategoryName}
            categoryError={categoryError} setCategoryError={setCategoryError}
            isSavingCategory={isSavingCategory}
            isEstimatedPrice={isEstimatedPrice} setIsEstimatedPrice={setIsEstimatedPrice}
            orderNote={orderNote} setOrderNote={setOrderNote}
            lookup={lookup} setLookup={setLookup}
            selectedOrderTicker={selectedOrderAsset?.ticker ?? ''}
            isDemoMode={isDemoMode} market={market}
            isOrderUsdOrInternational={isOrderUsdOrInternational}
            isOrderCrypto={isOrderCrypto}
            customFundingCategories={customFundingCategories}
            handleSaveCustomCategory={handleSaveCustomCategory}
            portfolioIsLoading={portfolio.isLoading}
          />
        ) : null}

        {kind === 'dividend' ? (
          <DividendTransactionFields
            assets={assets}
            dividendAssetId={dividendAssetId} setDividendAssetId={setDividendAssetId}
            dividendType={dividendType} setDividendType={setDividendType}
            payDate={payDate} setPayDate={setPayDate}
            exDate={exDate} setExDate={setExDate}
            grossAmount={grossAmount} setGrossAmount={setGrossAmount}
            withholdingTax={withholdingTax} setWithholdingTax={setWithholdingTax}
            dividendFxRateToBrl={dividendFxRateToBrl}
            setDividendFxRateToBrl={setDividendFxRateToBrl}
            dividendNote={dividendNote} setDividendNote={setDividendNote}
            effectiveWithholding={effectiveWithholding}
            effectiveNet={effectiveNet}
            taxRatePercent={taxRatePercent}
            normalizedGrossForSummary={normalizedGrossForSummary}
            normalizedWithholdingForSummary={normalizedWithholdingForSummary}
            isDividendUsdOrInternational={isDividendUsdOrInternational}
            market={market}
          />
        ) : null}

        {kind === 'cash' ? (
          <CashTransactionFields
            cashType={cashType} setCashType={setCashType}
            cashDate={cashDate} setCashDate={setCashDate}
            cashAmount={cashAmount} setCashAmount={setCashAmount}
            cashNote={cashNote} setCashNote={setCashNote}
            state={state}
          />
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
