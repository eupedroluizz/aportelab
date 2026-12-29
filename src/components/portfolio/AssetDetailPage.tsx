'use client';

import * as React from 'react';
import Link from 'next/link';
import Decimal from 'decimal.js';
import { AlertTriangle, ArrowLeft, Pencil, RefreshCw, Save, X } from 'lucide-react';
import { toast } from 'sonner';

import { AssetHistoryChart } from '@/components/charts/AssetHistoryChart';
import { LightweightAssetChart } from '@/components/charts/LightweightAssetChart';
import { DividendCalendar } from '@/components/calendar/DividendCalendar';
import {
  buildConfirmedEntries,
  buildProjectedEntries,
  dividendPerUnit,
  estimateMonthlyIncome,
  medianPerUnitLast12m,
  monthlyPerUnitFromPublicDpa,
  nextProbablePayDate,
} from '@/components/calendar/dividend-estimates';
import {
  clampPct,
  formatCivilDateShort,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { useZenMode } from '@/hooks/useZenMode';
import {
  ASSET_CLASS_LABELS,
  FIXED_INCOME_INDEXER_LABELS,
  FIXED_INCOME_LIQUIDITY_LABELS,
  FIXED_INCOME_SUBTYPE_LABELS,
  FUND_TAX_REGIME_LABELS,
  isValidPositiveDecimal,
} from '@/components/market/market-utils';
import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import {
  ChartSkeleton,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/shared/Skeletons';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  daysBetweenCivilDates,
  getTodayCivilDateSaoPaulo,
} from '@/lib/finance/decimal';
import {
  evaluateFixedIncomeFromState,
  type FixedIncomeValuationResult,
} from '@/lib/finance/fixed-income';
import {
  asDecimalString,
  type AssetId,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import type { AssetHistorySeries } from '@/lib/market/contracts';

import { AssetEditPanel } from './AssetEditPanel';
import {
  createDemoHistorySeries,
  type AssetHistoryRange,
} from './demo-history';

export interface AssetDetailPageProps {
  /** Uppercased ticker resolved from the route segment. */
  ticker: string;
}

const HISTORY_RANGE_OPTIONS: ReadonlyArray<{
  id: AssetHistoryRange;
  label: string;
}> = [
  { id: '1mo', label: '1M' },
  { id: '3mo', label: '3M' },
  { id: '6mo', label: '6M' },
  { id: '1y', label: '1A' },
  { id: '2y', label: '2A' },
  { id: '5y', label: '5A' },
];

const RULE_LABELS: Record<string, string> = {
  MANUAL_CEILING: 'Teto manual',
  BAZIN: 'Bazin',
  GRAHAM: 'Graham',
  PVP_CAP: 'Cap P/VP',
  PL_CAP: 'Cap P/L',
  DCA_ONLY: 'DCA / sem teto',
};

const FIXED_INCOME_PRICE_SOURCE_LABELS: Record<
  FixedIncomeValuationResult['priceSource'],
  string
> = {
  MANUAL_PU: 'PU manual',
  TESOURO_DIRETO: 'Tesouro Transparente',
  CURVE: 'Curva ANBIMA CDI',
  COST_BASIS: 'Custo',
};

const ORDER_SIDE_LABELS: Record<string, string> = {
  BUY: 'Compra',
  SELL: 'Venda',
  SUBSCRIPTION: 'Subscrição',
};

const DIVIDEND_TYPE_LABELS: Record<string, string> = {
  DIVIDEND: 'Dividendo',
  JCP: 'JCP',
  FII_YIELD: 'Rendimento FII',
};

function toneFromSigned(value: number | null): string {
  if (value === null || value === 0) return 'text-muted-foreground';
  return value > 0 ? 'text-positive' : 'text-negative';
}

interface AssetKpiCardProps {
  testId: string;
  title: string;
  children: React.ReactNode;
}

function AssetKpiCard({ testId, title, children }: AssetKpiCardProps) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-32 flex-col gap-2 rounded-xl border border-border bg-surface p-4"
    >
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <div className="flex flex-1 flex-col justify-between gap-2">{children}</div>
    </div>
  );
}


interface ManualUnitPriceEditorProps {
  assetId: AssetId;
  currentValue: string | null;
}

function ManualUnitPriceEditor({
  assetId,
  currentValue,
}: ManualUnitPriceEditorProps) {
  const { portfolio } = useAppWorkspace();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(currentValue ?? '');
  const [saving, setSaving] = React.useState(false);

  const startEdit = () => {
    setDraft(currentValue ?? '');
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(currentValue ?? '');
    setEditing(false);
  };

  const clearManualPrice = async () => {
    setSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== assetId) return item;
          if (!item.fixedIncomeSpec) return item;
          const nextSpec = { ...item.fixedIncomeSpec };
          delete nextSpec.manualUnitPrice;
          return { ...item, fixedIncomeSpec: nextSpec };
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível limpar o PU manual.');
        return;
      }
      toast.success('PU manual removido.');
      setEditing(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível limpar o PU manual.',
      );
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    const trimmed = draft.trim().replace(',', '.');
    if (trimmed.length === 0) {
      await clearManualPrice();
      return;
    }
    if (!isValidPositiveDecimal(trimmed)) {
      toast.error('Informe um preço unitário válido (maior que zero).');
      return;
    }
    setSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== assetId) return item;
          if (!item.fixedIncomeSpec) return item;
          return {
            ...item,
            fixedIncomeSpec: {
              ...item.fixedIncomeSpec,
              manualUnitPrice: asDecimalString(trimmed),
            },
          };
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível salvar o PU manual.');
        return;
      }
      toast.success('PU manual atualizado.');
      setEditing(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível salvar o PU manual.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div className="flex items-center gap-2">
        <p className="font-medium">
          {currentValue ? (
            <MoneyValue value={currentValue} kind="currency" />
          ) : (
            <span className="text-xs text-muted-foreground">Não informado</span>
          )}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={startEdit}
          aria-label="Editar PU manual"
        >
          <Pencil className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="0,00"
          aria-label="PU manual"
          className="h-9 max-w-[140px]"
          disabled={saving}
        />
        <Button
          type="button"
          size="sm"
          onClick={saveEdit}
          disabled={saving}
          aria-label="Salvar PU manual"
        >
          <Save className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={cancelEdit}
          disabled={saving}
          aria-label="Cancelar edição de PU manual"
        >
          <X className="size-3.5" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Preço unitário manual de referência. Deixe vazio para remover.
      </p>
    </div>
  );
}

