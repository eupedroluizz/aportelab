'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, Plus, X } from 'lucide-react';

import { AllocationComparisonChart } from '@/components/charts/AllocationComparisonChart';
import { GoalDeficitBarChart } from '@/components/charts/GoalDeficitBarChart';
import type {
  GoalDeficitChartItem,
  GoalDeficitDisplayMode,
} from '@/components/charts/GoalDeficitBarChartImpl';
import {
  clampPct,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import type { AllocationChartItem } from '@/components/charts/chart-types';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { AddAssetDialog } from '@/components/market/AddAssetDialog';
import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { WelcomeGate } from '@/components/onboarding/WelcomeGate';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge, STATUS_BADGE_CONFIG } from '@/components/shared/StatusBadge';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import {
  ChartSkeleton,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/shared/Skeletons';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { HomeGoalDisplay, UiPreferences, AssetClass } from '@/lib/domain/types';
import { PositionsTable } from './PositionsTable';
import type { PositionSnapshot } from '@/lib/finance/contracts';

const HOME_CLASS_FILTER_OPTIONS: readonly { id: 'ALL' | AssetClass; label: string }[] = [
  { id: 'ALL', label: 'Todas as classes' },
  { id: 'STOCK', label: 'Ações' },
  { id: 'FII', label: 'FIIs' },
  { id: 'ETF', label: 'ETFs' },
  { id: 'BDR', label: 'BDRs' },
  { id: 'FIXED_INCOME', label: 'Renda Fixa' },
  { id: 'FUND', label: 'Fundos' },
  { id: 'INTERNATIONAL', label: 'Internacional' },
  { id: 'CRYPTO', label: 'Cripto' },
];

const HOME_GOAL_DISPLAY_OPTIONS: readonly {
  id: HomeGoalDisplay;
  label: string;
}[] = [
  { id: 'value', label: 'R$' },
  { id: 'shares', label: 'Cotas' },
  { id: 'both', label: 'Ambos' },
];

const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

interface KpiCardProps {
  testId: string;
  title: string;
  tooltip: string;
  value: React.ReactNode;
  footer?: React.ReactNode;
}

function KpiCard({ testId, title, tooltip, value, footer }: KpiCardProps) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-28 flex-col justify-between gap-2 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        <span>{title}</span>
        <EducationalTooltip term={title} description={tooltip} />
      </div>
      <div className="space-y-1">
        <div className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
          {value}
        </div>
        {footer ? (
          <div className="text-xs text-muted-foreground tabular-nums">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}

function HomeClassFilteredPositionsTable({ positions, quotes, assetNames }: {
  positions: PositionSnapshot[];
  quotes?: Record<string, { price?: string | null }>;
  assetNames?: Record<string, string>;
}) {
  const [classFilter, setClassFilter] = React.useState<'ALL' | AssetClass>('ALL');

  const filteredPositions = React.useMemo(() => {
    return positions.filter((pos) => {
      if (classFilter !== 'ALL' && pos.assetClass !== classFilter) {
        return false;
      }
      return true;
    });
  }, [positions, classFilter]);

  const handleClearFilters = () => {
    setClassFilter('ALL');
  };

  const hasActiveFilters = classFilter !== 'ALL';

  return (
    <div className="space-y-3">
      {/* Class filter for Home Dashboard - includes FIXED_INCOME and FUND */}
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <label htmlFor="home-class-filter" className="sr-only">
            Filtrar por classe de ativo
          </label>
          <select
            id="home-class-filter"
            data-testid="home-class-filter"
            className={selectClass}
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value as typeof classFilter)}
          >
            {HOME_CLASS_FILTER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        {hasActiveFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="home-clear-filters-btn"
            onClick={handleClearFilters}
          >
            <X className="size-3.5" />
            Limpar
          </Button>
        ) : null}
      </div>

      {filteredPositions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface/60 p-4 text-center text-sm text-muted-foreground">
          Nenhuma posição corresponde ao filtro selecionado.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredPositions.map((pos) => {
            const name = assetNames?.[pos.assetId];
            const statusConfig = STATUS_BADGE_CONFIG[pos.valuation.status];
            return (
              <Link
                key={pos.assetId}
                href={`/ativos/${encodeURIComponent(pos.ticker)}`}
                data-testid={`home-position-row-${pos.ticker}`}
                className="block rounded-xl border border-border bg-popover p-3 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-foreground">
                        {pos.ticker}
                      </span>
                      <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium">
                        {ASSET_CLASS_LABELS[pos.assetClass]}
                      </span>
                    </div>
                    {name ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                  </div>
                  <StatusBadge status={pos.valuation.status} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <p className="text-muted-foreground">Qtd</p>
                    <MoneyValue value={pos.qty} kind="quantity" className="font-medium text-foreground" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Valor de Mercado</p>
                    <MoneyValue value={pos.marketValue} className="font-medium text-foreground" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">PM</p>
                    <MoneyValue value={pos.averagePrice} className="font-medium text-foreground" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Cotação</p>
                    <MoneyValue value={pos.currentPrice} sensitive={false} className="font-medium text-foreground" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">YoC</p>
                    <MoneyValue value={pos.yieldOnCostPct} kind="percent" sensitive={false} className="font-medium text-foreground" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Progresso Meta</p>
                    <MoneyValue value={pos.goalProgressPct} kind="percent" sensitive={false} className="font-medium text-foreground" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function HomeDashboard() {
  const { portfolio, market, evaluation, onboardingDone } = useAppWorkspace();
  const state = portfolio.state;

  const homeGoalDisplay: HomeGoalDisplay =
    state?.portfolio.uiPreferences?.homeGoalDisplay ?? 'value';

  // Perfil de experiência (Essencial | Intermediário | Completo)
  const { mode: experienceMode } = useExperienceMode();
  const isEssential = experienceMode === 'essential';

  const persistUiPreferences = React.useCallback(
    async (patch: Partial<UiPreferences>) => {
      await portfolio.updatePortfolio((current) => ({
        ...current,
        portfolio: {
          ...current.portfolio,
          uiPreferences: {
            ...current.portfolio.uiPreferences,
            ...patch,
          },
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [portfolio],
  );

  const handleGoalDisplayChange = React.useCallback(
    (display: HomeGoalDisplay) => {
      void persistUiPreferences({ homeGoalDisplay: display });
    },
    [persistUiPreferences],
  );

  const hiddenHomeWidgets = React.useMemo(
    () =>
      new Set<string>(state?.portfolio.uiPreferences?.hiddenHomeWidgets ?? []),
    [state?.portfolio.uiPreferences?.hiddenHomeWidgets],
  );

  const assetNames = React.useMemo(() => {
    const names: Record<string, string> = {};
    if (!state) return names;
    for (const asset of state.assets) {
      if (asset.name) names[asset.id] = asset.name;
    }
    return names;
  }, [state]);

  if (portfolio.isLoading) {
    return (
      <div data-testid="home-loading" className="space-y-4">
        <div className="space-y-1.5">
          <div className="h-7 w-40 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 animate-pulse rounded bg-muted" />
        </div>
        <KpiSkeleton count={7} className="lg:grid-cols-4" />
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartSkeleton />
          <ChartSkeleton />
        </div>
        <TableSkeleton rows={6} columns={6} />
      </div>
    );
  }

  const hasPiggyBankEntries = (state?.piggyBankEntries?.length ?? 0) > 0;
  const hasNonDefaultBanks = Boolean(
    state?.piggyBanks?.some(
      (bank) => bank.scope !== 'INVESTMENT_CASH' && !bank.isDefaultInvestmentCash,
    ),
  );

  if (
    !portfolio.isLoading &&
    !portfolio.isDemoMode &&
    !onboardingDone &&
    state &&
    state.assets.length === 0 &&
    state.orders.length === 0 &&
    state.cashLedger.length === 0 &&
    !state.challenge.enabled &&
    !(hasPiggyBankEntries || hasNonDefaultBanks)
  ) {
    return <WelcomeGate />;
  }

  if (!evaluation || !state) {
    return (
      <EmptyState
        title="Não foi possível carregar a visão geral"
        description="Revise os dados da carteira ou recarregue a página para tentar novamente."
        icon={AlertTriangle}
        data-testid="home-unavailable"
      />
    );
  }

  const { summary, positions, watchlist } = evaluation;

  const allocationItems: AllocationChartItem[] = positions.map((position) => ({
    ticker: position.ticker,
    actualPct: toOptionalChartNumber(position.actualWeightPct) ?? 0,
    targetPct: toOptionalChartNumber(position.targetWeightPct) ?? 0,
  }));

  const goalDeficitItems: GoalDeficitChartItem[] = positions
    .filter((position) => position.goalBasis !== 'NONE')
    .map((position) => {
      const progress = toOptionalChartNumber(position.goalProgressPct) ?? 0;
      return {
        ticker: position.ticker,
        remainingToGoal: toOptionalChartNumber(position.remainingToGoalAmount) ?? 0,
        remainingPct: clampPct(100 - progress),
        remainingShares: toOptionalChartNumber(position.remainingSharesToGoal),
      };
    });

  const goalProgress = clampPct(
    toOptionalChartNumber(summary.overallGoalProgressPct) ?? 0,
  );

  return (
    <div data-testid="home-dashboard" className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
            Visão Geral
          </h1>
          <p className="text-sm text-muted-foreground">
            Patrimônio, critérios de teto e evolução dos seus aportes em um só
            lugar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link
              href="/lancamentos?novo=1"
              data-testid="home-new-contribution-btn"
            >
              <Plus aria-hidden="true" className="size-4" />
              Novo Aporte
            </Link>
          </Button>
          <AddAssetDialog
            trigger={
              <Button type="button" size="sm" data-testid="home-add-asset-btn">
                <Plus aria-hidden="true" className="size-4" />
                Adicionar Ativo
              </Button>
            }
          />
        </div>
      </header>

      {!hiddenHomeWidgets.has('kpis') ? (
        <section
          aria-label="Indicadores principais"
          data-testid="home-widget-kpis"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            testId="kpi-patrimonio"
            title={isEssential ? 'Quanto tenho' : 'Patrimônio Atual'}
            tooltip="Soma do valor de mercado das posições com o saldo disponível em Caixinha."
            value={<MoneyValue value={summary.totalEquity} kind="currency" />}
            footer={
              <span>
                Mercado{' '}
                <MoneyValue value={summary.totalMarketValue} kind="currency" />
              </span>
            }
          />
          <KpiCard
            testId="kpi-retorno-total"
            title={isEssential ? 'Quanto rendeu' : 'Retorno Total'}
            tooltip="Resultado acumulado somando valorização, proventos líquidos e ganhos realizados, em reais e percentual sobre o custo."
            value={
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <MoneyValue
                  value={summary.totalReturnAmount}
                  kind="currency"
                  showSign
                />
                <MoneyValue
                  value={summary.totalReturnPct}
                  kind="percent"
                  sensitive={false}
                  showSign
                  className="text-sm font-medium text-muted-foreground"
                />
              </span>
            }
          />
          {!isEssential && (
            <KpiCard
              testId="kpi-caixinha"
              title="Saldo em Caixinha"
              tooltip="Dinheiro disponível aguardando alocação ou reserva de oportunidade dentro da carteira."
              value={<MoneyValue value={summary.cashBalance} kind="currency" />}
            />
          )}
          {!isEssential && (
            <KpiCard
              testId="kpi-aporte-liquido"
              title="Aporte Líquido do Bolso"
              tooltip="Aportes externos menos retiradas: quanto dinheiro novo entrou na carteira desde o início."
              value={
                <MoneyValue value={summary.netExternalCashFlow} kind="currency" />
              }
            />
          )}
          <KpiCard
            testId="kpi-proventos"
            title={isEssential ? 'Renda mensal estimada' : 'Proventos recebidos'}
            tooltip={isEssential ? 'Renda mensal estimada com base em proventos líquidos' : 'Total líquido de dividendos, JCP e rendimentos de FIIs recebidos e creditados na carteira.'}
            value={
              isEssential
                ? <MoneyValue value={summary.monthlyPassiveIncomeRunRate} kind="currency" />
                : <MoneyValue value={summary.totalNetDividends} kind="currency" />
            }
          />
          {!isEssential && (
            <KpiCard
              testId="kpi-yoc"
              title="YoC"
              tooltip="Yield on Cost: percentual anual de proventos líquidos em relação ao custo do patrimônio investido."
              value={
                <MoneyValue
                  value={summary.portfolioYieldOnCostPct}
                  kind="percent"
                  sensitive={false}
                />
              }
            />
          )}
          <KpiCard
            testId="kpi-metas"
            title={isEssential ? 'Progresso das metas' : 'Progresso das Metas (%)'}
            tooltip="Percentual médio de conclusão das metas financeiras definidas por ativo, ponderado pelo patrimônio."
            value={
              <MoneyValue
                value={summary.overallGoalProgressPct}
                kind="percent"
                sensitive={false}
                minimumFractionDigits={1}
                maximumFractionDigits={1}
              />
            }
            footer={
              <Progress
                value={goalProgress}
                aria-label="Progresso das metas"
                className="mt-1 h-1.5"
              />
            }
          />
        </div>
          {summary.targetWeightWarning ? (
            <p className="mt-2 text-xs text-warning">
              A soma dos pesos-meta difere de 100%. Revise a distribuição
              planejada.
            </p>
          ) : null}
        </section>
      ) : null}

      {!hiddenHomeWidgets.has('allocation') ||
      !hiddenHomeWidgets.has('goal-deficit') ? (
        <section aria-label="Gráficos da carteira">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {!hiddenHomeWidgets.has('allocation') ? (
              <div
                data-testid="home-widget-allocation"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <div className="mb-3">
                  <h2 className="text-sm font-semibold text-foreground">
                    Alocação: real vs meta
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Comparativo percentual por ativo, seguro para o Modo Zen.
                  </p>
                </div>
                <AllocationComparisonChart items={allocationItems} />
              </div>
            ) : null}
            {!hiddenHomeWidgets.has('goal-deficit') ? (
              <div
                data-testid="home-widget-goal-deficit"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Metas por ativo
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Distância restante até a meta de cada posição.
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label="Exibir metas em"
                    className="flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-muted/40 p-1"
                  >
                    {HOME_GOAL_DISPLAY_OPTIONS.map((option) => {
                      const active = homeGoalDisplay === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          data-testid={`home-goal-display-${option.id}`}
                          aria-pressed={active}
                          onClick={() => handleGoalDisplayChange(option.id)}
                          className={
                            active
                              ? 'inline-flex min-h-8 items-center rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
                              : 'inline-flex min-h-8 items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
                          }
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <GoalDeficitBarChart
                  items={goalDeficitItems}
                  displayMode={homeGoalDisplay as GoalDeficitDisplayMode}
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {!hiddenHomeWidgets.has('positions') ? (
        <section
          aria-label="Posições da carteira"
          data-testid="home-widget-positions"
          className="space-y-3"
        >
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Posições em carteira
            </h2>
            <p className="text-xs text-muted-foreground">
              Toque em uma linha para abrir os detalhes e critérios do ativo.
            </p>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {positions.length} {positions.length === 1 ? 'ativo' : 'ativos'}
          </span>
        </div>
        <HomeClassFilteredPositionsTable
          positions={positions}
          quotes={market.quotes}
          assetNames={assetNames}
        />
        </section>
      ) : null}

      {!hiddenHomeWidgets.has('watchlist') && watchlist.length > 0 ? (
        <section
          aria-label="Watchlist"
          data-testid="home-widget-watchlist"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Watchlist</h2>
              <p className="text-xs text-muted-foreground">
                Ativos monitorados fora da carteira, com critérios acompanhados.
              </p>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {watchlist.length} {watchlist.length === 1 ? 'ativo' : 'ativos'}
            </span>
          </div>
          <PositionsTable
            positions={watchlist}
            quotes={market.quotes}
            assetNames={assetNames}
            showFilters={false}
            emptyMessage="Nenhum ativo na watchlist."
          />
        </section>
      ) : null}
    </div>
  );
}