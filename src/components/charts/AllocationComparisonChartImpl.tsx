'use client';

import * as React from 'react';
import {
  Pie,
  PieChart,
  ResponsiveContainer,
  Sector,
  Tooltip,
  type PieSectorShapeProps,
  type TooltipContentProps,
} from 'recharts';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';

import { CHART_SERIES_COLORS, toChartNumber } from './chart-format';
import type { AllocationChartItem } from './chart-types';

export interface AllocationComparisonChartImplProps {
  items: AllocationChartItem[];
}

interface AllocationDatum {
  ticker: string;
  value: number;
  fill: string;
}

function colorForIndex(index: number): string {
  return CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length] ?? CHART_SERIES_COLORS[0];
}

function ColoredSlice(props: PieSectorShapeProps) {
  const datum = props.payload as { fill?: string } | undefined;
  const index = typeof props.index === 'number' ? props.index : 0;
  return (
    <Sector
      {...props}
      fill={datum?.fill ?? colorForIndex(index)}
      stroke="var(--bg-surface)"
      strokeWidth={2}
    />
  );
}

type PieTooltipProps = Pick<TooltipContentProps<number | string, string>, 'active' | 'payload'>;

function AllocationTooltip({ active, payload }: PieTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  if (!entry) return null;
  const datum = entry.payload as AllocationDatum | undefined;
  const rawValue = entry.value;
  const value =
    typeof rawValue === 'string' || typeof rawValue === 'number'
      ? toChartNumber(rawValue)
      : 0;
  const name = datum?.ticker ?? String(entry.name ?? '');

  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <span
          aria-hidden="true"
          className="inline-block size-2.5 rounded-full"
          style={{ backgroundColor: datum?.fill ?? 'var(--chart-2)' }}
        />
        <span>{name}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-muted-foreground">
        <span>Peso real</span>
        <MoneyValue
          value={value}
          kind="percent"
          sensitive={false}
          minimumFractionDigits={1}
          maximumFractionDigits={1}
          className="font-medium text-foreground"
        />
      </div>
    </div>
  );
}

export function AllocationComparisonChartImpl({
  items,
}: AllocationComparisonChartImplProps) {
  const { isZenMode } = useZenMode();

  const normalized = React.useMemo<AllocationChartItem[]>(
    () =>
      items
        .map((item) => ({
          ticker: item.ticker,
          actualPct: toChartNumber(item.actualPct),
          targetPct: toChartNumber(item.targetPct),
        }))
        .filter((item) => item.actualPct > 0 || item.targetPct > 0),
    [items],
  );

  const actualData = React.useMemo<AllocationDatum[]>(
    () =>
      normalized
        .map((item, index) => ({
          ticker: item.ticker,
          value: item.actualPct,
          fill: colorForIndex(index),
        }))
        .filter((item) => item.value > 0),
    [normalized],
  );

  const targetData = React.useMemo<AllocationDatum[]>(
    () =>
      normalized
        .map((item, index) => ({
          ticker: item.ticker,
          value: item.targetPct,
          fill: colorForIndex(index),
        }))
        .filter((item) => item.value > 0),
    [normalized],
  );

  const hasActual = actualData.length > 0;
  const hasTarget = targetData.length > 0;

  if (!hasActual && !hasTarget) {
    return (
      <div
        data-testid="allocation-chart-empty"
        className="flex h-72 items-center justify-center rounded-xl border border-dashed border-border bg-surface/60 p-6 text-sm text-muted-foreground"
      >
        Cadastre posições para comparar a alocação real com a meta.
      </div>
    );
  }

  return (
    <div
      data-testid="allocation-comparison-chart"
      data-zen-mode={isZenMode ? 'true' : 'false'}
      className="space-y-4"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface/40 p-3">
          <p className="mb-1 text-center text-xs font-medium text-muted-foreground">
            Alocação real
          </p>
          <div className="h-48 w-full">
            {hasActual ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart accessibilityLayer={false}>
                  <Pie
                    data={actualData}
                    dataKey="value"
                    nameKey="ticker"
                    innerRadius="58%"
                    outerRadius="86%"
                    paddingAngle={2}
                    isAnimationActive={false}
                    shape={ColoredSlice}
                  />
                  <Tooltip
                    content={(props) => (
                      <AllocationTooltip active={props.active} payload={props.payload} />
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                Sem posições
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface/40 p-3">
          <p className="mb-1 text-center text-xs font-medium text-muted-foreground">
            Alocação meta
          </p>
          <div className="h-48 w-full">
            {hasTarget ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart accessibilityLayer={false}>
                  <Pie
                    data={targetData}
                    dataKey="value"
                    nameKey="ticker"
                    innerRadius="58%"
                    outerRadius="86%"
                    paddingAngle={2}
                    isAnimationActive={false}
                    shape={ColoredSlice}
                  />
                  <Tooltip
                    content={(props) => (
                      <AllocationTooltip active={props.active} payload={props.payload} />
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                Sem metas definidas
              </div>
            )}
          </div>
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {normalized.map((item, index) => (
          <li
            key={item.ticker}
            className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-xs"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: colorForIndex(index) }}
              />
              <span className="truncate font-medium text-foreground">{item.ticker}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-muted-foreground tabular-nums">
              <MoneyValue
                value={item.actualPct}
                kind="percent"
                sensitive={false}
                minimumFractionDigits={1}
                maximumFractionDigits={1}
              />
              <span aria-hidden="true">/</span>
              <MoneyValue
                value={item.targetPct}
                kind="percent"
                sensitive={false}
                minimumFractionDigits={1}
                maximumFractionDigits={1}
              />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        Valores em percentual do patrimônio investido: real vs. meta definida.
      </p>
    </div>
  );
}
