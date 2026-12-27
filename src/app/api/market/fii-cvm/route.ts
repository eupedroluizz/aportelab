import { NextResponse } from 'next/server';
import { getFiiCvmDataset } from '@/lib/market/service';
import {
  CDN_CACHE_FII_CVM,
  handleRouteError,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.fii_cvm';
const CDN_CACHE_DEGRADED = 'public, s-maxage=60, stale-while-revalidate=300';

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const dataset = await getFiiCvmDataset();
    const recordValues = Object.values(dataset.records);
    if (recordValues.length === 0) {
      logRequest(EVENT, 503, startedAt, {
        recordCount: 0,
        errorCode: 'MARKET_DATA_UNAVAILABLE',
      });
      return NextResponse.json(
        {
          error: {
            code: 'MARKET_DATA_UNAVAILABLE',
            message: 'CVM FII dataset is temporarily unavailable',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const isDegraded = recordValues.some((record) => record.freshness.isStale);
    logRequest(EVENT, 200, startedAt, {
      recordCount: recordValues.length,
    });
    return jsonResponse(
      dataset,
      isDegraded ? CDN_CACHE_DEGRADED : CDN_CACHE_FII_CVM,
    );
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
