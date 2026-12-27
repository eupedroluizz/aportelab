'use client';

/**
 * Client hook consuming the canonical `/api/market/*` routes.
 *
 * CRITICAL: when `isDemoMode` is true, NO network request is ever made to
 * `/api/market/*`; the offline `demoMarketContext` is returned immediately.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DataFreshnessMeta,
  FiiCvmDataset,
  MacroSnapshot,
  MarketContext,
  MarketQuotesMap,
} from '@/lib/market/contracts';

export interface UseMarketDataParams {
  tickers?: string[];
  isDemoMode?: boolean;
  demoMarketContext?: MarketContext;
  includeMacro?: boolean;
  includeFiiCvm?: boolean;
  enabled?: boolean;
}

export interface UseMarketDataResult {
  quotes: MarketQuotesMap;
  macro: MacroSnapshot | null;
  fiiCvm: Record<string, import('@/lib/market/contracts').FiiCvmRecord> | null;
  context: MarketContext;
  isLoading: boolean;
  error: string | null;
  freshness: DataFreshnessMeta | null;
  refresh: () => void;
}

type HookOptions = Omit<UseMarketDataParams, 'tickers'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    signal,
    headers: { accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Request failed with HTTP ${response.status}`);
  }
  return response.json();
}

export function useMarketData(params?: UseMarketDataParams): UseMarketDataResult;
export function useMarketData(
  tickers: string[],
  options: HookOptions,
): UseMarketDataResult;
export function useMarketData(
  paramsOrTickers: UseMarketDataParams | string[] = {},
  maybeOptions: HookOptions = {},
): UseMarketDataResult {
  const params: UseMarketDataParams = Array.isArray(paramsOrTickers)
    ? { ...maybeOptions, tickers: paramsOrTickers }
    : paramsOrTickers;

  const {
    tickers = [],
    isDemoMode = false,
    demoMarketContext,
    includeMacro = true,
    includeFiiCvm = true,
    enabled = true,
  } = params;

  const tickersKey = tickers
    .map((ticker) => ticker.trim().toUpperCase())
    .filter((ticker) => ticker.length > 0)
    .join(',');

  const [quotes, setQuotes] = useState<MarketQuotesMap>({});
  const [macro, setMacro] = useState<MacroSnapshot | null>(null);
  const [fiiCvm, setFiiCvm] = useState<FiiCvmDataset | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => {
    setRefreshToken((value) => value + 1);
  }, []);

  useEffect(() => {
    if (isDemoMode || !enabled) {
      return;
    }
    const controller = new AbortController();
    let cancelled = false;

    const load = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      const failures: string[] = [];

      const macroRequest = includeMacro
        ? fetchJson('/api/market/macro', controller.signal)
        : Promise.resolve(null);
      const quotesRequest =
        tickersKey.length > 0
          ? fetchJson(
              `/api/market/quotes?tickers=${encodeURIComponent(tickersKey)}`,
              controller.signal,
            )
          : Promise.resolve(null);
      const fiiRequest = includeFiiCvm
        ? fetchJson('/api/market/fii-cvm', controller.signal)
        : Promise.resolve(null);

      const [macroResult, quotesResult, fiiResult] = await Promise.allSettled([
        macroRequest,
        quotesRequest,
        fiiRequest,
      ]);

      if (cancelled) {
        return;
      }

      if (macroResult.status === 'fulfilled') {
        const data = macroResult.value;
        if (isRecord(data) && 'freshness' in data) {
          setMacro(data as unknown as MacroSnapshot);
        }
      } else {
        failures.push('macro');
      }

      if (quotesResult.status === 'fulfilled') {
        const data = quotesResult.value;
        if (isRecord(data) && isRecord(data.quotes)) {
          setQuotes(data.quotes as MarketQuotesMap);
        }
      } else {
        failures.push('quotes');
      }

      if (fiiResult.status === 'fulfilled') {
        const data = fiiResult.value;
        if (isRecord(data) && isRecord(data.records)) {
          setFiiCvm(data as unknown as FiiCvmDataset);
        }
      } else {
        failures.push('fii-cvm');
      }

      if (failures.length > 0) {
        setError(
          `Falha ao carregar dados de mercado (${failures.join(', ')})`,
        );
      }
      setIsLoading(false);
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    enabled,
    includeFiiCvm,
    includeMacro,
    isDemoMode,
    refreshToken,
    tickersKey,
  ]);

  const resolvedDemoContext = useMemo<MarketContext>(
    () => demoMarketContext ?? { quotes: {} },
    [demoMarketContext],
  );

  const demoFreshness = useMemo<DataFreshnessMeta>(
    () =>
      resolvedDemoContext.macro?.freshness ?? {
        source: 'DEMO_FIXTURE',
        fetchedAt: new Date().toISOString(),
        isStale: false,
        label: 'Modo Demo (offline)',
      },
    [resolvedDemoContext],
  );

  const context = useMemo<MarketContext>(() => {
    if (isDemoMode) {
      return resolvedDemoContext;
    }
    return {
      quotes,
      ...(macro ? { macro } : {}),
      ...(fiiCvm ? { fiiCvm: fiiCvm.records } : {}),
    };
  }, [fiiCvm, isDemoMode, macro, quotes, resolvedDemoContext]);

  const freshness = useMemo<DataFreshnessMeta | null>(() => {
    if (isDemoMode) {
      return demoFreshness;
    }
    if (macro?.freshness) {
      return macro.freshness;
    }
    const quoteList = Object.values(quotes);
    if (quoteList.length === 0) {
      return null;
    }
    const sorted = quoteList
      .map((quote) => quote.freshness)
      .filter((meta): meta is DataFreshnessMeta => Boolean(meta))
      .sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt));
    return sorted[0] ?? null;
  }, [demoFreshness, isDemoMode, macro, quotes]);

  if (isDemoMode) {
    return {
      quotes: resolvedDemoContext.quotes ?? {},
      macro: resolvedDemoContext.macro ?? null,
      fiiCvm: resolvedDemoContext.fiiCvm ?? null,
      context: resolvedDemoContext,
      isLoading: false,
      error: null,
      freshness: demoFreshness,
      refresh,
    };
  }

  return {
    quotes,
    macro,
    fiiCvm: fiiCvm ? fiiCvm.records : null,
    context,
    isLoading,
    error,
    freshness,
    refresh,
  };
}
