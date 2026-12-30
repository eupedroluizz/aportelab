import Decimal from 'decimal.js';

import type { AssetClass, WalletLayout } from '@/lib/domain/types';
import type { PositionSnapshot } from '@/lib/finance/contracts';

export type WalletTab = 'owned' | 'watchlist' | 'all';
export type WalletSortKey =
  | 'marketValue'
  | 'ticker'
  | 'actualWeightPct'
  | 'goalProgressPct'
  | 'yoc'
  | 'unrealizedPnL'
  | 'distanceToGoal';
export type WalletSortDirection = 'asc' | 'desc';
export type WalletClassFilter = 'ALL' | AssetClass;
export type WalletCeilingFilter =
  | 'ALL'
  | 'BELOW_CEILING'
  | 'NEAR_CEILING'
  | 'ABOVE_CEILING'
  | 'DCA_NEUTRAL';
export type WalletGoalFilter = 'ALL' | 'HAS_GOAL' | 'WITHOUT_GOAL';
export type WalletColumnKey =
  | 'averagePrice'
  | 'currentPrice'
  | 'unrealizedPnL'
  | 'yoc'
  | 'dividends'
  | 'weightVsTarget'
  | 'ceilingStatus'
  | 'sector';

export interface WalletRow {
  snapshot: PositionSnapshot;
  name?: string;
  sector?: string;
  inWatchlist: boolean;
}

export const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

export const ALL_ASSET_CLASSES: readonly AssetClass[] = [
  'STOCK',
  'FII',
  'ETF',
  'BDR',
  'FIXED_INCOME',
  'FUND',
  'INTERNATIONAL',
  'CRYPTO',
];

export const WALLET_COLUMNS: readonly { key: WalletColumnKey; label: string }[] = [
  { key: 'averagePrice', label: 'Preço Médio' },
  { key: 'currentPrice', label: 'Cotação' },
  { key: 'unrealizedPnL', label: 'Lucro/Prejuízo' },
  { key: 'yoc', label: 'YoC' },
  { key: 'dividends', label: 'Proventos' },
  { key: 'weightVsTarget', label: 'Peso Real × Meta' },
  { key: 'ceilingStatus', label: 'Status vs. Teto' },
  { key: 'sector', label: 'Setor' },
];

export const DEFAULT_VISIBLE_COLUMNS: WalletColumnKey[] = WALLET_COLUMNS.map(
  (column) => column.key,
);

/** Colunas técnicas avançadas ocultas no perfil Essencial (Bazin/Graham/P/VP via status de teto, e YoC). */
export const ESSENTIAL_HIDDEN_COLUMNS: readonly WalletColumnKey[] = [
  'yoc',
  'ceilingStatus',
];

export const COLUMN_PRESETS: ReadonlyMap<
  'essential' | 'intermediate' | 'complete',
  WalletColumnKey[]
> = new Map([
  [
    'essential',
    DEFAULT_VISIBLE_COLUMNS.filter(
      (key) => !ESSENTIAL_HIDDEN_COLUMNS.includes(key),
    ),
  ],
  ['intermediate', DEFAULT_VISIBLE_COLUMNS],
  ['complete', DEFAULT_VISIBLE_COLUMNS],
]);

export function normalizeVisibleColumns(
  columns: string[] | undefined,
): WalletColumnKey[] {
  if (columns === undefined) return DEFAULT_VISIBLE_COLUMNS;
  const valid = new Set<string>(DEFAULT_VISIBLE_COLUMNS);
  const selected = new Set(columns.filter((column) => valid.has(column)));
  return DEFAULT_VISIBLE_COLUMNS.filter((column) => selected.has(column));
}

export const WALLET_LAYOUTS: readonly {
  id: WalletLayout;
  label: string;
}[] = [
  { id: 'cards', label: 'Cards Detalhados' },
  { id: 'table', label: 'Tabela Compacta' },
  { id: 'grid', label: 'Grade Resumida' },
];

export function parseDecimalSafe(value: string | null | undefined): Decimal | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

export function compareDecimal(
  a: string | null | undefined,
  b: string | null | undefined,
  direction: 'asc' | 'desc' = 'desc',
): number {
  const decA = parseDecimalSafe(a);
  const decB = parseDecimalSafe(b);
  if (decA && decB) {
    const result = decB.comparedTo(decA);
    return direction === 'asc' ? -result : result;
  }
  if (decA && !decB) return -1;
  if (!decA && decB) return 1;
  return 0;
}

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function clampPctDecimal(value: string): number {
  const numeric = Number(parseDecimalSafe(value) ?? 0);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(100, Math.max(0, numeric));
}
