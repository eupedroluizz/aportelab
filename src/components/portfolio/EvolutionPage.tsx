'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { AlertCircle, CheckCircle2, LineChart, Loader2 } from 'lucide-react';

import { DividendCalendar } from '@/components/calendar/DividendCalendar';
import {
  buildConfirmedEntries,
  buildProjectedEntries,
  medianPerUnitLast12m,
  type ProjectedAssetInput,
} from '@/components/calendar/dividend-estimates';
import { DripSimulator } from '@/components/charts/DripSimulator';
import { EvolutionChart } from '@/components/charts/EvolutionChart';
import {
  LightweightEquityChart,
  type DailyCurveView,
} from '@/components/charts/LightweightEquityChart';
import {
  formatMonthLong,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { EmptyState } from '@/components/shared/EmptyState';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { ChartSkeleton, KpiSkeleton } from '@/components/shared/Skeletons';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { cn } from '@/lib/utils';
import { buildDailyEquityCurve } from '@/lib/finance/daily-curve';
import { getTodayCivilDateSaoPaulo } from '@/lib/finance/decimal';
import { B3_TICKER_REGEX, normalizeB3Ticker } from '@/lib/domain/constants';
import type { DividendEvent, AssetClass } from '@/lib/domain/types';
import type { AssetHistorySeries, BcbSeriesPoint } from '@/lib/market/contracts';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';

type BenchmarkId = 'cdi' | 'ibov' | 'ipca';

interface LiveSeriesState {
  status: 'idle' | 'loading' | 'ready' | 'fallback';
  range: '1y';
  cdiDaily?: BcbSeriesPoint[];
  ibovDaily?: BcbSeriesPoint[];
  ipcaMonthly?: BcbSeriesPoint[];
  historyByTicker?: Record<string, AssetHistorySeries>;
}

/** 5-minute in-memory session cache for live macro/history fetches. */
const LIVE_SERIES_CACHE = new Map<string, { data: unknown; t: number }>();
const LIVE_SERIES_CACHE_TTL_MS = 5 * 60 * 1000;

function isRendaVariavelAssetClass(assetClass: AssetClass): boolean {
  // RV/variables: B3-quoted equities (STOCK, FII, ETF, BDR). Fixed income,
  // funds and crypto use dedicated data paths, not market history.
  return assetClass === 'STOCK' || assetClass === 'FII' || assetClass === 'ETF' || assetClass === 'BDR';
}

async function fetchJson<T>(key: string, url: string, signal: AbortSignal): Promise<T | null> {
  const cached = LIVE_SERIES_CACHE.get(key);
  if (cached && Date.now() - cached.t < LIVE_SERIES_CACHE_TTL_MS) {
    return cached.data as T;
  }
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    LIVE_SERIES_CACHE.set(key, { data, t: Date.now() });
    return data;
  } catch {
    return null;
  }
}

const BENCHMARK_OPTIONS: readonly { id: BenchmarkId; label: string }[] = [
  { id: 'cdi', label: 'CDI' },
  { id: 'ibov', label: 'IBOV' },
  { id: 'ipca', label: 'IPCA' },
];

const BENCHMARK_SOURCE_LABELS: Record<string, string> = {
  PROVIDED_SERIES: 'série oficial',
  MACRO_FALLBACK: 'indicador macro',
  SYNTHETIC_FALLBACK: 'fallback sintético anualizado',
};

type PeriodId = '1M' | '6M' | '1A' | '5A' | 'Tudo';

interface PeriodOption {
  id: PeriodId;
  months: number | null;
}

const PERIOD_OPTIONS: readonly PeriodOption[] = [
  { id: '1M', months: 1 },
  { id: '6M', months: 6 },
  { id: '1A', months: 12 },
  { id: '5A', months: 60 },
  { id: 'Tudo', months: null },
];

function monthIndex(month: string): number {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) return 0;
  return Number(match[1]) * 12 + (Number(match[2]) - 1);
}

