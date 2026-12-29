/**
 * Market data cascade orchestrator (Plan A -> Plan B -> Plan C).
 *
 * Macro:    ETL snapshot (data branch) -> live AwesomeAPI + BCB/IBGE/BrasilAPI + Yahoo -> stale cache
 * Quotes:   Yahoo chart() -> brapi.dev (concurrency=1, circuit breaker) -> ETL snapshot/cache
 * History:  Yahoo chart() daily -> brapi.dev (<= 3 months) -> cached series
 * FII CVM:  cached fii-cvm.json from snapshot CDN
 */

import {
  MAX_BATCH_QUOTES_TICKERS,
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import { B3TickerSchema, TickerSymbolSchema } from '@/lib/domain/schemas';
import type {
  AssetHistorySeries,
  DataFreshnessMeta,
  DataFreshnessSource,
  FiiCvmDataset,
  MacroIndicatorValue,
  MacroSnapshot,
  MarketQuote,
  MarketQuotesMap,
} from '@/lib/market/contracts';
import type {
  CivilDate,
  DecimalString,
  TickerSymbol,
} from '@/lib/domain/types';
import { fetchUsdBrl } from './providers/awesomeapi';
import {
  annualizeDailyBcbRate,
  compoundMonthlySeriesPct,
  fetchBcbSeries,
  fetchBrasilApiTaxas,
  fetchIbgeIpcaFallback,
} from './providers/bcb-sgs';
import {
  getCoinGeckoQuote,
  getYahooCryptoFallbackHistory,
  getYahooCryptoFallbackQuote,
} from './providers/coingecko';
import { getBrapiHistory, getBrapiQuote } from './providers/brapi';
import { logStructured, summarizeError } from './providers/logging';
import {
  shiftCivilDate,
  todayCivilDate,
} from './providers/normalize';
import {
  fetchFiiCvmFromCdn,
  fetchMacroSnapshotFromCdn,
  fetchMarketSnapshotFromCdn,
} from './providers/snapshot-cdn';
import {
  getYahooHistory,
  getYahooHistoryUs,
  getYahooIndexIndicator,
  getYahooQuote,
  getYahooQuoteUs,
  type HistoryRange,
} from './providers/yahoo';

export const HISTORY_RANGES: readonly HistoryRange[] = [
  '1mo',
  '3mo',
  '6mo',
  '1y',
  '2y',
  '5y',
];

export class MarketServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'MarketServiceError';
    this.code = code;
    this.status = status;
  }
}

export class MarketValidationError extends MarketServiceError {
  constructor(message: string) {
    super(message, 'INVALID_REQUEST', 400);
    this.name = 'MarketValidationError';
  }
}

export class MarketDataUnavailableError extends MarketServiceError {
  constructor(message: string) {
    super(message, 'MARKET_DATA_UNAVAILABLE', 503);
    this.name = 'MarketDataUnavailableError';
  }
}

export interface MarketServiceOptions {
  fetchImpl?: typeof fetch;
  now?: Date;
  market?: 'B3' | 'US' | 'CRYPTO';
}

let lastMacroSnapshot: MacroSnapshot | null = null;
let lastFiiCvmDataset: FiiCvmDataset | null = null;
const lastQuotes = new Map<string, MarketQuote>();
const lastHistories = new Map<string, AssetHistorySeries>();

export function resetMarketServiceCacheForTests(): void {
  lastMacroSnapshot = null;
  lastFiiCvmDataset = null;
  lastQuotes.clear();
  lastHistories.clear();
}

function validateTicker(raw: string, market: 'B3' | 'US' | 'CRYPTO' = 'B3'): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new MarketValidationError('Ticker is required');
  }
  const normalized = market === 'B3' ? normalizeB3Ticker(trimmed) : trimmed.toUpperCase();
  const schema = market === 'B3' ? B3TickerSchema : TickerSymbolSchema;
  const parsed = schema.safeParse(normalized);
  if (!parsed.success) {
    throw new MarketValidationError(
      market === 'B3' ? 'Invalid B3 ticker' : 'Invalid ticker symbol',
    );
  }
  return normalized;
}

export function isHistoryRange(value: string): value is HistoryRange {
  return (HISTORY_RANGES as readonly string[]).includes(value);
}

