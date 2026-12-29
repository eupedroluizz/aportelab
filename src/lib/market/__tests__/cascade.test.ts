import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getAssetHistory,
  getFiiCvmDataset,
  getMacroSnapshot,
  getQuote,
  getQuotesBatch,
  MarketDataUnavailableError,
  MarketValidationError,
  resetMarketServiceCacheForTests,
} from '../service';
import { resetBrapiStateForTests } from '../providers/brapi';
import {
  setYahooChartClientForTests,
  type YahooChartClient,
  type YahooChartResult,
} from '../providers/yahoo';
import type { HistoryRange } from '../providers/yahoo';
import type { FiiCvmDataset } from '../contracts';
import {
  buildFiiRecord,
  buildMacroSnapshot,
  buildQuote,
  createMockFetch,
  d,
  dt,
  fakeJsonResponse,
  FIXED_NOW,
} from './helpers';

const CDN_BASE = 'https://raw.githubusercontent.com/aportelab/aportelab/data';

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
          {
            date: new Date('2026-12-23T13:00:00Z'),
            close: price - 100,
          },
          {
            date: new Date('2026-12-24T13:00:00Z'),
            close: price,
          },
        ],
      } satisfies YahooChartResult;
    },
  };
}

function liveMacroFetch(): typeof fetch {
  return createMockFetch((rawUrl) => {
    const url = new URL(rawUrl);
    if (url.hostname === 'economia.awesomeapi.com.br') {
      return fakeJsonResponse({
        USDBRL: {
          bid: '5.6487',
          ask: '5.6497',
          high: '5.66',
          low: '5.64',
          pctChange: '0.06',
          timestamp: '1798115430',
        },
      });
    }
    if (url.hostname === 'api.bcb.gov.br') {
      const match = /bcdata\.sgs\.(\d+)/.exec(url.pathname);
      const series = match?.[1];
      if (series === '432') {
        return fakeJsonResponse([{ data: '24/12/2026', valor: '15.00' }]);
      }
      if (series === '4389') {
        return fakeJsonResponse([
          { data: '23/12/2026', valor: '14.90' },
          { data: '24/12/2026', valor: '14.95' },
        ]);
      }
      if (series === '433') {
        return fakeJsonResponse(
          Array.from({ length: 12 }, (_, index) => {
            const month = String(index + 1).padStart(2, '0');
            return { data: `01/${month}/2026`, valor: '0.50' };
          }),
        );
      }
      return fakeJsonResponse({ error: 'unexpected series' }, 404);
    }
    throw new Error(`Unexpected fetch in macro Plan B test: ${rawUrl}`);
  });
}

