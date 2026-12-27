'use client';

import dynamic from 'next/dynamic';

import { ChartErrorBoundary } from '@/components/shared/ChartErrorBoundary';
import { ChartSkeleton } from '@/components/shared/Skeletons';

import type { AssetHistoryChartImplProps } from './AssetHistoryChartImpl';

const AssetHistoryChartImpl = dynamic(
  () =>
    import('./AssetHistoryChartImpl').then(
      (module) => module.AssetHistoryChartImpl,
    ),
  {
    ssr: false,
    loading: () => <ChartSkeleton className="h-80" />,
  },
);

export type AssetHistoryChartProps = AssetHistoryChartImplProps;

export function AssetHistoryChart(props: AssetHistoryChartProps) {
  return (
    <ChartErrorBoundary label="o gráfico histórico do ativo">
      <AssetHistoryChartImpl {...props} />
    </ChartErrorBoundary>
  );
}
