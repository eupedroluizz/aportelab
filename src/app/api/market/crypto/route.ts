/**
 * GET /api/market/crypto?symbols=BTC,ETH&currency=BRL
 *
 * CoinGecko Demo API-backed crypto quote endpoint.
 * - Validates symbols with GLOBAL_TICKER_REGEX, max 30 symbols.
 * - Returns 400 with Cache-Control: no-store if invalid or empty.
 * - Cache CDN normal on full response, degraded on partial.
 * - 503 with Cache-Control: no-store if no quote obtained (anti empty-cache).
 */

import { NextResponse } from 'next/server';
import { TickerSymbolSchema } from '@/lib/domain/schemas';
import { getCoinGeckoQuote, getYahooCryptoFallbackQuote } from '@/lib/market/providers/coingecko';
import { z } from 'zod';
import {
  CDN_CACHE_QUOTE,
  handleRouteError,
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.crypto';
const MAX_RAW_SYMBOLS = 30;
const CDN_CACHE_DEGRADED = 'public, s-maxage=60, stale-while-revalidate=300';

const AllowedCurrency = z.enum(['BRL', 'USD']);

export async function GET(request: Request): Promise<Response> {
  const startedAt = Date.now();
  try {
    const url = new URL(request.url);
    const rawSymbols = url.searchParams.get('symbols') ?? '';
    const currencyParam = url.searchParams.get('currency') ?? 'BRL';

    const currencyResult = AllowedCurrency.safeParse(currencyParam);
    if (!currencyResult.success) {
      return validationErrorResponse(
        EVENT,
        'INVALID_CURRENCY',
        'currency must be BRL or USD',
        startedAt,
      );
    }
    const currency: 'BRL' | 'USD' = currencyResult.data;

    const symbolList = rawSymbols
      .split(',')
      .map((value) => value.trim().toUpperCase())
      .filter((value) => value.length > 0);

    if (symbolList.length === 0) {
      return validationErrorResponse(
        EVENT,
        'INVALID_SYMBOLS',
        'Query parameter "symbols" is required',
        startedAt,
      );
    }

    if (symbolList.length > MAX_RAW_SYMBOLS) {
      return validationErrorResponse(
        EVENT,
        'TOO_MANY_SYMBOLS',
        `At most ${MAX_RAW_SYMBOLS} symbols are allowed`,
        startedAt,
      );
    }

    // Validate each symbol with GLOBAL_TICKER_REGEX / TickerSymbolSchema.
    const unique = new Set<string>();
    for (const raw of symbolList) {
      const parsed = TickerSymbolSchema.safeParse(raw);
      if (!parsed.success) {
        return validationErrorResponse(
          EVENT,
          'INVALID_SYMBOL',
          `Invalid symbol: ${raw}`,
          startedAt,
        );
      }
      unique.add(raw);
    }

    const sorted = Array.from(unique).sort((a, b) => a.localeCompare(b));

    // Fetch quotes concurrently: CoinGecko first, then Yahoo fallback.
    const quotes: Record<string, unknown> = {};
    const missing: string[] = [];

    const settled = await Promise.allSettled(
      sorted.map(async (symbol) => {
        let quote = await getCoinGeckoQuote(symbol, currency);
        if (!quote) {
          quote = await getYahooCryptoFallbackQuote(symbol, currency);
        }
        return { symbol, quote };
      }),
    );

    for (let i = 0; i < sorted.length; i += 1) {
      const symbol = sorted[i]!;
      const result = settled[i];
      if (result?.status === 'fulfilled' && result.value.quote) {
        quotes[symbol] = result.value.quote;
      } else {
        missing.push(symbol);
      }
    }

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
            message: 'Unable to fetch crypto quotes for the requested symbols',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const isDegraded = missing.length > 0;
    logRequest(EVENT, 200, startedAt, {
      requestedCount: sorted.length,
      returnedCount: quoteValues.length,
      currency,
      degraded: isDegraded,
    });

    return jsonResponse(
      { quotes, missing, currency },
      isDegraded ? CDN_CACHE_DEGRADED : CDN_CACHE_QUOTE,
    );
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
