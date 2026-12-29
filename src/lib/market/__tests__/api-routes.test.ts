import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAssetHistory,
  getFiiCvmDataset,
  getMacroSnapshot,
  getQuote,
  getQuotesBatch,
  MarketDataUnavailableError,
} from '@/lib/market/service';
import { GET as getMacroRoute } from '@/app/api/market/macro/route';
import { GET as getQuoteRoute } from '@/app/api/market/quote/[ticker]/route';
import { GET as getQuotesRoute } from '@/app/api/market/quotes/route';
import { GET as getHistoryRoute } from '@/app/api/market/history/[ticker]/route';
import { GET as getFiiCvmRoute } from '@/app/api/market/fii-cvm/route';
import {
  buildFiiRecord,
  buildHistory,
  buildMacroSnapshot,
  buildQuote,
  dt,
  FIXED_NOW,
} from './helpers';

vi.mock('@/lib/market/service', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/market/service')>();
  return {
    ...actual,
    getMacroSnapshot: vi.fn(),
    getQuote: vi.fn(),
    getQuotesBatch: vi.fn(),
    getAssetHistory: vi.fn(),
    getFiiCvmDataset: vi.fn(),
  };
});

const mockGetMacro = vi.mocked(getMacroSnapshot);
const mockGetQuote = vi.mocked(getQuote);
const mockGetQuotesBatch = vi.mocked(getQuotesBatch);
const mockGetAssetHistory = vi.mocked(getAssetHistory);
const mockGetFiiCvmDataset = vi.mocked(getFiiCvmDataset);

