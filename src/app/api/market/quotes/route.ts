import {
  MAX_BATCH_QUOTES_TICKERS,
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import { B3TickerSchema } from '@/lib/domain/schemas';
import { getQuotesBatch } from '@/lib/market/service';
import {
  CDN_CACHE_QUOTE,
  handleRouteError,
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.quotes';

export async function GET(request: Request): Promise<Response> {
  const startedAt = Date.now();
  try {
    const url = new URL(request.url);
    const rawParam = url.searchParams.get('tickers') ?? '';
    const rawList = rawParam
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0);

    if (rawList.length === 0) {
      return validationErrorResponse(
        EVENT,
        'INVALID_TICKERS',
        'Query parameter "tickers" is required',
        startedAt,
      );
    }

    const unique = new Set<string>();
    for (const raw of rawList) {
      const normalized = normalizeB3Ticker(raw);
      const parsed = B3TickerSchema.safeParse(normalized);
      if (!parsed.success) {
        return validationErrorResponse(
          EVENT,
          'INVALID_TICKER',
          'Invalid B3 ticker in "tickers"',
          startedAt,
        );
      }
      unique.add(normalized);
    }

    const sorted = Array.from(unique).sort((a, b) => a.localeCompare(b));
    if (sorted.length > MAX_BATCH_QUOTES_TICKERS) {
      return validationErrorResponse(
        EVENT,
        'TOO_MANY_TICKERS',
        `At most ${MAX_BATCH_QUOTES_TICKERS} tickers are allowed`,
        startedAt,
      );
    }

    const quotes = await getQuotesBatch(sorted);
    const missing = sorted.filter((ticker) => !(ticker in quotes));
    logRequest(EVENT, 200, startedAt, {
      requestedCount: sorted.length,
      returnedCount: Object.keys(quotes).length,
    });
    return jsonResponse({ quotes, missing }, CDN_CACHE_QUOTE);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