function filterEvolution(
  points: MonthlyEvolutionPoint[],
  option: PeriodOption,
): MonthlyEvolutionPoint[] {
  const sorted = [...points].sort((a, b) => a.month.localeCompare(b.month));
  if (option.months === null || sorted.length === 0) return sorted;
  const latest = sorted[sorted.length - 1];
  if (!latest) return sorted;
  const latestIndex = monthIndex(latest.month);
  const cutoff = latestIndex - (option.months - 1);
  return sorted.filter((point) => monthIndex(point.month) >= cutoff);
}

export function EvolutionPage() {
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

  React.useEffect(() => {
    if (demoMode) {
      setLiveSeries({ status: 'idle', range: '1y' });
      return;
    }
    if (!state || !tickerKey) {
      // Ainda cargando — mantém o fallback desligado até os dados chegarem.
      setLiveSeries({ status: 'idle', range: '1y' });
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const tickers = tickerKey.split(',').filter(Boolean);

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
  }, [demoMode, tickerKey, state]);

  const dailyCurve = React.useMemo(
    () =>
      state
        ? buildDailyEquityCurve(state, market.context, {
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
    if (!state) {
      return { monthly: new Decimal(0), hasEstimate: false, entries: [] };
    }
    const tickerOf = (assetId: string) =>
      state.assets.find((item) => item.id === assetId)?.ticker ?? '—';
    const classOf = (assetId: string) =>
      state.assets.find((item) => item.id === assetId)?.assetClass;
    const confirmed = buildConfirmedEntries(state.dividends, tickerOf, classOf);

    const dividendsByAsset = new Map<string, DividendEvent[]>();
    for (const dividend of state.dividends) {
      const list = dividendsByAsset.get(dividend.assetId) ?? [];
      list.push(dividend);
      dividendsByAsset.set(dividend.assetId, list);
    }
    const qtyByAsset = new Map<string, string>(
      (evaluation?.positions ?? []).map((position) => [
        position.assetId,
        position.qty,
      ]),
    );

    let monthly = new Decimal(0);
    let hasEstimate = false;
    const projectedInputs: ProjectedAssetInput[] = [];
    for (const [assetId, dividends] of dividendsByAsset.entries()) {
      const qty = qtyByAsset.get(assetId) ?? '0';
      const medianPerUnit = medianPerUnitLast12m(dividends, today);
      if (medianPerUnit) {
        try {
          const qtyDecimal = new Decimal(qty);
          if (qtyDecimal.gt(0)) {
            const amount = qtyDecimal.times(medianPerUnit);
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
        assetId,
        ticker: tickerOf(assetId),
        qty,
        dividends,
        assetClass: classOf(assetId),
      });
    }

    const projected = buildProjectedEntries(projectedInputs, confirmed, today);
    return {
      monthly: monthly.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      hasEstimate,
      entries: [...confirmed, ...projected],
    };
  }, [state, evaluation]);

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

      <section aria-label="Resumo da evolução">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          <div
            data-testid="evolution-kpi-total-contribuido"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              Total Aportado Líquido
            </p>
            <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
              <MoneyValue value={stats.totalContributed} kind="currency" />
            </p>
          </div>
          <div
            data-testid="evolution-kpi-proventos"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              Proventos Acumulados
            </p>
            <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
              <MoneyValue value={stats.cumulativeDividends} kind="currency" />
            </p>
          </div>
          <div
            data-testid="evolution-kpi-media-mensal"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              Média Mensal de Proventos
            </p>
            <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
              <MoneyValue
                value={stats.averageMonthly}
                kind="currency"
              />
            </p>
          </div>
          <div
            data-testid="evolution-kpi-melhor-mes"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">Melhor Mês</p>
            <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
              {stats.bestMonth && stats.bestValue !== null && stats.bestValue > 0 ? (
                <MoneyValue value={stats.bestValue} kind="currency" />
              ) : (
                '—'
              )}
            </p>
            {stats.bestMonth && stats.bestValue !== null && stats.bestValue > 0 ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatMonthLong(stats.bestMonth.month)}
              </p>
            ) : null}
          </div>
          <div
            data-testid="evolution-kpi-renda-estimada"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <p className="flex flex-wrap items-center gap-1 text-xs font-medium text-muted-foreground">
              <span>Renda Mensal Estimada</span>
              <GlossaryHelp termKey="renda_mensal_estimada" />
            </p>
            <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
              <MoneyValue
                value={income.hasEstimate ? income.monthly.toFixed(2) : null}
                placeholder="—"
              />
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {income.hasEstimate
                ? 'Qtd atual × valor típico por cota dos últimos 12 meses. Estimativa matemática com base no histórico recente.'
                : 'Sem histórico de proventos + posição para estimar.'}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Evolução mensal
            </h2>
            <p className="text-xs text-muted-foreground">
              Selecione o período para ajustar a janela do gráfico.
            </p>
          </div>
          <div
            role="group"
            aria-label="Período de evolução"
            className="flex flex-wrap items-center gap-1.5"
          >
            {PERIOD_OPTIONS.map((option) => {
              const active = option.id === period;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`evolution-period-${option.id}`}
                  onClick={() => setPeriod(option.id)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                  )}
                >
                  {option.id}
                </button>
              );
            })}
          </div>
        </div>

        {filteredEvolution.length === 0 ? (
          <EmptyState
            title="Sem dados no período"
            description="Escolha outro período para visualizar a evolução."
            icon={LineChart}
          />
        ) : (
          <EvolutionChart data={filteredEvolution} height={340} />
        )}
      </section>

      {dailyCurve ? (
        <>
          <section
            aria-label="Evolução diária da carteira"
            data-testid="evolution-daily-section"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    Curva diária da carteira
                  </h2>
                  {liveSeries.status === 'ready' ? (
                    <span
                      data-testid="evolution-live-badge"
                      className="inline-flex items-center gap-1 rounded-full bg-positive/10 px-2 py-0.5 text-[11px] font-medium text-positive"
                    >
                      <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                      Séries oficiais BCB/Mercado
                    </span>
                  ) : liveSeries.status === 'loading' ? (
                    <span
                      data-testid="evolution-live-badge"
                      className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                    >
                      <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
                      Carregando séries oficiais…
                    </span>
                  ) : (
                    <span
                      data-testid="evolution-live-badge"
                      className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                    >
                      <AlertCircle aria-hidden="true" className="h-3 w-3" />
                      Estimativa offline/Demo
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Preços com carry forward (LOCF), proventos e aportes
                  incorporados, posições ajustadas por desdobramentos. Compare
                  com CDI, IBOV e IPCA em Base 100 ou acompanhe o valor
                  consolidado.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Visão da curva diária"
                  className="flex items-center gap-1.5"
                >
                  <button
                    type="button"
                    aria-pressed={curveView === 'equity'}
                    data-testid="evolution-curve-view-equity"
                    onClick={() => setCurveView('equity')}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      curveView === 'equity'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Valor consolidado
                  </button>
                  <button
                    type="button"
                    aria-pressed={curveView === 'base100'}
                    data-testid="evolution-curve-view-base100"
                    onClick={() => setCurveView('base100')}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      curveView === 'base100'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Base 100
                  </button>
                </div>
                <div
                  role="group"
                  aria-label="Benchmark em Base 100"
                  className="flex items-center gap-1.5"
                >
                  {BENCHMARK_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={benchmarkId === option.id && curveView === 'base100'}
                      data-testid={`evolution-benchmark-${option.id}`}
                      onClick={() => {
                        setBenchmarkId(option.id);
                        setCurveView('base100');
                      }}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        benchmarkId === option.id && curveView === 'base100'
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <LightweightEquityChart
              points={dailyCurve.points}
              view={curveView}
              benchmarkView={benchmarkId}
              showBenchmark
              showReal={realMode}
              height={340}
            />

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>
                Fontes dos benchmarks: CDI{' '}
                {BENCHMARK_SOURCE_LABELS[dailyCurve.metrics.benchmarkSources.cdi]};
                IBOV{' '}
                {BENCHMARK_SOURCE_LABELS[dailyCurve.metrics.benchmarkSources.ibov]};
                IPCA{' '}
                {BENCHMARK_SOURCE_LABELS[dailyCurve.metrics.benchmarkSources.ipca]}.
              </span>
              <span>
                {dailyCurve.metrics.ipcaLagNote}
                {dailyCurve.metrics.officialIpcaUntilLabel
                  ? ` · último mês oficial: ${dailyCurve.metrics.officialIpcaUntilLabel}`
                  : ''}.
              </span>
            </div>
          </section>

          {!isEssential ? (
          <section
            aria-label="Retornos e comparativos"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Retornos e comparativos
                </h2>
                <p className="text-xs text-muted-foreground">
                  TWR (Time-Weighted Return) isola a performance das decisões de
                  investimento; MWR (XIRR) considera o momento dos aportes.
                </p>
              </div>
              <button
                type="button"
                aria-pressed={realMode}
                data-testid="evolution-real-toggle"
                onClick={() => setRealMode((current) => !current)}
                className={cn(
                  'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  realMode
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                )}
              >
                {realMode ? 'Retorno real (IPCA) ativo' : 'Ativar retorno real (IPCA)'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div
                data-testid="evolution-kpi-twr"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <span>TWR acumulado (período)</span>
                  <GlossaryHelp termKey="twr" />
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={dailyCurve.metrics.twrPct}
                    kind="percent"
                    sensitive={false}
                    showSign
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {dailyCurve.metrics.horizonDays} dias corridos de série diária
                </p>
              </div>
              <div
                data-testid="evolution-kpi-mwr"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <span>MWR anualizado (XIRR)</span>
                  <GlossaryHelp termKey="mwr_xirr" />
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={dailyCurve.metrics.mwrAnnualizedPct}
                    kind="percent"
                    sensitive={false}
                    showSign
                    placeholder="—"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {dailyCurve.metrics.mwrAnnualizedPct !== null
                    ? 'Fluxos externos + patrimônio final; anualizado por XIRR.'
                    : `Horizonte mínimo de ${dailyCurve.metrics.minimumXirrHorizonDays} dias para XIRR confiável.`}
                </p>
              </div>
              <div
                data-testid="evolution-kpi-retorno-real"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <span>
                    {realMode ? 'Retorno real (Fisher / IPCA)' : 'Retorno nominal (TWR)'}
                  </span>
                  <GlossaryHelp termKey="retorno_real_ipca" />
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={
                      realMode
                        ? dailyCurve.metrics.realReturnPct
                        : dailyCurve.metrics.twrPct
                    }
                    kind="percent"
                    sensitive={false}
                    showSign
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  IPCA acumulado no período:{' '}
                  <MoneyValue
                    value={dailyCurve.metrics.accumulatedIpcaPct}
                    kind="percent"
                    sensitive={false}
                    showSign
                  />
                </p>
              </div>
              <div
                data-testid="evolution-kpi-benchmarks"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Benchmarks no período
                </p>
                <dl className="mt-2 space-y-1 text-sm tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-xs text-muted-foreground">CDI</dt>
                    <dd className="font-medium">
                      <MoneyValue
                        value={dailyCurve.metrics.cdiPeriodPct}
                        kind="percent"
                        sensitive={false}
                        showSign
                      />
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-xs text-muted-foreground">IBOV</dt>
                    <dd className="font-medium">
                      <MoneyValue
                        value={dailyCurve.metrics.ibovPeriodPct}
                        kind="percent"
                        sensitive={false}
                        showSign
                      />
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-xs text-muted-foreground">IPCA</dt>
                    <dd className="font-medium">
                      <MoneyValue
                        value={dailyCurve.metrics.ipcaPeriodPct}
                        kind="percent"
                        sensitive={false}
                        showSign
                      />
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div
                data-testid="evolution-class-breakdown"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  Composição por classe de ativo
                </h3>
                {dailyCurve.assetClassBreakdown.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Sem posições em ativos para detalhar.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {dailyCurve.assetClassBreakdown.map((item) => (
                      <li
                        key={item.assetClass}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="font-medium">
                          {ASSET_CLASS_LABELS[item.assetClass]}
                        </span>
                        <span className="flex items-baseline gap-3 tabular-nums">
                          <span>
                            <MoneyValue value={item.value} kind="currency" />
                          </span>
                          <span className="w-16 text-right text-xs text-muted-foreground">
                            <MoneyValue
                              value={item.weightPct}
                              kind="percent"
                              sensitive={false}
                            />
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div
                data-testid="evolution-piggybank-breakdown"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  Cofrinhos e reservas
                </h3>
                <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  <div className="rounded-lg border border-border p-2">
                    <dt className="text-xs text-muted-foreground">
                      Cofrinhos pessoais
                    </dt>
                    <dd className="mt-1 font-semibold tabular-nums">
                      <MoneyValue
                        value={dailyCurve.piggyBankBreakdown.totalPersonalBalance}
                        kind="currency"
                      />
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border p-2">
                    <dt className="text-xs text-muted-foreground">
                      Caixa de investimentos
                    </dt>
                    <dd className="mt-1 font-semibold tabular-nums">
                      <MoneyValue
                        value={
                          dailyCurve.piggyBankBreakdown.totalInvestmentCashBalance
                        }
                        kind="currency"
                      />
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border p-2">
                    <dt className="text-xs text-muted-foreground">
                      Rendimento livre em pools
                    </dt>
                    <dd className="mt-1 font-semibold tabular-nums">
                      <MoneyValue
                        value={
                          dailyCurve.piggyBankBreakdown.totalUnallocatedPoolYield
                        }
                        kind="currency"
                      />
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border p-2">
                    <dt className="text-xs text-muted-foreground">
                      Consolidado global
                    </dt>
                    <dd className="mt-1 font-semibold tabular-nums">
                      <MoneyValue
                        value={
                          dailyCurve.piggyBankBreakdown.globalConsolidatedBalance
                        }
                        kind="currency"
                      />
                    </dd>
                  </div>
                </dl>
                {dailyCurve.piggyBankBreakdown.banks.length > 0 ? (
                  <ul className="mt-3 space-y-1.5">
                    {dailyCurve.piggyBankBreakdown.banks.map((bank) => (
                      <li
                        key={bank.piggyBankId}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="truncate text-muted-foreground">
                          {bank.name}
                        </span>
                        <span className="font-medium tabular-nums">
                          <MoneyValue value={bank.balance} kind="currency" />
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </section>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>Projeção de reinvestimento automático (DRIP)</span>
              <GlossaryHelp termKey="drip" />
            </div>
            <DripSimulator initialEquity={evaluation?.summary.totalEquity} />
          </div>
        </>
      ) : null}

      <section
        aria-label="Calendário de proventos"
        data-testid="portfolio-dividend-calendar-section"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            Calendário de Proventos (DOM–SÁB)
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Consolidado da carteira: <strong className="font-medium">Confirmado</strong>{' '}
            = registrado em Lançamentos;{' '}
            <strong className="font-medium">Projetado</strong> = estimativa
            matemática com base no histórico recente (valor típico por cota dos
            últimos 12 meses × quantidade atual, no dia típico de pagamento).
          </p>
        </div>
        <DividendCalendar
          entries={income.entries}
          data-testid="portfolio-dividend-calendar"
        />
      </section>
    </div>
  );
}
