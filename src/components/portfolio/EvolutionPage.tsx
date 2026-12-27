'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { LineChart } from 'lucide-react';

import { DividendCalendar } from '@/components/calendar/DividendCalendar';
import {
  buildConfirmedEntries,
  buildProjectedEntries,
  medianPerUnitLast12m,
  type ProjectedAssetInput,
} from '@/components/calendar/dividend-estimates';
import { EvolutionChart } from '@/components/charts/EvolutionChart';
import {
  formatMonthLong,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EmptyState } from '@/components/shared/EmptyState';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { ChartSkeleton, KpiSkeleton } from '@/components/shared/Skeletons';
import { cn } from '@/lib/utils';
import { getTodayCivilDateSaoPaulo } from '@/lib/finance/decimal';
import type { DividendEvent } from '@/lib/domain/types';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';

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
  const { portfolio, evaluation } = useAppWorkspace();
  const state = portfolio.state;
  const [period, setPeriod] = React.useState<PeriodId>('Tudo');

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
    state.orders.length === 0 && state.dividends.length === 0;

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
            {stats.bestMonth ? (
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
