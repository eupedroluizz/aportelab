/**
 * Yahoo Finance provider using yahoo-finance2 v4 (`new YahooFinance()` + `chart()`).
 *
 * Rules enforced:
 * - NEVER use the legacy default singleton export.
 * - B3 symbols use the `.SA` suffix.
 * - `close` (split-adjusted) is always kept separate from `adjClose` (dividend-adjusted).
 *   `adjClose` is NEVER substituted for `close`.
 * - Dividend yield is computed from real `events.dividends` over 12 months,
 *   never from Yahoo's distorted `summaryDetail.dividendYield`.
 * - IFIX historical series NEVER uses `IFIX.SA` or `^IFIX`; falls back to `XFIX11.SA`
 *   explicitly labelled as a proxy.
 */

import YahooFinance from 'yahoo-finance2';
import { MARKET_FETCH_TIMEOUT_MS } from '@/lib/domain/constants';
import type {
  AssetHistorySeries,
  BcbSeriesPoint,
  HistoryBar,
  HistoryDividendEvent,
  HistorySplitEvent,
  MacroIndicatorValue,
  MarketQuote,
} from '@/lib/market/contracts';
import type { CivilDate, DecimalString, TickerSymbol } from '@/lib/domain/types';
import {
  formatDecimal,
  formatDecimalRequired,
  shiftCivilDate,
  toCivilDate,
  todayCivilDate,
} from './normalize';

export type HistoryRange = '1mo' | '3mo' | '6mo' | '1y' | '2y' | '5y';

export const HISTORY_RANGE_DAYS: Record<HistoryRange, number> = {
  '1mo': 30,
  '3mo': 90,
  '6mo': 180,
  '1y': 365,
  '2y': 730,
  '5y': 1825,
};

export const YAHOO_INDEX_SYMBOLS = {
  IBOV: '^BVSP',
  SP500: '^GSPC',
  USDBRL: 'BRL=X',
} as const;

export const YAHOO_IFIX_PROXY_SYMBOL = 'XFIX11.SA';
export const YAHOO_IFIX_PROXY_LABEL = 'XFIX11 (ETF proxy do IFIX na B3)';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface YahooChartQuote {
  date: Date | string;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close: number | null;
  adjclose?: number | null;
  adjClose?: number | null;
  volume?: number | null;
}

export interface YahooChartSplit {
  date: Date | string;
  numerator: number;
  denominator: number;
}

export interface YahooChartDividend {
  date: Date | string;
  amount: number;
}

export interface YahooChartEvents {
  splits?: YahooChartSplit[] | Record<string, YahooChartSplit>;
  dividends?: YahooChartDividend[] | Record<string, YahooChartDividend>;
}

export interface YahooChartMeta {
  currency?: string;
  symbol?: string;
  longName?: string;
  shortName?: string;
  regularMarketPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  regularMarketChangePercent?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  regularMarketTime?: Date | string;
}

export interface YahooChartResult {
  meta: YahooChartMeta;
  quotes: YahooChartQuote[];
  events?: YahooChartEvents;
}

export interface YahooChartCallOptions {
  period1: Date;
  period2?: Date;
  interval?: '1d' | '5m' | '15m' | '60m';
  events?: string;
  return?: 'array' | 'object';
}

export interface YahooChartModuleOptions {
  validateResult?: boolean;
  fetchOptions?: { signal?: AbortSignal };
}

export interface YahooChartClient {
  chart(
    symbol: string,
    options: YahooChartCallOptions,
    moduleOptions?: YahooChartModuleOptions,
  ): Promise<YahooChartResult>;
}

const yahooFinance = new YahooFinance();

const defaultYahooClient: YahooChartClient = {
  chart(symbol, options, moduleOptions) {
    const client = yahooFinance as unknown as {
      chart(
        sym: string,
        opts: unknown,
        modOpts?: unknown,
      ): Promise<YahooChartResult>;
    };
    return client.chart(symbol, options, moduleOptions);
  },
};

let injectedClient: YahooChartClient | null = null;

export function setYahooChartClientForTests(client: YahooChartClient | null): void {
  injectedClient = client;
}

function getClient(): YahooChartClient {
  return injectedClient ?? defaultYahooClient;
}

async function callYahooChart(
  symbol: string,
  options: Omit<YahooChartCallOptions, 'return'>,
): Promise<YahooChartResult> {
  return getClient().chart(
    symbol,
    { ...options, interval: options.interval ?? '1d', return: 'array' },
    {
      validateResult: true,
      fetchOptions: { signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS) },
    },
  );
}

