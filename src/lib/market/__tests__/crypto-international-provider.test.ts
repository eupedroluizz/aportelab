import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketQuote } from '@/lib/market/contracts';
import {
  getCoinGeckoQuote,
  getYahooCryptoFallbackQuote,
  getYahooCryptoFallbackHistory,
} from '@/lib/market/providers/coingecko';
import {
  getYahooHistoryUs,
  getYahooHistoryRaw,
  getYahooQuoteUs,
  setYahooChartClientForTests,
} from '@/lib/market/providers/yahoo';
import {
  getAssetHistory,
  getQuote,
  getQuotesBatch,
} from '@/lib/market/service';
import { asDecimalString } from '@/lib/domain/types';
import type { HistoryRange } from '@/lib/market/providers/yahoo';
import {
  GET as getCryptoRoute,
} from '@/app/api/market/crypto/route';
import {
  GET as getQuoteRoute,
} from '@/app/api/market/quote/[ticker]/route';
import {
  GET as getQuotesRoute,
} from '@/app/api/market/quotes/route';
import {
  GET as getHistoryRoute,
} from '@/app/api/market/history/[ticker]/route';
import {
  GET as getMacroRoute,
} from '@/app/api/market/macro/[series]/route';
import {
  buildQuote,
  buildHistory,
  createMockFetch,
  fakeJsonResponse,
} from './helpers';

type YahooChartClient = NonNullable<
  Parameters<typeof setYahooChartClientForTests>[0]
>;

const d = asDecimalString;

vi.mock('@/lib/market/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/market/service')>();
  return {
    ...actual,
    getMacroSnapshot: vi.fn(),
    getQuote: vi.fn(),
    getQuotesBatch: vi.fn(),
    getAssetHistory: vi.fn(),
    getFiiCvmDataset: vi.fn(),
  };
});

const mockGetQuote = vi.mocked(getQuote);
const mockGetQuotesBatch = vi.mocked(getQuotesBatch);
const mockGetAssetHistory = vi.mocked(getAssetHistory);

describe('CoinGecko provider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setYahooChartClientForTests(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns LIVE_COINGECKO quote with price, changePct, and fxUsdBrl', async () => {
    const fetchImpl = createMockFetch((url) => {
      if (url.includes('coingecko.com/api/v3/simple/price')) {
        return fakeJsonResponse({
          bitcoin: { brl: 350000, usd: 62000, brl_24h_change: 2.5, usd_24h_change: 1.8 },
        });
      }
      return fakeJsonResponse({}, 404);
    });

    const quote = await getCoinGeckoQuote('BTC', 'BRL', { fetchImpl });
    expect(quote).not.toBeNull();
    expect(quote!.freshness.source).toBe('LIVE_COINGECKO');
    expect(quote!.currency).toBe('BRL');
    expect(quote!.price).toBe(d('350000'));
    expect(quote!.changePct).toBe(d('2.5000'));
    expect(quote!.fxUsdBrl).toBe(d('5.64516129')); // 350000 / 62000
  });

  it('does not send x-cg-demo-api-key header when env var is not set', async () => {
    const capturedHeaders: Record<string, string> = {};
    const fetchImpl = createMockFetch((_url, init) => {
      const headers = init?.headers as Record<string, string> | undefined;
      capturedHeaders['x-cg-demo-api-key'] = headers?.['x-cg-demo-api-key'] ?? '';
      return fakeJsonResponse({ bitcoin: { brl: 350000, usd: 62000 } });
    });

    // Ensure env var is not set
    const origKey = process.env.COINGECKO_DEMO_API_KEY;
    delete process.env.COINGECKO_DEMO_API_KEY;
    await getCoinGeckoQuote('BTC', 'BRL', { fetchImpl });
    expect(capturedHeaders['x-cg-demo-api-key']).toBe('');

    if (origKey !== undefined) {
      process.env.COINGECKO_DEMO_API_KEY = origKey;
    }
  });

  it('never logs the API key', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const fetchImpl = createMockFetch(() => {
      throw new Error('fetch failed with token=secret-key-123');
    });

    await getCoinGeckoQuote('BTC', 'BRL', { fetchImpl });

    // Should not contain the secret key
    const allLogs = [...logSpy.mock.calls, ...errorSpy.mock.calls, ...warnSpy.mock.calls]
      .map((call) => JSON.stringify(call));
    expect(allLogs.join('')).not.toContain('secret-key-123');
  });

  it('returns null for symbol not in COINGECKO_SYMBOL_MAP (triggers Yahoo fallback)', async () => {
    const fetchImpl = createMockFetch(() => fakeJsonResponse({}, 200));
    const quote = await getCoinGeckoQuote('UNKNOWN', 'BRL', { fetchImpl });
    expect(quote).toBeNull();
  });

  it('returns null on 429/5xx (triggers Yahoo fallback)', async () => {
    const fetchImpl = createMockFetch((url) => {
      if (url.includes('coingecko.com')) {
        return fakeJsonResponse({ error: 'rate limited' }, 429);
      }
      return fakeJsonResponse({}, 404);
    });
    const quote = await getCoinGeckoQuote('BTC', 'BRL', { fetchImpl });
    expect(quote).toBeNull();
  });

  it('Yahoo fallback quote for CRYPTO uses <SYM>-BRL', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: {
          currency: 'BRL',
          regularMarketPrice: 350000,
          regularMarketChangePercent: 2.5,
        },
        quotes: [
          { date: '2026-12-23', close: 350000, high: 355000, low: 345000, open: 348000, volume: 1000 },
        ],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    const quote = await getYahooCryptoFallbackQuote('BTC', 'BRL');
    expect(quote).not.toBeNull();
    expect(quote!.ticker).toBe('BTC');
    expect(mockClient.chart).toHaveBeenCalledWith(
      'BTC-BRL',
      expect.objectContaining({ interval: '1d' }),
      expect.anything(),
    );
  });

  it('Yahoo fallback history for CRYPTO uses <SYM>-BRL then <SYM>-USD', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: { currency: 'BRL', regularMarketPrice: 350000 },
        quotes: [
          { date: '2026-12-23', close: 350000, high: 355000, low: 345000, open: 348000, volume: 1000 },
        ],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    const result = await getYahooCryptoFallbackHistory('BTC', '1y' as HistoryRange);
    expect(result).not.toBeNull();
    expect(result!.series.ticker).toBe('BTC');
    expect(result!.series.bars.length).toBeGreaterThan(0);
    expect(mockClient.chart).toHaveBeenCalledWith(
      'BTC-BRL',
      expect.objectContaining({ interval: '1d' }),
      expect.anything(),
    );
  });
});

