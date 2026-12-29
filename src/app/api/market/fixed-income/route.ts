import { NextResponse } from 'next/server';
import { fetchTesouroDiretoFromCdn } from '@/lib/market/providers/snapshot-cdn';
import {
  CDN_CACHE_FII_CVM,
  handleRouteError,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.fixed_income';
const CDN_CACHE_DEGRADED = 'public, s-maxage=300, stale-while-revalidate=3600';

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const cdnDataset = await fetchTesouroDiretoFromCdn();
    if (cdnDataset && Object.keys(cdnDataset.records).length > 0) {
      const values = Object.values(cdnDataset.records);
      const isDegraded = values.some((item) => item.freshness.isStale);
      logRequest(EVENT, 200, startedAt, {
        source: 'cdn',
        recordCount: values.length,
      });
      return jsonResponse(
        cdnDataset,
        isDegraded ? CDN_CACHE_DEGRADED : CDN_CACHE_FII_CVM,
      );
    }

    logRequest(EVENT, 503, startedAt, {
      errorCode: 'TESOURO_UNAVAILABLE',
    });
    return NextResponse.json(
      {
        error: {
          code: 'TESOURO_UNAVAILABLE',
          message:
            'Dados ao vivo do Tesouro Direto indisponíveis no momento. Sua carteira local continua intacta; se o problema persistir, reporte no suporte.',
        },
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