describe('market service cascade', () => {
  beforeEach(() => {
    delete process.env.APORTELAB_DATA_CDN_BASE_URL;
    resetMarketServiceCacheForTests();
    resetBrapiStateForTests();
    setYahooChartClientForTests(null);
  });

  afterEach(() => {
    delete process.env.APORTELAB_DATA_CDN_BASE_URL;
    resetMarketServiceCacheForTests();
    resetBrapiStateForTests();
    setYahooChartClientForTests(null);
  });

  it('Plan A: serves macro snapshot from ETL CDN without live calls', async () => {
    process.env.APORTELAB_DATA_CDN_BASE_URL = CDN_BASE;
    const snapshot = buildMacroSnapshot();
    const requested: string[] = [];
    const fetchImpl = createMockFetch((rawUrl) => {
      requested.push(rawUrl);
      if (rawUrl.endsWith('/macro-br.json')) {
        return fakeJsonResponse(snapshot);
      }
      throw new Error(`Unexpected live call: ${rawUrl}`);
    });

    const macro = await getMacroSnapshot({ fetchImpl, now: FIXED_NOW });
    expect(requested).toEqual([`${CDN_BASE}/macro-br.json`]);
    expect(macro.ibov.value).toBe('130000');
    expect(macro.freshness.source).toBe('ETL_SNAPSHOT');
    expect(macro.freshness.isStale).toBe(false);
    expect(macro.freshness.fetchedAt).toBe(snapshot.freshness.fetchedAt);
  });

  it('Plan B: composes live AwesomeAPI + BCB + Yahoo macro with explicit freshness', async () => {
    setYahooChartClientForTests(buildYahooMacroClient());
    const fetchImpl = liveMacroFetch();
    const macro = await getMacroSnapshot({ fetchImpl, now: FIXED_NOW });

    expect(macro.usdBrl.value).toBe('5.6487');
    expect(macro.usdBrl.unit).toBe('BRL');
    expect(macro.selic.value).toBe('15');
    expect(macro.cdi.value).toBe('14.95');
    expect(macro.ipcaMonthly.value).toBe('0.5');
    expect(Number(macro.ipca12m.value)).toBeCloseTo(
      (Math.pow(1.005, 12) - 1) * 100,
      2,
    );
    expect(macro.ibov.value).toBe('130000');
    expect(macro.sp500.value).toBe('6000');
    expect(macro.ifix.value).toBe('3500');
    expect(macro.ifix.isProxy).toBe(true);
    expect(macro.ifix.proxyLabel).toBe('XFIX11 (ETF proxy do IFIX na B3)');
    expect(macro.freshness.source).toBe('LIVE_AWESOMEAPI');
    expect(macro.freshness.isStale).toBe(false);
    expect(macro.freshness.referenceDate).toBe('2026-12-24');
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('Plan C: falls back to stale cached snapshot when every live source fails', async () => {
    setYahooChartClientForTests(buildYahooMacroClient());
    const liveSnapshot = await getMacroSnapshot({
      fetchImpl: liveMacroFetch(),
      now: FIXED_NOW,
    });
    expect(liveSnapshot.freshness.isStale).toBe(false);

    setYahooChartClientForTests({
      chart: async () => {
        throw new Error('Yahoo down');
      },
    });
    const failingFetch = createMockFetch(() => {
      throw new Error('network down');
    });
    const stale = await getMacroSnapshot({
      fetchImpl: failingFetch,
      now: FIXED_NOW,
    });
    expect(stale.freshness.source).toBe('CACHE_EDGE');
    expect(stale.freshness.isStale).toBe(true);
    expect(stale.ibov.value).toBe('130000');
    expect(stale.usdBrl.value).toBe('5.6487');
  });

  it('Plan C: degrades gracefully with null indicators when no cache exists', async () => {
    setYahooChartClientForTests({
      chart: async () => {
        throw new Error('Yahoo down');
      },
    });
    const failingFetch = createMockFetch(() => {
      throw new Error('network down');
    });
    const macro = await getMacroSnapshot({
      fetchImpl: failingFetch,
      now: FIXED_NOW,
    });
    expect(macro.freshness.source).toBe('CACHE_EDGE');
    expect(macro.freshness.isStale).toBe(true);
    expect(macro.ibov.value).toBeNull();
    expect(macro.selic.value).toBeNull();
  });

  it('quote cascade: normalizes fractional F, falls back Yahoo -> brapi -> ETL snapshot', async () => {
    // Yahoo fails -> brapi succeeds
    setYahooChartClientForTests({
      chart: async () => {
        throw new Error('Yahoo 429');
      },
    });
    const brapiUrls: string[] = [];
    const brapiFetch = createMockFetch((rawUrl) => {
      brapiUrls.push(rawUrl);
      return fakeJsonResponse({
        results: [
          {
            symbol: 'ITSA4',
            shortName: 'Itausa',
            regularMarketPrice: 28.5,
            regularMarketPreviousClose: 28,
            currency: 'BRL',
          },
        ],
      });
    });

    const viaBrapi = await getQuote('ITSA4F', {
      fetchImpl: brapiFetch,
      now: FIXED_NOW,
    });
    expect(brapiUrls[0]).toContain('/api/quote/ITSA4');
    expect(brapiUrls[0]).not.toContain('ITSA4F');
    expect(viaBrapi.ticker).toBe('ITSA4');
    expect(viaBrapi.price).toBe('28.5');
    expect(viaBrapi.freshness.source).toBe('LIVE_BRAPI');
    expect(viaBrapi.freshness.isStale).toBe(false);

    // Yahoo fails -> brapi fails -> ETL snapshot fallback marked stale
    process.env.APORTELAB_DATA_CDN_BASE_URL = CDN_BASE;
    const snapshotQuote = buildQuote('ITSA4', {
      price: d('27'),
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt: '2026-12-23T18:00:00.000Z',
        referenceDate: dt('2026-12-23'),
        isStale: false,
      },
    });
    const cdnFetch = createMockFetch((rawUrl) => {
      if (rawUrl.includes('brapi.dev')) {
        return fakeJsonResponse({ error: true }, 400);
      }
      if (rawUrl.endsWith('/market-snapshot.json')) {
        return fakeJsonResponse({
          generatedAt: '2026-12-23T18:00:00.000Z',
          quotes: { ITSA4: snapshotQuote },
        });
      }
      throw new Error(`Unexpected URL: ${rawUrl}`);
    });

    const viaSnapshot = await getQuote('ITSA4', {
      fetchImpl: cdnFetch,
      now: FIXED_NOW,
    });
    expect(viaSnapshot.price).toBe('27');
    expect(viaSnapshot.freshness.source).toBe('ETL_SNAPSHOT');
    expect(viaSnapshot.freshness.isStale).toBe(true);
    expect(viaSnapshot.freshness.label).toBe('Snapshot ETL (degradado)');
  });

  it('quote cascade throws MarketDataUnavailableError when all plans fail', async () => {
    setYahooChartClientForTests({
      chart: async () => {
        throw new Error('Yahoo down');
      },
    });
    const failingFetch = createMockFetch(() => {
      throw new Error('network down');
    });
    await expect(
      getQuote('PETR4', { fetchImpl: failingFetch, now: FIXED_NOW }),
    ).rejects.toBeInstanceOf(MarketDataUnavailableError);
  });

  it('batch quotes deduplicates, sorts alphabetically and rejects > 15 tickers', async () => {
    setYahooChartClientForTests({
      chart: async () => ({
        meta: { currency: 'BRL', regularMarketPrice: 10 },
        quotes: [{ date: new Date('2026-12-23T13:00:00Z'), close: 10 }],
      }),
    });
    const quotes = await getQuotesBatch(
      ['VALE3', 'PETR4', 'vale3', 'ITSA4F'],
      { now: FIXED_NOW },
    );
    expect(Object.keys(quotes)).toEqual(['ITSA4', 'PETR4', 'VALE3']);
    expect(quotes.ITSA4?.price).toBe('10');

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
    await expect(getQuotesBatch(sixteen, { now: FIXED_NOW })).rejects.toBeInstanceOf(
      MarketValidationError,
    );
  });

  it('history returns split/close metadata and falls back to stale cache', async () => {
    setYahooChartClientForTests({
      chart: async (symbol) => ({
        meta: { currency: 'BRL', symbol },
        quotes: [
          {
            date: new Date('2026-01-02T13:00:00Z'),
            close: 10.5,
            adjclose: 8.25,
          },
          {
            date: new Date('2026-03-02T13:00:00Z'),
            close: 21,
            adjclose: 16.5,
          },
        ],
        events: {
          splits: [
            {
              date: new Date('2026-02-01T13:00:00Z'),
              numerator: 2,
              denominator: 1,
            },
          ],
          dividends: [
            { date: new Date('2026-02-15T13:00:00Z'), amount: 0.5 },
          ],
        },
      }),
    });

    const history = await getAssetHistory('ITSA4F', '1y', {
      now: FIXED_NOW,
    });
    expect(history.ticker).toBe('ITSA4');
    expect(history.bars[0]?.close).toBe('10.5');
    expect(history.bars[0]?.adjClose).toBe('8.25');
    expect(history.hasSplitAfterStart).toBe(true);
    expect(history.splits[0]?.ratio).toBe('2');

    setYahooChartClientForTests({
      chart: async () => {
        throw new Error('Yahoo down');
      },
    });
    const stale = await getAssetHistory('ITSA4', '1y', {
      fetchImpl: createMockFetch(() => {
        throw new Error('network down');
      }),
      now: FIXED_NOW,
    });
    expect(stale.freshness.isStale).toBe(true);
    expect(stale.freshness.label).toBe('Cache degradado (histórico anterior)');
    expect(stale.bars).toHaveLength(2);

    await expect(
      getAssetHistory('ITSA4', '10y' as HistoryRange, { now: FIXED_NOW }),
    ).rejects.toBeInstanceOf(MarketValidationError);
  });

  it('serves FII CVM dataset from snapshot CDN and keeps last good cache', async () => {
    process.env.APORTELAB_DATA_CDN_BASE_URL = CDN_BASE;
    const dataset: FiiCvmDataset = {
      generatedAt: '2026-12-23T18:00:00.000Z',
      records: { MXRF11: buildFiiRecord('MXRF11') },
    };
    const fetchImpl = createMockFetch((rawUrl) => {
      if (rawUrl.endsWith('/fii-cvm.json')) {
        return fakeJsonResponse(dataset);
      }
      throw new Error(`Unexpected URL: ${rawUrl}`);
    });
    const result = await getFiiCvmDataset({
      fetchImpl,
      now: FIXED_NOW,
    });
    expect(result.records.MXRF11?.vpPerShare).toBe('9.85');

    const failingFetch = createMockFetch(() => {
      throw new Error('CDN down');
    });
    const cached = await getFiiCvmDataset({
      fetchImpl: failingFetch,
      now: FIXED_NOW,
    });
    expect(cached.records.MXRF11?.cnpj).toBe('97.521.225/0001-25');
  });
});
