'use client';

import * as React from 'react';
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';
import type { DailyEquityPoint } from '@/lib/finance/daily-curve';

import { formatCompactCurrency } from './chart-format';
import {
  safeChartWidth,
  toChartTime,
  useChartPalette,
} from './LightweightPalette';

export type DailyCurveView = 'equity' | 'base100';

export interface LightweightEquityChartImplProps {
  points: DailyEquityPoint[];
  /** 'equity' (R$ consolidated) or 'base100' (relative index vs benchmarks). */
  view?: DailyCurveView;
  benchmarkView?: 'cdi' | 'ibov' | 'ipca';
  showBenchmark?: boolean;
  showReal?: boolean;
  height?: number;
}

interface ChartPoint {
  date: string;
  equity: number;
  base100: number;
  cdi: number;
  ibov: number;
  ipca: number;
  real: number;
}

function toNumeric(value: string | number | null | undefined, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function preparePoints(points: DailyEquityPoint[]): ChartPoint[] {
  const byDate = new Map<string, ChartPoint>();
  for (const point of points) {
    byDate.set(point.date, {
      date: point.date,
      equity: toNumeric(point.equity),
      base100: toNumeric(point.portfolioBase100, 100),
      cdi: toNumeric(point.cdiBase100, 100),
      ibov: toNumeric(point.ibovBase100, 100),
      ipca: toNumeric(point.ipcaBase100, 100),
      real: toNumeric(point.realPortfolioBase100, 100),
    });
  }
  return Array.from(byDate.values()).sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
}

export function LightweightEquityChartImpl({
  points,
  view = 'equity',
  benchmarkView = 'cdi',
  showBenchmark = true,
  showReal = false,
  height = 340,
}: LightweightEquityChartImplProps) {
  const { zenMode, isZenMode } = useZenMode();
  const palette = useChartPalette();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const [hoveredDate, setHoveredDate] = React.useState<string | null>(null);

  const prepared = React.useMemo(() => preparePoints(points), [points]);
  const effectiveView: DailyCurveView = isZenMode ? 'base100' : view;

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || prepared.length === 0) return;

    const initialWidth = safeChartWidth(container);
    const chart = createChart(container, {
      width: initialWidth,
      height,
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: palette.background },
        textColor: palette.text,
        fontSize: 11,
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: palette.border, labelBackgroundColor: palette.border },
        horzLine: { color: palette.border, labelBackgroundColor: palette.border },
      },
      rightPriceScale: {
        borderColor: palette.border,
      },
      timeScale: {
        borderColor: palette.border,
        timeVisible: false,
        secondsVisible: false,
      },
      localization: {
        locale: 'pt-BR',
        priceFormatter: (price: number) => {
          const isNarrowContainer =
            container.clientWidth > 0 && container.clientWidth < 420;
          const equityValues = prepared.map((p) => p.equity);
          const maxEquity =
            equityValues.length > 0
              ? equityValues.reduce((a, b) => Math.max(a, b), -Infinity)
              : 0;
          const minEquity =
            equityValues.length > 0
              ? equityValues.reduce((a, b) => Math.min(a, b), Infinity)
              : 0;
          const equityRange = maxEquity - minEquity;
          const isNarrowRange = maxEquity > 0 && equityRange / maxEquity < 0.05;
          const useDetailed = isNarrowRange || isNarrowContainer;
          if (effectiveView === 'equity') {
            if (zenMode) return isNarrowContainer ? '•••' : 'R$ •••••';
            return useDetailed
              ? formatCompactCurrency(price, { maximumFractionDigits: 2 })
              : formatCompactCurrency(price);
          }
          return price.toFixed(useDetailed ? 2 : isNarrowContainer ? 0 : 1);
        },
      },
    });
    chartRef.current = chart;

    const areaSeries: ISeriesApi<'Area'> = chart.addSeries(AreaSeries, {
      lineColor: palette.portfolio,
      topColor: palette.portfolioTop,
      bottomColor: palette.portfolioBottom,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const areaData = prepared.map((point) => ({
      time: toChartTime(point.date) as Time,
      value: effectiveView === 'equity' ? point.equity : point.base100,
    }));
    areaSeries.setData(areaData);

    const linePoints: Record<
      'cdi' | 'ibov' | 'ipca' | 'real',
      { color: string; title: string; value: (point: ChartPoint) => number }
    > = {
      cdi: { color: palette.cdi, title: 'CDI', value: (point) => point.cdi },
      ibov: { color: palette.ibov, title: 'IBOV', value: (point) => point.ibov },
      ipca: { color: palette.ipca, title: 'IPCA', value: (point) => point.ipca },
      real: {
        color: palette.real,
        title: 'Real (IPCA)',
        value: (point) => point.real,
      },
    };

    if (effectiveView === 'base100' && showBenchmark) {
      const benchmark = linePoints[benchmarkView];
      const benchmarkSeries = chart.addSeries(LineSeries, {
        color: benchmark.color,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
        title: benchmark.title,
      });
      benchmarkSeries.setData(
        prepared.map((point) => ({
          time: toChartTime(point.date) as Time,
          value: benchmark.value(point),
        })),
      );
    }

    if (effectiveView === 'base100' && showReal) {
      const realSeries = chart.addSeries(LineSeries, {
        color: palette.real,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        title: 'Real (IPCA)',
      });
      realSeries.setData(
        prepared.map((point) => ({
          time: toChartTime(point.date) as Time,
          value: point.real,
        })),
      );
    }

    if (effectiveView === 'base100' && prepared.length > 0) {
      const first = prepared[0];
      if (first) {
        areaSeries.createPriceLine({
          price: 100,
          color: palette.neutral,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: 'Base 100',
        });
      }
    }

    chart.timeScale().fitContent();

    const handleCrosshair = (param: {
      time?: unknown;
      point?: { x: number; y: number } | null;
    }) => {
      if (!param.point || param.time === undefined) {
        setHoveredDate(null);
        return;
      }
      setHoveredDate(String(param.time));
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.remove();
      chartRef.current = null;
    };
  }, [
    prepared,
    effectiveView,
    benchmarkView,
    showBenchmark,
    showReal,
    height,
    palette,
    zenMode,
  ]);

  if (prepared.length === 0) {
    return (
      <div
        data-testid="lightweight-equity-empty"
        className="flex h-56 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground"
      >
        Sem dados diários suficientes para o gráfico.
      </div>
    );
  }

  const latest = prepared[prepared.length - 1]!;
  const hovered = hoveredDate
    ? (prepared.find((item) => item.date === hoveredDate) ?? null)
    : null;
  const shown = hovered ?? latest;
  const benchmarkLabels: Record<'cdi' | 'ibov' | 'ipca', string> = {
    cdi: 'CDI',
    ibov: 'IBOV',
    ipca: 'IPCA',
  };
  const benchmarkColors: Record<'cdi' | 'ibov' | 'ipca', string> = {
    cdi: palette.cdi,
    ibov: palette.ibov,
    ipca: palette.ipca,
  };
  const benchmarkValue =
    benchmarkView === 'cdi'
      ? shown.cdi
      : benchmarkView === 'ibov'
        ? shown.ibov
        : shown.ipca;

  return (
    <div data-testid="lightweight-equity-chart" className="space-y-2">
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
        aria-live="polite"
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ backgroundColor: palette.portfolio }}
          />
          Carteira
          {effectiveView === 'equity' ? (
            <span className="font-medium text-foreground tabular-nums">
              <MoneyValue value={String(shown.equity)} kind="currency" />
            </span>
          ) : (
            <span className="font-medium text-foreground tabular-nums">
              {shown.base100.toFixed(2)} pts
            </span>
          )}
        </span>
        {effectiveView === 'base100' && showBenchmark ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-3"
              style={{ backgroundColor: benchmarkColors[benchmarkView] }}
            />
            {benchmarkLabels[benchmarkView]}
            <span className="font-medium text-foreground tabular-nums">
              {benchmarkValue.toFixed(2)} pts
            </span>
          </span>
        ) : null}
        {effectiveView === 'base100' && showReal ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-3"
              style={{ backgroundColor: palette.real }}
            />
            Real (IPCA)
            <span className="font-medium text-foreground tabular-nums">
              {shown.real.toFixed(2)} pts
            </span>
          </span>
        ) : null}
        <span className="ml-auto">
          {effectiveView === 'base100'
            ? `Base 100 · ${shown.date}`
            : `Valor consolidado · ${shown.date}`}
        </span>
      </div>
      <div
        ref={containerRef}
        style={{ height }}
        className="w-full overflow-hidden rounded-lg"
        role="img"
        aria-label="Gráfico diário de evolução da carteira e benchmarks em Base 100"
      />
      {isZenMode ? (
        <p className="text-[11px] text-muted-foreground">
          Modo Zen ativo: a curva é exibida em Base 100 relativa, sem valores
          monetários reais da carteira.
        </p>
      ) : null}
    </div>
  );
}
