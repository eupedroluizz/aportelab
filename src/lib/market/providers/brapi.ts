/**
 * brapi.dev fallback provider (Plan B for quotes).
 *
 * - Strict `concurrency = 1` serialized queue (free tier allows 1 request at a time).
 * - Simple circuit breaker on HTTP 429 / 5xx.
 * - `BRAPI_TOKEN` is read strictly server-side from `process.env.BRAPI_TOKEN`
 *   (never a NEXT_PUBLIC_ variable and never logged).
 */

import { MARKET_FETCH_TIMEOUT_MS } from '@/lib/domain/constants';
import type {
  AssetHistorySeries,
  HistoryBar,
  MarketQuote,
} from '@/lib/market/contracts';
import type { TickerSymbol } from '@/lib/domain/types';
import {
  parseDecimalInput,
  toCivilDate,
  todayCivilDate,
} from './normalize';

export const BRAPI_BASE_URL = 'https://brapi.dev';
export const BRAPI_CIRCUIT_FAILURE_THRESHOLD = 3;
export const BRAPI_CIRCUIT_COOLDOWN_MS = 60_000;

let queueTail: Promise<unknown> = Promise.resolve();
let consecutiveBreakerFailures = 0;
let circuitOpenUntil = 0;

export function resetBrapiStateForTests(): void {
  queueTail = Promise.resolve();
  consecutiveBreakerFailures = 0;
  circuitOpenUntil = 0;
}

function isCircuitOpen(now: number = Date.now()): boolean {
  return circuitOpenUntil > now;
}

function recordBreakerFailure(now: number = Date.now()): void {
  consecutiveBreakerFailures += 1;
  if (consecutiveBreakerFailures >= BRAPI_CIRCUIT_FAILURE_THRESHOLD) {
    circuitOpenUntil = now + BRAPI_CIRCUIT_COOLDOWN_MS;
  }
}

function resetBreaker(): void {
  consecutiveBreakerFailures = 0;
  circuitOpenUntil = 0;
}

/**
 * Serializes tasks so at most one brapi HTTP request is in flight.
 */
export function enqueueBrapiTask<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(task, task);
  queueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function readToken(): string | null {
  const token = process.env.BRAPI_TOKEN;
  if (typeof token !== 'string') {
    return null;
  }
  const trimmed = token.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function requestBrapiQuotePayload(
  ticker: string,
  fetchImpl: typeof fetch,
  extraParams: Record<string, string> = {},
): Promise<Record<string, unknown>> {
  return enqueueBrapiTask(async () => {
    if (isCircuitOpen()) {
      throw new Error('brapi circuit breaker is open');
    }
    const url = new URL(
      `/api/quote/${encodeURIComponent(ticker)}`,
      BRAPI_BASE_URL,
    );
    const token = readToken();
    for (const [key, value] of Object.entries(extraParams)) {
      url.searchParams.set(key, value);
    }
    const headers: Record<string, string> = { accept: 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
      headers,
    });
    if (response.status === 429 || response.status >= 500) {
      recordBreakerFailure();
      throw new Error(`brapi failed with HTTP ${response.status}`);
    }
    if (!response.ok) {
      throw new Error(`brapi failed with HTTP ${response.status}`);
    }
    resetBreaker();
    const payload: unknown = await response.json();
    const root = asRecord(payload);
    const results = root?.results;
    if (!Array.isArray(results) || results.length === 0) {
      throw new Error('brapi payload missing results');
    }
    const first = asRecord(results[0]);
    if (!first) {
      throw new Error('brapi payload missing result item');
    }
    return first;
  });
}

