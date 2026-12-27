'use client';

import dynamic from 'next/dynamic';

import { ChartErrorBoundary } from '@/components/shared/ChartErrorBoundary';
import { ChartSkeleton } from '@/components/shared/Skeletons';

import type { AllocationComparisonChartImplProps } from './AllocationComparisonChartImpl';

const AllocationComparisonChartImpl = dynamic(
  () =>
    import('./AllocationComparisonChartImpl').then(
      (module) => module.AllocationComparisonChartImpl,
    ),
  {
    ssr: false,
    loading: () => <ChartSkeleton className="h-80" />,
  },
);

export type AllocationComparisonChartProps = AllocationComparisonChartImplProps;

export function AllocationComparisonChart(props: AllocationComparisonChartProps) {
  return (
    <ChartErrorBoundary label="o gráfico de alocação">
      <AllocationComparisonChartImpl {...props} />
    </ChartErrorBoundary>
  );
}
