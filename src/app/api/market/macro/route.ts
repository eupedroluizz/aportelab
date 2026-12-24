import { getMacroSnapshot } from '@/lib/market/service';
import {
  CDN_CACHE_MACRO,
  handleRouteError,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.macro';

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const snapshot = await getMacroSnapshot();
    logRequest(EVENT, 200, startedAt);
    return jsonResponse(snapshot, CDN_CACHE_MACRO);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
