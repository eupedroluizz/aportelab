'use client';

import dynamic from 'next/dynamic';

import { ChartErrorBoundary } from '@/components/shared/ChartErrorBoundary';
import { ChartSkeleton } from '@/components/shared/Skeletons';

import type { EvolutionChartImplProps } from './EvolutionChartImpl';

const EvolutionChartImpl = dynamic(
  () =>
    import('./EvolutionChartImpl').then((module) => module.EvolutionChartImpl),
  {
    ssr: false,
    loading: () => <ChartSkeleton className="h-80" />,
  },
);

export type EvolutionChartProps = EvolutionChartImplProps;

export function EvolutionChart(props: EvolutionChartProps) {
  return (
    <ChartErrorBoundary label="o gráfico de evolução">
      <EvolutionChartImpl {...props} />
    </ChartErrorBoundary>
  );
}