function toDate(value: Date | string | number | undefined): Date | null {
  if (value === undefined || value === null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeEventArray<T>(value: T[] | Record<string, T> | undefined): T[] {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value;
  }
  return Object.values(value);
}

function parseSplits(result: YahooChartResult): HistorySplitEvent[] {
  const splits: HistorySplitEvent[] = [];
  for (const raw of normalizeEventArray(result.events?.splits)) {
    const date = toDate(raw.date);
    if (!date) {
      continue;
    }
    if (
      typeof raw.numerator !== 'number' ||
      typeof raw.denominator !== 'number' ||
      !Number.isFinite(raw.numerator) ||
      !Number.isFinite(raw.denominator) ||
      raw.denominator === 0
    ) {
      continue;
    }
    splits.push({
      date: toCivilDate(date),
      numerator: formatDecimalRequired(raw.numerator, 6),
      denominator: formatDecimalRequired(raw.denominator, 6),
      ratio: formatDecimalRequired(raw.numerator / raw.denominator, 6),
    });
  }
  return splits.sort((a, b) => a.date.localeCompare(b.date));
}

function parseDividends(result: YahooChartResult): HistoryDividendEvent[] {
  const dividends: HistoryDividendEvent[] = [];
  for (const raw of normalizeEventArray(result.events?.dividends)) {
    const date = toDate(raw.date);
    if (!date || typeof raw.amount !== 'number' || !Number.isFinite(raw.amount)) {
      continue;
    }
    dividends.push({
      date: toCivilDate(date),
      amount: formatDecimalRequired(raw.amount, 6),
      type: 'DIVIDEND',
    });
  }
  return dividends.sort((a, b) => a.date.localeCompare(b.date));
}

interface ParsedBar {
  date: CivilDate;
  bar: HistoryBar;
  rawDate: Date;
}

function parseBars(result: YahooChartResult): ParsedBar[] {
  const parsed: ParsedBar[] = [];
  for (const quote of result.quotes ?? []) {
    // NEVER substitute adjClose for close: a missing close omits the bar.
    if (typeof quote.close !== 'number' || !Number.isFinite(quote.close)) {
      continue;
    }
    const date = toDate(quote.date);
    if (!date) {
      continue;
    }
    const rawAdjClose =
      typeof quote.adjclose === 'number'
        ? quote.adjclose
        : typeof quote.adjClose === 'number'
          ? quote.adjClose
          : null;
    const civilDate = toCivilDate(date);
    parsed.push({
      date: civilDate,
      rawDate: date,
      bar: {
        date: civilDate,
        open: formatDecimal(quote.open, 4),
        high: formatDecimal(quote.high, 4),
        low: formatDecimal(quote.low, 4),
        close: formatDecimalRequired(quote.close, 4),
        adjClose: formatDecimal(rawAdjClose, 4),
        volume: formatDecimal(quote.volume, 2),
      },
    });
  }
  return parsed.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Fetches the daily historical series for a B3 ticker via `chart()` (appends `.SA`).
 */
export async function getYahooHistory(
  ticker: string,
  range: HistoryRange,
  options: { now?: Date } = {},
): Promise<AssetHistorySeries> {
  return getYahooHistoryWithSuffix(ticker, range, '.SA', options);
}

/**
 * Fetches the daily historical series for a US ticker via `chart()` (no `.SA` suffix).
 * Currency is preserved as USD from Yahoo meta.
 */
export async function getYahooHistoryUs(
  ticker: string,
  range: HistoryRange,
  options: { now?: Date } = {},
): Promise<AssetHistorySeries> {
  return getYahooHistoryWithSuffix(ticker, range, '', options);
}

function getYahooHistoryWithSuffix(
  ticker: string,
  range: HistoryRange,
  suffix: string,
  options: { now?: Date },
): Promise<AssetHistorySeries> {
  const now = options.now ?? new Date();
  const period1 = new Date(now.getTime() - HISTORY_RANGE_DAYS[range] * DAY_MS);
  const symbol = `${ticker}${suffix}`;
  return callYahooChart(symbol, {
    period1,
    period2: now,
    interval: '1d',
    events: 'div|split',
  }).then((result) => {
    const parsedBars = parseBars(result);
    const bars = parsedBars.map((entry) => entry.bar);
    const splits = parseSplits(result);
    const dividends = parseDividends(result);

    const firstBarDate = bars[0]?.date;
    const hasSplitAfterStart = firstBarDate
      ? splits.some((split) => split.date >= firstBarDate)
      : splits.length > 0;

    const referenceDate: CivilDate =
      bars[bars.length - 1]?.date ?? todayCivilDate(now);

    return {
      ticker: ticker as TickerSymbol,
      interval: '1d',
      bars,
      splits,
      dividends,
      hasSplitAfterStart,
      freshness: {
        source: 'LIVE_YAHOO',
        fetchedAt: now.toISOString(),
        referenceDate,
        isStale: false,
      },
    };
  });
}

/**
 * Fetches a B3 quote via `chart()` meta + daily bars + real dividend events.
 */
export async function getYahooQuote(
  ticker: string,
  options: { now?: Date } = {},
): Promise<MarketQuote> {
  return getYahooQuoteWithSuffix(ticker, '.SA', 'BRL', options);
}

/**
 * Fetches a US quote via `chart()` meta + daily bars (no `.SA` suffix).
 * Currency is preserved as USD from Yahoo meta.
 */
export async function getYahooQuoteUs(
  ticker: string,
  options: { now?: Date } = {},
): Promise<MarketQuote> {
  return getYahooQuoteWithSuffix(ticker, '', 'USD', options);
}

/**
 * Fetches a quote via `chart()` without appending any suffix.
 * Used by the CoinGecko Yahoo fallback for CRYPTO symbols like `<SYM>-BRL`.
 */
export async function getYahooQuoteRaw(
  ticker: string,
  options: { now?: Date } = {},
): Promise<MarketQuote> {
  return getYahooQuoteWithSuffix(ticker, '', 'BRL', options);
}

/**
 * Fetches a history series via `chart()` without appending any suffix.
 * Used by the CoinGecko Yahoo fallback for CRYPTO symbols like `<SYM>-BRL`.
 */
export async function getYahooHistoryRaw(
  ticker: string,
  range: HistoryRange,
  options: { now?: Date } = {},
): Promise<AssetHistorySeries> {
  return getYahooHistoryWithSuffix(ticker, range, '', options);
}

function getYahooQuoteWithSuffix(
  ticker: string,
  suffix: string,
  defaultCurrency: string,
  options: { now?: Date },
): Promise<MarketQuote> {
  const now = options.now ?? new Date();
  const period1 = new Date(now.getTime() - 366 * DAY_MS);
  const symbol = `${ticker}${suffix}`;
  return callYahooChart(symbol, {
    period1,
    period2: now,
    interval: '1d',
    events: 'div|split',
  }).then((result) => {
    const parsedBars = parseBars(result);
    const latestBar = parsedBars[parsedBars.length - 1];
    const previousBar = parsedBars[parsedBars.length - 2];

    const priceRaw =
      typeof result.meta?.regularMarketPrice === 'number' &&
      Number.isFinite(result.meta.regularMarketPrice)
        ? result.meta.regularMarketPrice
        : latestBar?.bar.close !== undefined
          ? Number(latestBar.bar.close)
          : null;
    if (priceRaw === null || !Number.isFinite(priceRaw)) {
      throw new Error(`Yahoo returned no price for ${symbol}`);
    }
    const price = formatDecimalRequired(priceRaw, 4);

    const prevRaw =
      previousBar?.bar.close !== undefined
        ? Number(previousBar.bar.close)
        : typeof result.meta?.previousClose === 'number'
          ? result.meta.previousClose
          : typeof result.meta?.chartPreviousClose === 'number'
            ? result.meta.chartPreviousClose
            : null;
    const previousClose = formatDecimal(prevRaw, 4);

    const changeAmount =
      prevRaw !== null && Number.isFinite(prevRaw)
        ? formatDecimal(priceRaw - prevRaw, 4)
        : null;
    const changePct =
      typeof result.meta?.regularMarketChangePercent === 'number' &&
      Number.isFinite(result.meta.regularMarketChangePercent)
        ? formatDecimal(result.meta.regularMarketChangePercent, 4)
        : prevRaw !== null && prevRaw !== 0
          ? formatDecimal(((priceRaw - prevRaw) / prevRaw) * 100, 4)
          : null;

    const dividends = parseDividends(result);
    const cutoff = shiftCivilDate(todayCivilDate(now), -365);
    const dividends12m = dividends.filter((event) => event.date >= cutoff);
    let dpaSum = 0;
    for (const event of dividends12m) {
      const amount = Number(event.amount);
      if (Number.isFinite(amount)) {
        dpaSum += amount;
      }
    }
    const dpa12m = formatDecimal(dpaSum, 6);
    const dy12mPct =
      priceRaw > 0 ? formatDecimal((dpaSum / priceRaw) * 100, 4) : null;

    const name = result.meta?.longName ?? result.meta?.shortName;

    return {
      ticker: ticker as TickerSymbol,
      name: name ?? undefined,
      currency: result.meta?.currency ?? defaultCurrency,
      price,
      previousClose,
      changeAmount,
      changePct,
      high52w: formatDecimal(result.meta?.fiftyTwoWeekHigh, 4),
      low52w: formatDecimal(result.meta?.fiftyTwoWeekLow, 4),
      marketCap: null,
      volume: formatDecimal(result.meta?.regularMarketVolume, 2),
      fundamentals: {
        dy12mPct,
        dpa12m,
        isGrossDividendEstimate: true,
      },
      freshness: {
        source: 'LIVE_YAHOO',
        fetchedAt: now.toISOString(),
        referenceDate: latestBar?.date ?? todayCivilDate(now),
        isStale: false,
      },
    };
  });
}

export type YahooMacroIndex = 'IBOV' | 'SP500' | 'IFIX' | 'USDBRL';

export interface YahooIndexIndicatorOptions {
  now?: Date;
}

/**
 * Fetches macro index levels via `chart()`.
 * IFIX always uses the explicitly-labelled XFIX11 ETF proxy.
 */
export async function getYahooIndexIndicator(
  index: YahooMacroIndex,
  options: YahooIndexIndicatorOptions = {},
): Promise<MacroIndicatorValue> {
  const now = options.now ?? new Date();
  const isIfix = index === 'IFIX';
  const symbol = isIfix
    ? YAHOO_IFIX_PROXY_SYMBOL
    : YAHOO_INDEX_SYMBOLS[index];
  const period1 = new Date(now.getTime() - 45 * DAY_MS);

  const result = await callYahooChart(symbol, {
    period1,
    period2: now,
    interval: '1d',
  });

  const parsedBars = parseBars(result);
  const latestBar = parsedBars[parsedBars.length - 1];
  const metaPrice = result.meta?.regularMarketPrice;
  const priceRaw =
    typeof metaPrice === 'number' && Number.isFinite(metaPrice)
      ? metaPrice
      : latestBar
        ? Number(latestBar.bar.close)
        : null;
  if (priceRaw === null || !Number.isFinite(priceRaw)) {
    throw new Error(`Yahoo returned no index price for ${symbol}`);
  }

  const previousBar = parsedBars[parsedBars.length - 2];
  const prevRaw =
    previousBar?.bar.close !== undefined
      ? Number(previousBar.bar.close)
      : typeof result.meta?.previousClose === 'number'
        ? result.meta.previousClose
        : typeof result.meta?.chartPreviousClose === 'number'
          ? result.meta.chartPreviousClose
          : null;
  const changePct =
    typeof result.meta?.regularMarketChangePercent === 'number' &&
    Number.isFinite(result.meta.regularMarketChangePercent)
      ? formatDecimal(result.meta.regularMarketChangePercent, 4)
      : prevRaw !== null && prevRaw !== 0
        ? formatDecimal(((priceRaw - prevRaw) / prevRaw) * 100, 4)
        : null;

  const labels: Record<YahooMacroIndex, string> = {
    IBOV: 'Ibovespa',
    SP500: 'S&P 500',
    IFIX: 'XFIX11 (Proxy IFIX)',
    USDBRL: 'Dólar (USD/BRL)',
  };

  const sparkline: DecimalString[] = parsedBars
    .slice(-30)
    .map((entry) => entry.bar.close);

  return {
    symbol: index,
    label: labels[index],
    value: formatDecimalRequired(priceRaw, 4),
    unit: index === 'USDBRL' || index === 'IFIX' ? 'BRL' : 'POINTS',
    changePct,
    referenceDate: latestBar?.date ?? todayCivilDate(now),
    ...(isIfix
      ? { isProxy: true, proxyLabel: YAHOO_IFIX_PROXY_LABEL }
      : {}),
    sparkline,
  };
}

/**
 * Fetches daily close series for a supported Yahoo macro index (e.g. IBOV -> ^BVSP).
 */
export async function getYahooIndexHistory(
  index: YahooMacroIndex,
  range: HistoryRange = '1y',
  options: YahooIndexIndicatorOptions = {},
): Promise<BcbSeriesPoint[]> {
  const now = options.now ?? new Date();
  const isIfix = index === 'IFIX';
  const symbol = isIfix
    ? YAHOO_IFIX_PROXY_SYMBOL
    : YAHOO_INDEX_SYMBOLS[index];
  const days = HISTORY_RANGE_DAYS[range];
  const period1 = new Date(now.getTime() - days * DAY_MS);

  const result = await callYahooChart(symbol, {
    period1,
    period2: now,
    interval: '1d',
  });

  const parsedBars = parseBars(result);
  const byDate = new Map<CivilDate, DecimalString>();
  for (const entry of parsedBars) {
    byDate.set(entry.date, entry.bar.close);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
}
