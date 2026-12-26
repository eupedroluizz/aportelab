import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getHistoryRoute } from '@/app/api/market/history/[ticker]/route';
import { GET as getMacroRoute } from '@/app/api/market/macro/route';
import { GET as getQuoteRoute } from '@/app/api/market/quote/[ticker]/route';
import { GET as getQuotesRoute } from '@/app/api/market/quotes/route';
import {
  getAssetHistory,
  getMacroSnapshot,
  getQuote,
  getQuotesBatch,
  resetMarketServiceCacheForTests,
} from '@/lib/market/service';
import {
  BRAPI_CIRCUIT_FAILURE_THRESHOLD,
  resetBrapiStateForTests,
} from '@/lib/market/providers/brapi';
import {
  setYahooChartClientForTests,
  type YahooChartClient,
  type YahooChartResult,
} from '@/lib/market/providers/yahoo';
import {
  buildMacroSnapshot,
  buildQuote,
  createMockFetch,
  d,
  dt,
  fakeJsonResponse,
  FIXED_NOW,
} from './helpers';

const CDN_BASE = 'https://raw.githubusercontent.com/aportelab/aportelab/data';

function createTimeoutError(label = 'upstream timed out'): DOMException {
  return new DOMException(label, 'TimeoutError');
}

function createAbortError(label = 'upstream aborted'): DOMException {
  return new DOMException(label, 'AbortError');
}

function buildYahooMacroClient(): YahooChartClient {
  return {
    chart: async (symbol) => {
      const price =
        symbol === '^BVSP'
          ? 130000
          : symbol === '^GSPC'
            ? 6000
            : symbol === 'XFIX11.SA'
              ? 3500
              : 0;
      return {
        meta: {
          currency: symbol === 'XFIX11.SA' ? 'BRL' : 'USD',
          regularMarketPrice: price,
          chartPreviousClose: price - 100,
        },
        quotes: [
          { date: new Date('2026-12-23T13:00:00Z'), close: price - 100 },
          { date: new Date('2026-12-24T13:00:00Z'), close: price },
        ],
      } satisfies YahooChartResult;
    },
  };
}

