'use client';

import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';

import {
  clampPct,
  formatCompactCurrency,
  formatCompactNumber,
  toChartNumber,
} from './chart-format';
import type { GoalDeficitItem } from './chart-types';

export type GoalDeficitDisplayMode = 'value' | 'shares' | 'both';

export type GoalDeficitChartItem = GoalDeficitItem & {
  /** Remaining shares to reach the goal (when available). */
  remainingShares?: number | null;
};

export interface GoalDeficitBarChartImplProps {
  items: GoalDeficitChartItem[];
  /** Display mode: money (R$), shares (cotas) or both. Defaults to value. */
  displayMode?: GoalDeficitDisplayMode;
}

interface GoalDatum {
  ticker: string;
  remainingToGoal: number;
  remainingPct: number;
  remainingShares: number;
}

type GoalTooltipProps = Pick<
  TooltipContentProps<number | string, string>,
  'active' | 'payload'
> & {
  displayMode?: GoalDeficitDisplayMode;
};

function GoalDeficitTooltip({
  active,
  payload,
  displayMode = 'value',
}: GoalTooltipProps) {
  const { isZenMode } = useZenMode();
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  const datum = entry?.payload as GoalDatum | undefined;
  if (!datum) return null;

  const showValue = !isZenMode && (displayMode === 'value' || displayMode === 'both');
  const showShares =
    !isZenMode && (displayMode === 'shares' || displayMode === 'both');

  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-foreground">{datum.ticker}</p>
      <div className="mt-1.5 space-y-1 text-muted-foreground">
        {showValue ? (
          <div className="flex items-center justify-between gap-4">
            <span>Quanto falta para a meta</span>
            <MoneyValue
              value={datum.remainingToGoal}
              kind="currency"
              className="font-medium text-foreground"
            />
          </div>
        ) : null}
        {showShares ? (
          <div className="flex items-center justify-between gap-4">
            <span>Cotas restantes</span>
            <MoneyValue
              value={datum.remainingShares}
              kind="quantity"
              minimumFractionDigits={0}
              maximumFractionDigits={2}
              className="font-medium text-foreground"
            />
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <span>% restante</span>
          <MoneyValue
            value={datum.remainingPct}
            kind="percent"
            sensitive={false}
            minimumFractionDigits={1}
            maximumFractionDigits={1}
            className="font-medium text-foreground"
          />
        </div>
        {isZenMode ? (
          <p className="pt-0.5 text-[11px]">
            Valores monetários e quantidades ocultos pelo Modo Zen
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function GoalDeficitBarChartImpl({
  items,
  displayMode = 'value',
}: GoalDeficitBarChartImplProps) {
  const { isZenMode } = useZenMode();

  const data = React.useMemo<GoalDatum[]>(
    () =>
      items.map((item) => ({
        ticker: item.ticker,
        remainingToGoal: Math.max(0, toChartNumber(item.remainingToGoal)),
        remainingPct: clampPct(toChartNumber(item.remainingPct)),
        remainingShares: Math.max(
          0,
          toChartNumber(item.remainingShares ?? 0),
        ),
      })),
    [items],
  );

  if (data.length === 0) {
    return (
      <div
        data-testid="goal-deficit-chart-empty"
        className="flex h-72 items-center justify-center rounded-xl border border-dashed border-border bg-surface/60 p-6 text-sm text-muted-foreground"
      >
        Defina metas por ativo para visualizar o quanto falta.
      </div>
    );
  }

  const chartHeight = Math.max(220, data.length * 34 + 56);

  if (isZenMode) {
    return (
      <div
        data-testid="goal-deficit-chart"
        data-zen-mode="true"
        data-goal-display="zen"
        className="space-y-2"
      >
        <p className="text-sm font-medium text-foreground">
          Quanto falta para a meta (% restante)
        </p>
        <div className="w-full" style={{ height: chartHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 4, right: 20, bottom: 4, left: 4 }}
              accessibilityLayer={false}
            >
              <CartesianGrid
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
                horizontal={false}
              />
              <XAxis
                type="number"
                tickFormatter={(value: number) =>
                  `${formatCompactNumber(Number(value))}%`
                }
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                allowDecimals={false}
              />
              <YAxis
                type="category"
                dataKey="ticker"
                width={64}
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ fill: 'var(--bg-surface)', opacity: 0.4 }}
                content={(props) => (
                  <GoalDeficitTooltip
                    active={props.active}
                    payload={props.payload}
                  />
                )}
              />
              <Bar
                dataKey="remainingPct"
                name="% restante para a meta"
                fill="var(--chart-2)"
                radius={[0, 4, 4, 0]}
                barSize={18}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Modo Zen ativo: valores em reais e quantidades substituídos por
          percentual restante e máscara R$ •••••.
        </p>
      </div>
    );
  }

  const showValue = displayMode === 'value' || displayMode === 'both';
  const showShares = displayMode === 'shares' || displayMode === 'both';
  const title =
    displayMode === 'shares'
      ? 'Quanto falta para a meta (cotas)'
      : displayMode === 'both'
        ? 'Quanto falta para a meta (R$ e cotas)'
        : 'Quanto falta para a meta (R$)';

  return (
    <div
      data-testid="goal-deficit-chart"
      data-zen-mode="false"
      data-goal-display={displayMode}
      className="space-y-2"
    >
      <p className="text-sm font-medium text-foreground">{title}</p>
      <div className="w-full" style={{ height: chartHeight }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 20, bottom: 4, left: 4 }}
            accessibilityLayer={false}
          >
            <CartesianGrid
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              horizontal={false}
            />
            {showValue ? (
              <XAxis
                xAxisId="value"
                type="number"
                orientation="bottom"
                tickFormatter={(value: number) =>
                  formatCompactCurrency(Number(value))
                }
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                allowDecimals={false}
              />
            ) : null}
            {showShares ? (
              <XAxis
                xAxisId="shares"
                type="number"
                orientation={displayMode === 'both' ? 'top' : 'bottom'}
                tickFormatter={(value: number) =>
                  formatCompactNumber(Number(value))
                }
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                allowDecimals={false}
              />
            ) : null}
            <YAxis
              type="category"
              dataKey="ticker"
              width={64}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              cursor={{ fill: 'var(--bg-surface)', opacity: 0.4 }}
              content={(props) => (
                <GoalDeficitTooltip
                  active={props.active}
                  payload={props.payload}
                  displayMode={displayMode}
                />
              )}
            />
            {showValue ? (
              <Bar
                xAxisId="value"
                dataKey="remainingToGoal"
                name="Quanto falta para a meta (R$)"
                fill="var(--chart-2)"
                radius={[0, 4, 4, 0]}
                barSize={displayMode === 'both' ? 12 : 18}
                isAnimationActive={false}
              />
            ) : null}
            {showShares ? (
              <Bar
                xAxisId="shares"
                dataKey="remainingShares"
                name="Quanto falta para a meta (cotas)"
                fill="var(--chart-4)"
                radius={[0, 4, 4, 0]}
                barSize={displayMode === 'both' ? 12 : 18}
                isAnimationActive={false}
              />
            ) : null}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
