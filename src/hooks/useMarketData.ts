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
import { B3_CATALOG_SEED } from '@/lib/market/b3-catalog-seed';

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

/** Ticker → seed entry lookup (case-insensitive). */
const SEED_LOOKUP = new Map<string, (typeof B3_CATALOG_SEED)[number]>();
for (const entry of B3_CATALOG_SEED) {
  SEED_LOOKUP.set(entry.ticker.toUpperCase(), entry);
}

interface TickerBuckets {
  b3: string[];
  crypto: string[];
  international: string[];
}

/**
 * Classify tickers from the offline seed so each market route is only hit
 * with the tickers that belong to it. Unknown tickers (not in the seed) fall
 * back to the B3 quotes route, matching the pre-v1.2 behavior.
 */
function classifyTickers(tickers: string[]): TickerBuckets {
  const b3: string[] = [];
  const crypto: string[] = [];
  const international: string[] = [];
  for (const raw of tickers) {
    const t = raw.trim().toUpperCase();
    if (!t) continue;
    const cls = SEED_LOOKUP.get(t)?.assetClass;
    if (cls === 'CRYPTO') crypto.push(t);
    else if (cls === 'INTERNATIONAL') international.push(t);
    else b3.push(t);
  }
  return { b3, crypto, international };
}

/** Infer the crypto route currency from the seed entries (default BRL). */
function inferCryptoCurrency(tickers: string[]): 'BRL' | 'USD' {
  for (const raw of tickers) {
    const t = raw.trim().toUpperCase();
    const entry = SEED_LOOKUP.get(t);
    if (entry?.currency === 'USD') return 'USD';
  }
  return 'BRL';
}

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

      const tickersArray = tickersKey.length > 0 ? tickersKey.split(',') : [];
      const { b3, crypto, international } = classifyTickers(tickersArray);

      const requests: Array<[string, Promise<unknown>]> = [
        [
          'macro',
          includeMacro
            ? fetchJson('/api/market/macro', controller.signal)
            : Promise.resolve(null),
        ],
      ];

      if (b3.length > 0) {
        requests.push([
          'quotes',
          fetchJson(
            `/api/market/quotes?tickers=${encodeURIComponent(b3.join(','))}`,
            controller.signal,
          ),
        ]);
      }

      if (crypto.length > 0) {
        const currency = inferCryptoCurrency(crypto);
        requests.push([
          'crypto',
          fetchJson(
            `/api/market/crypto?symbols=${encodeURIComponent(
              crypto.join(','),
            )}&currency=${currency}`,
            controller.signal,
          ),
        ]);
      }

      if (international.length > 0) {
        requests.push([
          'international',
          fetchJson(
            `/api/market/quotes?tickers=${encodeURIComponent(
              international.join(','),
            )}&market=US`,
            controller.signal,
          ),
        ]);
      }

      requests.push([
        'fii-cvm',
        includeFiiCvm
          ? fetchJson('/api/market/fii-cvm', controller.signal)
          : Promise.resolve(null),
      ]);

      const settled = await Promise.allSettled(
        requests.map(([, promise]) => promise),
      );

      if (cancelled) {
        return;
      }

      let mergedQuotes: MarketQuotesMap = {};
      for (const [index, [label, promise]] of requests.entries()) {
        const outcome = settled[index];
        const useful = outcome?.status === 'fulfilled' ? outcome.value : null;

        if (label === 'macro') {
          if (useful === null) {
            // includeMacro === false → silent skip.
            continue;
          }
          if (isRecord(useful) && 'freshness' in useful) {
            setMacro(useful as unknown as MacroSnapshot);
          } else {
            failures.push('macro');
          }
          continue;
        }

        if (label === 'fii-cvm') {
          if (useful === null) continue;
          if (isRecord(useful) && isRecord(useful.records)) {
            setFiiCvm(useful as unknown as FiiCvmDataset);
          } else {
            failures.push('fii-cvm');
          }
          continue;
        }

        // Quote buckets (B3, CRYPTO, INTERNATIONAL)
        if (outcome?.status === 'rejected') {
          failures.push(label);
          continue;
        }
        if (isRecord(useful) && isRecord(useful.quotes)) {
          mergedQuotes = {
            ...mergedQuotes,
            ...(useful.quotes as MarketQuotesMap),
          };
        } else if (useful !== null) {
          failures.push(label);
        }
      }

      setQuotes(mergedQuotes);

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
