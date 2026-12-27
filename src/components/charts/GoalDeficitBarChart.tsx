'use client';

import dynamic from 'next/dynamic';

import { ChartErrorBoundary } from '@/components/shared/ChartErrorBoundary';
import { ChartSkeleton } from '@/components/shared/Skeletons';

import type { GoalDeficitBarChartImplProps } from './GoalDeficitBarChartImpl';

const GoalDeficitBarChartImpl = dynamic(
  () =>
    import('./GoalDeficitBarChartImpl').then(
      (module) => module.GoalDeficitBarChartImpl,
    ),
  {
    ssr: false,
    loading: () => <ChartSkeleton className="h-72" />,
  },
);

export type GoalDeficitBarChartProps = GoalDeficitBarChartImplProps;

export function GoalDeficitBarChart(props: GoalDeficitBarChartProps) {
  return (
    <ChartErrorBoundary label="o gráfico de metas">
      <GoalDeficitBarChartImpl {...props} />
    </ChartErrorBoundary>
  );
}
