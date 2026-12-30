import type { AssetClass } from '@/lib/domain/types';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';
import type { AssetHistorySeries, BcbSeriesPoint } from '@/lib/market/contracts';
import type { BenchmarkId, PeriodOption } from './EvolutionReturnsTab';

export interface LiveSeriesState {
  status: 'idle' | 'loading' | 'ready' | 'fallback';
  range: '1y';
  cdiDaily?: BcbSeriesPoint[];
  ibovDaily?: BcbSeriesPoint[];
  ipcaMonthly?: BcbSeriesPoint[];
  historyByTicker?: Record<string, AssetHistorySeries>;
}

/** 5-minute in-memory session cache for live macro/history fetches. */
export const LIVE_SERIES_CACHE = new Map<string, { data: unknown; t: number }>();
const LIVE_SERIES_CACHE_TTL_MS = 5 * 60 * 1000;

export function isRendaVariavelAssetClass(assetClass: AssetClass): boolean {
  // RV/variables: B3-quoted equities (STOCK, FII, ETF, BDR). Fixed income,
  // funds and crypto use dedicated data paths, not market history.
  return assetClass === 'STOCK' || assetClass === 'FII' || assetClass === 'ETF' || assetClass === 'BDR';
}

export async function fetchJson<T>(key: string, url: string, signal: AbortSignal): Promise<T | null> {
  const cached = LIVE_SERIES_CACHE.get(key);
  if (cached && Date.now() - cached.t < LIVE_SERIES_CACHE_TTL_MS) {
    return cached.data as T;
  }
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    LIVE_SERIES_CACHE.set(key, { data, t: Date.now() });
    return data;
  } catch {
    return null;
  }
}

export const BENCHMARK_OPTIONS: readonly { id: BenchmarkId; label: string }[] = [
  { id: 'cdi', label: 'CDI' },
  { id: 'ibov', label: 'IBOV' },
  { id: 'ipca', label: 'IPCA' },
];

export const BENCHMARK_SOURCE_LABELS: Record<string, string> = {
  PROVIDED_SERIES: 'série oficial',
  MACRO_FALLBACK: 'indicador macro',
  SYNTHETIC_FALLBACK: 'estimativa simplificada (sem série oficial)',
};

export const PERIOD_OPTIONS: readonly PeriodOption[] = [
  { id: '1M', months: 1 },
  { id: '6M', months: 6 },
  { id: '1A', months: 12 },
  { id: '5A', months: 60 },
  { id: 'Tudo', months: null },
];

function monthIndex(month: string): number {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) return 0;
  return Number(match[1]) * 12 + (Number(match[2]) - 1);
}

export function filterEvolution(
  points: MonthlyEvolutionPoint[],
  option: PeriodOption,
): MonthlyEvolutionPoint[] {
  const sorted = [...points].sort((a, b) => a.month.localeCompare(b.month));
  if (option.months === null || sorted.length === 0) return sorted;
  const latest = sorted[sorted.length - 1];
  if (!latest) return sorted;
  const latestIndex = monthIndex(latest.month);
  const cutoff = latestIndex - (option.months - 1);
  return sorted.filter((point) => monthIndex(point.month) >= cutoff);
}
