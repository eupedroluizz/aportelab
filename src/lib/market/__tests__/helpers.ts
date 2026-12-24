import { vi } from 'vitest';
import type {
  AssetHistorySeries,
  FiiCvmRecord,
  MacroIndicatorValue,
  MacroSnapshot,
  MarketQuote,
} from '@/lib/market/contracts';
import type {
  CivilDate,
  DecimalString,
  TickerSymbol,
} from '@/lib/domain/types';

export const d = (value: string): DecimalString => value as DecimalString;
export const dt = (value: string): CivilDate => value as CivilDate;
export const tk = (value: string): TickerSymbol => value as TickerSymbol;

export function fakeJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: new Headers({ 'content-type': 'application/json' }),
  } as unknown as Response;
}

export function fakeBinaryResponse(buffer: Buffer, status = 200): Response {
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => arrayBuffer,
  } as unknown as Response;
}

export type FetchHandler = (
  url: string,
  init?: RequestInit,
) => Promise<Response> | Response;

export function createMockFetch(handler: FetchHandler): typeof fetch {
  return vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      return handler(url, init);
    },
  ) as unknown as typeof fetch;
}

export const FIXED_NOW = new Date('2026-12-24T14:00:00.000Z');

export function buildIndicator(
  overrides: Partial<MacroIndicatorValue> & { symbol: string; label: string },
): MacroIndicatorValue {
  return {
    value: d('10'),
    unit: 'POINTS',
    ...overrides,
  };
}

export function buildMacroSnapshot(
  overrides: Partial<MacroSnapshot> = {},
): MacroSnapshot {
  return {
    ibov: buildIndicator({
      symbol: 'IBOV',
      label: 'Ibovespa',
      value: d('130000'),
      unit: 'POINTS',
    }),
    ifix: {
      ...buildIndicator({
        symbol: 'IFIX',
        label: 'IFIX',
        value: d('3500'),
        unit: 'POINTS',
      }),
      isProxy: true,
      proxyLabel: 'IFIX (via ETF XFIX11)',
    },
    sp500: buildIndicator({
      symbol: 'SP500',
      label: 'S&P 500',
      value: d('6000'),
      unit: 'POINTS',
    }),
    usdBrl: buildIndicator({
      symbol: 'USDBRL',
      label: 'Dólar (USD/BRL)',
      value: d('5.50'),
      unit: 'BRL',
    }),
    selic: buildIndicator({
      symbol: 'SELIC',
      label: 'Selic Meta',
      value: d('15.00'),
      unit: 'PCT_AA',
    }),
    cdi: buildIndicator({
      symbol: 'CDI',
      label: 'CDI',
      value: d('14.90'),
      unit: 'PCT_AA',
    }),
    ipcaMonthly: buildIndicator({
      symbol: 'IPCA_MONTHLY',
      label: 'IPCA (mês)',
      value: d('0.50'),
      unit: 'PCT_MONTHLY',
    }),
    ipca12m: buildIndicator({
      symbol: 'IPCA_12M',
      label: 'IPCA (12 meses)',
      value: d('6.17'),
      unit: 'PCT_12M',
    }),
    freshness: {
      source: 'ETL_SNAPSHOT',
      fetchedAt: '2026-12-23T18:00:00.000Z',
      referenceDate: dt('2026-12-23'),
      isStale: false,
    },
    ...overrides,
  };
}

export function buildQuote(
  ticker: string,
  overrides: Partial<MarketQuote> = {},
): MarketQuote {
  return {
    ticker: tk(ticker),
    name: `${ticker} SA`,
    currency: 'BRL',
    price: d('28.50'),
    previousClose: d('28.00'),
    changeAmount: d('0.50'),
    changePct: d('1.7857'),
    high52w: d('32.00'),
    low52w: d('24.00'),
    marketCap: null,
    volume: d('1000000'),
    fundamentals: {},
    freshness: {
      source: 'LIVE_YAHOO',
      fetchedAt: '2026-12-24T13:00:00.000Z',
      referenceDate: dt('2026-12-24'),
      isStale: false,
    },
    ...overrides,
  };
}

export function buildHistory(
  ticker: string,
  overrides: Partial<AssetHistorySeries> = {},
): AssetHistorySeries {
  return {
    ticker: tk(ticker),
    interval: '1d',
    bars: [
      { date: dt('2026-12-22'), open: d('10'), high: d('11'), low: d('9'), close: d('10.50'), adjClose: d('8.25'), volume: d('1000') },
      { date: dt('2026-12-23'), open: d('10.5'), high: d('12'), low: d('10'), close: d('11.50'), adjClose: d('9.00'), volume: d('1500') },
    ],
    splits: [],
    dividends: [],
    hasSplitAfterStart: false,
    freshness: {
      source: 'LIVE_YAHOO',
      fetchedAt: '2026-12-24T13:00:00.000Z',
      referenceDate: dt('2026-12-23'),
      isStale: false,
    },
    ...overrides,
  };
}

export function buildFiiRecord(
  ticker: string,
  overrides: Partial<FiiCvmRecord> = {},
): FiiCvmRecord {
  return {
    ticker: tk(ticker),
    cnpj: '97.521.225/0001-25',
    name: 'FII MAXI RENDA RL',
    segment: 'Logística',
    vpPerShare: d('9.85'),
    netEquity: d('2500000000.00'),
    sharesIssued: d('253800000'),
    dataBaseVP: dt('2026-11-01'),
    freshness: {
      source: 'ETL_SNAPSHOT',
      fetchedAt: '2026-12-23T18:00:00.000Z',
      referenceDate: dt('2026-11-01'),
      isStale: false,
    },
    ...overrides,
  };
}
