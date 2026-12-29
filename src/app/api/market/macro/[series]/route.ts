import { NextResponse } from 'next/server';
import type { BcbSeriesPoint } from '@/lib/market/contracts';
import {
  fetchBcbSeries,
  fetchIbgeIpcaFallback,
} from '@/lib/market/providers/bcb-sgs';
import { shiftCivilDate, todayCivilDate } from '@/lib/market/providers/normalize';
import {
  getYahooIndexHistory,
  HISTORY_RANGE_DAYS,
  type HistoryRange,
} from '@/lib/market/providers/yahoo';
import { isHistoryRange } from '@/lib/market/service';
import {
  CDN_CACHE_MACRO,
  handleRouteError,
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.macro_series';

const ALLOWED_SERIES = new Set(['cdi', 'ipca', 'ibov', 'usdbrl'] as const);
type AllowedMacroSeries = 'cdi' | 'ipca' | 'ibov' | 'usdbrl';

function isAllowedSeries(value: string): value is AllowedMacroSeries {
  return (ALLOWED_SERIES as ReadonlySet<string>).has(value);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ series: string }> },
): Promise<Response> {
  const startedAt = Date.now();
  const { series: rawSeries } = await context.params;
  const series = rawSeries.trim().toLowerCase();

  if (!isAllowedSeries(series)) {
    return validationErrorResponse(
      EVENT,
      'INVALID_MACRO_SERIES',
      'Allowed macro series are: cdi, ipca, ibov, usdbrl',
      startedAt,
    );
  }

  const { searchParams } = new URL(request.url);
  const rawRange = (searchParams.get('range') ?? '1y').trim().toLowerCase();
  if (!isHistoryRange(rawRange)) {
    return validationErrorResponse(
      EVENT,
      'INVALID_RANGE',
      'Allowed ranges are: 1mo, 3mo, 6mo, 1y, 2y, 5y',
      startedAt,
    );
  }
  const range: HistoryRange = rawRange;

  try {
    const now = new Date();
    const endDate = todayCivilDate(now);
    const startDate = shiftCivilDate(endDate, -HISTORY_RANGE_DAYS[range]);
    let points: BcbSeriesPoint[] = [];
    let label = '';
    let source: 'LIVE_YAHOO' | 'CACHE_EDGE' = 'CACHE_EDGE';

    if (series === 'cdi') {
      points = await fetchBcbSeries({
        series: '12',
        startDate,
        endDate,
        now,
      });
      label = 'BCB SGS 12 (CDI diário)';
    } else if (series === 'ipca') {
      try {
        points = await fetchBcbSeries({
          series: '433',
          startDate,
          endDate,
          now,
        });
        label = 'BCB SGS 433 (IPCA mensal)';
      } catch {
        const fallback = await fetchIbgeIpcaFallback();
        points = fallback.monthlySeries.filter(
          (point) => point.date >= startDate && point.date <= endDate,
        );
        label = 'IBGE SIDRA 1737 (IPCA mensal)';
      }
    } else if (series === 'usdbrl') {
      // USD/BRL daily via Yahoo BRL=X with fallback BCB SGS 1 PTAX.
      try {
        points = await getYahooIndexHistory('USDBRL', range, { now });
        label = 'Yahoo Finance (BRL=X diário)';
        source = 'LIVE_YAHOO';
      } catch {
        const ptaxPoints = await fetchBcbSeries({
          series: '1',
          startDate,
          endDate,
          now,
        });
        points = ptaxPoints.filter(
          (point) => point.date >= startDate && point.date <= endDate,
        );
        label = 'BCB SGS 1 (PTAX diário)';
        source = 'CACHE_EDGE';
      }
    } else {
      points = await getYahooIndexHistory('IBOV', range, { now });
      label = 'Yahoo Finance (^BVSP diário)';
      source = 'LIVE_YAHOO';
    }

    if (points.length === 0) {
      logRequest(EVENT, 503, startedAt, {
        series,
        range,
        errorCode: 'MARKET_DATA_UNAVAILABLE',
      });
      return NextResponse.json(
        {
          error: {
            code: 'MARKET_DATA_UNAVAILABLE',
            message: `Macro series "${series}" is temporarily unavailable`,
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const latest = points[points.length - 1];
    logRequest(EVENT, 200, startedAt, {
      series,
      range,
      pointCount: points.length,
    });

    return jsonResponse(
      {
        series,
        range,
        points,
        freshness: {
          source,
          fetchedAt: now.toISOString(),
          referenceDate: latest?.date ?? endDate,
          isStale: false,
          label,
        },
      },
      CDN_CACHE_MACRO,
    );
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt, { series, range });
  }
}
