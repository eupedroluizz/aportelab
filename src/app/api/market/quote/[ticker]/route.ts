import { normalizeB3Ticker } from '@/lib/domain/constants';
import { B3TickerSchema } from '@/lib/domain/schemas';
import { getQuote } from '@/lib/market/service';
import {
  CDN_CACHE_QUOTE,
  handleRouteError,
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.quote';

export async function GET(
  _request: Request,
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
    const quote = await getQuote(normalized);
    logRequest(EVENT, 200, startedAt);
    return jsonResponse(quote, CDN_CACHE_QUOTE);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