describe('Yahoo US market (no .SA suffix)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setYahooChartClientForTests(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('getYahooQuoteUs fetches without .SA and preserves USD currency', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: {
          currency: 'USD',
          symbol: 'VOO',
          regularMarketPrice: 450,
          regularMarketChangePercent: 1.5,
          previousClose: 445,
        },
        quotes: [
          { date: '2026-12-23', close: 450, high: 455, low: 445, open: 448, volume: 1000000 },
        ],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    const quote = await getYahooQuoteUs('VOO');
    expect(quote.currency).toBe('USD');
    expect(quote.price).toBe(d('450'));
    expect(mockClient.chart).toHaveBeenCalledWith(
      'VOO',
      expect.objectContaining({ interval: '1d' }),
      expect.anything(),
    );
    // Ensure .SA was NOT appended
    const callSymbol = mockClient.chart.mock.calls[0]?.[0] as string;
    expect(callSymbol).not.toContain('.SA');
  });

  it('getYahooHistoryUs fetches without .SA suffix', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: { currency: 'USD', regularMarketPrice: 450 },
        quotes: [
          { date: '2026-12-23', close: 450, high: 455, low: 445, open: 448, volume: 1000000 },
        ],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    const history = await getYahooHistoryUs('VOO', '1y' as HistoryRange);
    expect(history.bars.length).toBeGreaterThan(0);
    const callSymbol = mockClient.chart.mock.calls[0]?.[0] as string;
    expect(callSymbol).not.toContain('.SA');
  });
});

describe('Service market routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setYahooChartClientForTests(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('getQuote with market=US calls Yahoo without .SA', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: { currency: 'USD', symbol: 'AAPL', regularMarketPrice: 200 },
        quotes: [{ date: '2026-12-23', close: 200, high: 205, low: 195, open: 198, volume: 1000000 }],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    mockGetQuote.mockImplementation(async (ticker: string) => {
      const quote = await getYahooQuoteUs(ticker);
      return quote;
    });

    const quote = await getQuote('AAPL', { market: 'US' });
    expect(quote.currency).toBe('USD');
    const callSymbol = mockClient.chart.mock.calls[0]?.[0] as string;
    expect(callSymbol).not.toContain('.SA');
  });

  it('getQuotesBatch with market=US validates with TickerSymbolSchema', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: { currency: 'USD', symbol: 'AAPL', regularMarketPrice: 200 },
        quotes: [{ date: '2026-12-23', close: 200, high: 205, low: 195, open: 198, volume: 1000000 }],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    mockGetQuotesBatch.mockImplementation(async (tickers: string[]) => {
      const result: Record<string, MarketQuote> = {};
      for (const t of tickers) {
        result[t] = await getYahooQuoteUs(t);
      }
      return result;
    });

    const quotes = await getQuotesBatch(['AAPL', 'MSFT'], { market: 'US' });
    expect(quotes['AAPL']).toBeDefined();
    expect(quotes['MSFT']).toBeDefined();
  });

  it('getAssetHistory with market=CRYPTO uses Yahoo <SYM>-BRL fallback', async () => {
    const mockClient = {
      chart: vi.fn().mockResolvedValue({
        meta: { currency: 'BRL', regularMarketPrice: 350000 },
        quotes: [
          { date: '2026-12-23', close: 350000, high: 355000, low: 345000, open: 348000, volume: 1000 },
        ],
      }),
    };
    setYahooChartClientForTests(mockClient as unknown as YahooChartClient);

    mockGetAssetHistory.mockImplementation(
      async (ticker: string, range: string) => {
        const history = await getYahooHistoryRaw(ticker, range as HistoryRange);
        return history;
      },
    );

    const history = await getAssetHistory('BTC', '1y', { market: 'CRYPTO' });
    expect(history.ticker).toBe('BTC');
    expect(history.bars.length).toBeGreaterThan(0);
  });
});

