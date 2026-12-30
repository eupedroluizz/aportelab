import type { Dispatch, SetStateAction } from 'react';
import { AlertTriangle, CalendarSearch, Loader2 } from 'lucide-react';

import { AssetAutocomplete } from '@/components/shared/AssetAutocomplete';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { ZenInput } from '@/components/shared/ZenInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { UseMarketDataResult } from '@/hooks/useMarketData';
import type { AssetHistorySeries, HistoryBar } from '@/lib/market/contracts';
import type { B3CatalogEntry } from '@/lib/market/b3-catalog-seed';
import type {
  AssetClass,
  OrderFundingSource,
  OrderSide,
  PortfolioState,
} from '@/lib/domain/types';
import {
  ASSET_CLASS_LABELS,
  ORDER_SIDE_LABELS,
  isValidCivilDate,
  normalizeTickerInput,
} from './utils';
import {
  EMPTY_LOOKUP,
  type LookupFeedback,
} from './transaction-form-helpers';
import { OrderFundingFields } from './OrderFundingFields';

interface OrderTransactionFieldsProps {
  assets: PortfolioState['assets'];
  orderAssetId: string;
  setOrderAssetId: Dispatch<SetStateAction<string>>;
  newTicker: string;
  setNewTicker: Dispatch<SetStateAction<string>>;
  setNewAssetClass: Dispatch<SetStateAction<AssetClass>>;
  orderSide: OrderSide;
  setOrderSide: Dispatch<SetStateAction<OrderSide>>;
  orderDate: string;
  setOrderDate: Dispatch<SetStateAction<string>>;
  qty: string;
  setQty: Dispatch<SetStateAction<string>>;
  unitPrice: string;
  setUnitPrice: Dispatch<SetStateAction<string>>;
  closePrice: string;
  setClosePrice: Dispatch<SetStateAction<string>>;
  fees: string;
  setFees: Dispatch<SetStateAction<string>>;
  fxRateToBrl: string;
  setFxRateToBrl: Dispatch<SetStateAction<string>>;
  fundingCategory: string;
  setFundingCategory: Dispatch<SetStateAction<string>>;
  setFundedBy: Dispatch<SetStateAction<OrderFundingSource>>;
  showNewCategory: boolean;
  setShowNewCategory: Dispatch<SetStateAction<boolean>>;
  newCategoryName: string;
  setNewCategoryName: Dispatch<SetStateAction<string>>;
  categoryError: string | null;
  setCategoryError: Dispatch<SetStateAction<string | null>>;
  isSavingCategory: boolean;
  isEstimatedPrice: boolean;
  setIsEstimatedPrice: Dispatch<SetStateAction<boolean>>;
  orderNote: string;
  setOrderNote: Dispatch<SetStateAction<string>>;
  lookup: LookupFeedback;
  setLookup: Dispatch<SetStateAction<LookupFeedback>>;
  selectedOrderTicker: string;
  isDemoMode: boolean;
  market: UseMarketDataResult;
  isOrderUsdOrInternational: boolean;
  isOrderCrypto: boolean;
  customFundingCategories: string[];
  handleSaveCustomCategory: () => Promise<void>;
  portfolioIsLoading: boolean;
}

export function OrderTransactionFields({
  assets,
  orderAssetId,
  setOrderAssetId,
  newTicker,
  setNewTicker,
  setNewAssetClass,
  orderSide,
  setOrderSide,
  orderDate,
  setOrderDate,
  qty,
  setQty,
  unitPrice,
  setUnitPrice,
  closePrice,
  setClosePrice,
  fees,
  setFees,
  fxRateToBrl,
  setFxRateToBrl,
  fundingCategory,
  setFundingCategory,
  setFundedBy,
  showNewCategory,
  setShowNewCategory,
  newCategoryName,
  setNewCategoryName,
  categoryError,
  setCategoryError,
  isSavingCategory,
  isEstimatedPrice,
  setIsEstimatedPrice,
  orderNote,
  setOrderNote,
  lookup,
  setLookup,
  selectedOrderTicker,
  isDemoMode,
  market,
  isOrderUsdOrInternational,
  isOrderCrypto,
  customFundingCategories,
  handleSaveCustomCategory,
  portfolioIsLoading,
}: OrderTransactionFieldsProps) {
  const tickerForLookup = newTicker.trim()
    ? normalizeTickerInput(newTicker)
    : selectedOrderTicker;

  async function handleLookupClose() {
    if (isDemoMode || lookup.loading) return;

    const ticker = newTicker.trim()
      ? normalizeTickerInput(newTicker)
      : selectedOrderTicker;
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

  return (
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
          <Label htmlFor="order-date">Data</Label>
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
          <ZenInput
            sensitive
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
          <ZenInput
            sensitive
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
            <ZenInput
              sensitive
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
            <ZenInput
              sensitive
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

      <OrderFundingFields
        fees={fees}
        setFees={setFees}
        isOrderUsdOrInternational={isOrderUsdOrInternational}
        fundingCategory={fundingCategory}
        setFundingCategory={setFundingCategory}
        setFundedBy={setFundedBy}
        showNewCategory={showNewCategory}
        setShowNewCategory={setShowNewCategory}
        newCategoryName={newCategoryName}
        setNewCategoryName={setNewCategoryName}
        categoryError={categoryError}
        setCategoryError={setCategoryError}
        isSavingCategory={isSavingCategory}
        isEstimatedPrice={isEstimatedPrice}
        setIsEstimatedPrice={setIsEstimatedPrice}
        orderNote={orderNote}
        setOrderNote={setOrderNote}
        customFundingCategories={customFundingCategories}
        handleSaveCustomCategory={handleSaveCustomCategory}
        portfolioIsLoading={portfolioIsLoading}
      />
    </div>
  );
}