function assertSafeStructuredError(
  rawText: string,
  expectedCode?: string,
  forbiddenSnippets: string[] = [],
): void {
  const parsed = JSON.parse(rawText) as {
    error?: { code?: unknown; message?: unknown };
  };

  expect(Object.keys(parsed)).toEqual(['error']);
  expect(parsed.error).toBeDefined();
  expect(Object.keys(parsed.error ?? {}).sort()).toEqual(['code', 'message']);
  expect(typeof parsed.error?.code).toBe('string');
  expect(typeof parsed.error?.message).toBe('string');

  if (expectedCode) {
    expect(parsed.error?.code).toBe(expectedCode);
  }

  // Ensure zero stack trace or internal path leakage
  expect(rawText).not.toMatch(/\bat\s+\S+\s*\(/);
  expect(rawText).not.toContain('Error:');
  expect(rawText).not.toContain('node_modules');
  expect(rawText).not.toContain('/src/');
  expect(rawText.toLowerCase()).not.toContain('stack');

  for (const snippet of forbiddenSnippets) {
    if (snippet.trim().length > 0) {
      expect(rawText).not.toContain(snippet);
    }
  }
}

describe('QA Pre-Launch API Security & Provider Resilience', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    delete process.env.APORTELAB_DATA_CDN_BASE_URL;
    delete process.env.BRAPI_TOKEN;
    resetMarketServiceCacheForTests();
    resetBrapiStateForTests();
    setYahooChartClientForTests(null);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    delete process.env.APORTELAB_DATA_CDN_BASE_URL;
    delete process.env.BRAPI_TOKEN;
    resetMarketServiceCacheForTests();
    resetBrapiStateForTests();
    setYahooChartClientForTests(null);
    vi.stubGlobal('fetch', originalFetch);
    vi.restoreAllMocks();
  });

  describe('Input security: invalid tickers, SSRF, traversal, and injection payloads -> 400 Bad Request', () => {
    const MALICIOUS_TICKERS = [
      '../etc/passwd',
      '..%2F..%2Fetc%2Fpasswd',
      'http://169.254.169.254',
      'http://169.254.169.254/latest/meta-data/',
      'https://evil.example.com/ssrf',
      'file:///etc/passwd',
      'ITSA4?foo=bar',
      'ITSA4#fragment',
      'DROP TABLE',
      "ITSA4'; DROP TABLE users;--",
      '<script>alert(1)</script>',
      'ITSA4\r\nX-Injected: true',
      '',
      '   ',
      'A'.repeat(256),
      'PETR4.SA',
      '^BVSP',
    ] as const;

    it('GET /api/market/quote/[ticker] rejects every malicious or malformed ticker with 400 and zero upstream calls', async () => {
      const yahooChartSpy = vi.fn();
      setYahooChartClientForTests({ chart: yahooChartSpy });
      const fetchSpy = createMockFetch(() => {
        throw new Error('upstream fetch must not be called on invalid ticker');
      });
      vi.stubGlobal('fetch', fetchSpy);

      for (const payload of MALICIOUS_TICKERS) {
        const response = await getQuoteRoute(
          new Request('http://localhost/api/market/quote/invalid'),
          { params: Promise.resolve({ ticker: payload }) },
        );

        expect(response.status).toBe(400);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        const text = await response.text();
        assertSafeStructuredError(text, 'INVALID_TICKER', [
          '169.254.169.254',
          '/etc/passwd',
          'DROP TABLE',
          '<script>',
        ]);
      }

      expect(yahooChartSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('GET /api/market/quotes rejects SSRF/injection payloads, empty lists, and > 15 batch tickers with 400', async () => {
      const yahooChartSpy = vi.fn();
      setYahooChartClientForTests({ chart: yahooChartSpy });
      const fetchSpy = createMockFetch(() => {
        throw new Error('upstream fetch must not be called on invalid batch');
      });
      vi.stubGlobal('fetch', fetchSpy);

      const badBatchPayloads = [
        '../etc/passwd',
        'http://169.254.169.254',
        'ITSA4,http://169.254.169.254/latest/meta-data/',
        'ITSA4,ITSA4?foo=bar',
        'ITSA4,DROP TABLE',
        'ITSA4,' + 'Z'.repeat(128),
      ];

      for (const raw of badBatchPayloads) {
        const response = await getQuotesRoute(
          new Request(
            `http://localhost/api/market/quotes?tickers=${encodeURIComponent(raw)}`,
          ),
        );
        expect(response.status).toBe(400);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        const text = await response.text();
        assertSafeStructuredError(text, 'INVALID_TICKER', [
          '169.254.169.254',
          '/etc/passwd',
          'DROP TABLE',
        ]);
      }

      // Empty / whitespace / comma-only query param -> 400 INVALID_TICKERS
      for (const emptyUrl of [
        'http://localhost/api/market/quotes',
        'http://localhost/api/market/quotes?tickers=',
        'http://localhost/api/market/quotes?tickers=,,,%20,',
      ]) {
        const response = await getQuotesRoute(new Request(emptyUrl));
        expect(response.status).toBe(400);
        assertSafeStructuredError(await response.text(), 'INVALID_TICKERS');
      }

      // > 15 unique valid B3 tickers -> 400 TOO_MANY_TICKERS
      const sixteenValid = [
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
      const tooManyResponse = await getQuotesRoute(
        new Request(
          `http://localhost/api/market/quotes?tickers=${sixteenValid.join(',')}`,
        ),
      );
      expect(tooManyResponse.status).toBe(400);
      expect(tooManyResponse.headers.get('Cache-Control')).toBe('no-store');
      assertSafeStructuredError(
        await tooManyResponse.text(),
        'TOO_MANY_TICKERS',
      );

      expect(yahooChartSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('GET /api/market/history/[ticker] rejects SSRF/injection tickers and non-allowlisted ranges with 400', async () => {
      const yahooChartSpy = vi.fn();
      setYahooChartClientForTests({ chart: yahooChartSpy });
      const fetchSpy = createMockFetch(() => {
        throw new Error('upstream fetch must not be called on invalid history request');
      });
      vi.stubGlobal('fetch', fetchSpy);

      for (const payload of MALICIOUS_TICKERS) {
        const response = await getHistoryRoute(
          new Request('http://localhost/api/market/history/invalid?range=1y'),
          { params: Promise.resolve({ ticker: payload }) },
        );
        expect(response.status).toBe(400);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        assertSafeStructuredError(await response.text(), 'INVALID_TICKER', [
          '169.254.169.254',
          '/etc/passwd',
          'DROP TABLE',
        ]);
      }

      const invalidRanges = [
        '10y',
        'max',
        '../etc/passwd',
        '1y;DROP TABLE',
        'http://169.254.169.254',
        '',
      ];
      for (const badRange of invalidRanges) {
        const response = await getHistoryRoute(
          new Request(
            `http://localhost/api/market/history/ITSA4?range=${encodeURIComponent(badRange)}`,
          ),
          { params: Promise.resolve({ ticker: 'ITSA4' }) },
        );
        expect(response.status).toBe(400);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        assertSafeStructuredError(await response.text(), 'INVALID_RANGE', [
          '169.254.169.254',
          '/etc/passwd',
          'DROP TABLE',
        ]);
      }

      expect(yahooChartSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('Graceful provider degradation on TimeoutError, AbortError, HTTP 429, and HTTP 503', () => {
    it('macro cold-cache degradation: Yahoo TimeoutError + AwesomeAPI/BCB 429/TimeoutError -> HTTP 200 degraded snapshot with null indicators and isStale=true', async () => {
      setYahooChartClientForTests({
        chart: async () => {
          throw createTimeoutError('Yahoo chart timeout');
        },
      });
      const degradedFetch = createMockFetch((rawUrl) => {
        const url = new URL(rawUrl);
        if (url.hostname === 'economia.awesomeapi.com.br') {
          return fakeJsonResponse({ message: 'Too Many Requests' }, 429);
        }
        if (url.hostname === 'api.bcb.gov.br') {
          throw createAbortError('BCB SGS aborted after 5000ms');
        }
        return fakeJsonResponse({ error: 'Service Unavailable' }, 503);
      });
      vi.stubGlobal('fetch', degradedFetch);

      const response = await getMacroRoute();
      expect(response.status).toBe(200);
      expect(response.status).not.toBe(500);

      const body = (await response.json()) as Awaited<
        ReturnType<typeof getMacroSnapshot>
      >;
      expect(body.freshness.isStale).toBe(true);
      expect(body.freshness.source).toBe('CACHE_EDGE');
      expect(body.ibov.value).toBeNull();
      expect(body.ifix.value).toBeNull();
      expect(body.ifix.isProxy).toBe(true);
      expect(body.sp500.value).toBeNull();
      expect(body.usdBrl.value).toBeNull();
      expect(body.selic.value).toBeNull();
      expect(body.cdi.value).toBeNull();
      expect(body.ipcaMonthly.value).toBeNull();
      expect(body.ipca12m.value).toBeNull();
    });

    it('macro warm-cache degradation: falls back to previous snapshot marked stale when every provider returns 429/TimeoutError', async () => {
      process.env.APORTELAB_DATA_CDN_BASE_URL = CDN_BASE;
      const seededSnapshot = buildMacroSnapshot();

      const seedFetch = createMockFetch((rawUrl) => {
        if (rawUrl.endsWith('/macro-br.json')) {
          return fakeJsonResponse(seededSnapshot);
        }
        throw new Error(`Unexpected fetch during seed: ${rawUrl}`);
      });
      const initial = await getMacroSnapshot({
        fetchImpl: seedFetch,
        now: FIXED_NOW,
      });
      expect(initial.freshness.isStale).toBe(false);
      expect(initial.selic.value).toBe('15.00');

      // Now every source (CDN, Yahoo, AwesomeAPI, BCB, BrasilAPI, IBGE) times out or rate-limits
      setYahooChartClientForTests({
        chart: async () => {
          throw createTimeoutError('Yahoo 5s timeout');
        },
      });
      const failingFetch = createMockFetch((rawUrl) => {
        if (rawUrl.includes('awesomeapi') || rawUrl.includes('bcb.gov.br')) {
          return fakeJsonResponse({ error: 'rate limited' }, 429);
        }
        throw createTimeoutError(`Timeout fetching ${rawUrl}`);
      });
      vi.stubGlobal('fetch', failingFetch);

      const response = await getMacroRoute();
      expect(response.status).toBe(200);
      const degraded = (await response.json()) as Awaited<
        ReturnType<typeof getMacroSnapshot>
      >;
      expect(degraded.freshness.isStale).toBe(true);
      expect(degraded.freshness.source).toBe('CACHE_EDGE');
      expect(degraded.ibov.value).toBe('130000');
      expect(degraded.selic.value).toBe('15.00');
      expect(degraded.usdBrl.value).toBe('5.50');
    });

    it('macro partial degradation: AwesomeAPI 429 + BCB 503 degrade to BrasilAPI + IBGE + Yahoo without crashing', async () => {
      setYahooChartClientForTests(buildYahooMacroClient());
      const partialFetch = createMockFetch((rawUrl) => {
        const url = new URL(rawUrl);
        if (url.hostname === 'economia.awesomeapi.com.br') {
          return fakeJsonResponse({ message: 'rate limited' }, 429);
        }
        if (url.hostname === 'api.bcb.gov.br') {
          return fakeJsonResponse({ message: 'service unavailable' }, 503);
        }
        if (url.hostname === 'brasilapi.com.br') {
          return fakeJsonResponse([
            { nome: 'Selic', valor: 14.75 },
            { nome: 'CDI', valor: 14.65 },
          ]);
        }
        if (url.hostname === 'servicodados.ibge.gov.br') {
          const serie: Record<string, string> = {};
          for (let month = 1; month <= 12; month += 1) {
            serie[`2026${String(month).padStart(2, '0')}`] = '0.40';
          }
          return fakeJsonResponse([
            { resultados: [{ series: [{ serie }] }] },
          ]);
        }
        throw new Error(`Unexpected URL: ${rawUrl}`);
      });
      vi.stubGlobal('fetch', partialFetch);

      const response = await getMacroRoute();
      expect(response.status).toBe(200);
      const body = (await response.json()) as Awaited<
        ReturnType<typeof getMacroSnapshot>
      >;
      expect(body.freshness.isStale).toBe(false);
      expect(body.usdBrl.value).not.toBeNull();
      expect(body.selic.value).toBe('14.75');
      expect(body.cdi.value).toBe('14.65');
      expect(body.ipcaMonthly.value).toBe('0.4');
      expect(body.ipca12m.value).not.toBeNull();
      expect(body.ibov.value).toBe('130000');
    });

    it('quote degradation: Yahoo TimeoutError -> brapi Plan B -> ETL snapshot -> stale cache -> safe 503 (never 500)', async () => {
      // 1. Yahoo throws TimeoutError -> Plan B brapi succeeds
      setYahooChartClientForTests({
        chart: async () => {
          throw createTimeoutError('Yahoo quote timeout');
        },
      });
      const brapiOkFetch = createMockFetch((rawUrl) => {
        if (rawUrl.includes('brapi.dev')) {
          return fakeJsonResponse({
            results: [
              {
                symbol: 'ITSA4',
                shortName: 'Itausa PN',
                regularMarketPrice: 12.5,
                regularMarketPreviousClose: 12.3,
                currency: 'BRL',
              },
            ],
          });
        }
        throw new Error(`Unexpected URL: ${rawUrl}`);
      });
      vi.stubGlobal('fetch', brapiOkFetch);

      const planBResponse = await getQuoteRoute(
        new Request('http://localhost/api/market/quote/ITSA4'),
        { params: Promise.resolve({ ticker: 'ITSA4' }) },
      );
      expect(planBResponse.status).toBe(200);
      const planBBody = (await planBResponse.json()) as Awaited<
        ReturnType<typeof getQuote>
      >;
      expect(planBBody.price).toBe('12.5');
      expect(planBBody.freshness.source).toBe('LIVE_BRAPI');
      expect(planBBody.freshness.isStale).toBe(false);

      // 2. Yahoo throws AbortError + brapi returns HTTP 429 -> Plan C ETL snapshot fallback (isStale=true)
      process.env.APORTELAB_DATA_CDN_BASE_URL = CDN_BASE;
      setYahooChartClientForTests({
        chart: async () => {
          throw createAbortError('Yahoo aborted');
        },
      });
      const etlFallbackFetch = createMockFetch((rawUrl) => {
        if (rawUrl.includes('brapi.dev')) {
          return fakeJsonResponse({ error: 'Too Many Requests' }, 429);
        }
        if (rawUrl.endsWith('/market-snapshot.json')) {
          return fakeJsonResponse({
            generatedAt: '2026-12-23T18:00:00.000Z',
            quotes: {
              ITSA4: buildQuote('ITSA4', {
                price: d('11.95'),
                freshness: {
                  source: 'ETL_SNAPSHOT',
                  fetchedAt: '2026-12-23T18:00:00.000Z',
                  referenceDate: dt('2026-12-23'),
                  isStale: false,
                },
              }),
            },
          });
        }
        throw new Error(`Unexpected URL: ${rawUrl}`);
      });
      vi.stubGlobal('fetch', etlFallbackFetch);

      const planCResponse = await getQuoteRoute(
        new Request('http://localhost/api/market/quote/ITSA4'),
        { params: Promise.resolve({ ticker: 'ITSA4' }) },
      );
      expect(planCResponse.status).toBe(200);
      const planCBody = (await planCResponse.json()) as Awaited<
        ReturnType<typeof getQuote>
      >;
      expect(planCBody.price).toBe('11.95');
      expect(planCBody.freshness.source).toBe('ETL_SNAPSHOT');
      expect(planCBody.freshness.isStale).toBe(true);

      // 3. Yahoo TimeoutError + brapi 503 + CDN 503 -> Plan C in-memory stale cache for previously warmed ITSA4
      const allDownFetch = createMockFetch(() =>
        fakeJsonResponse({ error: 'Service Unavailable' }, 503),
      );
      vi.stubGlobal('fetch', allDownFetch);

      const staleCacheResponse = await getQuoteRoute(
        new Request('http://localhost/api/market/quote/ITSA4'),
        { params: Promise.resolve({ ticker: 'ITSA4' }) },
      );
      expect(staleCacheResponse.status).toBe(200);
      const staleCacheBody = (await staleCacheResponse.json()) as Awaited<
        ReturnType<typeof getQuote>
      >;
      expect(staleCacheBody.price).toBe('12.5');
      expect(staleCacheBody.freshness.isStale).toBe(true);

      // 4. Cold ticker when ALL providers return 503/TimeoutError -> safe structured 503 (never 500)
      const unavailableResponse = await getQuoteRoute(
        new Request('http://localhost/api/market/quote/PETR4'),
        { params: Promise.resolve({ ticker: 'PETR4' }) },
      );
      expect(unavailableResponse.status).toBe(503);
      expect(unavailableResponse.status).not.toBe(500);
      assertSafeStructuredError(
        await unavailableResponse.text(),
        'MARKET_DATA_UNAVAILABLE',
      );
    });

    it('brapi circuit breaker opens after consecutive HTTP 429s and degrades immediately to Plan C without 500', async () => {
      process.env.APORTELAB_DATA_CDN_BASE_URL = CDN_BASE;
      setYahooChartClientForTests({
        chart: async () => {
          throw createTimeoutError('Yahoo down');
        },
      });

      let brapiCalls = 0;
      const rateLimitedFetch = createMockFetch((rawUrl) => {
        if (rawUrl.includes('brapi.dev')) {
          brapiCalls += 1;
          return fakeJsonResponse({ error: 'rate limit' }, 429);
        }
        if (rawUrl.endsWith('/market-snapshot.json')) {
          return fakeJsonResponse({
            generatedAt: '2026-12-23T18:00:00.000Z',
            quotes: {
              BBAS3: buildQuote('BBAS3', { price: d('24.10') }),
            },
          });
        }
        throw new Error(`Unexpected URL: ${rawUrl}`);
      });

      // Trip the circuit breaker over BRAPI_CIRCUIT_FAILURE_THRESHOLD consecutive 429s
      for (let i = 0; i < BRAPI_CIRCUIT_FAILURE_THRESHOLD; i += 1) {
        const quote = await getQuote('BBAS3', {
          fetchImpl: rateLimitedFetch,
          now: FIXED_NOW,
        });
        expect(quote.price).toBe('24.10');
        expect(quote.freshness.isStale).toBe(true);
      }
      expect(brapiCalls).toBe(BRAPI_CIRCUIT_FAILURE_THRESHOLD);

      // Subsequent request must bypass brapi while the breaker is open and still resolve via Plan C
      const afterBreaker = await getQuote('BBAS3', {
        fetchImpl: rateLimitedFetch,
        now: FIXED_NOW,
      });
      expect(afterBreaker.price).toBe('24.10');
      expect(afterBreaker.freshness.isStale).toBe(true);
      expect(brapiCalls).toBe(BRAPI_CIRCUIT_FAILURE_THRESHOLD);
    });

    it('batch quotes degrades partially when one ticker fails with 429/TimeoutError and another succeeds', async () => {
      setYahooChartClientForTests({
        chart: async (symbol) => {
          if (symbol === 'ITSA4.SA') {
            return {
              meta: { currency: 'BRL', regularMarketPrice: 12.5 },
              quotes: [{ date: new Date('2026-12-24T13:00:00Z'), close: 12.5 }],
            };
          }
          throw createTimeoutError(`Yahoo timeout for ${symbol}`);
        },
      });
      const brapi429Fetch = createMockFetch(() =>
        fakeJsonResponse({ error: 'Too Many Requests' }, 429),
      );
      vi.stubGlobal('fetch', brapi429Fetch);

      const response = await getQuotesRoute(
        new Request('http://localhost/api/market/quotes?tickers=ITSA4,PETR4'),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        quotes: Awaited<ReturnType<typeof getQuotesBatch>>;
        missing: string[];
      };
      expect(body.quotes.ITSA4?.price).toBe('12.5');
      expect(body.quotes.PETR4).toBeUndefined();
      expect(body.missing).toEqual(['PETR4']);
    });

    it('history degradation: Yahoo TimeoutError -> brapi (<=3mo) -> stale cache -> safe 503 (never 500)', async () => {
      // 1. Yahoo throws TimeoutError on 3mo -> Plan B brapi succeeds
      setYahooChartClientForTests({
        chart: async () => {
          throw createTimeoutError('Yahoo history timeout');
        },
      });
      const brapiHistoryFetch = createMockFetch((rawUrl) => {
        if (rawUrl.includes('brapi.dev')) {
          return fakeJsonResponse({
            results: [
              {
                symbol: 'ITSA4',
                historicalDataPrice: [
                  {
                    date: Math.floor(new Date('2026-12-22T15:00:00Z').getTime() / 1000),
                    open: 12.1,
                    high: 12.4,
                    low: 12.0,
                    close: 12.3,
                    volume: 500000,
                  },
                  {
                    date: Math.floor(new Date('2026-12-23T15:00:00Z').getTime() / 1000),
                    open: 12.3,
                    high: 12.6,
                    low: 12.2,
                    close: 12.5,
                    volume: 650000,
                  },
                ],
              },
            ],
          });
        }
        throw new Error(`Unexpected URL: ${rawUrl}`);
      });
      vi.stubGlobal('fetch', brapiHistoryFetch);

      const planBHistoryRes = await getHistoryRoute(
        new Request('http://localhost/api/market/history/ITSA4?range=3mo'),
        { params: Promise.resolve({ ticker: 'ITSA4' }) },
      );
      expect(planBHistoryRes.status).toBe(200);
      const planBHistory = (await planBHistoryRes.json()) as Awaited<
        ReturnType<typeof getAssetHistory>
      >;
      expect(planBHistory.freshness.source).toBe('LIVE_BRAPI');
      expect(planBHistory.bars).toHaveLength(2);

      // 2. Subsequent failure with HTTP 429 on brapi + TimeoutError on Yahoo -> Plan C stale cache
      const rateLimitedFetch = createMockFetch(() =>
        fakeJsonResponse({ error: 'Too Many Requests' }, 429),
      );
      vi.stubGlobal('fetch', rateLimitedFetch);

      const staleHistoryRes = await getHistoryRoute(
        new Request('http://localhost/api/market/history/ITSA4?range=3mo'),
        { params: Promise.resolve({ ticker: 'ITSA4' }) },
      );
      expect(staleHistoryRes.status).toBe(200);
      const staleHistory = (await staleHistoryRes.json()) as Awaited<
        ReturnType<typeof getAssetHistory>
      >;
      expect(staleHistory.freshness.isStale).toBe(true);
      expect(staleHistory.bars).toHaveLength(2);

      // 3. Uncached ticker + range > 3mo when Yahoo throws AbortError -> safe 503 (never 500)
      setYahooChartClientForTests({
        chart: async () => {
          throw createAbortError('Yahoo 1y aborted');
        },
      });
      const unavailableHistoryRes = await getHistoryRoute(
        new Request('http://localhost/api/market/history/VALE3?range=1y'),
        { params: Promise.resolve({ ticker: 'VALE3' }) },
      );
      expect(unavailableHistoryRes.status).toBe(503);
      expect(unavailableHistoryRes.status).not.toBe(500);
      assertSafeStructuredError(
        await unavailableHistoryRes.text(),
        'MARKET_DATA_UNAVAILABLE',
      );
    });

    it('falls back to BCB SGS series 1 (PTAX) when AwesomeAPI returns HTTP 429 and keeps isStale: false', async () => {
      setYahooChartClientForTests({
        chart: async (symbol) => ({
          meta: {
            symbol,
            regularMarketPrice:
              symbol === '^BVSP' ? 128450.32 : symbol === '^GSPC' ? 5840.12 : 12.81,
            previousClose:
              symbol === '^BVSP' ? 127900 : symbol === '^GSPC' ? 5820 : 12.75,
          },
          quotes: [
            {
              date: new Date('2026-12-22T18:00:00Z'),
              close:
                symbol === '^BVSP' ? 127900 : symbol === '^GSPC' ? 5820 : 12.75,
            },
            {
              date: new Date('2026-12-23T18:00:00Z'),
              close:
                symbol === '^BVSP'
                  ? 128450.32
                  : symbol === '^GSPC'
                    ? 5840.12
                    : 12.81,
            },
          ],
        }),
      });

      const mockFetch = createMockFetch((rawUrl) => {
        if (rawUrl.includes('economia.awesomeapi.com.br')) {
          return fakeJsonResponse({ message: 'Too Many Requests' }, 429);
        }
        if (rawUrl.includes('bcdata.sgs.1/')) {
          return fakeJsonResponse([
            { data: '22/12/2026', valor: '5.5812' },
            { data: '23/12/2026', valor: '5.6145' },
          ]);
        }
        if (rawUrl.includes('bcdata.sgs.432/')) {
          return fakeJsonResponse([{ data: '23/12/2026', valor: '13.75' }]);
        }
        if (rawUrl.includes('bcdata.sgs.4389/')) {
          return fakeJsonResponse([{ data: '23/12/2026', valor: '13.65' }]);
        }
        if (rawUrl.includes('bcdata.sgs.433/')) {
          return fakeJsonResponse(
            Array.from({ length: 12 }, (_, idx) => ({
              data: `01/${String(idx + 1).padStart(2, '0')}/2026`,
              valor: '0.35',
            })),
          );
        }
        throw new Error(`Unexpected URL: ${rawUrl}`);
      });

      const macro = await getMacroSnapshot({
        fetchImpl: mockFetch,
        now: new Date('2026-12-23T18:00:00Z'),
      });

      expect(macro.usdBrl.value).toBe('5.6145');
      expect(macro.usdBrl.unit).toBe('BRL');
      expect(macro.selic.value).toBe('13.75');
      expect(macro.cdi.value).toBe('13.65');
      expect(macro.ipcaMonthly.value).toBe('0.35');
      expect(macro.ipca12m.value).not.toBeNull();
      expect(macro.ibov.value).not.toBeNull();
      expect(macro.sp500.value).not.toBeNull();
      expect(macro.ifix.value).not.toBeNull();
      expect(macro.freshness.isStale).toBe(false);
    });
  });
});