export function AssetDetailPage({ ticker }: AssetDetailPageProps) {
  const { portfolio, market, evaluation } = useAppWorkspace();
  const { isZenMode } = useZenMode();
  const state = portfolio.state;
  const normalizedTicker = ticker.trim().toUpperCase();

  const asset = React.useMemo(() => {
    if (!state) return null;
    return (
      state.assets.find(
        (item) => item.ticker.toUpperCase() === normalizedTicker,
      ) ?? null
    );
  }, [state, normalizedTicker]);

  const snapshot = React.useMemo(() => {
    if (!evaluation) return null;
    const all = [...evaluation.positions, ...evaluation.watchlist];
    return (
      all.find(
        (item) =>
          item.ticker.toUpperCase() === normalizedTicker ||
          (asset ? item.assetId === asset.id : false),
      ) ?? null
    );
  }, [evaluation, normalizedTicker, asset]);

  const quote =
    market.quotes[normalizedTicker] ??
    market.quotes[normalizedTicker.toUpperCase()] ??
    null;

  const hasAsset = Boolean(asset && snapshot);
  const basePrice = snapshot?.currentPrice ?? quote?.price ?? null;

  const [range, setRange] = React.useState<AssetHistoryRange>('1y');
  const [simQtyInput, setSimQtyInput] = React.useState('10');
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const requestKey = `${normalizedTicker}:${range}:${reloadNonce}`;
  const [historyState, setHistoryState] = React.useState<{
    key: string;
    series: AssetHistorySeries | null;
    error: string | null;
  }>({ key: '', series: null, error: null });

  const demoSeries = React.useMemo(() => {
    if (!portfolio.isDemoMode || !hasAsset) return null;
    return createDemoHistorySeries(normalizedTicker, basePrice, range);
  }, [portfolio.isDemoMode, hasAsset, normalizedTicker, basePrice, range]);

  const supportsMarketHistory =
    asset?.assetClass !== 'FIXED_INCOME' && asset?.assetClass !== 'FUND';

  const isCrypto = asset?.assetClass === 'CRYPTO';
  const isInternational = asset?.assetClass === 'INTERNATIONAL';
  const historyMarketParam = isInternational
    ? 'US'
    : isCrypto
      ? 'CRYPTO'
      : undefined;

  React.useEffect(() => {
    if (portfolio.isDemoMode || !hasAsset || !supportsMarketHistory) return;
    const controller = new AbortController();
    const key = requestKey;

    const load = async () => {
      try {
        const response = await fetch(
          `/api/market/history/${encodeURIComponent(normalizedTicker)}?range=${range}${historyMarketParam ? `&market=${historyMarketParam}` : ''}`,
          {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          },
        );
        if (!response.ok) {
          throw new Error(`Falha ao carregar histórico (${response.status}).`);
        }
        const payload = (await response.json()) as Partial<AssetHistorySeries>;
        if (!payload || !Array.isArray(payload.bars)) {
          throw new Error('Resposta de histórico inválida.');
        }
        if (!controller.signal.aborted) {
          setHistoryState({
            key,
            series: payload as AssetHistorySeries,
            error: null,
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setHistoryState({
          key,
          series: null,
          error:
            error instanceof Error
              ? error.message
              : 'Não foi possível carregar o histórico.',
        });
      }
    };

    void load();
    return () => controller.abort();
  }, [
    portfolio.isDemoMode,
    hasAsset,
    supportsMarketHistory,
    normalizedTicker,
    range,
    requestKey,
    historyMarketParam,
  ]);

  if (portfolio.isLoading) {
    return (
      <div data-testid="asset-detail-loading" className="space-y-4">
        <div className="h-4 w-32 animate-pulse rounded bg-muted" />
        <div className="space-y-1.5">
          <div className="h-8 w-44 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 animate-pulse rounded bg-muted" />
        </div>
        <KpiSkeleton count={5} className="lg:grid-cols-5" />
        <ChartSkeleton className="h-96" />
        <TableSkeleton rows={4} columns={5} />
      </div>
    );
  }

  if (!state || !evaluation) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-border bg-surface p-6 text-center">
        <p className="text-sm font-semibold text-foreground">
          Não foi possível carregar os dados deste ativo.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3">
          <Link href="/">Voltar para a visão geral</Link>
        </Button>
      </div>
    );
  }

  if (!asset || !snapshot) {
    return (
      <div
        data-testid="asset-not-found"
        className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl border border-border bg-surface p-8 text-center"
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-warning-bg text-warning">
          <AlertTriangle aria-hidden="true" className="size-5" />
        </span>
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          Ativo não encontrado
        </h1>
        <p className="text-sm text-muted-foreground">
          Não encontramos {normalizedTicker || 'este ticker'} na sua carteira ou
          watchlist.
        </p>
        <Button asChild size="sm">
          <Link href="/">Voltar para a visão geral</Link>
        </Button>
      </div>
    );
  }

  const valuation = snapshot.valuation;
  const changePct = toOptionalChartNumber(quote?.changePct);
  const changeAmount = toOptionalChartNumber(quote?.changeAmount);
  const goalProgress = clampPct(
    toOptionalChartNumber(snapshot.goalProgressPct) ?? 0,
  );
  const magicProgress = clampPct(
    toOptionalChartNumber(valuation.magicNumber.progressPct) ?? 0,
  );
  const currentPrice = snapshot.currentPrice ?? quote?.price ?? null;
  const realHistoryMatches = historyState.key === requestKey;
  const realSeries = realHistoryMatches ? historyState.series : null;
  const realError = realHistoryMatches ? historyState.error : null;
  const series = portfolio.isDemoMode ? demoSeries : realSeries;
  const historyLoading =
    !portfolio.isDemoMode && hasAsset && supportsMarketHistory && !realHistoryMatches;
  const historyError =
    !portfolio.isDemoMode && supportsMarketHistory ? realError : null;

  const assetOrders = state.orders
    .filter((order) => order.assetId === asset.id || order.assetId === snapshot.assetId)
    .slice()
    .sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      if (byDate !== 0) return byDate;
      return (b.sequence ?? 0) - (a.sequence ?? 0);
    });

  const assetDividends = state.dividends
    .filter(
      (dividend) =>
        dividend.assetId === asset.id || dividend.assetId === snapshot.assetId,
    )
    .slice()
    .sort((a, b) => b.payDate.localeCompare(a.payDate));

  // Renda Clara: "Quanto recebo e quando?" — neutral mathematical estimates.
  const incomeToday = getTodayCivilDateSaoPaulo();
  const isFii = asset.assetClass === 'FII';
  const lastDividend = assetDividends[0] ?? null;
  const lastPerUnit = lastDividend ? dividendPerUnit(lastDividend) : null;
  const manualPerUnit12m = medianPerUnitLast12m(assetDividends, incomeToday);
  const marketPerUnitMonthly = isFii
    ? monthlyPerUnitFromPublicDpa(quote?.fundamentals?.dpa12m)
    : null;
  const usedMarketFallback =
    manualPerUnit12m === null && marketPerUnitMonthly !== null;
  const effectivePerUnit =
    manualPerUnit12m ?? (usedMarketFallback ? marketPerUnitMonthly : null);
  const estimatedMonthlyIncome = estimateMonthlyIncome(
    effectivePerUnit,
    snapshot.qty,
  );
  const hasIncomeData = assetDividends.length > 0 || usedMarketFallback;
  const nextProbablePay = nextProbablePayDate(assetDividends, incomeToday);
  const classOf = (assetId: string) =>
    state.assets.find((item) => item.id === assetId)?.assetClass;
  const confirmedCalendarEntries = buildConfirmedEntries(
    assetDividends,
    (assetId) =>
      state.assets.find((item) => item.id === assetId)?.ticker ?? '—',
    classOf,
  );
  const calendarEntries = [
    ...confirmedCalendarEntries,
    ...buildProjectedEntries(
      [
        {
          assetId: asset.id,
          ticker: asset.ticker,
          qty: snapshot.qty,
          dividends: assetDividends,
          assetClass: asset.assetClass,
        },
      ],
      confirmedCalendarEntries,
      incomeToday,
    ),
  ];
  const simQtyDecimal = (() => {
    if (!/^\d+$/.test(simQtyInput)) return null;
    try {
      const parsed = new Decimal(simQtyInput);
      return parsed.isFinite() && parsed.gt(0) ? parsed : null;
    } catch {
      return null;
    }
  })();
  const simulatedMonthlyIncome = estimateMonthlyIncome(
    effectivePerUnit,
    simQtyInput || null,
  );

  // Raio-X por classe: Renda Fixa e Fundos não usam os critérios de Renda
  // Variável (Bazin/Graham/P/VP/Magic Number, proventos e histórico de preços).
  const isFixedIncomeOrFund =
    asset.assetClass === 'FIXED_INCOME' || asset.assetClass === 'FUND';
  const assetIsUsd = snapshot.currency === 'USD' || isInternational;

  const fixedIncomeValuation: FixedIncomeValuationResult | null =
    asset.assetClass === 'FIXED_INCOME' && asset.fixedIncomeSpec
      ? (() => {
          try {
            return evaluateFixedIncomeFromState({
              spec: asset.fixedIncomeSpec,
              averagePrice: snapshot.averagePrice,
              quantity: snapshot.qty,
              asOfDate: incomeToday,
              orders: state.orders.filter(
                (order) => order.assetId === asset.id,
              ),
              market: market.context,
            });
          } catch {
            return null;
          }
        })()
      : null;
  const fixedIncomeDaysToMaturity = asset.fixedIncomeSpec?.maturityDate
    ? daysBetweenCivilDates(
        incomeToday,
        asset.fixedIncomeSpec.maturityDate,
      )
    : null;

  function addSimQty(delta: number) {
    setSimQtyInput((current) => {
      try {
        const base = current ? new Decimal(current) : new Decimal(0);
        return base.plus(delta).toFixed(0);
      } catch {
        return String(delta);
      }
    });
  }

  return (
    <div
      data-testid="asset-detail-page"
      data-ticker={normalizedTicker}
      className="space-y-5"
    >
      <div className="space-y-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Voltar para a visão geral
        </Link>

        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                {asset.ticker}
              </h1>
              <Badge variant="muted">{ASSET_CLASS_LABELS[asset.assetClass]}</Badge>
              <Badge
                variant={asset.status === 'watchlist' ? 'neutral' : 'positive'}
              >
                {asset.status === 'watchlist' ? 'Watchlist' : 'Carteira'}
              </Badge>
              {(isCrypto || isInternational) && (
                <Badge variant="outline">
                  {isCrypto ? 'Custódia: ' : 'Custódia: '}
                  {asset.custodyJurisdiction === 'BR_EXCHANGE'
                    ? 'Corretora no Brasil'
                    : asset.custodyJurisdiction === 'FOREIGN_EXCHANGE'
                      ? 'Corretora no Exterior'
                      : 'Autocustódia / Carteira'}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {asset.name ?? 'Ativo monitorado'}
              {asset.sector ? ` · ${asset.sector}` : ''}
            </p>
          </div>
          {quote ? (
            <FreshnessBadge meta={quote.freshness} className="shrink-0" />
          ) : null}
        </header>
      </div>

      <section aria-label="Indicadores do ativo">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <AssetKpiCard testId="asset-kpi-quote" title={'Cotação & Variação'}>
            <div>
              {isInternational ? (
                <>
                  <p className="text-xs font-medium text-muted-foreground">
                    Preço unitário (US$) · Câmbio:{' '}
                    <span className="text-xs text-muted-foreground">
                      <MoneyValue
                        value={snapshot.fxRateUsed ?? null}
                        kind="plain"
                        maximumFractionDigits={4}
                      />{' '}
                      BRL
                    </span>
                  </p>
                  <p className="text-xl font-semibold tracking-tight tabular-nums">
                    <MoneyValue
                      value={snapshot.nativePrice ?? currentPrice}
                      currency="USD"
                      kind="currency"
                      sensitive={false}
                    />
                  </p>
                  <p className="mt-0.5 text-sm font-medium tabular-nums text-foreground">
                    Equivalente patrimonial: <MoneyValue
                      value={snapshot.marketValue}
                      kind="currency"
                      className="font-semibold"
                    />
                  </p>
                </>
              ) : (
                <p className="text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={currentPrice}
                    kind="currency"
                    sensitive={isFixedIncomeOrFund}
                  />
                </p>
              )}
              <p
                className={cn(
                  'mt-0.5 flex flex-wrap items-baseline gap-1.5 text-xs font-medium tabular-nums',
                  toneFromSigned(changePct),
                )}
              >
                <MoneyValue
                  value={changePct}
                  kind="percent"
                  sensitive={isFixedIncomeOrFund}
                  showSign
                  placeholder="—"
                />
                {changeAmount !== null ? (
                  <MoneyValue
                    value={changeAmount}
                    kind="currency"
                    sensitive={isFixedIncomeOrFund}
                    showSign
                    className="text-[11px]"
                  />
                ) : null}
              </p>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-position" title={'Preço Médio & Posição'}>
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">PM</span>
                <MoneyValue
                  value={snapshot.averagePrice}
                  kind="currency"
                  className="font-semibold text-foreground"
                />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">Qtd</span>
                <MoneyValue
                  value={snapshot.qty}
                  kind="quantity"
                  className="font-semibold text-foreground"
                />
              </div>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-return" title={'Retorno Total & YoC'}>
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <MoneyValue
                  value={snapshot.totalReturnAmount}
                  kind="currency"
                  showSign
                  className={cn(
                    'font-semibold',
                    toneFromSigned(
                      toOptionalChartNumber(snapshot.totalReturnAmount),
                    ),
                  )}
                />
                <MoneyValue
                  value={snapshot.totalReturnPct}
                  kind="percent"
                  sensitive={false}
                  showSign
                  className={cn(
                    'text-xs',
                    toneFromSigned(
                      toOptionalChartNumber(snapshot.totalReturnPct),
                    ),
                  )}
                />
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">YoC</span>
                <MoneyValue
                  value={snapshot.yieldOnCostPct}
                  kind="percent"
                  sensitive={false}
                  className="font-medium text-foreground"
                />
              </div>
            </div>
          </AssetKpiCard>

          {!isFixedIncomeOrFund && !isCrypto && !isInternational ? (
          <AssetKpiCard testId="asset-kpi-criteria" title={'Critério & Teto'}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={valuation.status} />
                {asset.valuationRule.type ? (
                  <span className="text-[11px] text-muted-foreground">
                    {RULE_LABELS[asset.valuationRule.type] ?? asset.valuationRule.type}
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Teto vigente</span>
                <MoneyValue
                  value={valuation.activeCeiling}
                  kind="currency"
                  sensitive={false}
                  className="font-semibold text-foreground"
                />
              </div>
              <dl className="grid grid-cols-3 gap-2 border-t border-border-subtle pt-2 text-[11px]">
                <div>
                  <dt className="text-muted-foreground">Bazin</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.bazin.value}
                      kind="currency"
                      sensitive={false}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Graham</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.graham.value}
                      kind="currency"
                      sensitive={false}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">P/VP</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.pvp.value}
                      kind="plain"
                      sensitive={false}
                    />
                  </dd>
                </div>
              </dl>
            </div>
          </AssetKpiCard>
          ) : null}

          <AssetKpiCard
            testId="asset-kpi-goal"
            title={
              isFixedIncomeOrFund || isCrypto || isInternational
                ? 'Progresso p/ Meta'
                : 'Progresso p/ Meta / Magic Number'
            }
          >
            <div className="space-y-2">
              <div>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Meta</span>
                  <MoneyValue
                    value={snapshot.goalProgressPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-semibold text-foreground"
                  />
                </div>
                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${asset.ticker}`}
                  className="mt-1 h-1.5"
                />
                <div className="mt-1 flex items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    Falta{' '}
                    <MoneyValue
                      value={snapshot.remainingToGoalAmount}
                      kind="currency"
                    />
                  </span>
                  <span>
                    Alvo{' '}
                    <MoneyValue
                      value={snapshot.goalTargetAmount}
                      kind="currency"
                    />
                  </span>
                </div>
              </div>
              {!isFixedIncomeOrFund && !isCrypto && !isInternational ? (
              <div className="border-t border-border-subtle pt-2">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Magic Number</span>
                  <MoneyValue
                    value={valuation.magicNumber.progressPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-semibold text-foreground"
                  />
                </div>
                <Progress
                  value={magicProgress}
                  aria-label={`Progresso do Magic Number de ${asset.ticker}`}
                  className="mt-1 h-1.5"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {valuation.magicNumber.sharesNeeded !== null ? (
                    (() => {
                      let remainingShares: Decimal | null = null;
                      try {
                        remainingShares = new Decimal(valuation.magicNumber.sharesNeeded).minus(
                          new Decimal(snapshot.qty || '0'),
                        );
                      } catch {
                        remainingShares = null;
                      }
                      if (remainingShares !== null && remainingShares.lte(0)) {
                        return (
                          <>
                            <strong className="font-medium text-positive">
                              Meta atingida!
                            </strong>{' '}
                            · renda mensal por cota{' '}
                            <MoneyValue
                              value={valuation.magicNumber.monthlyIncomePerShare}
                              kind="currency"
                              sensitive={false}
                            />
                          </>
                        );
                      }
                      const displayRemaining = remainingShares
                        ? remainingShares.toFixed(0)
                        : valuation.magicNumber.sharesNeeded;
                      return (
                        <>
                          Faltam{' '}
                          <MoneyValue
                            value={displayRemaining}
                            kind="quantity"
                          />{' '}
                          cotas · renda mensal por cota{' '}
                          <MoneyValue
                            value={valuation.magicNumber.monthlyIncomePerShare}
                            kind="currency"
                            sensitive={false}
                          />
                        </>
                      );
                    })()
                  ) : (
                    'Magic Number não aplicável a este perfil.'
                  )}
                </p>
              </div>
              ) : null}
            </div>
          </AssetKpiCard>
        </div>
      </section>

      {(isCrypto || isInternational) && (
        <section
          data-testid="asset-fiscal-enquadramento"
          aria-label="Enquadramento fiscal do ativo"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Enquadramento fiscal
            </h2>
            <Badge variant="neutral">Informação educativa</Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Regras tributárias aplicáveis ao ativo, com base no seu cadastro.
            Não constitui cálculo tributário nem recomendação.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {isCrypto && (
              <div
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Criptoativos no Brasil (DARF 4600)
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  Isenção de ganho de capital em vendas de até R$ 35 mil por
                  mês; acima do limite, alíquota inicial de 15% apurada
                  mensalmente via DARF 4600.
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  <GlossaryHelp termKey="darf_4600" />
                </p>
              </div>
            )}
            {isCrypto || isInternational ? (
              <div
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Ativos no Exterior / Offshore (Lei 14.754/2023)
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  Tributação anual de 15% sobre ganhos e rendimentos de ativos
                  mantidos no exterior (incluindo cripto em exchanges
                  estrangeiras), apurada na Declaração de Ajuste Anual do IRPF.
                  Sem isenção mensal de R$ 35 mil.
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  <GlossaryHelp termKey="lei_14754_offshore" />
                </p>
              </div>
            ) : null}
            {isInternational ? (
              <div
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Retenção na fonte EUA (Withholding)
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  Dividendos pagos por empresas dos EUA podem estar sujeitos à
                  retenção de 30% na fonte antes do crédito do valor líquido,
                  conforme as regras tributárias americanas.
                </p>
              </div>
            ) : null}
          </div>
        </section>
      )}

      {fixedIncomeValuation ? (
        <section
          data-testid="fixed-income-summary"
          aria-label={`Resumo de Renda Fixa de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Resumo de Renda Fixa
            </h2>
            <Badge variant="neutral">Estimativa matemática</Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Valores estimados a partir da marcação atual do título, sem
            recomendação de aquisição ou resgate.
          </p>
          <div
            data-testid="fixed-income-valuation"
            className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div data-testid="fixed-income-gross-value">
              <p className="text-xs text-muted-foreground">Valor Bruto</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                <MoneyValue
                  value={fixedIncomeValuation.grossValue}
                  kind="currency"
                />
              </p>
            </div>
            <div data-testid="fixed-income-ir-estimate">
              <p className="text-xs text-muted-foreground">
                IR Regressivo Estimado
              </p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                <MoneyValue
                  value={fixedIncomeValuation.estimatedIrRatePct}
                  kind="percent"
                />{' '}
                <MoneyValue
                  value={fixedIncomeValuation.estimatedIrAmount}
                  kind="currency"
                />
              </p>
              {fixedIncomeValuation.isTaxExempt ? (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Isento de IR
                </p>
              ) : null}
            </div>
            <div data-testid="fixed-income-net-value">
              <p className="text-xs text-muted-foreground">
                Valor Líquido Estimado
              </p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                <MoneyValue
                  value={fixedIncomeValuation.estimatedNetValue}
                  kind="currency"
                />
              </p>
            </div>
            <div data-testid="fixed-income-days-to-maturity">
              <p className="text-xs text-muted-foreground">
                Dias até o vencimento
              </p>
              {fixedIncomeDaysToMaturity === null ? (
                <p className="mt-1 text-sm font-medium text-foreground">
                  Sem vencimento informado
                </p>
              ) : fixedIncomeDaysToMaturity < 0 ? (
                <p className="mt-1 text-sm font-medium tabular-nums">
                  Vencido há {Math.abs(fixedIncomeDaysToMaturity)} dias
                </p>
              ) : fixedIncomeDaysToMaturity === 0 ? (
                <p className="mt-1 text-sm font-medium text-foreground">
                  Vence hoje
                </p>
              ) : (
                <p className="mt-1 text-sm font-medium tabular-nums">
                  {fixedIncomeDaysToMaturity} dias
                </p>
              )}
              {asset.fixedIncomeSpec?.maturityDate ? (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Vencimento{' '}
                  {formatCivilDateShort(asset.fixedIncomeSpec.maturityDate)}
                </p>
              ) : null}
            </div>
            <div data-testid="fixed-income-price-source">
              <p className="text-xs text-muted-foreground">
                Fonte da marcação
              </p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {
                  FIXED_INCOME_PRICE_SOURCE_LABELS[
                    fixedIncomeValuation.priceSource
                  ]
                }
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {!isFixedIncomeOrFund && !isCrypto ? (
      <section
        aria-label={`Quanto recebo e quando — ${asset.ticker}`}
        data-testid="asset-income-when"
        className="rounded-xl border border-primary/40 bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Quanto recebo e quando?
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Renda de proventos com base nos seus registros e no histórico
              recente do ativo.
            </p>
          </div>
          <Badge variant="neutral" data-testid="asset-income-estimate-badge">
            Estimativa matemática com base no histórico recente
          </Badge>
        </div>

        {!hasIncomeData ? (
          <p
            data-testid="asset-income-empty"
            className="mt-3 rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground"
          >
            Nenhum provento registrado para este ativo ainda. Registre proventos
            em Lançamentos para estimar a renda mensal e projetar o calendário de
            pagamentos.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
            <div className="space-y-3">
              {lastDividend ? (
                <div className="rounded-lg border border-border-subtle bg-background p-3">
                  <p className="text-xs text-muted-foreground">
                    Último rendimento por cota
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    <MoneyValue
                      value={lastPerUnit ? lastPerUnit.toFixed(4) : null}
                      maximumFractionDigits={4}
                      placeholder="—"
                    />
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Pago em {formatCivilDateShort(lastDividend.payDate)} ·{' '}
                    {DIVIDEND_TYPE_LABELS[lastDividend.type] ?? lastDividend.type}
                  </p>
                </div>
              ) : null}

              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  <span>
                    Renda mensal estimada (Qtd atual × valor típico por cota)
                  </span>
                  <GlossaryHelp termKey="renda_mensal_estimada" />
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  <MoneyValue
                    value={
                      estimatedMonthlyIncome
                        ? estimatedMonthlyIncome.toFixed(2)
                        : null
                    }
                    placeholder="—"
                  />
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                  Qtd atual{' '}
                  <MoneyValue value={snapshot.qty} kind="quantity" />
                  {effectivePerUnit ? (
                    <>
                      {' '}
                      × valor típico por cota de{' '}
                      <MoneyValue
                        value={effectivePerUnit.toFixed(4)}
                        maximumFractionDigits={4}
                      />
                    </>
                  ) : null}
                </p>
                {usedMarketFallback ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <Badge
                      variant="neutral"
                      data-testid="asset-income-market-fallback-badge"
                    >
                      Estimativa com dados públicos de mercado
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      Provento público dos últimos 12 meses ÷ 12 (sem proventos
                      manuais nos últimos 12 meses).
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  Próxima data provável de pagamento
                </p>
                {nextProbablePay ? (
                  <p className="mt-1 text-sm font-semibold tabular-nums">
                    {formatCivilDateShort(nextProbablePay)}{' '}
                    <Badge variant="outline">Projetado</Badge>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sem histórico de datas suficiente para estimar a próxima
                    data de pagamento.
                  </p>
                )}
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Baseada no dia típico dos últimos pagamentos registrados.
                </p>
              </div>

              {isFii ? (
                <div
                  data-testid="asset-fii-simulator"
                  className="rounded-lg border border-border-subtle bg-background p-3"
                >
                  <p className="text-xs font-medium text-muted-foreground">
                    Simulador rápido de cotas (FII)
                  </p>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                      Cotas
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        data-testid="fii-simulator-qty-input"
                        aria-label="Quantidade de cotas para simular"
                        value={simQtyInput}
                        onChange={(event) =>
                          setSimQtyInput(
                            event.target.value.replace(/\D/g, '').slice(0, 9),
                          )
                        }
                        className="h-8 w-24 rounded-md border border-border bg-surface px-2 text-sm font-medium tabular-nums text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      />
                    </label>
                    <div
                      role="group"
                      aria-label="Atalhos de quantidade de cotas"
                      className="flex flex-wrap gap-1"
                    >
                      {[10, 50, 100].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          data-testid={`fii-simulator-add-${delta}`}
                          onClick={() => addSimQty(delta)}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        >
                          +{delta}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p
                    data-testid="fii-simulator-result"
                    className="mt-2 text-sm font-semibold text-foreground"
                  >
                    {simQtyDecimal && simulatedMonthlyIncome ? (
                      <>
                        Com{' '}
                        <MoneyValue
                          value={simQtyDecimal.toFixed(0)}
                          kind="quantity"
                        />{' '}
                        cotas → estimativa matemática de ~
                        <MoneyValue
                          value={simulatedMonthlyIncome.toFixed(2)}
                          kind="currency"
                        />
                        /mês
                      </>
                    ) : (
                      <span className="text-xs font-normal text-muted-foreground">
                        Informe uma quantidade de cotas para ver a estimativa
                        matemática.
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Referência histórica pelo valor típico por cota dos últimos
                    12 meses. Não constitui recomendação nem garantia de
                    pagamentos futuros.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-border-subtle bg-background p-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                Calendário de Proventos (DOM–SÁB)
              </p>
              <DividendCalendar
                entries={calendarEntries}
                data-testid="asset-dividend-calendar"
              />
            </div>
          </div>
        )}
      </section>
      ) : null}

      {supportsMarketHistory ? (
      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Histórico de preços
              </h2>
              <p className="text-xs text-muted-foreground">
                Fechamento ajustado por split com referências de PM e teto
                vigente.
              </p>
            </div>
            <div
              role="group"
              aria-label="Período do histórico"
              className="flex flex-wrap items-center gap-1.5"
            >
              {HISTORY_RANGE_OPTIONS.map((option) => {
                const active = option.id === range;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`history-range-${option.id}`}
                    onClick={() => setRange(option.id)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {portfolio.isDemoMode ? (
              <Badge variant="neutral" data-testid="history-demo-badge">
                Série sintética offline (Modo Demo)
              </Badge>
            ) : null}
            {series ? <FreshnessBadge meta={series.freshness} /> : null}
            {series?.hasSplitAfterStart ? (
              <Badge variant="warning" data-testid="split-alert">
                Desdobramento (split) no período
              </Badge>
            ) : null}
          </div>
        </div>

        {historyLoading ? (
          <ChartSkeleton className="h-80" />
        ) : historyError ? (
          <div
            data-testid="asset-history-error"
            role="alert"
            className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface p-6 text-center"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Não foi possível carregar o histórico de {asset.ticker}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {historyError}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadNonce((value) => value + 1)}
            >
              <RefreshCw aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        ) : (
          <AssetHistoryChart
            ticker={asset.ticker}
            bars={series?.bars ?? []}
            averagePrice={snapshot.averagePrice}
            activeCeiling={valuation.activeCeiling}
          />
        )}
      </section>
      ) : null}

      {supportsMarketHistory && !historyLoading && !historyError ? (
        <section
          data-testid="asset-lightweight-chart-section"
          aria-label={`Curva de preços e marcações de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-foreground">
              Curva de preços com marcações de operações
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Marcadores de compra, subscrição e venda posicionados sobre o
              histórico de fechamento do período selecionado. No Modo Zen a
              curva é normalizada em Base 100 relativa.
            </p>
          </div>
          <LightweightAssetChart
            ticker={asset.ticker}
            bars={series?.bars ?? []}
            orders={assetOrders}
            averagePrice={snapshot.averagePrice}
            activeCeiling={valuation.activeCeiling}
            height={360}
          />
        </section>
      ) : null}

      {/* O painel agrega os Overrides Manuais de Renda Variável
          (LPA/VPA/DPA/Teto), inaplicáveis a Renda Fixa e Fundos. */}
      {!isFixedIncomeOrFund && !isCrypto && !isInternational ? (
        <AssetEditPanel
          key={`${asset.id}:${asset.thesisNotes ?? ''}:${asset.manualOverrides?.updatedAt ?? ''}`}
          asset={asset}
        />
      ) : null}

      {/* Fixed Income Detail Section */}
      {asset.assetClass === 'FIXED_INCOME' && asset.fixedIncomeSpec ? (
        <section
          data-testid="fixed-income-detail-section"
          aria-label={`Especificação de Renda Fixa de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
            Especificação de Renda Fixa
            <GlossaryHelp
              termKey={
                asset.fixedIncomeSpec.subType.startsWith('TESOURO_')
                  ? 'tesouro_direto'
                  : 'marcacao_na_curva'
              }
              ariaLabel="Explicação sobre marcação na curva e Tesouro Direto"
            />
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Subtipo</p>
              <p className="font-medium">
                {FIXED_INCOME_SUBTYPE_LABELS[asset.fixedIncomeSpec.subType] ?? asset.fixedIncomeSpec.subType}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Indexador</p>
              <p className="font-medium">
                {FIXED_INCOME_INDEXER_LABELS[asset.fixedIncomeSpec.indexer] ?? asset.fixedIncomeSpec.indexer}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Taxa contratada</p>
              <p className="font-medium tabular-nums">
                <MoneyValue value={asset.fixedIncomeSpec.ratePct} kind="percent" sensitive={false} /> {' '}
                {asset.fixedIncomeSpec.rateMode === 'PCT_CDI' ? 'do CDI' : asset.fixedIncomeSpec.rateMode === 'SPREAD' ? 'do indexador' : 'a.a.'}
              </p>
            </div>
            {asset.fixedIncomeSpec.maturityDate ? (
              <div>
                <p className="text-xs text-muted-foreground">Vencimento</p>
                <p className="font-medium">{formatCivilDateShort(asset.fixedIncomeSpec.maturityDate)}</p>
              </div>
            ) : null}
            {asset.fixedIncomeSpec.issueDate ? (
              <div>
                <p className="text-xs text-muted-foreground">Emissão</p>
                <p className="font-medium">{formatCivilDateShort(asset.fixedIncomeSpec.issueDate)}</p>
              </div>
            ) : null}
            {asset.fixedIncomeSpec.issuer ? (
              <div>
                <p className="text-xs text-muted-foreground">Emissor</p>
                <p className="font-medium">{asset.fixedIncomeSpec.issuer}</p>
              </div>
            ) : null}
            {asset.fixedIncomeSpec.liquidity ? (
              <div>
                <p className="text-xs text-muted-foreground">Liquidez</p>
                <p className="font-medium">
                  {FIXED_INCOME_LIQUIDITY_LABELS[asset.fixedIncomeSpec.liquidity]}
                </p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">PU manual</p>
              <ManualUnitPriceEditor
                assetId={asset.id}
                currentValue={asset.fixedIncomeSpec.manualUnitPrice ?? null}
              />
            </div>
            {asset.fixedIncomeSpec.isTaxExempt ? (
              <div className="sm:col-span-2">
                <Badge variant="neutral" data-testid="tax-exempt-badge">
                  Isento de IR
                </Badge>
                <p className="mt-1 text-xs text-muted-foreground">
                  Isento de Imposto de Renda sobre rendimentos.
                </p>
              </div>
            ) : null}
          </div>
          {!asset.fixedIncomeSpec.isTaxExempt ? (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-dashed border-border bg-surface-muted/40 p-3">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  Imposto de Renda regressivo (informativo)
                  <GlossaryHelp
                    termKey="irrf_fonte"
                    ariaLabel="Explicação sobre retenção de IR na fonte"
                  />
                </p>
                <p className="text-xs leading-6 text-muted-foreground">
                  O IR sobre renda fixa brasileira segue alíquota regressiva: 22,5% em prazos
                  de até 180 dias, reduzindo ao longo dos meses, até 15% acima de 24 meses.
                  Informação educativa, não constitui cálculo tributário.
                </p>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Fund Detail Section */}
      {asset.assetClass === 'FUND' && asset.fundSpec ? (
        <section
          data-testid="fund-detail-section"
          aria-label={`Dados do Fundo de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
            Dados do Fundo
            <GlossaryHelp
              termKey="cnpj_fundo"
              ariaLabel="Explicação sobre consulta de cota CVM por CNPJ"
            />
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">CNPJ</p>
              <p className="font-medium monospace">
                {isZenMode ? '••.•••.•••/••••-••' : asset.fundSpec.cnpj}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Regime tributário</p>
              <p className="font-medium">
                {FUND_TAX_REGIME_LABELS[asset.fundSpec.fundTaxRegime] ?? asset.fundSpec.fundTaxRegime}
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  Come-cotas
                  <GlossaryHelp
                    termKey="come_cotas"
                    ariaLabel="Explicação sobre come-cotas e antecipação de IR"
                  />
                </span>
              </p>
              <div className="flex items-center gap-2">
                {asset.fundSpec.hasComeCotas ? (
                  <>
                    <Badge variant="positive">Sim</Badge>
                    <span className="text-xs text-muted-foreground">
                      Antecipação semestral em maio e novembro
                    </span>
                  </>
                ) : (
                  <>
                    <Badge variant="neutral">Não</Badge>
                    <span className="text-xs text-muted-foreground">
                      Sem come-cotas semestral
                    </span>
                  </>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Cota CVM (mais recente)</p>
              {(() => {
                const cnpjDigits = asset.fundSpec.cnpj.replace(/\D/g, '');
                const fundQuotas = market.context.fundQuotas;
                const quota =
                  fundQuotas && cnpjDigits.length > 0
                    ? (fundQuotas[cnpjDigits] ??
                        fundQuotas[asset.fundSpec.cnpj] ??
                        Object.values(fundQuotas).find(
                          (item) => item.cnpj.replace(/\D/g, '') === cnpjDigits,
                        ))
                    : undefined;
                if (!quota) {
                  return (
                    <p className="text-xs text-muted-foreground">Indisponível</p>
                  );
                }
                return (
                  <div>
                    <MoneyValue value={quota.quotaValue} kind="currency" className="font-medium" />
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Referência: {formatCivilDateShort(quota.referenceDate)}
                    </p>
                    {quota.netEquity ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Patrimônio líquido:{' '}
                        <MoneyValue value={quota.netEquity} kind="currency" />
                      </p>
                    ) : null}
                  </div>
                );
              })()}
            </div>
          </div>
        </section>
      ) : null}

      <section
        aria-label={`Operações de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de operações
        </h2>
        {assetOrders.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhuma operação registrada para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-orders-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Data</th>
                  <th scope="col" className="px-3 py-2 font-medium">Operação</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Qtd</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Preço unitário
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Taxas</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Estimado
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(order.date)}
                    </td>
                    <td className="px-3 py-2">
                      {ORDER_SIDE_LABELS[order.side] ?? order.side}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={order.qty} kind="quantity" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={order.unitPrice}
                        kind="currency"
                        currency={order.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={order.fees}
                        kind="currency"
                        currency={order.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {order.isEstimatedPrice ? (
                        <Badge variant="warning">Estimado</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!isFixedIncomeOrFund ? (
      <section
        aria-label={`Proventos de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de proventos
        </h2>
        {assetDividends.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhum provento registrado para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-dividends-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Pagamento</th>
                  <th scope="col" className="px-3 py-2 font-medium">Tipo</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor bruto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">IR</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor líquido
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetDividends.map((dividend) => (
                  <tr
                    key={dividend.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(dividend.payDate)}
                    </td>
                    <td className="px-3 py-2">
                      {DIVIDEND_TYPE_LABELS[dividend.type] ?? dividend.type}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.grossAmount}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.withholdingTax}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.netAmount}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      ) : null}
    </div>
  );
}
