'use client';

import * as React from 'react';
import Link from 'next/link';

import { AllocationComparisonChart } from '@/components/charts/AllocationComparisonChart';
import { GoalDeficitBarChart } from '@/components/charts/GoalDeficitBarChart';
import {
  clampPct,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import type {
  AllocationChartItem,
  GoalDeficitItem,
} from '@/components/charts/chart-types';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { AddAssetDialog } from '@/components/market/AddAssetDialog';
import { WelcomeGate } from '@/components/onboarding/WelcomeGate';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import {
  ChartSkeleton,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/shared/Skeletons';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { AlertTriangle, Plus } from 'lucide-react';

import { PositionsTable } from './PositionsTable';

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
  const state = portfolio.state;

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

  if (
    !portfolio.isLoading &&
    !portfolio.isDemoMode &&
    !onboardingDone &&
    state &&
    state.assets.length === 0 &&
    state.orders.length === 0 &&
    state.cashLedger.length === 0 &&
    !state.challenge.enabled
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

  const goalDeficitItems: GoalDeficitItem[] = positions.map((position) => {
    const progress = toOptionalChartNumber(position.goalProgressPct) ?? 0;
    return {
      ticker: position.ticker,
      remainingToGoal: toOptionalChartNumber(position.remainingToGoalAmount) ?? 0,
      remainingPct: clampPct(100 - progress),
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

      <section aria-label="Indicadores principais">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            testId="kpi-patrimonio"
            title="Patrimônio Atual"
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
            title="Retorno Total"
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
          <KpiCard
            testId="kpi-caixinha"
            title="Saldo em Caixinha"
            tooltip="Dinheiro disponível aguardando alocação ou reserva de oportunidade dentro da carteira."
            value={<MoneyValue value={summary.cashBalance} kind="currency" />}
          />
          <KpiCard
            testId="kpi-aporte-liquido"
            title="Aporte Líquido do Bolso"
            tooltip="Aportes externos menos retiradas: quanto dinheiro novo entrou na carteira desde o início."
            value={
              <MoneyValue value={summary.netExternalCashFlow} kind="currency" />
            }
          />
          <KpiCard
            testId="kpi-proventos"
            title="Proventos Líquidos Acumulados"
            tooltip="Total líquido de dividendos, JCP e rendimentos de FIIs recebidos e creditados na carteira."
            value={
              <MoneyValue value={summary.totalNetDividends} kind="currency" />
            }
          />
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
          <KpiCard
            testId="kpi-metas"
            title="Progresso das Metas (%)"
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
            A soma dos pesos-meta difere de 100%. Revise a distribuição planejada.
          </p>
        ) : null}
      </section>

      <section aria-label="Gráficos da carteira">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface p-4">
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
          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-foreground">
                Metas por ativo
              </h2>
              <p className="text-xs text-muted-foreground">
                Distância restante até a meta de cada posição.
              </p>
            </div>
            <GoalDeficitBarChart items={goalDeficitItems} />
          </div>
        </div>
      </section>

      <section aria-label="Posições da carteira" className="space-y-3">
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

      {watchlist.length > 0 ? (
        <section aria-label="Watchlist" className="space-y-3">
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
