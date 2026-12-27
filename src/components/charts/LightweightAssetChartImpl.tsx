'use client';

import * as React from 'react';
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';
import type { Order } from '@/lib/domain/types';
import type { HistoryBar } from '@/lib/market/contracts';

import { formatCompactCurrency } from './chart-format';
import {
  safeChartWidth,
  toChartTime,
  useChartPalette,
} from './LightweightPalette';

export interface LightweightAssetChartImplProps {
  ticker: string;
  bars: HistoryBar[];
  orders?: Order[];
  averagePrice?: string | number | null;
  activeCeiling?: string | number | null;
  height?: number;
}

interface NormalizedBar {
  date: string;
  close: number;
}

function toNumeric(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeBars(bars: HistoryBar[]): NormalizedBar[] {
  const byDate = new Map<string, NormalizedBar>();
  for (const bar of bars) {
    const close = toNumeric(bar.close);
    if (close === null || close <= 0) continue;
    byDate.set(bar.date, { date: bar.date, close });
  }
  return Array.from(byDate.values()).sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
}

function buildMarkers(
  orders: Order[],
  bars: NormalizedBar[],
  palette: { positive: string; negative: string },
): SeriesMarker<Time>[] {
  if (bars.length === 0 || orders.length === 0) return [];
  const firstDate = bars[0]!.date;
  const lastDate = bars[bars.length - 1]!.date;
  const markers: SeriesMarker<Time>[] = [];
  const sorted = [...orders].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.sequence ?? 0) - (b.sequence ?? 0);
  });
  for (const order of sorted) {
    if (order.date < firstDate || order.date > lastDate) continue;
    if (
      order.side !== 'BUY' &&
      order.side !== 'SELL' &&
      order.side !== 'SUBSCRIPTION'
    ) {
      continue;
    }
    if (order.side === 'SELL') {
      markers.push({
        time: toChartTime(order.date) as unknown as UTCTimestamp,
        position: 'aboveBar',
        color: palette.negative,
        shape: 'arrowDown',
        text: 'Venda',
        id: `sell-${order.id}`,
      });
    } else {
      markers.push({
        time: toChartTime(order.date) as unknown as UTCTimestamp,
        position: 'belowBar',
        color: palette.positive,
        shape: 'arrowUp',
        text: order.side === 'SUBSCRIPTION' ? 'Subscrição' : 'Compra',
        id: `buy-${order.id}`,
      });
    }
  }
  return markers;
}

export function LightweightAssetChartImpl({
  ticker,
  bars,
  orders = [],
  averagePrice = null,
  activeCeiling = null,
  height = 360,
}: LightweightAssetChartImplProps) {
  const { isZenMode, zenMode } = useZenMode();
  const palette = useChartPalette();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const markersRef = React.useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const [hovered, setHovered] = React.useState<NormalizedBar | null>(null);

  const prepared = React.useMemo(() => normalizeBars(bars), [bars]);
  const baseClose = prepared[0]?.close ?? null;

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || prepared.length === 0) return;
    const base = prepared[0]?.close ?? 1;

    const chart: IChartApi = createChart(container, {
      width: safeChartWidth(container),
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
      rightPriceScale: { borderColor: palette.border },
      timeScale: {
        borderColor: palette.border,
        timeVisible: false,
        secondsVisible: false,
      },
      localization: {
        locale: 'pt-BR',
        priceFormatter: (price: number) => {
          if (isZenMode) return price.toFixed(1);
          return formatCompactCurrency(price);
        },
      },
    });

    const areaSeries: ISeriesApi<'Area'> = chart.addSeries(AreaSeries, {
      lineColor: palette.portfolio,
      topColor: palette.portfolioTop,
      bottomColor: palette.portfolioBottom,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: !isZenMode,
      crosshairMarkerVisible: true,
    });

    areaSeries.setData(
      prepared.map((bar) => ({
        time: toChartTime(bar.date) as unknown as UTCTimestamp,
        value: isZenMode ? (bar.close / base) * 100 : bar.close,
      })),
    );

    if (!isZenMode) {
      const avg = toNumeric(averagePrice);
      if (avg !== null && avg > 0) {
        areaSeries.createPriceLine({
          price: avg,
          color: palette.ibov,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'Preço médio',
        });
      }
      const ceiling = toNumeric(activeCeiling);
      if (ceiling !== null && ceiling > 0) {
        areaSeries.createPriceLine({
          price: ceiling,
          color: palette.ipca,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'Teto ativo',
        });
      }
    }

    // Lightweight Charts v5 plugin API (never `series.setMarkers`).
    const markers = buildMarkers(orders, prepared, palette);
    const markersPlugin = createSeriesMarkers(areaSeries, markers);
    markersRef.current = markersPlugin;

    const handleCrosshair = (param: {
      time?: unknown;
      point?: { x: number; y: number } | null;
    }) => {
      if (!param.point || param.time === undefined) {
        setHovered(null);
        return;
      }
      const key = String(param.time);
      setHovered(prepared.find((item) => item.date === key) ?? null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    const resize = () => {
      chart.resize(safeChartWidth(container), height);
    };
    let disconnect = () => {};
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => resize());
      observer.observe(container);
      disconnect = () => observer.disconnect();
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', resize);
      disconnect = () => window.removeEventListener('resize', resize);
    }

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      markersRef.current?.detach();
      markersRef.current = null;
      disconnect();
      chart.remove();
    };
  }, [
    prepared,
    orders,
    averagePrice,
    activeCeiling,
    height,
    palette,
    isZenMode,
    zenMode,
  ]);

  if (prepared.length === 0) {
    return (
      <div
        data-testid="lightweight-asset-empty"
        className="flex h-56 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground"
      >
        Sem série histórica disponível para {ticker}.
      </div>
    );
  }

  const latest = prepared[prepared.length - 1]!;
  const shown = hovered ?? latest;
  const shownValue = isZenMode
    ? ((shown.close / (baseClose ?? 1)) * 100).toFixed(2)
    : null;

  return (
    <div data-testid="lightweight-asset-chart" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block size-2.5 rounded-full"
              style={{ backgroundColor: palette.portfolio }}
            />
            {ticker}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-3"
              style={{ backgroundColor: palette.positive }}
            />
            Compra
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-3"
              style={{ backgroundColor: palette.negative }}
            />
            Venda
          </span>
        </div>
        {isZenMode ? (
          <span className="tabular-nums">
            Relativo: {shownValue} pts · {shown.date}
          </span>
        ) : (
          <span className="tabular-nums">
            <MoneyValue value={String(shown.close)} kind="currency" /> ·{' '}
            {shown.date}
          </span>
        )}
      </div>
      <div
        ref={containerRef}
        style={{ height }}
        className="w-full overflow-hidden rounded-lg"
        role="img"
        aria-label={`Histórico de preços de ${ticker} com marcadores de compra e venda`}
      />
      {isZenMode ? (
        <p className="text-[11px] text-muted-foreground">
          Modo Zen ativo: os preços são normalizados em Base 100 relativa ao
          primeiro fechamento do período.
        </p>
      ) : null}
      {!isZenMode && (averagePrice !== null || activeCeiling !== null) ? (
        <p className="text-[11px] text-muted-foreground">
          Linhas tracejadas: preço médio e teto ativo definido por você.
        </p>
      ) : null}
    </div>
  );
}