describe('canonical /api/market routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /api/market/macro returns snapshot with CDN cache header', async () => {
    mockGetMacro.mockResolvedValue(buildMacroSnapshot());
    const response = await getMacroRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe(
      'public, s-maxage=3600, stale-while-revalidate=86400',
    );
    const body = (await response.json()) as { freshness: { source: string } };
    expect(body.freshness.source).toBe('ETL_SNAPSHOT');
  });

  it('returns safe structured errors without stack traces', async () => {
    mockGetMacro.mockRejectedValue(
      new Error('secret upstream stack trace'),
    );
    const response = await getMacroRoute();
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain('secret upstream');
    expect(JSON.parse(text)).toEqual({
      error: {
        code: 'MARKET_DATA_ERROR',
        message: 'Market data is temporarily unavailable',
      },
    });
  });

  it('maps MarketDataUnavailableError to 503', async () => {
    mockGetQuote.mockRejectedValue(
      new MarketDataUnavailableError('unavailable'),
    );
    const response = await getQuoteRoute(
      new Request('http://localhost/api/market/quote/PETR4'),
      { params: Promise.resolve({ ticker: 'PETR4' }) },
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('MARKET_DATA_UNAVAILABLE');
  });

  it('GET /api/market/quote/[ticker] rejects malformed tickers with 400', async () => {
    for (const ticker of ['BAD!!', '1234', 'PETR4X', '']) {
      const response = await getQuoteRoute(
        new Request(`http://localhost/api/market/quote/${ticker}`),
        { params: Promise.resolve({ ticker }) },
      );
      expect(response.status).toBe(400);
      const body = (await response.json()) as {
        error: { code: string; message: string };
      };
      expect(body.error.code).toBe('INVALID_TICKER');
    }
    expect(mockGetQuote).not.toHaveBeenCalled();
  });

  it('GET /api/market/quote/[ticker] normalizes fractional F and sets cache header', async () => {
    mockGetQuote.mockResolvedValue(buildQuote('ITSA4'));
    const response = await getQuoteRoute(
      new Request('http://localhost/api/market/quote/itsa4f'),
      { params: Promise.resolve({ ticker: 'itsa4f' }) },
    );
    expect(response.status).toBe(200);
    expect(mockGetQuote).toHaveBeenCalledWith('ITSA4');
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe(
      'public, s-maxage=900, stale-while-revalidate=3600',
    );
    const body = (await response.json()) as { ticker: string };
    expect(body.ticker).toBe('ITSA4');
  });

  it('GET /api/market/quotes rejects >15 unique tickers and invalid tickers', async () => {
    const sixteen = [
      'PETR4',
      'VALE3',
      'ITSA4',
      'BBDC4',
      'BBAS3',
      'ITUB4',
      'WEGE3',
      'ABEV3',
      'BRFS3',
      'ELET3',
      'RENT3',
      'RAIL3',
      'SUZB3',
      'GGBR4',
      'LREN3',
      'MGLU3',
    ];
    const tooMany = await getQuotesRoute(
      new Request(
        `http://localhost/api/market/quotes?tickers=${sixteen.join(',')}`,
      ),
    );
    expect(tooMany.status).toBe(400);
    expect(
      ((await tooMany.json()) as { error: { code: string } }).error.code,
    ).toBe('TOO_MANY_TICKERS');

    const invalid = await getQuotesRoute(
      new Request(
        'http://localhost/api/market/quotes?tickers=PETR4,NOT-A-TICKER',
      ),
    );
    expect(invalid.status).toBe(400);
    expect(
      ((await invalid.json()) as { error: { code: string } }).error.code,
    ).toBe('INVALID_TICKER');

    const empty = await getQuotesRoute(
      new Request('http://localhost/api/market/quotes'),
    );
    expect(empty.status).toBe(400);
    expect(mockGetQuotesBatch).not.toHaveBeenCalled();
  });

  it('GET /api/market/quotes deduplicates and sorts tickers, returns missing list', async () => {
    mockGetQuotesBatch.mockResolvedValue({
      PETR4: buildQuote('PETR4'),
      VALE3: buildQuote('VALE3'),
    });
    const response = await getQuotesRoute(
      new Request(
        'http://localhost/api/market/quotes?tickers=VALE3,petr4,vale3',
      ),
    );
    expect(response.status).toBe(200);
    expect(mockGetQuotesBatch).toHaveBeenCalledWith(['PETR4', 'VALE3']);
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe(
      'public, s-maxage=900, stale-while-revalidate=3600',
    );
    const body = (await response.json()) as {
      quotes: Record<string, unknown>;
      missing: string[];
    };
    expect(Object.keys(body.quotes)).toEqual(['PETR4', 'VALE3']);
    expect(body.missing).toEqual([]);
  });

  it('GET /api/market/history/[ticker] validates ticker and range allowlist', async () => {
    const badRange = await getHistoryRoute(
      new Request('http://localhost/api/market/history/ITSA4?range=10y'),
      { params: Promise.resolve({ ticker: 'ITSA4' }) },
    );
    expect(badRange.status).toBe(400);
    expect(
      ((await badRange.json()) as { error: { code: string } }).error.code,
    ).toBe('INVALID_RANGE');

    const badTicker = await getHistoryRoute(
      new Request('http://localhost/api/market/history/BAD!!?range=1y'),
      { params: Promise.resolve({ ticker: 'BAD!!' }) },
    );
    expect(badTicker.status).toBe(400);
    expect(mockGetAssetHistory).not.toHaveBeenCalled();

    mockGetAssetHistory.mockResolvedValue(buildHistory('ITSA4'));
    const ok = await getHistoryRoute(
      new Request('http://localhost/api/market/history/itsa4?range=6mo'),
      { params: Promise.resolve({ ticker: 'itsa4' }) },
    );
    expect(ok.status).toBe(200);
    expect(mockGetAssetHistory).toHaveBeenCalledWith('ITSA4', '6mo');
    expect(ok.headers.get('Vercel-CDN-Cache-Control')).toBe(
      'public, s-maxage=3600, stale-while-revalidate=86400',
    );
    const body = (await ok.json()) as { interval: string };
    expect(body.interval).toBe('1d');
  });

  it('M2: GET /api/market/history/[ticker] retorna 503 + Cache-Control: no-store quando bars vazio', async () => {
    mockGetAssetHistory.mockResolvedValueOnce(buildHistory('ITSA4', { bars: [] }));
    const response = await getHistoryRoute(
      new Request('http://localhost/api/market/history/ITSA4?range=1y'),
      { params: Promise.resolve({ ticker: 'ITSA4' }) },
    );
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('MARKET_DATA_UNAVAILABLE');
    expect(body.error.message).toContain('ITSA4');
  });

  it('GET /api/market/fii-cvm returns dataset with long CDN cache header', async () => {
    mockGetFiiCvmDataset.mockResolvedValue({
      generatedAt: FIXED_NOW.toISOString(),
      records: {
        MXRF11: buildFiiRecord('MXRF11', {
          dataBaseVP: dt('2026-11-01'),
        }),
      },
    });
    const response = await getFiiCvmRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe(
      'public, s-maxage=86400, stale-while-revalidate=604800',
    );
    const body = (await response.json()) as {
      records: Record<string, { vpPerShare: string }>;
    };
    expect(body.records.MXRF11?.vpPerShare).toBe('9.85');
  });

  it('returns 503 no-store on completely empty/failed payloads and reduced cache on partial/stale payloads', async () => {
    // 1. Quotes: >30 raw entries rejected before loop
    const raw31 = Array.from({ length: 31 }, () => 'PETR4').join(',');
    const tooManyRaw = await getQuotesRoute(
      new Request(`http://localhost/api/market/quotes?tickers=${raw31}`),
    );
    expect(tooManyRaw.status).toBe(400);
    expect(mockGetQuotesBatch).not.toHaveBeenCalled();

    // 2. Quotes: empty quotes -> 503 no-store
    mockGetQuotesBatch.mockResolvedValueOnce({});
    const emptyQuotes = await getQuotesRoute(
      new Request('http://localhost/api/market/quotes?tickers=PETR4'),
    );
    expect(emptyQuotes.status).toBe(503);
    expect(emptyQuotes.headers.get('Cache-Control')).toBe('no-store');

    // 3. Quotes: partial response -> degraded s-maxage=60
    mockGetQuotesBatch.mockResolvedValueOnce({ PETR4: buildQuote('PETR4') });
    const partialQuotes = await getQuotesRoute(
      new Request('http://localhost/api/market/quotes?tickers=PETR4,VALE3'),
    );
    expect(partialQuotes.status).toBe(200);
    expect(partialQuotes.headers.get('Vercel-CDN-Cache-Control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=300',
    );

    // 4. Macro: all 8 indicators null -> 503 no-store
    const baseMacro = buildMacroSnapshot();
    const allNullMacro = {
      ...baseMacro,
      ibov: { ...baseMacro.ibov, value: null },
      ifix: { ...baseMacro.ifix, value: null },
      sp500: { ...baseMacro.sp500, value: null },
      usdBrl: { ...baseMacro.usdBrl, value: null },
      selic: { ...baseMacro.selic, value: null },
      cdi: { ...baseMacro.cdi, value: null },
      ipcaMonthly: { ...baseMacro.ipcaMonthly, value: null },
      ipca12m: { ...baseMacro.ipca12m, value: null },
    };
    mockGetMacro.mockResolvedValueOnce(allNullMacro);
    const emptyMacro = await getMacroRoute();
    expect(emptyMacro.status).toBe(503);
    expect(emptyMacro.headers.get('Cache-Control')).toBe('no-store');

    // 5. FII CVM: empty records -> 503 no-store
    mockGetFiiCvmDataset.mockResolvedValueOnce({
      generatedAt: FIXED_NOW.toISOString(),
      records: {},
    });
    const emptyFii = await getFiiCvmRoute();
    expect(emptyFii.status).toBe(503);
    expect(emptyFii.headers.get('Cache-Control')).toBe('no-store');
  });
});
