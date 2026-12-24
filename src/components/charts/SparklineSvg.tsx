import * as React from 'react';

import { cn } from '@/lib/utils';

export type SparklineTrend = 'positive' | 'negative' | 'neutral';

export interface SparklineSvgProps {
  /** Numeric series; decimal strings are accepted for convenience. */
  values: ReadonlyArray<number | string | null | undefined>;
  width?: number;
  height?: number;
  /** Overrides the automatic trend colour derived from first vs last value. */
  trend?: SparklineTrend;
  className?: string;
  /** Generic accessible label; never include real monetary values. */
  ariaLabel?: string;
}

const TREND_COLOR_VAR: Record<SparklineTrend, string> = {
  positive: 'var(--positive-fg)',
  negative: 'var(--negative-fg)',
  neutral: 'var(--neutral-fg)',
};

/**
 * Pure inline SVG sparkline — zero Recharts, zero hooks, safe to render on the
 * server and inside dense table rows. Colours follow the semantic tokens
 * (`--positive-fg`, `--negative-fg`, `--neutral-fg`).
 */
export function SparklineSvg({
  values,
  width = 96,
  height = 28,
  trend,
  className,
  ariaLabel = 'Mini tendência de cotação',
}: SparklineSvgProps) {
  const parsed = values
    .map((value) => {
      if (value === null || value === undefined || value === '') return null;
      const numeric = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    })
    .filter((value): value is number => value !== null);

  if (parsed.length < 2) {
    return (
      <svg
        data-testid="sparkline"
        role="img"
        aria-label="Mini tendência indisponível"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={cn('overflow-visible', className)}
      >
        <line
          x1={2}
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke="var(--neutral-fg)"
          strokeWidth={1.5}
          strokeDasharray="3 3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const first = parsed[0] ?? 0;
  const last = parsed[parsed.length - 1] ?? 0;
  const resolvedTrend: SparklineTrend =
    trend ?? (last > first ? 'positive' : last < first ? 'negative' : 'neutral');
  const strokeColor = TREND_COLOR_VAR[resolvedTrend];

  const min = Math.min(...parsed);
  const max = Math.max(...parsed);
  const span = max - min;
  const padding = 2;
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;

  const points = parsed
    .map((value, index) => {
      const x =
        padding +
        (parsed.length === 1 ? innerWidth / 2 : (index / (parsed.length - 1)) * innerWidth);
      const y =
        span === 0
          ? height / 2
          : padding + (1 - (value - min) / span) * innerHeight;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  return (
    <svg
      data-testid="sparkline"
      role="img"
      aria-label={ariaLabel}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('overflow-visible', className)}
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        points={points}
      />
    </svg>
  );
}
