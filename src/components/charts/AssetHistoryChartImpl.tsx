'use client';

import * as React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

import {
  formatMoneyValue,
  MoneyValue,
  ZEN_CURRENCY_MASK,
} from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';
import type { HistoryBar } from '@/lib/market/contracts';

import {
  formatCivilDateShort,
  formatCompactCurrency,
  toChartNumber,
  toOptionalChartNumber,
} from './chart-format';

export interface AssetHistoryChartImplProps {
  ticker: string;
  bars: HistoryBar[];
  /** User's average purchase price — masked in Zen Mode. */
  averagePrice?: string | number | null;
  /** Active price ceiling — public rule value, never masked. */
  activeCeiling?: string | number | null;
  height?: number;
}

interface HistoryDatum {
  date: string;
  close: number;
}

type HistoryTooltipProps = Pick<
  TooltipContentProps<number | string, string>,
  'active' | 'payload' | 'label'
>;

function HistoryTooltip({ active, payload, label }: HistoryTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as HistoryDatum | undefined;
  const dateLabel = datum?.date ?? (typeof label === 'string' ? label : '');

  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-foreground">
        {dateLabel ? formatCivilDateShort(dateLabel) : '—'}
      </p>
      <div className="mt-1 flex items-center justify-between gap-4 text-muted-foreground">
        <span>Fechamento</span>
        <MoneyValue
          value={datum?.close ?? null}
          kind="currency"
          className="font-medium text-foreground"
        />
      </div>
    </div>
  );
}

export function AssetHistoryChartImpl({
  ticker,
  bars,
  averagePrice,
  activeCeiling,
  height = 300,
}: AssetHistoryChartImplProps) {
  const { isZenMode } = useZenMode();

  const chartData = React.useMemo<HistoryDatum[]>(
    () =>
      bars
        .map((bar) => ({
          date: String(bar.date),
          close: toChartNumber(bar.close, Number.NaN),
        }))
        .filter((point) => Number.isFinite(point.close) && point.close > 0),
    [bars],
  );

  const pmValue = toOptionalChartNumber(averagePrice);
  const ceilingValue = toOptionalChartNumber(activeCeiling);

  if (chartData.length === 0) {
    return (
      <div
        data-testid="asset-history-chart-empty"
        className="flex h-72 items-center justify-center rounded-xl border border-dashed border-border bg-surface/60 p-6 text-center text-sm text-muted-foreground"
      >
        Sem série histórica disponível para {ticker} neste período.
      </div>
    );
  }

  const pmLabel = isZenMode
    ? `PM ${ZEN_CURRENCY_MASK}`
    : `PM ${formatMoneyValue(pmValue, { kind: 'currency' })}`;
  const ceilingLabel =
    ceilingValue !== null
      ? `Teto ${formatMoneyValue(ceilingValue, { kind: 'currency' })}`
      : '';

  return (
    <div
      data-testid="asset-history-chart"
      data-zen-mode={isZenMode ? 'true' : 'false'}
      className="space-y-3"
    >
      <div className="w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            margin={{ top: 16, right: 12, bottom: 4, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => formatCivilDateShort(String(value))}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border-subtle)' }}
              minTickGap={24}
            />
            <YAxis
              domain={['auto', 'auto']}
              tickFormatter={(value: number) =>
                isZenMode
                  ? ZEN_CURRENCY_MASK
                  : formatCompactCurrency(Number(value))
              }
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={isZenMode ? 72 : 58}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border-subtle)', strokeWidth: 1 }}
              content={(props) => (
                <HistoryTooltip
                  active={props.active}
                  payload={props.payload}
                  label={props.label}
                />
              )}
            />
            <Area
              type="monotone"
              dataKey="close"
              name={`Fechamento ${ticker}`}
              stroke="var(--chart-2)"
              fill="var(--chart-2)"
              fillOpacity={0.14}
              strokeWidth={2}
              isAnimationActive={false}
            />
            {!isZenMode && pmValue !== null && pmValue > 0 ? (
              <ReferenceLine
                y={pmValue}
                stroke="var(--chart-3)"
                strokeDasharray="5 4"
                strokeWidth={1.5}
                ifOverflow="extendDomain"
                label={{
                  value: pmLabel,
                  position: 'insideTopLeft',
                  fill: 'var(--chart-3)',
                  fontSize: 11,
                }}
              />
            ) : null}
            {ceilingValue !== null && ceilingValue > 0 ? (
              <ReferenceLine
                y={ceilingValue}
                stroke="var(--negative-fg)"
                strokeDasharray="4 4"
                strokeWidth={1.25}
                ifOverflow="extendDomain"
                label={{
                  value: ceilingLabel,
                  position: 'insideBottomRight',
                  fill: 'var(--negative-fg)',
                  fontSize: 11,
                }}
              />
            ) : null}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-3 rounded-sm"
            style={{ backgroundColor: 'var(--chart-2)' }}
          />
          Fechamento ajustado por split
        </li>
        {pmValue !== null && pmValue > 0 ? (
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-3"
              style={{ backgroundColor: 'var(--chart-3)' }}
            />
            <span>PM</span>
            <MoneyValue value={averagePrice ?? null} kind="currency" />
          </li>
        ) : null}
        {ceilingValue !== null && ceilingValue > 0 ? (
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-3"
              style={{ backgroundColor: 'var(--negative-fg)' }}
            />
            <span>Teto vigente</span>
            <MoneyValue
              value={activeCeiling ?? null}
              kind="currency"
              sensitive={false}
            />
          </li>
        ) : null}
      </ul>
      {isZenMode ? (
        <p className="text-[11px] text-muted-foreground">
          Modo Zen ativo: cotação histórica, eixo e preço médio exibem apenas
          máscaras; o teto público permanece visível.
        </p>
      ) : null}
    </div>
  );
}
