'use client';

import * as React from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

import {
  MoneyValue,
  ZEN_CURRENCY_MASK,
} from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';

import {
  formatCompactCurrency,
  formatMonthLong,
  formatMonthShort,
  toChartNumber,
} from './chart-format';

export interface EvolutionChartImplProps {
  data: MonthlyEvolutionPoint[];
  /** Chart height in pixels (defaults to 320). */
  height?: number;
}

interface EvolutionDatum {
  month: string;
  contributedCumulative: number;
  monthlyDividends: number;
  cumulativeDividends: number;
}

type EvolutionTooltipProps = Pick<
  TooltipContentProps<number | string, string>,
  'active' | 'payload' | 'label'
>;

function EvolutionTooltip({ active, payload, label }: EvolutionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as EvolutionDatum | undefined;
  const monthLabel =
    datum?.month ?? (typeof label === 'string' ? label : '');
  const safeDatum: EvolutionDatum = datum ?? {
    month: monthLabel,
    contributedCumulative: 0,
    monthlyDividends: 0,
    cumulativeDividends: 0,
  };

  return (
    <div className="min-w-56 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-foreground">
        {formatMonthLong(safeDatum.month)}
      </p>
      <div className="mt-1.5 space-y-1 text-muted-foreground">
        <div className="flex items-center justify-between gap-4">
          <span>Aporte líquido acumulado</span>
          <MoneyValue
            value={safeDatum.contributedCumulative}
            kind="currency"
            className="font-medium text-foreground"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span>Proventos do mês</span>
          <MoneyValue
            value={safeDatum.monthlyDividends}
            kind="currency"
            className="font-medium text-foreground"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span>Proventos acumulados</span>
          <MoneyValue
            value={safeDatum.cumulativeDividends}
            kind="currency"
            className="font-medium text-foreground"
          />
        </div>
      </div>
    </div>
  );
}

export function EvolutionChartImpl({
  data,
  height = 320,
}: EvolutionChartImplProps) {
  const { isZenMode } = useZenMode();

  const chartData = React.useMemo<EvolutionDatum[]>(
    () =>
      data.map((point) => ({
        month: point.month,
        contributedCumulative: toChartNumber(
          point.netExternalContributedCumulative,
        ),
        monthlyDividends: toChartNumber(point.monthlyNetDividends),
        cumulativeDividends: toChartNumber(point.cumulativeNetDividends),
      })),
    [data],
  );

  if (chartData.length === 0) {
    return (
      <div
        data-testid="evolution-chart-empty"
        className="flex h-72 items-center justify-center rounded-xl border border-dashed border-border bg-surface/60 p-6 text-sm text-muted-foreground"
      >
        Sem dados de evolução para o período selecionado.
      </div>
    );
  }

  const currencyTickFormatter = (value: number) =>
    isZenMode
      ? ZEN_CURRENCY_MASK
      : formatCompactCurrency(Number(value));

  return (
    <div
      data-testid="evolution-chart"
      data-zen-mode={isZenMode ? 'true' : 'false'}
      className="space-y-3"
    >
      <div className="w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 8, right: 8, bottom: 4, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="month"
              tickFormatter={(value: string) => formatMonthShort(String(value))}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border-subtle)' }}
              minTickGap={16}
            />
            <YAxis
              yAxisId="left"
              tickFormatter={currencyTickFormatter}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={isZenMode ? 72 : 58}
            />
            <YAxis
              yAxisId="right"
              orientation="right"
              tickFormatter={currencyTickFormatter}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={isZenMode ? 72 : 58}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border-subtle)', strokeWidth: 1 }}
              content={(props) => (
                <EvolutionTooltip
                  active={props.active}
                  payload={props.payload}
                  label={props.label}
                />
              )}
            />
            <Area
              yAxisId="left"
              type="monotone"
              dataKey="contributedCumulative"
              name="Aporte líquido acumulado"
              stroke="var(--chart-2)"
              fill="var(--chart-2)"
              fillOpacity={0.16}
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Bar
              yAxisId="right"
              dataKey="monthlyDividends"
              name="Proventos do mês"
              fill="var(--chart-1)"
              radius={[3, 3, 0, 0]}
              barSize={14}
              isAnimationActive={false}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="cumulativeDividends"
              name="Proventos acumulados"
              stroke="var(--chart-4)"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-3 rounded-sm"
            style={{ backgroundColor: 'var(--chart-2)' }}
          />
          Aporte líquido acumulado
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-3 rounded-sm"
            style={{ backgroundColor: 'var(--chart-1)' }}
          />
          Proventos do mês
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-0.5 w-3"
            style={{ backgroundColor: 'var(--chart-4)' }}
          />
          Proventos acumulados
        </li>
      </ul>
      {isZenMode ? (
        <p className="text-[11px] text-muted-foreground">
          Modo Zen ativo: eixos e dicas em reais exibem apenas a máscara R$ •••••.
        </p>
      ) : null}
    </div>
  );
}
