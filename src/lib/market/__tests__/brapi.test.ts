import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BRAPI_CIRCUIT_FAILURE_THRESHOLD,
  getBrapiHistory,
  getBrapiQuote,
  resetBrapiStateForTests,
} from '../providers/brapi';
import { summarizeError } from '../providers/logging';
import { createMockFetch, fakeJsonResponse } from './helpers';

describe('brapi provider', () => {
  beforeEach(() => {
    resetBrapiStateForTests();
    delete process.env.BRAPI_TOKEN;
  });

  afterEach(() => {
    delete process.env.BRAPI_TOKEN;
    resetBrapiStateForTests();
  });

  it('serializes requests with concurrency = 1', async () => {
    let active = 0;
    let maxActive = 0;
    const order: string[] = [];
    const fetchImpl = createMockFetch(async (rawUrl) => {
      const url = new URL(rawUrl);
      const ticker = url.pathname.split('/').pop() ?? '';
      active += 1;
      maxActive = Math.max(maxActive, active);
      order.push(ticker);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return fakeJsonResponse({
        results: [
          {
            symbol: ticker,
            shortName: `${ticker} Corp`,
            regularMarketPrice: 10,
            regularMarketPreviousClose: 9.5,
            regularMarketChangePercent: 5.26,
            currency: 'BRL',
          },
        ],
      });
    });

    const quotes = await Promise.all([
      getBrapiQuote('PETR4', fetchImpl),
      getBrapiQuote('VALE3', fetchImpl),
      getBrapiQuote('ITSA4', fetchImpl),
    ]);

    expect(maxActive).toBe(1);
    expect(order).toEqual(['PETR4', 'VALE3', 'ITSA4']);
    expect(quotes.map((quote) => quote.price)).toEqual(['10', '10', '10']);
    expect(quotes[0]?.freshness.source).toBe('LIVE_BRAPI');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('uses server-side BRAPI_TOKEN via Authorization Bearer header without exposing it in URL', async () => {
    process.env.BRAPI_TOKEN = 'super-secret-token';
    const urls: string[] = [];
    const authHeaders: Array<string | undefined> = [];
    const fetchImpl = createMockFetch((rawUrl, init) => {
      urls.push(rawUrl);
      const headers = init?.headers as Record<string, string> | undefined;
      authHeaders.push(headers?.Authorization);
      return fakeJsonResponse({
        results: [{ symbol: 'PETR4', regularMarketPrice: 38.2 }],
      });
    });
    const quote = await getBrapiQuote('PETR4', fetchImpl);
    expect(urls[0]).not.toContain('super-secret-token');
    expect(urls[0]).not.toContain('token=');
    expect(authHeaders[0]).toBe('Bearer super-secret-token');
    expect(JSON.stringify(quote)).not.toContain('super-secret-token');

    expect(
      summarizeError(new Error('Request failed: https://brapi.dev/api/quote/PETR4?token=abc123&range=1d')),
    ).toBe('Request failed: https://brapi.dev/api/quote/PETR4?token=[REDACTED]&range=1d');
  });

  it('trips the circuit breaker after repeated HTTP 429 and stops calling upstream', async () => {
    const fetchImpl = createMockFetch(() =>
      fakeJsonResponse({ error: true, message: 'rate limit' }, 429),
    );

    for (let attempt = 0; attempt < BRAPI_CIRCUIT_FAILURE_THRESHOLD; attempt += 1) {
      await expect(getBrapiQuote('PETR4', fetchImpl)).rejects.toThrow(/429/);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(BRAPI_CIRCUIT_FAILURE_THRESHOLD);

    await expect(getBrapiQuote('VALE3', fetchImpl)).rejects.toThrow(
      /circuit breaker/,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(BRAPI_CIRCUIT_FAILURE_THRESHOLD);
  });

  it('trips the circuit breaker on HTTP 5xx as well', async () => {
    const fetchImpl = createMockFetch(() =>
      fakeJsonResponse({ error: true }, 503),
    );
    for (let attempt = 0; attempt < BRAPI_CIRCUIT_FAILURE_THRESHOLD; attempt += 1) {
      await expect(getBrapiQuote('PETR4', fetchImpl)).rejects.toThrow(/503/);
    }
    await expect(getBrapiQuote('PETR4', fetchImpl)).rejects.toThrow(
      /circuit breaker/,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(BRAPI_CIRCUIT_FAILURE_THRESHOLD);
  });

  it('does not trip the breaker on non-429/5xx client errors', async () => {
    const fetchImpl = createMockFetch(() =>
      fakeJsonResponse({ error: true }, 400),
    );
    for (let attempt = 0; attempt < BRAPI_CIRCUIT_FAILURE_THRESHOLD + 1; attempt += 1) {
      await expect(getBrapiQuote('PETR4', fetchImpl)).rejects.toThrow(/400/);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(BRAPI_CIRCUIT_FAILURE_THRESHOLD + 1);
  });

  it('parses limited historical data fallback', async () => {
    const fetchImpl = createMockFetch(() =>
      fakeJsonResponse({
        results: [
          {
            symbol: 'ITSA4',
            historicalDataPrice: [
              { date: 1766401200, open: 10, high: 11, low: 9.5, close: 10.5, volume: 1000 },
              { date: 1766487600, open: 10.5, high: 11.5, low: 10, close: 11, volume: 1200 },
            ],
          },
        ],
      }),
    );
    const history = await getBrapiHistory('ITSA4', '3mo', fetchImpl);
    expect(history.interval).toBe('1d');
    expect(history.bars).toHaveLength(2);
    expect(history.bars[0]?.close).toBe('10.5');
    expect(history.hasSplitAfterStart).toBe(false);
    expect(history.freshness.source).toBe('LIVE_BRAPI');
  });
});
