import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MAX_BATCH_QUOTES_TICKERS,
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import { B3TickerSchema, TickerSymbolSchema } from '@/lib/domain/schemas';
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
const MAX_RAW_TICKERS_PARAM = 30;
const CDN_CACHE_DEGRADED = 'public, s-maxage=60, stale-while-revalidate=300';

const AllowedMarket = z.enum(['B3', 'US', 'CRYPTO']);
const DEFAULT_MARKET: 'B3' | 'US' | 'CRYPTO' = 'B3';

export async function GET(request: Request): Promise<Response> {
  const startedAt = Date.now();
  try {
    const url = new URL(request.url);
    const rawParam = url.searchParams.get('tickers') ?? '';
    const marketParam = url.searchParams.get('market') ?? String(DEFAULT_MARKET);
    const marketResult = AllowedMarket.safeParse(marketParam);
    if (!marketResult.success) {
      return validationErrorResponse(
        EVENT,
        'INVALID_MARKET',
        'market must be B3, US, or CRYPTO',
        startedAt,
      );
    }
    const market: 'B3' | 'US' | 'CRYPTO' = marketResult.data;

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

    if (rawList.length > MAX_RAW_TICKERS_PARAM) {
      return validationErrorResponse(
        EVENT,
        'TOO_MANY_TICKERS',
        `At most ${MAX_RAW_TICKERS_PARAM} ticker entries are allowed in query`,
        startedAt,
      );
    }

    const unique = new Set<string>();
    for (const raw of rawList) {
      const normalized =
        market === 'B3' ? normalizeB3Ticker(raw) : raw.toUpperCase();
      const schema = market === 'B3' ? B3TickerSchema : TickerSymbolSchema;
      const parsed = schema.safeParse(normalized);
      if (!parsed.success) {
        return validationErrorResponse(
          EVENT,
          'INVALID_TICKER',
          'Invalid ticker in "tickers"',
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

    const quotes = market === 'B3'
      ? await getQuotesBatch(sorted)
      : await getQuotesBatch(sorted, { market });
    const quoteValues = Object.values(quotes);
    if (quoteValues.length === 0) {
      logRequest(EVENT, 503, startedAt, {
        requestedCount: sorted.length,
        returnedCount: 0,
        errorCode: 'MARKET_DATA_UNAVAILABLE',
      });
      return NextResponse.json(
        {
          error: {
            code: 'MARKET_DATA_UNAVAILABLE',
            message: 'Unable to fetch quotes for the requested tickers',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const missing = sorted.filter((ticker) => !(ticker in quotes));
    const isDegraded =
      missing.length > 0 || quoteValues.some((quote) => quote.freshness.isStale);
    logRequest(EVENT, 200, startedAt, {
      requestedCount: sorted.length,
      returnedCount: quoteValues.length,
      market,
      degraded: isDegraded,
    });
    return jsonResponse(
      { quotes, missing },
      isDegraded ? CDN_CACHE_DEGRADED : CDN_CACHE_QUOTE,
    );
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
