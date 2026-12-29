/**
 * CoinGecko Demo API provider (free tier, no key required; optional x-cg-demo-api-key).
 *
 * Zero new dependencies: uses native `fetch` only.
 * Never logs the COINGECKO_DEMO_API_KEY secret.
 *
 * Endpoint: https://api.coingecko.com/api/v3/simple/price?ids=...&vs_currencies=brl,usd&include_24hr_change=true
 *
 * Falls back to yahoo-finance2 (<SYM>-BRL or <SYM>-USD) on 429/5xx, network failure,
 * or when the symbol is not present in COINGECKO_SYMBOL_MAP.
 */

import { MARKET_FETCH_TIMEOUT_MS } from '@/lib/domain/constants';
import { COINGECKO_SYMBOL_MAP } from '@/lib/market/b3-catalog-seed';
import type { MarketQuote } from '@/lib/market/contracts';
import type { CivilDate, DecimalString, TickerSymbol } from '@/lib/domain/types';
import { D, ZERO, toDecimalString, type Decimal } from '@/lib/finance/decimal';
import {
  getYahooHistoryRaw,
  getYahooQuoteRaw,
  type HistoryRange,
} from './yahoo';

export const COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3';

export interface CoinGeckoPriceItem {
  brl?: number | null;
  usd?: number | null;
  brl_24h_change?: number | null;
  usd_24h_change?: number | null;
}

export interface CoinGeckoPriceResponse {
  [id: string]: CoinGeckoPriceItem;
}

const DEMO_API_KEY = process.env.COINGECKO_DEMO_API_KEY;

function buildHeaders(): HeadersInit {
  const headers: HeadersInit = { accept: 'application/json' };
  if (DEMO_API_KEY && DEMO_API_KEY.trim().length > 0) {
    headers['x-cg-demo-api-key'] = DEMO_API_KEY;
  }
  return headers;
}

function formatChangePct(raw: number | null | undefined): DecimalString | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) {
    return null;
  }
  return toDecimalString(D(raw), 4);
}

/**
 * Resolves the fxUsdBrl rate (BRL per USD) when both currencies are present.
 * brl / usd in Decimal.
 */
function computeFxUsdBrl(
  brlPrice: Decimal,
  usdPrice: Decimal,
): DecimalString | undefined {
  if (usdPrice.lte(ZERO) || brlPrice.lte(ZERO)) {
    return undefined;
  }
  return toDecimalString(brlPrice.div(usdPrice), 8);
}

function mapCoinGeckoResponse(
  symbol: string,
  cgId: string,
  data: CoinGeckoPriceResponse,
  currency: 'BRL' | 'USD',
): MarketQuote | null {
  const item = data[cgId];
  if (!item) {
    return null;
  }

  const brlRaw = item.brl ?? null;
  const usdRaw = item.usd ?? null;
  const brlChange = item.brl_24h_change ?? null;
  const usdChange = item.usd_24h_change ?? null;

  const brlPrice = brlRaw !== null ? D(brlRaw) : null;
  const usdPrice = usdRaw !== null ? D(usdRaw) : null;

  // Select the price in the requested currency.
  let price: Decimal | null = null;
  let changePct: DecimalString | null = null;
  if (currency === 'BRL' && brlPrice !== null && brlPrice.gt(ZERO)) {
    price = brlPrice;
    changePct = formatChangePct(brlChange);
  } else if (currency === 'USD' && usdPrice !== null && usdPrice.gt(ZERO)) {
    price = usdPrice;
    changePct = formatChangePct(usdChange);
  }

  if (price === null || price.lte(ZERO)) {
    return null;
  }

  const fxUsdBrl =
    brlPrice !== null && usdPrice !== null
      ? computeFxUsdBrl(brlPrice, usdPrice)
      : undefined;

  const now = new Date();
  const today = now.toISOString().slice(0, 10) as CivilDate;

  return {
    ticker: symbol as TickerSymbol,
    name: symbol,
    currency,
    price: toDecimalString(price),
    fxUsdBrl,
    changePct,
    freshness: {
      source: 'LIVE_COINGECKO',
      fetchedAt: now.toISOString(),
      referenceDate: today,
      isStale: false,
    },
  };
}

export async function getCoinGeckoQuote(
  symbol: string,
  currency: 'BRL' | 'USD' = 'BRL',
  options: { fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<MarketQuote | null> {
  const cgId = COINGECKO_SYMBOL_MAP[symbol];
  if (!Object.hasOwn(COINGECKO_SYMBOL_MAP, symbol) || !cgId) {
    return null;
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const vsCurrencies = currency === 'BRL' ? 'brl,usd' : 'usd,brl';
  const url = new URL(`${COINGECKO_BASE_URL}/simple/price`);
  url.searchParams.set('ids', cgId);
  url.searchParams.set('vs_currencies', vsCurrencies);
  url.searchParams.set('include_24hr_change', 'true');

  try {
    const response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
      headers: buildHeaders(),
    });

    if (!response.ok) {
      // 429 / 5xx -> signal fallback to caller.
      return null;
    }

    const data = (await response.json()) as CoinGeckoPriceResponse;
    const quote = mapCoinGeckoResponse(symbol, cgId, data, currency);
    if (quote) {
      return quote;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Yahoo fallback for CRYPTO when CoinGecko is unavailable or symbol missing.
 * Tries `<SYM>-BRL` first, then `<SYM>-USD`.
 */
export async function getYahooCryptoFallbackQuote(
  symbol: string,
  currency: 'BRL' | 'USD' = 'BRL',
  options: { now?: Date } = {},
): Promise<MarketQuote | null> {
  const candidates =
    currency === 'BRL'
      ? [`${symbol}-BRL`, `${symbol}-USD`]
      : [`${symbol}-USD`, `${symbol}-BRL`];

  for (const candidate of candidates) {
    try {
      const quote = await getYahooQuoteRaw(candidate, options);
      if (quote && D(quote.price).gt(ZERO)) {
        // Override ticker to the user-facing symbol, keep Yahoo's currency.
        return {
          ...quote,
          ticker: symbol as TickerSymbol,
          currency: quote.currency === 'USD' ? 'USD' : 'BRL',
        };
      }
    } catch {
      // Try next candidate.
      continue;
    }
  }
  return null;
}

/**
 * Yahoo history fallback for CRYPTO: `<SYM>-BRL` then `<SYM>-USD`.
 */
export async function getYahooCryptoFallbackHistory(
  symbol: string,
  range: HistoryRange,
  options: { now?: Date } = {},
): Promise<{
  series: Awaited<ReturnType<typeof getYahooHistoryRaw>>;
  usedSymbol: string;
} | null> {
  const candidates = [`${symbol}-BRL`, `${symbol}-USD`];

  for (const candidate of candidates) {
    try {
      const series = await getYahooHistoryRaw(candidate, range, options);
      if (series.bars.length > 0) {
        return {
          series: {
            ...series,
            ticker: symbol as TickerSymbol,
          },
          usedSymbol: candidate,
        };
      }
    } catch {
      continue;
    }
  }
  return null;
}