function indicatorTemplate(
  symbol: string,
  label: string,
  unit: MacroIndicatorValue['unit'],
): MacroIndicatorValue {
  return { symbol, label, value: null, unit };
}

function chooseIndicator(
  live: MacroIndicatorValue | null,
  previous: MacroIndicatorValue | undefined,
  template: MacroIndicatorValue,
): MacroIndicatorValue {
  if (live) {
    return live;
  }
  if (previous) {
    return previous;
  }
  return template;
}

function lastPointValue(points: Array<{ date: CivilDate; value: DecimalString }>): {
  value: DecimalString;
  date: CivilDate;
} | null {
  const last = points[points.length - 1];
  if (!last) {
    return null;
  }
  return { value: last.value, date: last.date };
}

function snapshotFreshness(
  source: DataFreshnessSource,
  now: Date,
  today: CivilDate,
  isStale: boolean,
  label?: string,
): DataFreshnessMeta {
  return {
    source,
    fetchedAt: now.toISOString(),
    referenceDate: today,
    isStale,
    ...(label ? { label } : {}),
  };
}

/**
 * Plan A (ETL snapshot) -> Plan B (live AwesomeAPI + BCB + Yahoo) -> Plan C (stale cache / degraded).
 */
export async function getMacroSnapshot(
  options: MarketServiceOptions = {},
): Promise<MacroSnapshot> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const today = todayCivilDate(now);

  // Plan A: ETL snapshot published on the public `data` branch.
  const snapshot = await fetchMacroSnapshotFromCdn(fetchImpl);
  if (snapshot) {
    const normalized: MacroSnapshot = {
      ...snapshot,
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt: snapshot.freshness?.fetchedAt ?? now.toISOString(),
        referenceDate: snapshot.freshness?.referenceDate ?? today,
        isStale: false,
        ...(snapshot.freshness?.label
          ? { label: snapshot.freshness.label }
          : {}),
      },
    };
    lastMacroSnapshot = normalized;
    return normalized;
  }

  // Plan B: live providers in parallel.
  const selicStart = shiftCivilDate(today, -45);
  const cdiStart = shiftCivilDate(today, -45);
  const ipcaStart = shiftCivilDate(today, -400);

  const [usdRes, selicRes, cdiRes, ipcaRes, ibovRes, sp500Res, ifixRes] =
    await Promise.allSettled([
      fetchUsdBrl(fetchImpl),
      fetchBcbSeries({
        series: '432',
        startDate: selicStart,
        endDate: today,
        now,
        fetchImpl,
      }),
      fetchBcbSeries({
        series: '4389',
        startDate: cdiStart,
        endDate: today,
        now,
        fetchImpl,
      }),
      fetchBcbSeries({
        series: '433',
        startDate: ipcaStart,
        endDate: today,
        now,
        fetchImpl,
      }),
      getYahooIndexIndicator('IBOV', { now }),
      getYahooIndexIndicator('SP500', { now }),
      getYahooIndexIndicator('IFIX', { now }),
    ]);

  let usdBrl: MacroIndicatorValue | null = null;
  if (usdRes.status === 'fulfilled') {
    usdBrl = {
      symbol: 'USDBRL',
      label: 'Dólar (USD/BRL)',
      value: usdRes.value.bid,
      unit: 'BRL',
      changePct: usdRes.value.pctChange,
      referenceDate: today,
    };
  } else {
    logStructured('warn', 'market.macro.awesomeapi_failed', {
      reason: summarizeError(usdRes.reason),
    });

    // Fallback A for USD/BRL: official BCB SGS series '1' (PTAX, last 15 days).
    try {
      const ptaxPoints = await fetchBcbSeries({
        series: '1',
        startDate: shiftCivilDate(today, -15),
        endDate: today,
        now,
        fetchImpl,
      });
      const ptaxPoint = lastPointValue(ptaxPoints);
      if (ptaxPoint) {
        usdBrl = {
          symbol: 'USDBRL',
          label: 'Dólar (USD/BRL)',
          value: ptaxPoint.value,
          unit: 'BRL',
          changePct: null,
          referenceDate: ptaxPoint.date,
        };
      }
    } catch (ptaxError) {
      logStructured('warn', 'market.macro.bcb_ptax_failed', {
        reason: summarizeError(ptaxError),
      });
    }

    // Fallback B for USD/BRL: Yahoo Finance BRL=X.
    if (!usdBrl) {
      try {
        usdBrl = await getYahooIndexIndicator('USDBRL', { now });
      } catch (yahooUsdError) {
        logStructured('warn', 'market.macro.yahoo_usdbrl_failed', {
          reason: summarizeError(yahooUsdError),
        });
      }
    }
  }

  const selicPoint =
    selicRes.status === 'fulfilled' ? lastPointValue(selicRes.value) : null;
  let cdiPoint =
    cdiRes.status === 'fulfilled' ? lastPointValue(cdiRes.value) : null;

  if (!cdiPoint) {
    try {
      const dailyCdi = await fetchBcbSeries({
        series: '12',
        startDate: shiftCivilDate(today, -10),
        endDate: today,
        now,
        fetchImpl,
      });
      const dailyPoint = lastPointValue(dailyCdi);
      if (dailyPoint) {
        cdiPoint = {
          value: annualizeDailyBcbRate(dailyPoint.value),
          date: dailyPoint.date,
        };
      }
    } catch {
      // fall through to BrasilAPI
    }
  }

  let brasilTaxas: Record<string, DecimalString> | null = null;
  if (selicRes.status !== 'fulfilled' || !cdiPoint) {
    try {
      brasilTaxas = await fetchBrasilApiTaxas(fetchImpl);
    } catch {
      brasilTaxas = null;
    }
  }

  const selicLive: MacroIndicatorValue | null = selicPoint
    ? {
        symbol: 'SELIC',
        label: 'Selic Meta',
        value: selicPoint.value,
        unit: 'PCT_AA',
        referenceDate: selicPoint.date,
      }
    : brasilTaxas?.selic
      ? {
          symbol: 'SELIC',
          label: 'Selic Meta',
          value: brasilTaxas.selic,
          unit: 'PCT_AA',
          referenceDate: today,
        }
      : null;

  const cdiLive: MacroIndicatorValue | null = cdiPoint
    ? {
        symbol: 'CDI',
        label: 'CDI',
        value: cdiPoint.value,
        unit: 'PCT_AA',
        referenceDate: cdiPoint.date,
      }
    : brasilTaxas?.cdi
      ? {
          symbol: 'CDI',
          label: 'CDI',
          value: brasilTaxas.cdi,
          unit: 'PCT_AA',
          referenceDate: today,
        }
      : null;

  const ipcaPoints = ipcaRes.status === 'fulfilled' ? ipcaRes.value : [];
  const ipcaMonthlyPoint = lastPointValue(ipcaPoints);
  let ipcaMonthlyLive: MacroIndicatorValue | null = ipcaMonthlyPoint
    ? {
        symbol: 'IPCA_MONTHLY',
        label: 'IPCA (mês)',
        value: ipcaMonthlyPoint.value,
        unit: 'PCT_MONTHLY',
        referenceDate: ipcaMonthlyPoint.date,
      }
    : null;
  let ipca12mValue: DecimalString | null =
    ipcaPoints.length >= 12
      ? compoundMonthlySeriesPct(
          ipcaPoints.slice(-12).map((point) => point.value),
        )
      : null;

  if (!ipcaMonthlyLive || ipca12mValue === null) {
    try {
      const ibge = await fetchIbgeIpcaFallback(fetchImpl);
      if (!ipcaMonthlyLive) {
        const ibgeLast = lastPointValue(ibge.monthlySeries);
        if (ibgeLast) {
          ipcaMonthlyLive = {
            symbol: 'IPCA_MONTHLY',
            label: 'IPCA (mês)',
            value: ibgeLast.value,
            unit: 'PCT_MONTHLY',
            referenceDate: ibgeLast.date,
          };
        }
      }
      if (ipca12mValue === null && ibge.last12mPct !== null) {
        ipca12mValue = ibge.last12mPct;
      }
    } catch {
      // fall through to cache/template
    }
  }

  const ipca12mReferenceDate =
    ipcaMonthlyPoint?.date ?? today;
  const ipca12mLive: MacroIndicatorValue | null =
    ipca12mValue !== null
      ? {
          symbol: 'IPCA_12M',
          label: 'IPCA (12 meses)',
          value: ipca12mValue,
          unit: 'PCT_12M',
          referenceDate: ipca12mReferenceDate,
        }
      : null;

  const ibovLive = ibovRes.status === 'fulfilled' ? ibovRes.value : null;
  const sp500Live = sp500Res.status === 'fulfilled' ? sp500Res.value : null;
  const ifixLive = ifixRes.status === 'fulfilled' ? ifixRes.value : null;

  const yahooSuccessCount = [ibovRes, sp500Res, ifixRes].filter(
    (result) => result.status === 'fulfilled',
  ).length;
  const primarySuccessCount = [usdRes, selicRes, cdiRes, ipcaRes].filter(
    (result) => result.status === 'fulfilled',
  ).length;

  const actualLive =
    primarySuccessCount > 0 ||
    yahooSuccessCount > 0 ||
    usdBrl !== null ||
    selicLive !== null ||
    cdiLive !== null ||
    brasilTaxas !== null ||
    ipcaMonthlyLive !== null ||
    ipca12mLive !== null;

  // Plan C: no live source worked -> return stale cached snapshot if available.
  if (!actualLive) {
    if (lastMacroSnapshot) {
      return {
        ...lastMacroSnapshot,
        freshness: snapshotFreshness(
          'CACHE_EDGE',
          now,
          today,
          true,
          'Cache degradado (snapshot anterior)',
        ),
      };
    }
    return {
      ibov: indicatorTemplate('IBOV', 'Ibovespa', 'POINTS'),
      ifix: {
        ...indicatorTemplate('IFIX', 'IFIX', 'POINTS'),
        isProxy: true,
        proxyLabel: 'IFIX (via ETF XFIX11)',
      },
      sp500: indicatorTemplate('SP500', 'S&P 500', 'POINTS'),
      usdBrl: indicatorTemplate('USDBRL', 'Dólar (USD/BRL)', 'BRL'),
      selic: indicatorTemplate('SELIC', 'Selic Meta', 'PCT_AA'),
      cdi: indicatorTemplate('CDI', 'CDI', 'PCT_AA'),
      ipcaMonthly: indicatorTemplate(
        'IPCA_MONTHLY',
        'IPCA (mês)',
        'PCT_MONTHLY',
      ),
      ipca12m: indicatorTemplate('IPCA_12M', 'IPCA (12 meses)', 'PCT_12M'),
      freshness: snapshotFreshness(
        'CACHE_EDGE',
        now,
        today,
        true,
        'Sem dados ao vivo (degradado)',
      ),
    };
  }

  const previous = lastMacroSnapshot ?? undefined;
  const allIndicatorsPopulated =
    usdBrl !== null &&
    selicLive !== null &&
    cdiLive !== null &&
    ipcaMonthlyLive !== null &&
    ipca12mLive !== null &&
    ibovLive !== null &&
    sp500Live !== null &&
    ifixLive !== null;

  const source: DataFreshnessSource =
    usdRes.status === 'fulfilled'
      ? 'LIVE_AWESOMEAPI'
      : yahooSuccessCount > 0
        ? 'LIVE_YAHOO'
        : 'LIVE_B3';

  const macro: MacroSnapshot = {
    ibov: chooseIndicator(
      ibovLive,
      previous?.ibov,
      indicatorTemplate('IBOV', 'Ibovespa', 'POINTS'),
    ),
    ifix: chooseIndicator(
      ifixLive,
      previous?.ifix,
      {
        ...indicatorTemplate('IFIX', 'IFIX', 'POINTS'),
        isProxy: true,
        proxyLabel: 'IFIX (via ETF XFIX11)',
      },
    ),
    sp500: chooseIndicator(
      sp500Live,
      previous?.sp500,
      indicatorTemplate('SP500', 'S&P 500', 'POINTS'),
    ),
    usdBrl: chooseIndicator(
      usdBrl,
      previous?.usdBrl,
      indicatorTemplate('USDBRL', 'Dólar (USD/BRL)', 'BRL'),
    ),
    selic: chooseIndicator(
      selicLive,
      previous?.selic,
      indicatorTemplate('SELIC', 'Selic Meta', 'PCT_AA'),
    ),
    cdi: chooseIndicator(
      cdiLive,
      previous?.cdi,
      indicatorTemplate('CDI', 'CDI', 'PCT_AA'),
    ),
    ipcaMonthly: chooseIndicator(
      ipcaMonthlyLive,
      previous?.ipcaMonthly,
      indicatorTemplate('IPCA_MONTHLY', 'IPCA (mês)', 'PCT_MONTHLY'),
    ),
    ipca12m: chooseIndicator(
      ipca12mLive,
      previous?.ipca12m,
      indicatorTemplate('IPCA_12M', 'IPCA (12 meses)', 'PCT_12M'),
    ),
    freshness: snapshotFreshness(
      source,
      now,
      today,
      !allIndicatorsPopulated,
      allIndicatorsPopulated ? undefined : 'Fallback parcial',
    ),
  };

  lastMacroSnapshot = macro;
  return macro;
}

