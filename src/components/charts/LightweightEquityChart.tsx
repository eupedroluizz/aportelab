'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';

import { ChartErrorBoundary } from '@/components/shared/ChartErrorBoundary';
import { ChartSkeleton } from '@/components/shared/Skeletons';

import type { LightweightEquityChartImplProps } from './LightweightEquityChartImpl';

const LightweightEquityChartImpl = dynamic(
  () =>
    import('./LightweightEquityChartImpl').then(
      (module) => module.LightweightEquityChartImpl,
    ),
  {
    ssr: false,
    loading: () => <ChartSkeleton className="h-80" />,
  },
);

export type LightweightEquityChartProps = LightweightEquityChartImplProps;
export type { DailyCurveView } from './LightweightEquityChartImpl';

export function LightweightEquityChart(props: LightweightEquityChartProps) {
  return (
    <ChartErrorBoundary label="o gráfico de evolução diária">
      <LightweightEquityChartImpl {...props} />
    </ChartErrorBoundary>
  );
}