export async function getBrapiQuote(
  ticker: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MarketQuote> {
  const data = await requestBrapiQuotePayload(ticker, fetchImpl);
  const price = parseDecimalInput(data.regularMarketPrice, 4);
  if (price === null) {
    throw new Error('brapi payload missing regularMarketPrice');
  }
  const nameRaw =
    typeof data.longName === 'string'
      ? data.longName
      : typeof data.shortName === 'string'
        ? data.shortName
        : undefined;
  const fundamentals: NonNullable<MarketQuote['fundamentals']> = {};
  const dy = parseDecimalInput(data.dividendYield, 4);
  if (dy !== null) {
    fundamentals.dy12mPct = dy;
    fundamentals.isGrossDividendEstimate = true;
  }
  const pe = parseDecimalInput(data.priceEarnings, 4);
  if (pe !== null) {
    fundamentals.pe = pe;
  }
  const eps = parseDecimalInput(data.earningsPerShare, 4);
  if (eps !== null) {
    fundamentals.lpa = eps;
  }
  const bookValue = parseDecimalInput(data.bookValue, 4);
  if (bookValue !== null) {
    fundamentals.vpa = bookValue;
    fundamentals.bookValue = bookValue;
  }
  const pvp = parseDecimalInput(data.priceToBook, 4);
  if (pvp !== null) {
    fundamentals.pvp = pvp;
  }
  const now = new Date();
  return {
    ticker: ticker as TickerSymbol,
    name: nameRaw,
    currency: typeof data.currency === 'string' ? data.currency : 'BRL',
    price,
    previousClose: parseDecimalInput(data.regularMarketPreviousClose, 4),
    changeAmount: parseDecimalInput(data.regularMarketChange, 4),
    changePct: parseDecimalInput(data.regularMarketChangePercent, 4),
    high52w: parseDecimalInput(data.fiftyTwoWeekHigh, 4),
    low52w: parseDecimalInput(data.fiftyTwoWeekLow, 4),
    marketCap: parseDecimalInput(data.marketCap, 2),
    volume: parseDecimalInput(data.regularMarketVolume, 2),
    fundamentals,
    freshness: {
      source: 'LIVE_BRAPI',
      fetchedAt: now.toISOString(),
      referenceDate: todayCivilDate(now),
      isStale: false,
      label: 'Fallback brapi.dev',
    },
  };
}

/**
 * Limited history fallback (brapi free tier exposes ~3 months of daily data).
 */
export async function getBrapiHistory(
  ticker: string,
  range: '1mo' | '3mo',
  fetchImpl: typeof fetch = fetch,
): Promise<AssetHistorySeries> {
  const data = await requestBrapiQuotePayload(ticker, fetchImpl, {
    range,
    interval: '1d',
    fundamental: 'false',
  });
  const historical = data.historicalDataPrice;
  if (!Array.isArray(historical)) {
    throw new Error('brapi payload missing historicalDataPrice');
  }
  const bars: HistoryBar[] = [];
  for (const entry of historical) {
    const record = asRecord(entry);
    if (!record) {
      continue;
    }
    const close = parseDecimalInput(record.close, 4);
    if (close === null) {
      continue;
    }
    const rawDate = record.date;
    const dateObj =
      typeof rawDate === 'number'
        ? new Date(rawDate > 1e12 ? rawDate : rawDate * 1000)
        : typeof rawDate === 'string'
          ? new Date(rawDate)
          : null;
    if (!dateObj || Number.isNaN(dateObj.getTime())) {
      continue;
    }
    bars.push({
      date: toCivilDate(dateObj),
      open: parseDecimalInput(record.open, 4),
      high: parseDecimalInput(record.high, 4),
      low: parseDecimalInput(record.low, 4),
      close,
      adjClose: null,
      volume: parseDecimalInput(record.volume, 2),
    });
  }
  bars.sort((a, b) => a.date.localeCompare(b.date));
  if (bars.length === 0) {
    throw new Error('brapi returned no historical bars');
  }
  const now = new Date();
  return {
    ticker: ticker as TickerSymbol,
    interval: '1d',
    bars,
    splits: [],
    dividends: [],
    hasSplitAfterStart: false,
    freshness: {
      source: 'LIVE_BRAPI',
      fetchedAt: now.toISOString(),
      referenceDate: bars[bars.length - 1]?.date ?? todayCivilDate(now),
      isStale: false,
      label: 'Fallback brapi.dev',
    },
  };
}
