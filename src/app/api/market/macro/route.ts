import { NextResponse } from 'next/server';
import { getMacroSnapshot } from '@/lib/market/service';
import {
  CDN_CACHE_MACRO,
  handleRouteError,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.macro';
const CDN_CACHE_DEGRADED = 'public, s-maxage=60, stale-while-revalidate=300';

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const snapshot = await getMacroSnapshot();
    const indicators = [
      snapshot.ibov,
      snapshot.ifix,
      snapshot.sp500,
      snapshot.usdBrl,
      snapshot.selic,
      snapshot.cdi,
      snapshot.ipcaMonthly,
      snapshot.ipca12m,
    ];
    const availableCount = indicators.filter((item) => item.value !== null).length;

    if (availableCount === 0) {
      logRequest(EVENT, 503, startedAt, {
        errorCode: 'MARKET_DATA_UNAVAILABLE',
      });
      return NextResponse.json(
        {
          error: {
            code: 'MARKET_DATA_UNAVAILABLE',
            message: 'Macro indicators are temporarily unavailable',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const isDegraded =
      availableCount < indicators.length || snapshot.freshness.isStale;
    logRequest(EVENT, 200, startedAt, { availableCount });
    return jsonResponse(
      snapshot,
      isDegraded ? CDN_CACHE_DEGRADED : CDN_CACHE_MACRO,
    );
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
