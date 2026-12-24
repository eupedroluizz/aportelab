import {
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
} from '@/lib/domain/types';
import type {
  AssetHistorySeries,
  HistoryBar,
} from '@/lib/market/contracts';

export type AssetHistoryRange = '1mo' | '3mo' | '6mo' | '1y' | '2y' | '5y';

interface DemoRangeConfig {
  days: number;
  points: number;
}

const RANGE_CONFIG: Record<AssetHistoryRange, DemoRangeConfig> = {
  '1mo': { days: 30, points: 22 },
  '3mo': { days: 90, points: 40 },
  '6mo': { days: 180, points: 60 },
  '1y': { days: 365, points: 90 },
  '2y': { days: 730, points: 110 },
  '5y': { days: 1825, points: 140 },
};

const DEMO_REFERENCE_DATE = '2026-12-19';

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function formatCivilDateFromUtc(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseBasePrice(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 10;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
}

/**
 * Deterministic, fully offline synthetic history for Demo Mode.
 * Ends exactly at the demo quote price and NEVER touches the network.
 */
export function createDemoHistorySeries(
  rawTicker: string,
  basePrice: string | number | null | undefined,
  range: AssetHistoryRange,
  asOfDate: string = DEMO_REFERENCE_DATE,
): AssetHistorySeries {
  const ticker = rawTicker.trim().toUpperCase();
  const config = RANGE_CONFIG[range];
  const price = parseBasePrice(basePrice);
  const random = mulberry32(hashSeed(`demo-history:${ticker}:${range}`));

  const endDate = new Date(`${asOfDate}T00:00:00.000Z`);
  const safeEndDate = Number.isNaN(endDate.getTime())
    ? new Date(`${DEMO_REFERENCE_DATE}T00:00:00.000Z`)
    : endDate;
  const startDate = new Date(safeEndDate.getTime());
  startDate.setUTCDate(startDate.getUTCDate() - config.days);

  const rawValues: number[] = [];
  let level = 1;
  for (let index = 0; index < config.points; index += 1) {
    if (index > 0) {
      const drift = 0.0006;
      const shock = (random() - 0.5) * 0.028;
      level = Math.max(0.2, level * (1 + drift + shock));
    }
    rawValues.push(level);
  }

  const lastRaw = rawValues[rawValues.length - 1] ?? 1;
  const factor = price / lastRaw;
  const bars: HistoryBar[] = rawValues.map((raw, index) => {
    const progress = index / (config.points - 1);
    const timestamp =
      startDate.getTime() +
      (safeEndDate.getTime() - startDate.getTime()) * progress;
    const date = formatCivilDateFromUtc(new Date(timestamp));
    const close =
      index === config.points - 1
        ? price
        : Math.max(0.01, raw * factor);
    return {
      date: asCivilDate(date),
      close: asDecimalString(close.toFixed(2)),
    };
  });

  return {
    ticker: asTickerSymbol(ticker),
    interval: '1d',
    bars,
    splits: [],
    dividends: [],
    hasSplitAfterStart: false,
    freshness: {
      source: 'DEMO_FIXTURE',
      fetchedAt: '2026-12-19T18:00:00Z',
      referenceDate: asCivilDate(DEMO_REFERENCE_DATE),
      isStale: false,
      label: 'Série histórica sintética offline (Demo)',
    },
  };
}
