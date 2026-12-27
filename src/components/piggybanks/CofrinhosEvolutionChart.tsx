'use client';

import * as React from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { formatCivilDateShort, formatCompactCurrency } from '@/components/charts/chart-format';
import { EmptyState } from '@/components/shared/EmptyState';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { useZenMode } from '@/hooks/useZenMode';
import type { PiggyBankEvolutionPoint } from '@/lib/finance/piggybanks';
import { LineChart } from 'lucide-react';

export interface CofrinhosEvolutionChartProps {
  points: PiggyBankEvolutionPoint[];
}

interface ChartRow {
  date: string;
  consolidated: number;
  personal: number;
  investment: number;
  poolYield: number;
}

function toNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Converte série para base 100 usando o primeiro ponto positivo como base.
 * NUNCA use `100 + value`. Se não houver pontos positivos, retorna 100 para todos.
 */
function base100Series(
  points: PiggyBankEvolutionPoint[],
  pick: (point: PiggyBankEvolutionPoint) => string,
): number[] {
  // Find the first positive value to use as base 100
  let baseValue = 0;
  for (const point of points) {
    const v = toNumber(pick(point));
    if (v > 0) {
      baseValue = v;
      break;
    }
  }
  return points.map((point) => {
    const value = toNumber(pick(point));
    if (baseValue > 0) return (value / baseValue) * 100;
    return 100;
  });
}

export function CofrinhosEvolutionChart({ points }: CofrinhosEvolutionChartProps) {
  const { isZenMode } = useZenMode();
  const { isEssential, isComplete } = useExperienceMode();

  const rows = React.useMemo<ChartRow[]>(() => {
    if (points.length === 0) return [];
    const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
    if (isZenMode) {
      const consolidated = base100Series(sorted, (p) => p.consolidatedBalanceDecimalString);
      const personal = base100Series(sorted, (p) => p.personalBalanceDecimalString);
      const investment = base100Series(sorted, (p) => p.investmentCashBalanceDecimalString);
      const poolYield = base100Series(sorted, (p) => p.poolUnallocatedYieldDecimalString);
      return sorted.map((point, index) => ({
        date: point.date,
        consolidated: consolidated[index] ?? 100,
        personal: personal[index] ?? 100,
        investment: investment[index] ?? 100,
        poolYield: poolYield[index] ?? 100,
      }));
    }
    return sorted.map((point) => ({
      date: point.date,
      consolidated: toNumber(point.consolidatedBalanceDecimalString),
      personal: toNumber(point.personalBalanceDecimalString),
      investment: toNumber(point.investmentCashBalanceDecimalString),
      poolYield: toNumber(point.poolUnallocatedYieldDecimalString),
    }));
  }, [points, isZenMode]);

  if (rows.length === 0) {
    return (
      <div data-testid="cofrinhos-evolution-chart">
        <EmptyState
          title="Sem histórico de cofrinhos"
          description="Registre depósitos, saques ou rendimentos para acompanhar a evolução diária."
          icon={LineChart}
        />
      </div>
    );
  }

  const formatValue = (value: number | string): string => {
    const numeric = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numeric)) return '—';
    return isZenMode
      ? `${numeric.toFixed(1)} pts`
      : formatCompactCurrency(numeric);
  };

  return (
    <div data-testid="cofrinhos-evolution-chart" className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-full bg-[var(--chart-1,#22c55e)]" />
          Consolidado
        </span>
        {!isEssential ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-full bg-[var(--chart-2,#38bdf8)]" />
              Cofrinhos pessoais
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-full bg-[var(--chart-3,#f59e0b)]" />
              Caixa de investimentos
            </span>
          </>
        ) : null}
        {isComplete ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full bg-[var(--chart-4,#a78bfa)]" />
            Rendimento livre em pools
          </span>
        ) : null}
        {isZenMode ? (
          <span className="ml-auto">Modo Zen: série relativa em Base 100</span>
        ) : null}
      </div>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => formatCivilDateShort(value)}
              tick={{ fontSize: 11 }}
              minTickGap={28}
            />
            <YAxis
              tickFormatter={(value: number) =>
                isZenMode ? value.toFixed(0) : formatCompactCurrency(value)
              }
              tick={{ fontSize: 11 }}
              width={isZenMode ? 48 : 72}
            />
            <Tooltip
              formatter={(value, name) => [formatValue(value as number), String(name)]}
              labelFormatter={(label) => formatCivilDateShort(String(label))}
            />
            <Area
              type="monotone"
              dataKey="consolidated"
              name="Consolidado"
              stroke="var(--chart-1, #22c55e)"
              fill="var(--chart-1, #22c55e)"
              fillOpacity={0.12}
              strokeWidth={2}
              dot={false}
            />
            {!isEssential ? (
              <>
                <Line
                  type="monotone"
                  dataKey="personal"
                  name="Cofrinhos pessoais"
                  stroke="var(--chart-2, #38bdf8)"
                  strokeWidth={1.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="investment"
                  name="Caixa de investimentos"
                  stroke="var(--chart-3, #f59e0b)"
                  strokeWidth={1.5}
                  dot={false}
                />
              </>
            ) : null}
            {isComplete ? (
              <Line
                type="monotone"
                dataKey="poolYield"
                name="Rendimento livre em pools"
                stroke="var(--chart-4, #a78bfa)"
                strokeWidth={1.5}
                dot={false}
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