/**
 * Quote cascade: Yahoo -> brapi.dev (concurrency=1) -> ETL snapshot/cache.
 * Supports market=B3 (default), market=US (Yahoo without .SA), market=CRYPTO
 * (CoinGecko -> Yahoo <SYM>-BRL/<SYM>-USD fallback).
 */
export async function getQuote(
  ticker: string,
  options: MarketServiceOptions = {},
): Promise<MarketQuote> {
  const market = options.market ?? 'B3';
  const normalized = validateTicker(ticker, market);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();

  if (market === 'US') {
    const quoteCacheKey = `US:${normalized}`;
    try {
      const quote = await getYahooQuoteUs(normalized, { now });
      lastQuotes.set(quoteCacheKey, quote);
      return quote;
    } catch (error) {
      logStructured('warn', 'market.quote.yahoo_us_failed', {
        ticker: normalized,
        reason: summarizeError(error),
      });
    }
    throw new MarketDataUnavailableError(
      `Market data unavailable for ${normalized}`,
    );
  }

  if (market === 'CRYPTO') {
    const quoteCacheKey = `CRYPTO:${normalized}`;
    const quote =
      (await getCoinGeckoQuote(normalized, 'BRL', { fetchImpl, now })) ??
      (await getYahooCryptoFallbackQuote(normalized, 'BRL', { now }));
    if (quote) {
      lastQuotes.set(quoteCacheKey, quote);
      return quote;
    }
    throw new MarketDataUnavailableError(
      `Crypto data unavailable for ${normalized}`,
    );
  }

  // market === 'B3'
  try {
    const quote = await getYahooQuote(normalized, { now });
    lastQuotes.set(normalized, quote);
    return quote;
  } catch (error) {
    logStructured('warn', 'market.quote.yahoo_failed', {
      ticker: normalized,
      reason: summarizeError(error),
    });
  }

  try {
    const quote = await getBrapiQuote(normalized, fetchImpl);
    lastQuotes.set(normalized, quote);
    return quote;
  } catch (error) {
    logStructured('warn', 'market.quote.brapi_failed', {
      ticker: normalized,
      reason: summarizeError(error),
    });
  }

  const snapshot = await fetchMarketSnapshotFromCdn(fetchImpl);
  const snapshotQuote =
    snapshot?.quotes[normalized] ??
    snapshot?.quotes[`${normalized}.SA`] ??
    null;
  if (snapshotQuote) {
    const staleQuote: MarketQuote = {
      ...snapshotQuote,
      ticker: normalized as TickerSymbol,
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt:
          snapshotQuote.freshness?.fetchedAt ??
          snapshot?.generatedAt ??
          now.toISOString(),
        referenceDate:
          snapshotQuote.freshness?.referenceDate ?? todayCivilDate(now),
        isStale: true,
        label: 'Snapshot ETL (degradado)',
      },
    };
    return staleQuote;
  }

  const cached = lastQuotes.get(normalized);
  if (cached) {
    return {
      ...cached,
      freshness: {
        ...cached.freshness,
        isStale: true,
        label: 'Cache degradado (cotação anterior)',
      },
    };
  }

  throw new MarketDataUnavailableError(
    `Market data unavailable for ${normalized}`,
  );
}

