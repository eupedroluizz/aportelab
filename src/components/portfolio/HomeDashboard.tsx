'use client';

import * as React from 'react';
import { AlertTriangle } from 'lucide-react';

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
import { WelcomeGate } from '@/components/onboarding/WelcomeGate';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { useZenMode } from '@/hooks/useZenMode';
import {
  ChartSkeleton,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/shared/Skeletons';
import { Progress } from '@/components/ui/progress';
import type { AssetClass, HomeGoalDisplay, UiPreferences } from '@/lib/domain/types';
import { evaluatePiggyBanks, getTodayCivilDateSaoPaulo } from '@/lib/finance';
import { PositionsTable } from './PositionsTable';

type PatrimonialViewMode = 'consolidated' | 'assets' | 'piggybanks';

const PATRIMONIAL_VIEW_OPTIONS: readonly {
  id: PatrimonialViewMode;
  label: string;
}[] = [
  { id: 'consolidated', label: 'Consolidado (Ativos + Cofrinhos)' },
  { id: 'assets', label: 'Apenas Ativos' },
  { id: 'piggybanks', label: 'Apenas Cofrinhos' },
];

const ASSET_CLASS_META: Record<
  AssetClass,
  { label: string; colorClass: string }
> = {
  STOCK: { label: 'Ações', colorClass: 'bg-sky-500' },
  FII: { label: 'FIIs', colorClass: 'bg-emerald-500' },
  ETF: { label: 'ETFs', colorClass: 'bg-indigo-500' },
  BDR: { label: 'BDRs', colorClass: 'bg-cyan-500' },
  FIXED_INCOME: { label: 'Renda Fixa', colorClass: 'bg-amber-500' },
  FUND: { label: 'Fundos', colorClass: 'bg-violet-500' },
  CRYPTO: { label: 'Cripto', colorClass: 'bg-orange-500' },
  INTERNATIONAL: { label: 'Exterior', colorClass: 'bg-rose-500' },
};

const HOME_GOAL_DISPLAY_OPTIONS: readonly {
  id: HomeGoalDisplay;
  label: string;
}[] = [
  { id: 'value', label: 'R$' },
  { id: 'shares', label: 'Cotas' },
  { id: 'both', label: 'Ambos' },
];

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

export function HomeDashboard() {
  const { portfolio, market, evaluation, onboardingDone } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const [patrimonialView, setPatrimonialView] =
    React.useState<PatrimonialViewMode>('consolidated');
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

  const piggyBanksEval = React.useMemo(() => {
    if (!state) return null;
    try {
      return evaluatePiggyBanks(state, getTodayCivilDateSaoPaulo());
    } catch {
      return null;
    }
  }, [state]);

  if (portfolio.isLoading) {
    return (
      <div data-testid="home-loading" className="space-y-4">
        <div className="space-y-1.5">
          <div className="h-7 w-40 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 animate-pulse rounded bg-muted" />
        </div>
        <KpiSkeleton count={8} className="lg:grid-cols-4" />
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

  // Patrimonial breakdown data (always in BRL)
  const assetsTotalBrl = toOptionalChartNumber(summary.totalMarketValue) ?? 0;
  const piggyBanksTotalBrl = piggyBanksEval
    ? Math.max(0, Number(piggyBanksEval.globalConsolidatedBalanceDecimalString) || 0)
    : Math.max(0, toOptionalChartNumber(summary.cashBalance) ?? 0);
  const consolidatedTotalBrl = assetsTotalBrl + piggyBanksTotalBrl;
  const assetsSharePct =
    consolidatedTotalBrl > 0 ? (assetsTotalBrl / consolidatedTotalBrl) * 100 : 0;
  const piggyBanksSharePct =
    consolidatedTotalBrl > 0
      ? (piggyBanksTotalBrl / consolidatedTotalBrl) * 100
      : 0;

  const classTotalsMap = new Map<AssetClass, number>();
  for (const pos of positions) {
    const val = toOptionalChartNumber(pos.marketValue) ?? 0;
    if (val <= 0) continue;
    classTotalsMap.set(pos.assetClass, (classTotalsMap.get(pos.assetClass) ?? 0) + val);
  }
  const assetClassBreakdown = Array.from(classTotalsMap.entries())
    .map(([assetClass, amount]) => ({
      assetClass,
      label: ASSET_CLASS_META[assetClass].label,
      colorClass: ASSET_CLASS_META[assetClass].colorClass,
      amount,
      pct: assetsTotalBrl > 0 ? (amount / assetsTotalBrl) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const activePiggyBanksBreakdown = (piggyBanksEval?.activePiggyBanks ?? [])
    .map((pb) => {
      const amount = Math.max(0, Number(pb.balanceDecimalString) || 0);
      return {
        id: pb.piggyBank.id,
        name: pb.piggyBank.name,
        scope: pb.scope,
        amount,
        pct: piggyBanksTotalBrl > 0 ? (amount / piggyBanksTotalBrl) * 100 : 0,
      };
    })
    .filter((pb) => pb.amount > 0)
    .sort((a, b) => b.amount - a.amount);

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
      </header>

      {!hiddenHomeWidgets.has('kpis') ? (
        <section
          aria-label="Indicadores principais"
          data-testid="home-widget-kpis"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Patrimônio Total */}
            <KpiCard
              testId="kpi-patrimonio"
              title={isEssential ? 'Quanto tenho' : 'Patrimônio Total'}
              tooltip="Soma do valor de mercado das posições com o saldo disponível em Caixinha."
              value={<MoneyValue value={summary.totalEquity} kind="currency" />}
              footer={<span>Ativos + Caixinha</span>}
            />
            {/* 2. Valor em Ativos */}
            <KpiCard
              testId="kpi-valor-em-ativos"
              title="Valor em Ativos"
              tooltip="Valor de mercado hoje das posições (exclui Caixinha)."
              value={<MoneyValue value={summary.totalMarketValue} kind="currency" />}
              footer={<span>Valor de mercado hoje</span>}
            />
            {/* 3. Valor Investido */}
            <KpiCard
              testId="kpi-valor-investido"
              title="Valor Investido"
              tooltip="Custo aplicado nos ativos (base fiscal)."
              value={<MoneyValue value={summary.totalFiscalCostBasis} kind="currency" />}
              footer={<span>Custo aplicado nos ativos</span>}
            />
            {/* 4. Saldo em Caixinha */}
            <KpiCard
              testId="kpi-caixinha"
              title="Saldo em Caixinha"
              tooltip="Disponível p/ próximos aportes."
              value={<MoneyValue value={summary.cashBalance} kind="currency" />}
              footer={<span>Disponível p/ próximos aportes</span>}
            />
            {/* 5. Retorno Total */}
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
                    sensitive={true}
                    showSign
                    className="text-sm font-medium text-muted-foreground"
                  />
                </span>
              }
            />
            {/* 6. Proventos Recebidos */}
            <KpiCard
              testId="kpi-proventos"
              title={isEssential ? 'Renda mensal estimada' : 'Proventos Recebidos'}
              tooltip={isEssential ? 'Renda mensal estimada com base em proventos líquidos' : 'Total líquido de dividendos, JCP e rendimentos de FIIs recebidos e creditados na carteira.'}
              value={
                isEssential
                  ? <MoneyValue value={summary.monthlyPassiveIncomeRunRate} kind="currency" />
                  : <MoneyValue value={summary.totalNetDividends} kind="currency" />
              }
            />
            {/* 7. Yield on Cost (YoC) */}
            <KpiCard
              testId="kpi-yoc"
              title="Yield on Cost (YoC)"
              tooltip="Percentual anual de proventos líquidos em relação ao custo do patrimônio investido."
              value={
                <MoneyValue
                  value={summary.portfolioYieldOnCostPct}
                  kind="percent"
                  sensitive={true}
                />
              }
            />
            {/* 8. Progresso das Metas */}
            <KpiCard
              testId="kpi-metas"
              title={isEssential ? 'Progresso das metas' : 'Progresso das Metas (%)'}
              tooltip="Percentual médio de conclusão das metas financeiras definidas por ativo, ponderado pelo patrimônio."
              value={
                <MoneyValue
                  value={summary.overallGoalProgressPct}
                  kind="percent"
                  sensitive={true}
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

      <section
        aria-label="Distribuição patrimonial"
        data-testid="home-patrimonial-chart"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Distribuição do Patrimônio
            </h2>
            <p className="text-xs text-muted-foreground">
              Compare ativos investidos, classes da carteira e cofrinhos sem misturar a rentabilidade.
            </p>
          </div>
          <div
            role="group"
            aria-label="Modo de visualização do patrimônio"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-surface-muted/40 p-1"
          >
            {PATRIMONIAL_VIEW_OPTIONS.map((option) => {
              const active = patrimonialView === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`home-patrimonial-mode-${option.id}`}
                  aria-pressed={active}
                  onClick={() => setPatrimonialView(option.id)}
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

        {patrimonialView === 'consolidated' ? (
          <div data-testid="home-patrimonial-consolidated" className="space-y-3">
            <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-muted">
              {zenMode ? (
                <div className="h-full w-full bg-muted-foreground/20" />
              ) : consolidatedTotalBrl > 0 ? (
                <>
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${assetsSharePct.toFixed(2)}%` }}
                    title="Ativos Investidos"
                  />
                  <div
                    className="h-full bg-amber-500 transition-all"
                    style={{ width: `${piggyBanksSharePct.toFixed(2)}%` }}
                    title="Cofrinhos e Caixinha"
                  />
                </>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-muted/30 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="size-3 shrink-0 rounded-sm bg-primary" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-medium text-foreground">Ativos Investidos</p>
                    <p className="text-[11px] text-muted-foreground">Posições da carteira</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    <MoneyValue value={assetsTotalBrl.toFixed(2)} kind="currency" />
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    <MoneyValue value={assetsSharePct.toFixed(1)} kind="percent" sensitive />
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-muted/30 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="size-3 shrink-0 rounded-sm bg-amber-500" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-medium text-foreground">Cofrinhos &amp; Caixinha</p>
                    <p className="text-[11px] text-muted-foreground">Reservas e saldo disponível</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    <MoneyValue value={piggyBanksTotalBrl.toFixed(2)} kind="currency" />
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    <MoneyValue value={piggyBanksSharePct.toFixed(1)} kind="percent" sensitive />
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {patrimonialView === 'assets' ? (
          <div data-testid="home-patrimonial-assets" className="space-y-2.5">
            {assetClassBreakdown.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhum ativo com valor de mercado registrado no momento.
              </p>
            ) : (
              assetClassBreakdown.map((item) => (
                <div key={item.assetClass} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <span
                        className={`size-2.5 shrink-0 rounded-sm ${item.colorClass}`}
                        aria-hidden="true"
                      />
                      {item.label}
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <MoneyValue
                        value={item.amount.toFixed(2)}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                      <MoneyValue
                        value={item.pct.toFixed(1)}
                        kind="percent"
                        sensitive
                        className="text-muted-foreground"
                      />
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all ${zenMode ? 'bg-muted-foreground/20' : item.colorClass}`}
                      style={{ width: zenMode ? '0%' : `${clampPct(item.pct)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        {patrimonialView === 'piggybanks' ? (
          <div data-testid="home-patrimonial-piggybanks" className="space-y-2.5">
            {activePiggyBanksBreakdown.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhum cofrinho com saldo positivo no momento.
              </p>
            ) : (
              activePiggyBanksBreakdown.map((pb) => (
                <div key={pb.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <span
                        className={`size-2.5 shrink-0 rounded-sm ${pb.scope === 'INVESTMENT_CASH' ? 'bg-primary' : 'bg-amber-500'}`}
                        aria-hidden="true"
                      />
                      {pb.name}
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <MoneyValue
                        value={pb.amount.toFixed(2)}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                      <MoneyValue
                        value={pb.pct.toFixed(1)}
                        kind="percent"
                        sensitive
                        className="text-muted-foreground"
                      />
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all ${zenMode ? 'bg-muted-foreground/20' : pb.scope === 'INVESTMENT_CASH' ? 'bg-primary' : 'bg-amber-500'}`}
                      style={{ width: zenMode ? '0%' : `${clampPct(pb.pct)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}
      </section>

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
        <PositionsTable
          positions={positions}
          quotes={market.quotes}
          assetNames={assetNames}
          showFilters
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