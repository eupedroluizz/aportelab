import { getFiiCvmDataset } from '@/lib/market/service';
import {
  CDN_CACHE_FII_CVM,
  handleRouteError,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.fii_cvm';

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const dataset = await getFiiCvmDataset();
    logRequest(EVENT, 200, startedAt, {
      recordCount: Object.keys(dataset.records).length,
    });
    return jsonResponse(dataset, CDN_CACHE_FII_CVM);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
