import {
  getSeedB3Catalog,
  mergeCatalogWithGlobalSeed,
} from '@/lib/market/b3-catalog-seed';
import { fetchB3CatalogFromCdn } from '@/lib/market/providers/snapshot-cdn';
import {
  CDN_CACHE_CATALOG,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.catalog';

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const cdnCatalog = await fetchB3CatalogFromCdn();
    const payload = cdnCatalog
      ? mergeCatalogWithGlobalSeed(cdnCatalog)
      : getSeedB3Catalog();
    logRequest(EVENT, 200, startedAt, {
      source: payload.source,
      count: payload.count,
    });
    return jsonResponse(payload, CDN_CACHE_CATALOG);
  } catch {
    const fallback = getSeedB3Catalog();
    logRequest(EVENT, 200, startedAt, {
      source: fallback.source,
      count: fallback.count,
    });
    return jsonResponse(fallback, CDN_CACHE_CATALOG);
  }
}
