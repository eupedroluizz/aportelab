import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMarketData } from '@/hooks/useMarketData';
import type { MarketContext } from '@/lib/market/contracts';
import {
  buildFiiRecord,
  buildMacroSnapshot,
  buildQuote,
  createMockFetch,
  dt,
  fakeJsonResponse,
} from './helpers';

describe('useMarketData hook', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('demo mode makes ZERO network calls and returns the offline demo context immediately', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const demoContext: MarketContext = {
      quotes: {
        FIIP11: buildQuote('FIIP11', {
          freshness: {
            source: 'DEMO_FIXTURE',
            fetchedAt: '2026-01-01T00:00:00.000Z',
            isStale: false,
            label: 'Modo Demo (offline)',
          },
        }),
      },
      macro: buildMacroSnapshot({
        freshness: {
          source: 'DEMO_FIXTURE',
          fetchedAt: '2026-01-01T00:00:00.000Z',
          isStale: false,
        },
      }),
    };

    const { result } = renderHook(() =>
      useMarketData({
        tickers: ['FIIP11'],
        isDemoMode: true,
        demoMarketContext: demoContext,
      }),
    );

    expect(result.current.quotes).toEqual(demoContext.quotes);
    expect(result.current.macro).toEqual(demoContext.macro);
    expect(result.current.context).toBe(demoContext);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.freshness?.source).toBe('DEMO_FIXTURE');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches macro, quotes and fii-cvm and supports refresh()', async () => {
    const macro = buildMacroSnapshot({
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt: '2026-12-23T18:00:00.000Z',
        referenceDate: dt('2026-12-23'),
        isStale: false,
      },
    });
    const fetchImpl = createMockFetch((rawUrl) => {
      if (rawUrl.endsWith('/api/market/macro')) {
        return fakeJsonResponse(macro);
      }
      if (rawUrl.includes('/api/market/quotes')) {
        return fakeJsonResponse({ quotes: { PETR4: buildQuote('PETR4') } });
      }
      if (rawUrl.endsWith('/api/market/fii-cvm')) {
        return fakeJsonResponse({
          generatedAt: '2026-12-23T18:00:00.000Z',
          records: { MXRF11: buildFiiRecord('MXRF11') },
        });
      }
      throw new Error(`Unexpected URL: ${rawUrl}`);
    });
    vi.stubGlobal('fetch', fetchImpl);

    const { result } = renderHook(() =>
      useMarketData({ tickers: ['petr4'] }),
    );

    await waitFor(() => {
      expect(result.current.quotes.PETR4).toBeDefined();
    });
    expect(result.current.macro?.ibov.value).toBe('130000');
    expect(result.current.fiiCvm?.MXRF11?.vpPerShare).toBe('9.85');
    expect(result.current.context.fiiCvm?.MXRF11?.vpPerShare).toBe('9.85');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.freshness?.source).toBe('ETL_SNAPSHOT');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const urls = vi.mocked(fetchImpl).mock.calls.map((call) =>
      String(call[0]),
    );
    expect(urls.some((url) => url.includes('/api/market/quotes?tickers=PETR4'))).toBe(true);
    expect(urls.some((url) => url.endsWith('/api/market/macro'))).toBe(true);
    expect(urls.some((url) => url.endsWith('/api/market/fii-cvm'))).toBe(true);

    await act(async () => {
      result.current.refresh();
    });
    await waitFor(() => {
      expect(fetchImpl).toHaveBeenCalledTimes(6);
    });
  });
});
