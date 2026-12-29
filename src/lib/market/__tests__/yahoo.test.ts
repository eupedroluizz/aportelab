import { afterEach, describe, expect, it } from 'vitest';
import {
  getYahooHistory,
  getYahooIndexIndicator,
  getYahooQuote,
  setYahooChartClientForTests,
  type YahooChartCallOptions,
  type YahooChartClient,
  type YahooChartModuleOptions,
  type YahooChartResult,
} from '../providers/yahoo';
import { FIXED_NOW } from './helpers';

interface ChartCall {
  symbol: string;
  options: YahooChartCallOptions;
  moduleOptions?: YahooChartModuleOptions;
}

function setupChart(
  resultOrFactory:
    | YahooChartResult
    | ((symbol: string, options: YahooChartCallOptions) => YahooChartResult),
): ChartCall[] {
  const calls: ChartCall[] = [];
  const client: YahooChartClient = {
    chart: async (symbol, options, moduleOptions) => {
      calls.push({ symbol, options, moduleOptions });
      return typeof resultOrFactory === 'function'
        ? resultOrFactory(symbol, options)
        : resultOrFactory;
    },
  };
  setYahooChartClientForTests(client);
  return calls;
}

describe('yahoo provider (yahoo-finance2 v4 chart())', () => {
  afterEach(() => {
    setYahooChartClientForTests(null);
  });

  it('keeps close separate from adjClose and extracts splits/dividends', async () => {
    const calls = setupChart({
      meta: {
        currency: 'BRL',
        symbol: 'ITSA4.SA',
        longName: 'Itaúsa PN',
        regularMarketPrice: 21,
        chartPreviousClose: 20,
      },
      quotes: [
        {
          date: new Date('2026-01-02T13:00:00Z'),
          open: 10,
          high: 11,
          low: 9,
          close: 10.5,
          adjclose: 8.25,
          volume: 1000,
        },
        {
          date: new Date('2026-03-02T13:00:00Z'),
          open: 20,
          high: 22,
          low: 19,
          close: 21,
          adjclose: 16.5,
          volume: 1200,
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
    });

    const history = await getYahooHistory('ITSA4', '1y', { now: FIXED_NOW });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.symbol).toBe('ITSA4.SA');
    expect(calls[0]?.options.return).toBe('array');
    expect(calls[0]?.options.interval).toBe('1d');
    expect(calls[0]?.options.events).toBe('div|split');
    expect(calls[0]?.moduleOptions?.fetchOptions?.signal).toBeInstanceOf(
      AbortSignal,
    );

    expect(history.bars).toHaveLength(2);
    expect(history.bars[0]?.close).toBe('10.5');
    expect(history.bars[0]?.adjClose).toBe('8.25');
    expect(history.bars[1]?.close).toBe('21');
    expect(history.bars[1]?.adjClose).toBe('16.5');
    expect(history.bars[0]?.close).not.toBe(history.bars[0]?.adjClose);

    expect(history.splits).toEqual([
      {
        date: '2026-02-01',
        numerator: '2',
        denominator: '1',
        ratio: '2',
      },
    ]);
    expect(history.dividends).toEqual([
      { date: '2026-02-15', amount: '0.5', type: 'DIVIDEND' },
    ]);
    expect(history.hasSplitAfterStart).toBe(true);
    expect(history.interval).toBe('1d');
    expect(history.freshness.source).toBe('LIVE_YAHOO');
  });

  it('never substitutes adjClose for close when close is null', async () => {
    setupChart({
      meta: { currency: 'BRL' },
      quotes: [
        {
          date: new Date('2026-01-02T13:00:00Z'),
          close: null,
          adjclose: 99.99,
        },
        {
          date: new Date('2026-01-03T13:00:00Z'),
          close: 10,
          adjclose: 8,
        },
      ],
    });
    const history = await getYahooHistory('ITSA4', '1mo', {
      now: FIXED_NOW,
    });
    expect(history.bars).toHaveLength(1);
    expect(history.bars[0]?.date).toBe('2026-01-03');
    expect(history.bars[0]?.close).toBe('10');
    expect(history.hasSplitAfterStart).toBe(false);
  });

  it('flags hasSplitAfterStart only when the split falls inside the fetched window', async () => {
    setupChart({
      meta: { currency: 'BRL' },
      quotes: [
        {
          date: new Date('2026-01-02T13:00:00Z'),
          close: 10,
        },
      ],
      events: {
        splits: [
          {
            date: new Date('2025-12-01T13:00:00Z'),
            numerator: 2,
            denominator: 1,
          },
        ],
      },
    });
    const history = await getYahooHistory('ITSA4', '1mo', {
      now: FIXED_NOW,
    });
    expect(history.splits).toHaveLength(1);
    expect(history.hasSplitAfterStart).toBe(false);
  });

  it('computes DY 12m from real events.dividends (not summaryDetail)', async () => {
    setupChart({
      meta: {
        currency: 'BRL',
        longName: 'Itaúsa PN',
        regularMarketPrice: 10,
        chartPreviousClose: 9.5,
        fiftyTwoWeekHigh: 12,
        fiftyTwoWeekLow: 7,
        regularMarketVolume: 100000,
      },
      quotes: [
        {
          date: new Date('2026-12-23T13:00:00Z'),
          close: 10,
          adjclose: 9.8,
        },
      ],
      events: {
        dividends: [
          { date: new Date('2024-01-01T13:00:00Z'), amount: 5 },
          { date: new Date('2026-06-01T13:00:00Z'), amount: 0.5 },
          { date: new Date('2026-09-01T13:00:00Z'), amount: 0.5 },
        ],
      },
      // @ts-expect-error summaryDetail is intentionally ignored by the provider.
      summaryDetail: { dividendYield: 0.0075 },
    });

    const quote = await getYahooQuote('ITSA4', { now: FIXED_NOW });
    expect(quote.ticker).toBe('ITSA4');
    expect(quote.name).toBe('Itaúsa PN');
    expect(quote.price).toBe('10');
    expect(quote.previousClose).toBe('9.5');
    expect(quote.changeAmount).toBe('0.5');
    expect(Number(quote.changePct)).toBeCloseTo(5.2632, 3);
    expect(quote.fundamentals?.dpa12m).toBe('1');
    expect(quote.fundamentals?.dy12mPct).toBe('10');
    expect(quote.fundamentals?.isGrossDividendEstimate).toBe(true);
    expect(quote.freshness.source).toBe('LIVE_YAHOO');
    expect(quote.freshness.referenceDate).toBe('2026-12-23');
  });

  it('uses XFIX11.SA as explicit IFIX proxy and never IFIX.SA', async () => {
    const calls = setupChart((symbol) => ({
      meta: {
        currency: 'BRL',
        regularMarketPrice: symbol === '^BVSP' ? 130000 : 100,
        chartPreviousClose: symbol === '^BVSP' ? 129000 : 99,
      },
      quotes: [
        {
          date: new Date('2026-12-23T13:00:00Z'),
          close: symbol === '^BVSP' ? 129500 : 99.5,
        },
        {
          date: new Date('2026-12-24T13:00:00Z'),
          close: symbol === '^BVSP' ? 130000 : 100,
        },
      ],
    }));

    const ifix = await getYahooIndexIndicator('IFIX', { now: FIXED_NOW });
    const ibov = await getYahooIndexIndicator('IBOV', { now: FIXED_NOW });

    expect(calls.map((call) => call.symbol)).toEqual(['XFIX11.SA', '^BVSP']);
    expect(calls.some((call) => call.symbol === 'IFIX.SA')).toBe(false);
    expect(calls.some((call) => call.symbol === '^IFIX')).toBe(false);

    expect(ifix.symbol).toBe('IFIX');
    expect(ifix.isProxy).toBe(true);
    expect(ifix.proxyLabel).toBe('XFIX11 (ETF proxy do IFIX na B3)');
    expect(ifix.unit).toBe('BRL');
    expect(ifix.value).toBe('100');
    expect(ifix.sparkline).toEqual(['99.5', '100']);
    expect(ibov.symbol).toBe('IBOV');
    expect(ibov.isProxy).toBeUndefined();
    expect(ibov.value).toBe('130000');
  });
});
