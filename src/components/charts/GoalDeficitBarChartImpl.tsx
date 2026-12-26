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

export interface GoalDeficitBarChartImplProps {
  items: GoalDeficitItem[];
}

interface GoalDatum {
  ticker: string;
  remainingToGoal: number;
  remainingPct: number;
}

type GoalTooltipProps = Pick<TooltipContentProps<number | string, string>, 'active' | 'payload'>;

function GoalDeficitTooltip({ active, payload }: GoalTooltipProps) {
  const { isZenMode } = useZenMode();
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  const datum = entry?.payload as GoalDatum | undefined;
  if (!datum) return null;

  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-foreground">{datum.ticker}</p>
      <div className="mt-1.5 space-y-1 text-muted-foreground">
        <div className="flex items-center justify-between gap-4">
          <span>Quanto falta para a meta</span>
          <MoneyValue
            value={datum.remainingToGoal}
            kind="currency"
            className="font-medium text-foreground"
          />
        </div>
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
          <p className="pt-0.5 text-[11px]">Valor monetário oculto pelo Modo Zen</p>
        ) : null}
      </div>
    </div>
  );
}

export function GoalDeficitBarChartImpl({ items }: GoalDeficitBarChartImplProps) {
  const { isZenMode } = useZenMode();

  const data = React.useMemo<GoalDatum[]>(
    () =>
      items.map((item) => ({
        ticker: item.ticker,
        remainingToGoal: Math.max(0, toChartNumber(item.remainingToGoal)),
        remainingPct: clampPct(toChartNumber(item.remainingPct)),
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

  const dataKey = isZenMode ? 'remainingPct' : 'remainingToGoal';
  const chartHeight = Math.max(220, data.length * 34 + 56);

  return (
    <div
      data-testid="goal-deficit-chart"
      data-zen-mode={isZenMode ? 'true' : 'false'}
      className="space-y-2"
    >
      <p className="text-sm font-medium text-foreground">
        {isZenMode
          ? 'Quanto falta para a meta (% restante)'
          : 'Quanto falta para a meta (R$)'}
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
                isZenMode
                  ? `${formatCompactNumber(Number(value))}%`
                  : formatCompactCurrency(Number(value))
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
                <GoalDeficitTooltip active={props.active} payload={props.payload} />
              )}
            />
            <Bar
              dataKey={dataKey}
              name={isZenMode ? '% restante para a meta' : 'Quanto falta para a meta (R$)'}
              fill="var(--chart-2)"
              radius={[0, 4, 4, 0]}
              barSize={18}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {isZenMode ? (
        <p className="text-[11px] text-muted-foreground">
          Modo Zen ativo: valores em reais substituídos por percentual restante e
          máscara R$ •••••.
        </p>
      ) : null}
    </div>
  );
}
