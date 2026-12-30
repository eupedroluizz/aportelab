'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { LineChart } from 'lucide-react';

import {
  buildConfirmedEntries,
  buildProjectedEntries,
  medianPerUnitLast12m,
  type ProjectedAssetInput,
} from '@/components/calendar/dividend-estimates';
import { EvolutionProjectionsTab } from './EvolutionProjectionsTab';
import { EvolutionCompositionTab } from './EvolutionCompositionTab';
import {
  EvolutionReturnsTab,
  type BenchmarkId,
  type PeriodId,
} from './EvolutionReturnsTab';
import type { DailyCurveView } from '@/components/charts/LightweightEquityChart';
import { toOptionalChartNumber } from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EmptyState } from '@/components/shared/EmptyState';
import { ChartSkeleton, KpiSkeleton } from '@/components/shared/Skeletons';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { cn } from '@/lib/utils';
import { buildDailyCurve } from '@/lib/finance/daily-curve';
import {
  D,
  HUNDRED,
  ZERO,
  addMonthsToCivilDate,
  daysBetweenCivilDates,
  getTodayCivilDateSaoPaulo,
} from '@/lib/finance/decimal';
import { B3_TICKER_REGEX, normalizeB3Ticker } from '@/lib/domain/constants';
import type { DividendEvent, DecimalString } from '@/lib/domain/types';
import type { AssetHistorySeries, BcbSeriesPoint } from '@/lib/market/contracts';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';

type EvolucaoTab = 'retornos' | 'composicao' | 'projecoes';

import { BENCHMARK_OPTIONS, BENCHMARK_SOURCE_LABELS, PERIOD_OPTIONS, fetchJson, filterEvolution, isRendaVariavelAssetClass, type LiveSeriesState } from './evolution-helpers';
interface EvolutionPageProps {
  tab: EvolucaoTab;
  onTabChange: (nextTab: EvolucaoTab) => void;
}

