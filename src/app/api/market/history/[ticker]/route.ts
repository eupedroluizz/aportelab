import { normalizeB3Ticker } from '@/lib/domain/constants';
import { B3TickerSchema } from '@/lib/domain/schemas';
import {
  getAssetHistory,
  isHistoryRange,
  HISTORY_RANGES,
} from '@/lib/market/service';
import {
  CDN_CACHE_HISTORY,
  handleRouteError,
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.history';

export async function GET(
  request: Request,
  context: { params: Promise<{ ticker: string }> },
): Promise<Response> {
  const startedAt = Date.now();
  try {
    const { ticker: rawTicker } = await context.params;
    const normalized = normalizeB3Ticker(rawTicker ?? '');
    const parsed = B3TickerSchema.safeParse(normalized);
    if (!parsed.success) {
      return validationErrorResponse(
        EVENT,
        'INVALID_TICKER',
        'Invalid B3 ticker',
        startedAt,
      );
    }

    const url = new URL(request.url);
    const rangeRaw = url.searchParams.get('range') ?? '1y';
    if (!isHistoryRange(rangeRaw)) {
      return validationErrorResponse(
        EVENT,
        'INVALID_RANGE',
        `Invalid range. Allowed: ${HISTORY_RANGES.join(', ')}`,
        startedAt,
      );
    }

    const history = await getAssetHistory(normalized, rangeRaw);
    logRequest(EVENT, 200, startedAt, { range: rangeRaw });
    return jsonResponse(history, CDN_CACHE_HISTORY);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
