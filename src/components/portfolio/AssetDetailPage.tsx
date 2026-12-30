'use client';

import * as React from 'react';
import Link from 'next/link';
import Decimal from 'decimal.js';
import { AlertTriangle, ArrowLeft } from 'lucide-react';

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
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import {
  ASSET_CLASS_LABELS,
} from '@/components/market/market-utils';
import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import {
  ChartSkeleton,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/shared/Skeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  daysBetweenCivilDates,
  getTodayCivilDateSaoPaulo,
} from '@/lib/finance/decimal';
import {
  evaluateFixedIncomeFromState,
  type FixedIncomeValuationResult,
} from '@/lib/finance/fixed-income';
import type { AssetHistorySeries } from '@/lib/market/contracts';

import { AssetEditPanel } from './AssetEditPanel';
import { AssetDetailKpis, AssetFiscalSection } from './AssetDetailKpis';
import { AssetDetailIncomeHistory, AssetDetailOrdersDividends } from './AssetDetailHistoryTables';
import { AssetDetailValuationSection, AssetDetailSpecSections } from './AssetDetailValuationSection';
import {
  createDemoHistorySeries,
  type AssetHistoryRange,
} from './demo-history';

export interface AssetDetailPageProps {
  /** Uppercased ticker resolved from the route segment. */
  ticker: string;
}


export function AssetDetailPage({ ticker }: AssetDetailPageProps) {
  const { portfolio, market, evaluation } = useAppWorkspace();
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

      <AssetDetailKpis
        asset={asset}
        snapshot={snapshot}
        valuation={valuation}
        changePct={changePct}
        changeAmount={changeAmount}
        currentPrice={currentPrice}
        goalProgress={goalProgress}
        magicProgress={magicProgress}
        isFixedIncomeOrFund={isFixedIncomeOrFund}
        isCrypto={isCrypto}
        isInternational={isInternational}
      />

      <AssetFiscalSection isCrypto={isCrypto} isInternational={isInternational} />

      <AssetDetailValuationSection
        asset={asset}
        fixedIncomeValuation={fixedIncomeValuation}
        fixedIncomeDaysToMaturity={fixedIncomeDaysToMaturity}
      />

      <AssetDetailIncomeHistory
        asset={asset}
        snapshot={snapshot}
        valuation={valuation}
        isFixedIncomeOrFund={isFixedIncomeOrFund}
        isCrypto={isCrypto}
        assetIsUsd={assetIsUsd}
        supportsMarketHistory={supportsMarketHistory}
        series={series}
        range={range}
        setRange={setRange}
        historyLoading={historyLoading}
        historyError={historyError}
        setReloadNonce={setReloadNonce}
        assetOrders={assetOrders}
        hasIncomeData={hasIncomeData}
        lastDividend={lastDividend}
        lastPerUnit={lastPerUnit}
        estimatedMonthlyIncome={estimatedMonthlyIncome}
        effectivePerUnit={effectivePerUnit}
        usedMarketFallback={usedMarketFallback}
        nextProbablePay={nextProbablePay}
        isFii={isFii}
        simQtyInput={simQtyInput}
        setSimQtyInput={setSimQtyInput}
        addSimQty={addSimQty}
        simQtyDecimal={simQtyDecimal}
        simulatedMonthlyIncome={simulatedMonthlyIncome}
        calendarEntries={calendarEntries}
        portfolio={portfolio}
      />
      {!isFixedIncomeOrFund && !isCrypto && !isInternational ? (
        <AssetEditPanel
          key={`${asset.id}:${asset.thesisNotes ?? ''}:${asset.manualOverrides?.updatedAt ?? ''}`}
          asset={asset}
        />
      ) : null}

      <AssetDetailSpecSections
        asset={asset}
        fundQuotas={market.context.fundQuotas}
      />

      <AssetDetailOrdersDividends
        asset={asset}
        isFixedIncomeOrFund={isFixedIncomeOrFund}
        assetOrders={assetOrders}
        assetDividends={assetDividends}
        assetIsUsd={assetIsUsd}
      />
    </div>
  );
}