export function EvolutionPage({ tab, onTabChange }: EvolutionPageProps) {
  const { portfolio, evaluation, market } = useAppWorkspace();
  const { isEssential } = useExperienceMode();
  const state = portfolio.state;
  const [period, setPeriod] = React.useState<PeriodId>('Tudo');
  const [curveView, setCurveView] = React.useState<DailyCurveView>('equity');
  const [benchmarkId, setBenchmarkId] = React.useState<BenchmarkId>('cdi');
  const [realMode, setRealMode] = React.useState(false);
  const today = React.useMemo(() => getTodayCivilDateSaoPaulo(), []);
  const demoMode = portfolio.isDemoMode;

  const tickerKey = React.useMemo(() => {
    if (!state) return '';
    return Array.from(
      new Set(
        state.assets
          .filter(
            (asset) =>
              asset.status === 'portfolio' &&
              isRendaVariavelAssetClass(asset.assetClass) &&
              B3_TICKER_REGEX.test(normalizeB3Ticker(asset.ticker)),
          )
          .map((asset) => normalizeB3Ticker(asset.ticker)),
      ),
    ).join(',');
  }, [state]);

  const [liveSeries, setLiveSeries] = React.useState<LiveSeriesState>({
    status: 'idle',
    range: '1y',
  });

  const hasState = Boolean(state);

  React.useEffect(() => {
    if (demoMode) {
      setLiveSeries({ status: 'idle', range: '1y' });
      return;
    }
    if (!hasState) {
      setLiveSeries({ status: 'idle', range: '1y' });
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const tickers = tickerKey ? tickerKey.split(',').filter(Boolean) : [];

    async function run() {
      setLiveSeries({ status: 'loading', range: '1y' });

      const results = await Promise.allSettled([
        fetchJson<{ series: string; range: string; points: BcbSeriesPoint[] }>(
          'macro|cdi|1y',
          '/api/market/macro/cdi?range=1y',
          controller.signal,
        ),
        fetchJson<{ series: string; range: string; points: BcbSeriesPoint[] }>(
          'macro|ipca|1y',
          '/api/market/macro/ipca?range=1y',
          controller.signal,
        ),
        fetchJson<{ series: string; range: string; points: BcbSeriesPoint[] }>(
          'macro|ibov|1y',
          '/api/market/macro/ibov?range=1y',
          controller.signal,
        ),
        ...tickers.map((ticker) =>
          fetchJson<AssetHistorySeries>(
            `history|${ticker}|1y`,
            `/api/market/history/${encodeURIComponent(ticker)}?range=1y`,
            controller.signal,
          ),
        ),
      ]);

      if (cancelled) return;

      const [cdiResult, ipcaResult, ibovResult, ...historyResults] = results;

      const cdiDaily =
        cdiResult.status === 'fulfilled' && cdiResult.value?.points?.length
          ? cdiResult.value.points
          : undefined;
      const ipcaMonthly =
        ipcaResult.status === 'fulfilled' && ipcaResult.value?.points?.length
          ? ipcaResult.value.points
          : undefined;
      const ibovDaily =
        ibovResult.status === 'fulfilled' && ibovResult.value?.points?.length
          ? ibovResult.value.points
          : undefined;

      const historyByTicker: Record<string, AssetHistorySeries> = {};
      historyResults.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value) {
          const ticker = tickers[index];
          if (ticker) {
            historyByTicker[ticker] = result.value;
          }
        }
      });

      const ready =
        Boolean(cdiDaily) ||
        Boolean(ipcaMonthly) ||
        Boolean(ibovDaily) ||
        Object.keys(historyByTicker).length > 0;

      setLiveSeries({
        status: ready ? 'ready' : 'fallback',
        range: '1y',
        cdiDaily,
        ibovDaily,
        ipcaMonthly,
        historyByTicker,
      });
    }

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [demoMode, tickerKey, hasState]);

  const dailyCurve = React.useMemo(
    () =>
      state
        ? buildDailyCurve(state, market.context, {
            asOfDate: today,
            historyByTicker: liveSeries.historyByTicker,
            benchmarkData: {
              cdiDaily: liveSeries.cdiDaily,
              ibovDaily: liveSeries.ibovDaily,
              ipcaMonthly: liveSeries.ipcaMonthly,
            },
          })
        : null,
    [state, market.context, today, liveSeries],
  );

  const evolution = React.useMemo(
    () => evaluation?.evolution ?? [],
    [evaluation],
  );
  const selectedPeriod =
    PERIOD_OPTIONS.find((option) => option.id === period) ?? PERIOD_OPTIONS[4]!;

  const filteredEvolution = React.useMemo(
    () => filterEvolution(evolution, selectedPeriod),
    [evolution, selectedPeriod],
  );

  const stats = React.useMemo(() => {
    const sorted = [...evolution].sort((a, b) => a.month.localeCompare(b.month));
    const latest = sorted[sorted.length - 1];
    const totalContributed =
      toOptionalChartNumber(latest?.netExternalContributedCumulative) ??
      toOptionalChartNumber(evaluation?.summary.netExternalCashFlow);
    const cumulativeDividends =
      toOptionalChartNumber(latest?.cumulativeNetDividends) ??
      toOptionalChartNumber(evaluation?.summary.totalNetDividends);

    let dividendsSum = 0;
    let bestMonth: MonthlyEvolutionPoint | null = null;
    let bestValue = Number.NEGATIVE_INFINITY;
    for (const point of sorted) {
      const monthly = toOptionalChartNumber(point.monthlyNetDividends) ?? 0;
      dividendsSum += monthly;
      if (monthly > bestValue) {
        bestValue = monthly;
        bestMonth = point;
      }
    }
    const averageMonthly =
      sorted.length > 0 ? dividendsSum / sorted.length : 0;

    return {
      totalContributed,
      cumulativeDividends,
      averageMonthly,
      bestMonth,
      bestValue: sorted.length > 0 ? Math.max(0, bestValue) : null,
    };
  }, [evolution, evaluation]);

  // Renda Clara: estimated monthly income + consolidated dividend calendar.
  const income = React.useMemo(() => {
    const today = getTodayCivilDateSaoPaulo();
    if (!state) return { monthly: new Decimal(0), hasEstimate: false, entries: [] };
    const assetById = new Map<string, (typeof state.assets)[number]>(state.assets.map((item) => [item.id, item]));
    const tickerOf = (id: string) => assetById.get(id)?.ticker ?? '—';
    const classOf = (id: string) => assetById.get(id)?.assetClass;
    const currencyOf = (id: string) => assetById.get(id)?.currency;
    const usdBrl = market?.macro?.usdBrl?.value ?? null;
    const confirmed = buildConfirmedEntries(state.dividends, tickerOf, classOf, currencyOf, usdBrl);

    const dividendsByAsset = new Map<string, DividendEvent[]>();
    for (const d of state.dividends) {
      const list = dividendsByAsset.get(d.assetId) ?? [];
      list.push(d);
      dividendsByAsset.set(d.assetId, list);
    }
    const qtyByAsset = new Map<string, string>((evaluation?.positions ?? []).map((p) => [p.assetId, p.qty]));

    let monthly = new Decimal(0);
    let hasEstimate = false;
    const projectedInputs: ProjectedAssetInput[] = [];
    for (const [assetId, dividends] of dividendsByAsset.entries()) {
      const qty = qtyByAsset.get(assetId) ?? '0';
      const currency = currencyOf(assetId);
      const lastFx = [...dividends].reverse().find((d) => d.fxRateToBrl)?.fxRateToBrl;
      const fxRateToBrl = currency === 'USD' ? (usdBrl ?? lastFx ?? undefined) : undefined;
      const medianPerUnit = medianPerUnitLast12m(dividends, today);
      if (medianPerUnit) {
        try {
          const qtyDec = new Decimal(qty);
          if (qtyDec.gt(0)) {
            const fx = currency === 'USD' && fxRateToBrl ? new Decimal(fxRateToBrl) : null;
            const amount = qtyDec.times(medianPerUnit).times(fx && fx.gt(0) ? fx : 1);
            if (amount.gt(0)) {
              monthly = monthly.plus(amount);
              hasEstimate = true;
            }
          }
        } catch {
          // Ignore malformed quantities; evaluation prevents them.
        }
      }
      projectedInputs.push({
        assetId, ticker: tickerOf(assetId), qty, dividends, assetClass: classOf(assetId),
        ...(currency ? { currency } : {}), ...(fxRateToBrl ? { fxRateToBrl } : {}),
      });
    }

    const projected = buildProjectedEntries(projectedInputs, confirmed, today);
    return { monthly: monthly.toDecimalPlaces(2, Decimal.ROUND_HALF_UP), hasEstimate, entries: [...confirmed, ...projected] };
  }, [state, evaluation, market]);

  // ========================================================================
  // Dados derivados para aba "Presente & Composição"
  // ========================================================================
  const portfolioPositions = React.useMemo(() => {
    return (evaluation?.positions ?? []).filter((p) => p.status === 'portfolio');
  }, [evaluation]);

  const concentration = React.useMemo(() => {
    const sorted = [...portfolioPositions].sort(
      (a, b) => D(b.marketValue).cmp(D(a.marketValue)),
    );
    const totalMarketValue = sorted.reduce(
      (acc, p) => acc.plus(D(p.marketValue)),
      ZERO,
    );
    const topN = (n: number) => {
      const slice = sorted.slice(0, n);
      const total = slice.reduce((acc, p) => acc.plus(D(p.marketValue)), ZERO);
      return {
        items: slice,
        total,
        pct: totalMarketValue.gt(ZERO)
          ? total.div(totalMarketValue).times(HUNDRED)
          : ZERO,
      };
    };
    return { top3: topN(3), top5: topN(5) };
  }, [portfolioPositions]);

  const liquidityMap = React.useMemo(() => {
    if (!state) {
      return {
        caixa: ZERO,
        rfLiquidaDiaria: ZERO,
        rvLiquida: ZERO,
        rfVencimento: ZERO,
        fundosEOutros: ZERO,
        cofrinhos: ZERO,
        total: ZERO,
      };
    }
    const caixa = D(evaluation?.summary.cashBalance ?? '0');
    let rfLiquidaDiaria = ZERO;
    let rvLiquida = ZERO;
    let rfVencimento = ZERO;
    let fundosEOutros = ZERO;

    for (const position of portfolioPositions) {
      const asset = state.assets.find((a) => a.id === position.assetId);
      const mv = D(position.marketValue);
      if (asset?.assetClass === 'FIXED_INCOME') {
        const liquidity = asset.fixedIncomeSpec?.liquidity;
        if (liquidity === 'DAILY') {
          rfLiquidaDiaria = rfLiquidaDiaria.plus(mv);
        } else {
          // MATURITY, GRACE_PERIOD or unspecified → vencimento/carência
          rfVencimento = rfVencimento.plus(mv);
        }
      } else if (isRendaVariavelAssetClass(position.assetClass)) {
        rvLiquida = rvLiquida.plus(mv);
      } else {
        // FUND, CRYPTO, INTERNATIONAL — explicit bucket so zero positions are omitted
        fundosEOutros = fundosEOutros.plus(mv);
      }
    }

    // Use only personal cofrinhos + unallocated pool yield (never globalConsolidatedBalance)
    // to avoid double-counting investment cashBalance while matching Home's Consolidated Total.
    const cofrinhos = D(
      dailyCurve?.piggyBankBreakdown.totalPersonalBalance ?? '0',
    ).plus(D(dailyCurve?.piggyBankBreakdown.totalUnallocatedPoolYield ?? '0'));
    const total = caixa
      .plus(rfLiquidaDiaria)
      .plus(rvLiquida)
      .plus(rfVencimento)
      .plus(fundosEOutros)
      .plus(cofrinhos);

    return {
      caixa,
      rfLiquidaDiaria,
      rvLiquida,
      rfVencimento,
      fundosEOutros,
      cofrinhos,
      total,
    };
  }, [portfolioPositions, state, evaluation, dailyCurve]);

  const marketUsdBrl = market.context.macro?.usdBrl?.value ?? null;

  const rendaOrigem = React.useMemo(() => {
    if (!state) return { entries: [], total: ZERO };
    const cutoff = addMonthsToCivilDate(today, -12);
    const dividends12m = state.dividends.filter(
      (d) => d.payDate >= cutoff && d.payDate <= today,
    );
    const fallbackFx =
      marketUsdBrl && D(marketUsdBrl).gt(ZERO) ? D(marketUsdBrl) : null;
    const byTicker = new Map<string, { ticker: string; total: Decimal }>();
    for (const d of dividends12m) {
      const asset = state.assets.find((a) => a.id === d.assetId);
      const ticker = asset?.ticker ?? '—';
      let amountBrl = D(d.netAmount);
      const isUsd = d.currency === 'USD' || asset?.currency === 'USD';
      if (isUsd) {
        const eventFx =
          d.fxRateToBrl && D(d.fxRateToBrl).gt(ZERO) ? D(d.fxRateToBrl) : null;
        const quoteFxRaw = asset
          ? market.context.quotes[asset.ticker]?.fxUsdBrl
          : undefined;
        const quoteFx =
          quoteFxRaw && D(quoteFxRaw).gt(ZERO) ? D(quoteFxRaw) : null;
        const fx = eventFx ?? quoteFx ?? fallbackFx;
        if (!fx) continue;
        amountBrl = amountBrl.times(fx);
      }
      const existing = byTicker.get(ticker) ?? { ticker, total: ZERO };
      existing.total = existing.total.plus(amountBrl);
      byTicker.set(ticker, existing);
    }
    const entries = [...byTicker.values()].sort((a, b) => b.total.cmp(a.total));
    const total = entries.reduce((acc, e) => acc.plus(e.total), ZERO);
    return { entries, total };
  }, [state, today, marketUsdBrl, market.context.quotes]);

  const rfVencimentos = React.useMemo(() => {
    if (!state) return [];
    const rows: Array<{
      ticker: string;
      name?: string;
      maturityDate: string;
      daysRemaining: number;
      marketValue: DecimalString;
    }> = [];
    for (const position of portfolioPositions) {
      if (position.assetClass !== 'FIXED_INCOME') continue;
      const asset = state.assets.find((a) => a.id === position.assetId);
      const maturityDate = asset?.fixedIncomeSpec?.maturityDate;
      if (!maturityDate) continue;
      rows.push({
        ticker: position.ticker,
        name: asset?.name,
        maturityDate,
        daysRemaining: daysBetweenCivilDates(today, maturityDate),
        marketValue: position.marketValue,
      });
    }
    rows.sort((a, b) => a.daysRemaining - b.daysRemaining);
    return rows;
  }, [portfolioPositions, state, today]);

  // ========================================================================
  // Renderização condicional por aba
  // ========================================================================

  if (portfolio.isLoading) {
    return (
      <div data-testid="evolution-loading" className="space-y-4">
        <div className="space-y-1.5">
          <div className="h-7 w-36 animate-pulse rounded bg-muted" />
          <div className="h-4 w-80 animate-pulse rounded bg-muted" />
        </div>
        <KpiSkeleton count={4} />
        <ChartSkeleton className="h-96" />
      </div>
    );
  }

  if (!evaluation || !state) {
    return (
      <EmptyState
        title="Não foi possível carregar a evolução"
        description="Revise os dados da carteira ou recarregue a página para tentar novamente."
        icon={LineChart}
        data-testid="evolution-unavailable"
      />
    );
  }

  const isEmpty =
    state.orders.length === 0 &&
    state.dividends.length === 0 &&
    state.cashLedger.length === 0 &&
    state.piggyBankEntries.length === 0;

  if (isEmpty) {
    return (
      <div className="space-y-5">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
            Evolução
          </h1>
          <p className="text-sm text-muted-foreground">
            Acompanhe o crescimento dos aportes e a bola de neve dos proventos.
          </p>
        </header>
        <EmptyState
          title="Sem histórico de evolução"
          description="Registre aportes ou proventos para visualizar a evolução mensal da carteira."
          icon={LineChart}
          data-testid="evolution-empty-state"
        />
      </div>
    );
  }

  const TAB_LABELS: Record<EvolucaoTab, string> = {
    retornos: 'Passado & Retornos',
    composicao: 'Presente & Composição',
    projecoes: 'Futuro & Projeções',
  };

  return (
    <div data-testid="evolution-page" className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
          Evolução
        </h1>
        <p className="text-sm text-muted-foreground">
          Aporte líquido acumulado do bolso versus proventos mensais ao longo do
          tempo.
        </p>
      </header>

      {/* Selector de sub-abas (sincronizado com ?tab= via onTabChange) */}
      <div
        role="group"
        aria-label="Sub-abas de Evolução"
        className="flex flex-wrap items-center gap-1.5"
      >
        {(['retornos', 'composicao', 'projecoes'] as EvolucaoTab[]).map(
          (tabId) => {
            const active = tab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                aria-pressed={active}
                data-testid={`evolution-tab-${tabId}`}
                onClick={() => onTabChange(tabId)}
                className={cn(
                  'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                )}
              >
                {TAB_LABELS[tabId]}
              </button>
            );
          },
        )}
      </div>

      {tab === 'retornos' && (
        <EvolutionReturnsTab
          dailyCurve={dailyCurve}
          stats={stats}
          income={income}
          period={period}
          setPeriod={setPeriod}
          filteredEvolution={filteredEvolution}
          curveView={curveView}
          setCurveView={setCurveView}
          benchmarkId={benchmarkId}
          setBenchmarkId={setBenchmarkId}
          realMode={realMode}
          setRealMode={setRealMode}
          liveSeriesStatus={liveSeries.status}
          demoMode={demoMode}
          isEssential={isEssential}
          periodOptions={PERIOD_OPTIONS}
          benchmarkOptions={BENCHMARK_OPTIONS}
          benchmarkSourceLabels={BENCHMARK_SOURCE_LABELS}
        />
      )}

      {tab === 'composicao' && (
        <EvolutionCompositionTab
          dailyCurve={dailyCurve}
          concentration={concentration}
          liquidityMap={liquidityMap}
          rendaOrigem={rendaOrigem}
        />
      )}

      {tab === 'projecoes' && (
        <EvolutionProjectionsTab
          entries={income.entries}
          rfVencimentos={rfVencimentos}
          totalEquity={evaluation?.summary.totalEquity}
          monthlyPassiveIncomeRunRate={
            evaluation?.summary.monthlyPassiveIncomeRunRate
          }
        />
      )}
    </div>
  );
}