export function normalizeAndValidateBatch(
  tickers: string[],
  market: 'B3' | 'US' | 'CRYPTO' = 'B3',
): string[] {
  const unique = new Set<string>();
  for (const raw of tickers) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    unique.add(validateTicker(trimmed, market));
  }
  const sorted = Array.from(unique).sort((a, b) => a.localeCompare(b));
  if (sorted.length === 0) {
    throw new MarketValidationError('At least one ticker is required');
  }
  if (sorted.length > MAX_BATCH_QUOTES_TICKERS) {
    throw new MarketValidationError(
      `At most ${MAX_BATCH_QUOTES_TICKERS} tickers are allowed per batch`,
    );
  }
  return sorted;
}

/**
 * Batch quotes: deduplicates, sorts alphabetically and enforces max 15 tickers.
 */
export async function getQuotesBatch(
  tickers: string[],
  options: MarketServiceOptions = {},
): Promise<MarketQuotesMap> {
  const market = options.market ?? 'B3';
  const normalized = normalizeAndValidateBatch(tickers, market);
  const settled = await Promise.allSettled(
    normalized.map((ticker) => getQuote(ticker, options)),
  );
  const quotes: MarketQuotesMap = {};
  settled.forEach((result, index) => {
    const ticker = normalized[index];
    if (ticker && result.status === 'fulfilled') {
      quotes[ticker] = result.value;
    }
  });
  return quotes;
}

