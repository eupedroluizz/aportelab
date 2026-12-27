'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';

import { ChartErrorBoundary } from '@/components/shared/ChartErrorBoundary';
import { ChartSkeleton } from '@/components/shared/Skeletons';

import type { LightweightAssetChartImplProps } from './LightweightAssetChartImpl';

const LightweightAssetChartImpl = dynamic(
  () =>
    import('./LightweightAssetChartImpl').then(
      (module) => module.LightweightAssetChartImpl,
    ),
  {
    ssr: false,
    loading: () => <ChartSkeleton className="h-80" />,
  },
);

export type LightweightAssetChartProps = LightweightAssetChartImplProps;

export function LightweightAssetChart(props: LightweightAssetChartProps) {
  return (
    <ChartErrorBoundary label="o gráfico de preços do ativo">
      <LightweightAssetChartImpl {...props} />
    </ChartErrorBoundary>
  );
}