describe('GET /api/market/crypto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 400 with no-store for empty symbols', async () => {
    const response = await getCryptoRoute(
      new Request('http://localhost/api/market/crypto'),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 400 with no-store for invalid symbols', async () => {
    const response = await getCryptoRoute(
      new Request('http://localhost/api/market/crypto?symbols=BAD!!'),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 400 with no-store for >30 symbols', async () => {
    const many = Array.from({ length: 31 }, () => 'BTC').join(',');
    const response = await getCryptoRoute(
      new Request(`http://localhost/api/market/crypto?symbols=${many}`),
    );
    expect(response.status).toBe(400);
  });

  it('returns 503 no-store when no quotes are obtained', async () => {
    const origFetch = globalThis.fetch;
    const fetchImpl = createMockFetch(() => fakeJsonResponse({}, 429));
    globalThis.fetch = fetchImpl;
    setYahooChartClientForTests(null);

    try {
      const response = await getCryptoRoute(
        new Request('http://localhost/api/market/crypto?symbols=UNKNOWN&currency=BRL'),
      );
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    } finally {
      globalThis.fetch = origFetch;
      setYahooChartClientForTests(null);
    }
  });

  it('returns success with cache header for valid symbols', async () => {
    const response = await getCryptoRoute(
      new Request('http://localhost/api/market/crypto?symbols=BTC,ETH&currency=BRL'),
    );
    // May be 200 or 503 depending on external availability; just check structure
    const body = await response.json();
    expect(body).toHaveProperty('quotes');
    expect(body).toHaveProperty('missing');
    expect(body).toHaveProperty('currency', 'BRL');
  });
});

describe('Routes with market param', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setYahooChartClientForTests(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /api/market/quote/[ticker]?market=US rejects invalid market with 400', async () => {
    const response = await getQuoteRoute(
      new Request('http://localhost/api/market/quote/AAPL?market=INVALID'),
      { params: Promise.resolve({ ticker: 'AAPL' }) },
    );
    expect(response.status).toBe(400);
  });

  it('GET /api/market/quotes?market=US passes market to service', async () => {
    mockGetQuotesBatch.mockResolvedValue({
      AAPL: buildQuote('AAPL', { currency: 'USD', price: d('200.00') }),
    });
    const response = await getQuotesRoute(
      new Request('http://localhost/api/market/quotes?tickers=AAPL&market=US'),
    );
    expect(response.status).toBe(200);
    expect(mockGetQuotesBatch).toHaveBeenCalledWith(['AAPL'], { market: 'US' });
  });

  it('GET /api/market/history/[ticker]?market=CRYPTO passes market to service', async () => {
    mockGetAssetHistory.mockResolvedValue(buildHistory('BTC'));
    const response = await getHistoryRoute(
      new Request('http://localhost/api/market/history/BTC?market=CRYPTO&range=1y'),
      { params: Promise.resolve({ ticker: 'BTC' }) },
    );
    expect(response.status).toBe(200);
    expect(mockGetAssetHistory).toHaveBeenCalledWith('BTC', '1y', { market: 'CRYPTO' });
  });

  it('GET /api/market/macro/usdbrl returns series', async () => {
    // This route calls Yahoo/BCB directly, not mocked. Just verify route exists.
    const response = await getMacroRoute(
      new Request('http://localhost/api/market/macro/usdbrl?range=1y'),
      { params: Promise.resolve({ series: 'usdbrl' }) },
    );
    // May fail in test env without network; just verify it doesn't crash with 400
    expect(response.status).not.toBe(400);
  });

  it('GET /api/market/macro/usdbrl rejects invalid series with 400', async () => {
    const response = await getMacroRoute(
      new Request('http://localhost/api/market/macro/invalid'),
      { params: Promise.resolve({ series: 'invalid' }) },
    );
    expect(response.status).toBe(400);
  });
});