/**
 * Historical daily series cascade: Yahoo -> brapi (<= 3mo) -> cache.
 * Supports market=B3 (default), market=US (Yahoo without .SA), market=CRYPTO
 * (Yahoo <SYM>-BRL -> fallback <SYM>-USD).
 */
export async function getAssetHistory(
  ticker: string,
  range: HistoryRange,
  options: MarketServiceOptions = {},
): Promise<AssetHistorySeries> {
  const market = options.market ?? 'B3';
  const normalized = validateTicker(ticker, market);
  if (!isHistoryRange(range)) {
    throw new MarketValidationError(
      `Invalid history range. Allowed: ${HISTORY_RANGES.join(', ')}`,
    );
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const cacheKey = `${market}:${normalized}:${range}`;

  if (market === 'US') {
    try {
      const history = await getYahooHistoryUs(normalized, range, { now });
      lastHistories.set(cacheKey, history);
      return history;
    } catch (error) {
      logStructured('warn', 'market.history.yahoo_us_failed', {
        ticker: normalized,
        range,
        reason: summarizeError(error),
      });
    }
    throw new MarketDataUnavailableError(
      `History unavailable for ${normalized} (${range})`,
    );
  }

  if (market === 'CRYPTO') {
    const fallback =
      (await getYahooCryptoFallbackHistory(normalized, range, { now })) ??
      null;
    if (fallback) {
      const { series } = fallback;
      lastHistories.set(cacheKey, series);
      return series;
    }
    throw new MarketDataUnavailableError(
      `History unavailable for ${normalized} (${range})`,
    );
  }

  // market === 'B3'
  try {
    const history = await getYahooHistory(normalized, range, { now });
    lastHistories.set(cacheKey, history);
    return history;
  } catch (error) {
    logStructured('warn', 'market.history.yahoo_failed', {
      ticker: normalized,
      range,
      reason: summarizeError(error),
    });
  }

  if (range === '1mo' || range === '3mo') {
    try {
      const history = await getBrapiHistory(normalized, range, fetchImpl);
      lastHistories.set(cacheKey, history);
      return history;
    } catch (error) {
      logStructured('warn', 'market.history.brapi_failed', {
        ticker: normalized,
        range,
        reason: summarizeError(error),
      });
    }
  }

  const cached = lastHistories.get(cacheKey);
  if (cached) {
    return {
      ...cached,
      freshness: {
        ...cached.freshness,
        isStale: true,
        label: 'Cache degradado (histórico anterior)',
      },
    };
  }

  throw new MarketDataUnavailableError(
    `History unavailable for ${normalized} (${range})`,
  );
}

/**
 * Serves the cached CVM FII dataset generated by the ETL (`fii-cvm.json`).
 */
export async function getFiiCvmDataset(
  options: MarketServiceOptions = {},
): Promise<FiiCvmDataset> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const snapshot = await fetchFiiCvmFromCdn(fetchImpl);
  if (snapshot) {
    lastFiiCvmDataset = snapshot;
    return snapshot;
  }
  if (lastFiiCvmDataset) {
    return lastFiiCvmDataset;
  }
  return { generatedAt: now.toISOString(), records: {} };
}
