'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  LayoutGrid,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  Table,
  Wallet,
  X,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { AddAssetDialog } from '@/components/market/AddAssetDialog';
import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge, STATUS_BADGE_CONFIG } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { useZenMode } from '@/hooks/useZenMode';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import Decimal from 'decimal.js';
import { toDecimalString } from '@/lib/finance/decimal';
import {
  type AssetClass,
  type AssetConfig,
  type UiPreferences,
  type WalletLayout,
} from '@/lib/domain/types';
import type { PositionSnapshot } from '@/lib/finance/contracts';

type WalletTab = 'owned' | 'watchlist' | 'all';
type WalletSortKey =
  | 'marketValue'
  | 'ticker'
  | 'actualWeightPct'
  | 'goalProgressPct'
  | 'yoc'
  | 'unrealizedPnL'
  | 'distanceToGoal';
type WalletSortDirection = 'asc' | 'desc';
type WalletClassFilter = 'ALL' | AssetClass;
type WalletCeilingFilter =
  | 'ALL'
  | 'BELOW_CEILING'
  | 'NEAR_CEILING'
  | 'ABOVE_CEILING'
  | 'DCA_NEUTRAL';
type WalletGoalFilter = 'ALL' | 'HAS_GOAL' | 'WITHOUT_GOAL';
type WalletColumnKey =
  | 'averagePrice'
  | 'currentPrice'
  | 'unrealizedPnL'
  | 'yoc'
  | 'dividends'
  | 'weightVsTarget'
  | 'ceilingStatus'
  | 'sector';

interface WalletRow {
  snapshot: PositionSnapshot;
  name?: string;
  sector?: string;
  inWatchlist: boolean;
}

const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

const ALL_ASSET_CLASSES: readonly AssetClass[] = [
  'STOCK',
  'FII',
  'ETF',
  'BDR',
  'FIXED_INCOME',
  'FUND',
  'INTERNATIONAL',
  'CRYPTO',
];

const WALLET_COLUMNS: readonly { key: WalletColumnKey; label: string }[] = [
  { key: 'averagePrice', label: 'Preço Médio' },
  { key: 'currentPrice', label: 'Cotação' },
  { key: 'unrealizedPnL', label: 'Lucro/Prejuízo' },
  { key: 'yoc', label: 'YoC' },
  { key: 'dividends', label: 'Proventos' },
  { key: 'weightVsTarget', label: 'Peso Real × Meta' },
  { key: 'ceilingStatus', label: 'Status vs. Teto' },
  { key: 'sector', label: 'Setor' },
];

const DEFAULT_VISIBLE_COLUMNS: WalletColumnKey[] = WALLET_COLUMNS.map(
  (column) => column.key,
);

/** Colunas técnicas avançadas ocultas no perfil Essencial (Bazin/Graham/P/VP via status de teto, e YoC). */
const ESSENTIAL_HIDDEN_COLUMNS: readonly WalletColumnKey[] = [
  'yoc',
  'ceilingStatus',
];

const COLUMN_PRESETS: ReadonlyMap<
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

function normalizeVisibleColumns(
  columns: string[] | undefined,
): WalletColumnKey[] {
  if (columns === undefined) return DEFAULT_VISIBLE_COLUMNS;
  const valid = new Set<string>(DEFAULT_VISIBLE_COLUMNS);
  const selected = new Set(columns.filter((column) => valid.has(column)));
  return DEFAULT_VISIBLE_COLUMNS.filter((column) => selected.has(column));
}

const WALLET_LAYOUTS: readonly {
  id: WalletLayout;
  label: string;
}[] = [
  { id: 'cards', label: 'Cards Detalhados' },
  { id: 'table', label: 'Tabela Compacta' },
  { id: 'grid', label: 'Grade Resumida' },
];

function parseDecimalSafe(value: string | null | undefined): Decimal | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

function compareDecimal(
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

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function clampPctDecimal(value: string): number {
  const numeric = Number(parseDecimalSafe(value) ?? 0);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(100, Math.max(0, numeric));
}

/**
 * `/carteira` — dedicated wallet view with owned assets, radar watchlist and
 * all assets, plus search, class/sector filters, sorting, layout selector and
 * visible-column preferences. Every monetary value and owned quantity is
 * rendered through `<MoneyValue />` so Zen Mode removes real figures from the
 * DOM.
 */
export function WalletPage() {
  const { portfolio, evaluation } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const layout: WalletLayout =
    state?.portfolio.uiPreferences?.walletLayout ?? 'cards';
  const persistedColumnsRaw = state?.portfolio.uiPreferences?.walletVisibleColumns;

  const [tab, setTab] = React.useState<WalletTab>('owned');
  const [search, setSearch] = React.useState('');
  const [classFilter, setClassFilter] = React.useState<WalletClassFilter>('ALL');
  const [sectorFilter, setSectorFilter] = React.useState<string>('ALL');
  const [ceilingFilter, setCeilingFilter] = React.useState<WalletCeilingFilter>('ALL');
  const [goalFilter, setGoalFilter] = React.useState<WalletGoalFilter>('ALL');
  const [sortBy, setSortBy] = React.useState<WalletSortKey>('marketValue');
  const [sortDirection, setSortDirection] = React.useState<WalletSortDirection>('desc');

  // Perfil de experiência (Essencial | Intermediário | Completo)
  const { mode: experienceMode, setMode: setExperienceMode } =
    useExperienceMode();

  const baseVisibleColumns = React.useMemo<WalletColumnKey[]>(
    () => normalizeVisibleColumns(persistedColumnsRaw),
    [persistedColumnsRaw],
  );
  const visibleColumns: WalletColumnKey[] =
    experienceMode === 'essential'
      ? baseVisibleColumns.filter(
          (key) => !ESSENTIAL_HIDDEN_COLUMNS.includes(key),
        )
      : baseVisibleColumns;

  const persistPreferences = React.useCallback(
    async (patch: Partial<UiPreferences>) => {
      await portfolio.updatePortfolio((current) => ({
        ...current,
        portfolio: {
          ...current.portfolio,
          uiPreferences: {
            ...current.portfolio.uiPreferences,
            ...patch,
          },
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [portfolio],
  );

  const handleLayoutChange = React.useCallback(
    (nextLayout: WalletLayout) => {
      void persistPreferences({ walletLayout: nextLayout });
    },
    [persistPreferences],
  );

  const toggleColumn = React.useCallback(
    (key: WalletColumnKey) => {
      if (
        experienceMode === 'essential' &&
        ESSENTIAL_HIDDEN_COLUMNS.includes(key)
      ) {
        return;
      }
      const selected = new Set<WalletColumnKey>(baseVisibleColumns);
      if (selected.has(key)) {
        selected.delete(key);
      } else {
        selected.add(key);
      }
      const next = DEFAULT_VISIBLE_COLUMNS.filter((column) =>
        selected.has(column),
      );
      void persistPreferences({ walletVisibleColumns: next });
    },
    [baseVisibleColumns, experienceMode, persistPreferences],
  );

  const showColumn = (key: WalletColumnKey) => visibleColumns.includes(key);

  const applyColumnPreset = React.useCallback(
    (preset: WalletColumnKey[]) => {
      void persistPreferences({ walletVisibleColumns: preset });
    },
    [persistPreferences],
  );

  const assetById = React.useMemo(() => {
    const map = new Map<string, AssetConfig>();
    if (!state) return map;
    for (const asset of state.assets) map.set(asset.id, asset);
    return map;
  }, [state]);

  const portfolioRows = React.useMemo<WalletRow[]>(() => {
    if (!evaluation) return [];
    return evaluation.positions.map((snapshot) => {
      const asset = assetById.get(snapshot.assetId);
      return {
        snapshot,
        name: asset?.name,
        sector: asset?.sector,
        inWatchlist: false,
      };
    });
  }, [evaluation, assetById]);

  const ownedRows = React.useMemo<WalletRow[]>(() => {
    return portfolioRows.filter((row) => {
      const qty = parseDecimalSafe(row.snapshot.qty);
      return qty !== null && qty.gt(0);
    });
  }, [portfolioRows]);

  const watchlistRows = React.useMemo<WalletRow[]>(() => {
    if (!evaluation) return [];
    return evaluation.watchlist.map((snapshot) => {
      const asset = assetById.get(snapshot.assetId);
      return {
        snapshot,
        name: asset?.name,
        sector: asset?.sector,
        inWatchlist: true,
      };
    });
  }, [evaluation, assetById]);

  const allRows = React.useMemo<WalletRow[]>(() => {
    const seen = new Set<string>();
    const rows: WalletRow[] = [];
    for (const row of [...portfolioRows, ...watchlistRows]) {
      if (seen.has(row.snapshot.assetId)) continue;
      seen.add(row.snapshot.assetId);
      rows.push(row);
    }
    return rows;
  }, [portfolioRows, watchlistRows]);

  const baseRows =
    tab === 'owned' ? ownedRows : tab === 'watchlist' ? watchlistRows : allRows;

  const sectorOptions = React.useMemo(() => {
    const sectors = new Set<string>();
    if (!state) return [] as string[];
    for (const asset of state.assets) {
      const sector = asset.sector?.trim();
      if (sector) sectors.add(sector);
    }
    return [...sectors].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [state]);

  const visibleRows = React.useMemo(() => {
    const query = normalizeSearch(search);
    const filtered = baseRows.filter((row) => {
      // Class filter
      if (classFilter !== 'ALL' && row.snapshot.assetClass !== classFilter) {
        return false;
      }
      // Sector filter
      if (sectorFilter !== 'ALL') {
        if ((row.sector?.trim() ?? '') !== sectorFilter) return false;
      }
      // Search filter
      if (query.length > 0) {
        const haystack = normalizeSearch(
          [row.snapshot.ticker, row.name ?? '', row.sector ?? ''].join(' '),
        );
        if (!haystack.includes(query)) return false;
      }
      // Ceiling status filter
      if (ceilingFilter !== 'ALL') {
        const status = row.snapshot.valuation.status;
        if (ceilingFilter === 'BELOW_CEILING' && status !== 'BELOW_CEILING') {
          return false;
        }
        if (ceilingFilter === 'NEAR_CEILING' && status !== 'NEAR_CEILING') {
          return false;
        }
        if (ceilingFilter === 'ABOVE_CEILING' && status !== 'ABOVE_CEILING') {
          return false;
        }
        if (ceilingFilter === 'DCA_NEUTRAL' && status !== 'DCA_NEUTRAL') {
          return false;
        }
      }
      // Has/Has no goal filter
      const hasGoal = new Decimal(row.snapshot.goalTargetAmount).gt(0);
      if (goalFilter === 'HAS_GOAL' && !hasGoal) {
        return false;
      }
      if (goalFilter === 'WITHOUT_GOAL' && hasGoal) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (sortBy === 'marketValue') {
        diff = compareDecimal(a.snapshot.marketValue, b.snapshot.marketValue, sortDirection);
      } else if (sortBy === 'actualWeightPct') {
        diff = compareDecimal(
          a.snapshot.actualWeightPct,
          b.snapshot.actualWeightPct,
          sortDirection,
        );
      } else if (sortBy === 'goalProgressPct') {
        diff = compareDecimal(
          a.snapshot.goalProgressPct,
          b.snapshot.goalProgressPct,
          sortDirection,
        );
      } else if (sortBy === 'yoc') {
        diff = compareDecimal(
          a.snapshot.yieldOnCostPct,
          b.snapshot.yieldOnCostPct,
          sortDirection,
        );
      } else if (sortBy === 'unrealizedPnL') {
        diff = compareDecimal(
          a.snapshot.unrealizedPnL,
          b.snapshot.unrealizedPnL,
          sortDirection,
        );
      } else if (sortBy === 'distanceToGoal') {
        // Distance to goal = remainingToGoalAmount (positive = not reached goal)
        diff = compareDecimal(
          a.snapshot.remainingToGoalAmount,
          b.snapshot.remainingToGoalAmount,
          sortDirection,
        );
      }
      if (diff !== 0) return diff;
      const tickerCmp = a.snapshot.ticker.localeCompare(
        b.snapshot.ticker,
        'pt-BR',
      );
      if (sortBy === 'ticker') {
        return sortDirection === 'asc' ? tickerCmp : -tickerCmp;
      }
      return tickerCmp;
    });
  }, [
    baseRows,
    classFilter,
    sectorFilter,
    search,
    sortBy,
    sortDirection,
    ceilingFilter,
    goalFilter,
  ]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    classFilter !== 'ALL' ||
    sectorFilter !== 'ALL' ||
    ceilingFilter !== 'ALL' ||
    goalFilter !== 'ALL';

  const clearFilters = React.useCallback(() => {
    setSearch('');
    setClassFilter('ALL');
    setSectorFilter('ALL');
    setCeilingFilter('ALL');
    setGoalFilter('ALL');
  }, []);

  const toggleSortDirection = React.useCallback(() => {
    setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
  }, []);

  const subtotalInfo = React.useMemo(() => {
    if (!hasActiveFilters || !visibleRows.length) return null;

    const totalValue = visibleRows.reduce(
      (sum, row) => sum.plus(new Decimal(row.snapshot.marketValue)),
      new Decimal(0),
    );

    const totalDividends12m = visibleRows.reduce(
      (sum, row) => sum.plus(new Decimal(row.snapshot.netDividends12m)),
      new Decimal(0),
    );

    const walletTotalValue = totalValue;
    const walletTotalEquity = evaluation ? new Decimal(evaluation.summary.totalEquity) : new Decimal(0);

    const pctOfWallet = walletTotalEquity.gt(0)
      ? walletTotalValue.div(walletTotalEquity).times(100)
      : new Decimal(0);

    return {
      count: visibleRows.length,
      totalValue: toDecimalString(totalValue),
      pctOfWallet: toDecimalString(pctOfWallet),
      totalDividends12m: toDecimalString(totalDividends12m),
    };
  }, [hasActiveFilters, visibleRows, evaluation]);

  if (portfolio.isLoading && !state) {
    return (
      <div
        data-testid="wallet-loading"
        className="mx-auto w-full max-w-6xl space-y-4"
      >
        <div className="h-9 w-52 animate-pulse rounded-lg bg-muted" />
        <div className="h-11 w-full animate-pulse rounded-lg bg-muted" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!state || !evaluation) {
    return (
      <EmptyState
        data-testid="wallet-unavailable"
        title="Não foi possível carregar a carteira"
        description="Revise os dados locais ou recarregue a página para tentar novamente."
        icon={Wallet}
      />
    );
  }

  const tabs: { id: WalletTab; label: string; count: number; testId: string }[] = [
    {
      id: 'owned',
      label: 'Comprados (Qtd > 0)',
      count: ownedRows.length,
      testId: 'wallet-tab-owned',
    },
    {
      id: 'watchlist',
      label: 'Favoritos (Radar)',
      count: watchlistRows.length,
      testId: 'wallet-tab-watchlist',
    },
    {
      id: 'all',
      label: 'Todos',
      count: allRows.length,
      testId: 'wallet-tab-all',
    },
  ];

  return (
    <div
      data-testid="wallet-page"
      className="mx-auto w-full max-w-6xl space-y-5"
    >
      {/* Subtotal bar - shown when filters are active */}
      {subtotalInfo ? (
        <div
          data-testid="wallet-subtotal-bar"
          className="flex items-center justify-between rounded-lg border border-border bg-popover px-4 py-3"
        >
          <div className="text-sm text-foreground">
            <MoneyValue
              value={subtotalInfo.totalValue}
              kind="currency"
              className="font-semibold"
            />
            <span className="text-muted-foreground">
              {' '}· {subtotalInfo.count} ativos filtrados
            </span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">% da Carteira: </span>
              <MoneyValue
                value={subtotalInfo.pctOfWallet}
                kind="percent"
                className="font-medium text-foreground"
                minimumFractionDigits={1}
                maximumFractionDigits={1}
              />
            </div>
            <div>
              <span className="text-muted-foreground">Proventos 12m: </span>
              <MoneyValue
                value={subtotalInfo.totalDividends12m}
                kind="currency"
                className="font-medium text-foreground"
              />
            </div>
          </div>
        </div>
      ) : null}

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
            Minha Carteira
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Posições compradas, favoritos do Radar e todos os ativos cadastrados,
            com busca, filtros e ordenação. As métricas são comparações neutras
            contra os critérios definidos por você.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AddAssetDialog
            key={tab === 'watchlist' ? 'watchlist' : 'portfolio'}
            defaultStatus={tab === 'watchlist' ? 'watchlist' : 'portfolio'}
            trigger={
              <Button type="button" size="sm" data-testid="wallet-add-asset-btn">
                <Plus aria-hidden="true" className="size-4" />
                Adicionar ativo
              </Button>
            }
          />
          <div
            data-testid="experience-mode-selector"
            role="radiogroup"
            aria-label="Perfil de experiência da interface"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-surface p-1"
          >
            {[
              { id: 'essential' as const, label: 'Essencial' },
              { id: 'intermediate' as const, label: 'Intermediário' },
              { id: 'complete' as const, label: 'Completo' },
            ].map((m) => {
              const active = experienceMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`experience-mode-${m.id}`}
                  onClick={() => setExperienceMode(m.id)}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground border-transparent hover:border-border/50',
                  )}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Visões da carteira"
        className="flex w-full flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface p-1 sm:inline-flex sm:w-auto"
      >
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={item.testId}
              onClick={() => setTab(item.id)}
              className={
                active
                  ? 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:flex-none whitespace-nowrap'
                  : 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground sm:flex-none whitespace-nowrap'
              }
            >
              {item.label}
              <span
                className={
                  active
                    ? 'rounded-full bg-primary-foreground/20 px-1.5 text-xs tabular-nums'
                    : 'rounded-full bg-muted px-1.5 text-xs tabular-nums'
                }
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      <div
        data-testid="wallet-view-toolbar"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <div
          role="group"
          aria-label="Modo de exibição da carteira"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-surface p-1"
        >
          {WALLET_LAYOUTS.map((option) => {
            const active = layout === option.id;
            return (
              <button
                key={option.id}
                type="button"
                data-testid={`wallet-layout-${option.id}`}
                aria-pressed={active}
                onClick={() => handleLayoutChange(option.id)}
                className={
                  active
                    ? 'inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
                    : 'inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
                }
              >
                {option.id === 'cards' ? (
                  <List aria-hidden="true" className="size-3.5" />
                ) : option.id === 'table' ? (
                  <Table aria-hidden="true" className="size-3.5" />
                ) : (
                  <LayoutGrid aria-hidden="true" className="size-3.5" />
                )}
                {option.label}
              </button>
            );
          })}
        </div>

        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="wallet-columns-btn"
              className="min-h-9"
            >
              <SlidersHorizontal aria-hidden="true" className="size-3.5" />
              Colunas visíveis
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            data-testid="wallet-columns-popover"
            className="z-[70] w-64 space-y-2 border border-border bg-surface text-foreground shadow-xl"
          >
            <p className="text-sm font-semibold text-foreground">
              Colunas e detalhes visíveis
            </p>
            <div className="space-y-1.5">
              {WALLET_COLUMNS.map((column) => {
                const checkboxId = `wallet-column-${column.key}`;
                const isEssential = experienceMode === 'essential';
                const disabled =
                  isEssential && ESSENTIAL_HIDDEN_COLUMNS.includes(column.key);
                return (
                  <div key={column.key} className="flex items-center gap-2">
                    <Checkbox
                      id={checkboxId}
                      data-testid={`wallet-column-toggle-${column.key}`}
                      checked={visibleColumns.includes(column.key)}
                      onCheckedChange={() => toggleColumn(column.key)}
                      disabled={disabled}
                    />
                    <label
                      htmlFor={checkboxId}
                      className={cn(
                        'text-xs text-foreground',
                        disabled
                          ? 'cursor-not-allowed opacity-60'
                          : 'cursor-pointer',
                      )}
                    >
                      {column.label}
                      {disabled ? (
                        <span className="ml-1.5 text-[10px] text-muted-foreground">
                          (oculto no Essencial)
                        </span>
                      ) : null}
                    </label>
                  </div>
                );
              })}
            </div>

            {experienceMode === 'complete' ? (
              <div className="border-t border-border/50 pt-1">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Personalização rápida
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {[
                    { id: 'essential', label: 'Essencial' },
                    { id: 'intermediate', label: 'Padrão' },
                    { id: 'complete', label: 'Tudo' },
                  ].map((preset) => {
                    const columns = COLUMN_PRESETS.get(
                      preset.id as 'essential' | 'intermediate' | 'complete',
                    )!;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`wallet-columns-preset-${preset.id}`}
                        onClick={() => applyColumnPreset(columns)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border/60 bg-surface px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </PopoverContent>
        </Popover>
      </div>

      <div
        role="region"
        aria-label="Filtros e ordenação da carteira"
        className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 sm:w-56">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <label htmlFor="wallet-search-input" className="sr-only">
              Buscar por ticker, nome ou setor
            </label>
            <input
              id="wallet-search-input"
              type="search"
              data-testid="wallet-search-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar ticker, nome ou setor"
              className="h-9 w-full rounded-md border border-input bg-surface pr-3 pl-8 text-sm text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>

          {/* Mobile collapsible secondary filters */}
          <div className="sm:hidden">
            <details className="group">
              <summary
                className="inline-flex cursor-pointer list-none items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-muted focus-within:ring-[3px] focus-within:ring-ring/50"
                data-testid="wallet-mobile-filters-toggle"
              >
                <span>Filtros (</span>
                <span className="font-semibold tabular-nums">
                  {[
                    classFilter !== 'ALL',
                    sectorFilter !== 'ALL',
                    ceilingFilter !== 'ALL',
                    goalFilter !== 'ALL',
                  ].filter(Boolean).length}
                </span>
                <span>)</span>
                <ChevronDown
                  className="size-3.5 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-2 space-y-2 pb-2">
                <div>
                  <label htmlFor="wallet-class-filter-mobile" className="sr-only">
                    Filtrar por classe de ativo
                  </label>
                  <select
                    id="wallet-class-filter-mobile"
                    data-testid="wallet-class-filter-mobile"
                    aria-label="Filtrar por classe de ativo"
                    value={classFilter}
                    onChange={(event) =>
                      setClassFilter(event.target.value as WalletClassFilter)
                    }
                    className={cn(selectClass, 'w-full')}
                  >
                    <option value="ALL">Todas as classes</option>
                    {ALL_ASSET_CLASSES.map((assetClass) => (
                      <option key={assetClass} value={assetClass}>
                        {ASSET_CLASS_LABELS[assetClass]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="wallet-sector-filter-mobile" className="sr-only">
                    Filtrar por setor
                  </label>
                  <select
                    id="wallet-sector-filter-mobile"
                    data-testid="wallet-sector-filter-mobile"
                    aria-label="Filtrar por setor"
                    value={sectorFilter}
                    onChange={(event) => setSectorFilter(event.target.value)}
                    className={cn(selectClass, 'w-full')}
                  >
                    <option value="ALL">Todos os setores</option>
                    {sectorOptions.map((sector) => (
                      <option key={sector} value={sector}>
                        {sector}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="wallet-ceiling-filter-mobile" className="sr-only">
                    Filtrar por status vs teto
                  </label>
                  <select
                    id="wallet-ceiling-filter-mobile"
                    data-testid="wallet-ceiling-filter-mobile"
                    aria-label="Filtrar por status vs teto"
                    value={ceilingFilter}
                    onChange={(event) =>
                      setCeilingFilter(event.target.value as WalletCeilingFilter)
                    }
                    className={cn(selectClass, 'w-full')}
                  >
                    <option value="ALL">Status vs. Teto: Todos</option>
                    <option value="BELOW_CEILING">Abaixo do Teto</option>
                    <option value="NEAR_CEILING">No Limite</option>
                    <option value="ABOVE_CEILING">Acima do Teto</option>
                    <option value="DCA_NEUTRAL">Modo DCA</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="wallet-goal-filter-mobile" className="sr-only">
                    Filtrar por ativos com meta
                  </label>
                  <select
                    id="wallet-goal-filter-mobile"
                    data-testid="wallet-goal-filter-mobile"
                    aria-label="Filtrar por ativos com meta"
                    value={goalFilter}
                    onChange={(event) =>
                      setGoalFilter(event.target.value as WalletGoalFilter)
                    }
                    className={cn(selectClass, 'w-full')}
                  >
                    <option value="ALL">Meta: Todos</option>
                    <option value="HAS_GOAL">Com meta</option>
                    <option value="WITHOUT_GOAL">Sem meta</option>
                  </select>
                </div>

                {hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={clearFilters}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                    Limpar filtros
                  </Button>
                ) : null}
              </div>
            </details>
          </div>

          {/* Desktop always-expanded secondary filters */}
          <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <div>
              <label htmlFor="wallet-class-filter" className="sr-only">
                Filtrar por classe de ativo
              </label>
              <select
                id="wallet-class-filter"
                data-testid="wallet-class-filter"
                aria-label="Filtrar por classe de ativo"
                value={classFilter}
                onChange={(event) =>
                  setClassFilter(event.target.value as WalletClassFilter)
                }
                className={selectClass}
              >
                <option value="ALL">Todas as classes</option>
                {ALL_ASSET_CLASSES.map((assetClass) => (
                  <option key={assetClass} value={assetClass}>
                    {ASSET_CLASS_LABELS[assetClass]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wallet-sector-filter" className="sr-only">
                Filtrar por setor
              </label>
              <select
                id="wallet-sector-filter"
                data-testid="wallet-sector-filter"
                aria-label="Filtrar por setor"
                value={sectorFilter}
                onChange={(event) => setSectorFilter(event.target.value)}
                className={selectClass}
              >
                <option value="ALL">Todos os setores</option>
                {sectorOptions.map((sector) => (
                  <option key={sector} value={sector}>
                    {sector}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wallet-ceiling-filter" className="sr-only">
                Filtrar por status vs. preço teto
              </label>
              <select
                id="wallet-ceiling-filter"
                data-testid="wallet-ceiling-filter"
                aria-label="Filtrar por status vs. preço teto"
                value={ceilingFilter}
                onChange={(event) =>
                  setCeilingFilter(event.target.value as WalletCeilingFilter)
                }
                className={selectClass}
              >
                <option value="ALL">Status vs. Teto: Todos</option>
                <option value="BELOW_CEILING">Abaixo do Teto</option>
                <option value="NEAR_CEILING">No Limite</option>
                <option value="ABOVE_CEILING">Acima do Teto</option>
                <option value="DCA_NEUTRAL">Modo DCA</option>
              </select>
            </div>

            <div>
              <label htmlFor="wallet-goal-filter" className="sr-only">
                Filtrar por meta
              </label>
              <select
                id="wallet-goal-filter"
                data-testid="wallet-goal-filter"
                aria-label="Filtrar por meta"
                value={goalFilter}
                onChange={(event) =>
                  setGoalFilter(event.target.value as WalletGoalFilter)
                }
                className={selectClass}
              >
                <option value="ALL">Meta: Todos</option>
                <option value="HAS_GOAL">Com meta</option>
                <option value="WITHOUT_GOAL">Sem meta</option>
              </select>
            </div>

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="wallet-clear-filters-btn"
                onClick={clearFilters}
              >
                <X aria-hidden="true" className="size-3.5" />
                Limpar filtros
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="wallet-sort-select"
            className="shrink-0 text-xs text-muted-foreground"
          >
            Ordenar:
          </label>
          <select
            id="wallet-sort-select"
            data-testid="wallet-sort-select"
            aria-label="Ordenar ativos da carteira"
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as WalletSortKey)}
            className={selectClass}
          >
            <option value="marketValue">Valor de mercado</option>
            <option value="ticker">Ticker (A-Z)</option>
            <option value="actualWeightPct">Peso atual</option>
            <option value="goalProgressPct">Progresso da meta</option>
            <option value="yoc">YoC</option>
            <option value="unrealizedPnL">Lucro/Prejuízo</option>
            <option value="distanceToGoal">Distância da meta</option>
          </select>
          <button
            type="button"
            data-testid="wallet-sort-direction-toggle"
            onClick={toggleSortDirection}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors',
              sortDirection === 'asc'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
            aria-label={sortDirection === 'asc' ? 'Ordenar decrescente' : 'Ordenar crescente'}
          >
            {sortDirection === 'asc' ? (
              <ChevronUp className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {ceilingFilter !== 'ALL' || goalFilter !== 'ALL' ? (
        <div
          role="region"
          aria-label="Filtros adicionais vs teto e meta"
          className="flex flex-wrap items-center gap-2"
        >
          {ceilingFilter !== 'ALL' ? (
            <Badge
              variant="secondary"
              data-testid="wallet-ceiling-filter-badge"
              className="text-xs"
            >
              {STATUS_BADGE_CONFIG[
                ceilingFilter === 'BELOW_CEILING'
                  ? 'BELOW_CEILING'
                  : ceilingFilter === 'NEAR_CEILING'
                    ? 'NEAR_CEILING'
                    : ceilingFilter === 'ABOVE_CEILING'
                      ? 'ABOVE_CEILING'
                      : 'DCA_NEUTRAL'
              ].label}
            </Badge>
          ) : null}
          {goalFilter !== 'ALL' ? (
            <Badge
              variant="secondary"
              data-testid="wallet-goal-filter-badge"
              className="text-xs"
            >
              {goalFilter === 'HAS_GOAL' ? 'Com meta' : 'Sem meta'}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {visibleRows.length === 0 ? (
        <div
          data-testid="wallet-empty"
          className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface/60 p-6 text-center text-sm text-muted-foreground"
        >
          <p>
            {baseRows.length === 0
              ? 'Nenhum ativo nesta visão ainda. Use "Adicionar ativo" para cadastrar um ticker.'
              : 'Nenhum ativo corresponde aos filtros selecionados.'}
          </p>
          {baseRows.length > 0 && hasActiveFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearFilters}
            >
              Limpar filtros
            </Button>
          ) : null}
        </div>
      ) : layout === 'table' ? (
        <div
          data-testid="wallet-list"
          data-layout="table"
          className="overflow-x-auto min-w-full rounded-xl border border-border bg-popover"
        >
          <table className="w-full min-w-max border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] text-muted-foreground">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Ativo
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Qtd
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Valor de Mercado
                </th>
                {visibleRows.some(
                  (row) =>
                    row.snapshot.currency === 'USD' ||
                    row.snapshot.assetClass === 'INTERNATIONAL',
                ) ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Valor Nativo (US$)
                  </th>
                ) : null}
                {showColumn('averagePrice') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Preço Médio
                  </th>
                ) : null}
                {showColumn('currentPrice') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Cotação
                  </th>
                ) : null}
                {showColumn('unrealizedPnL') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Lucro/Prejuízo
                  </th>
                ) : null}
                {showColumn('yoc') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    YoC
                  </th>
                ) : null}
                {showColumn('dividends') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Proventos
                  </th>
                ) : null}
                {showColumn('weightVsTarget') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Peso Real × Meta
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Progresso da Meta
                </th>
                {showColumn('ceilingStatus') ? (
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">
                    Status vs. Teto
                  </th>
                ) : null}
                {showColumn('sector') ? (
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">
                    Setor
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => (
                <tr
                  key={snapshot.assetId}
                  data-testid={`wallet-asset-row-${snapshot.ticker}`}
                  className="border-b border-border-subtle last:border-b-0 hover:bg-muted/40"
                >
                  <td className="px-3 py-2.5">
                    <Link
                      href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                      className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {snapshot.ticker}
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[snapshot.assetClass]}
                      </Badge>
                      {inWatchlist ? <Badge variant="muted">Radar</Badge> : null}
                    </Link>
                    {name ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <MoneyValue
                      value={snapshot.qty}
                      kind="quantity"
                      className="font-medium text-foreground"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <MoneyValue
                      value={snapshot.marketValue}
                      className="font-medium text-foreground"
                    />
                  </td>
                  {visibleRows.some(
                    (row) =>
                      row.snapshot.currency === 'USD' ||
                      row.snapshot.assetClass === 'INTERNATIONAL',
                  ) ? (
                    <td className="px-3 py-2.5 text-right">
                      {snapshot.currency === 'USD' ||
                      snapshot.assetClass === 'INTERNATIONAL' ? (
                        zenMode ? (
                          <span className="text-xs font-medium text-foreground">
                            US$ •••••
                          </span>
                        ) : (
                          <MoneyValue
                            value={snapshot.nativeCurrentValue}
                            currency="USD"
                            kind="currency"
                            className="text-xs font-medium text-foreground"
                          />
                        )
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  ) : null}
                  {showColumn('averagePrice') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={snapshot.averagePrice} />
                    </td>
                  ) : null}
                  {showColumn('currentPrice') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.currentPrice}
                        sensitive={
                          snapshot.assetClass === 'FIXED_INCOME' ||
                          snapshot.assetClass === 'FUND'
                        }
                      />
                    </td>
                  ) : null}
                  {showColumn('unrealizedPnL') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.unrealizedPnL}
                        showSign
                        className={
                          parseDecimalSafe(snapshot.unrealizedPnL)?.gte(0)
                            ? 'text-positive'
                            : 'text-negative'
                        }
                      />
                    </td>
                  ) : null}
                  {showColumn('yoc') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.yieldOnCostPct}
                        kind="percent"
                        sensitive={false}
                        placeholder="—"
                      />
                    </td>
                  ) : null}
                  {showColumn('dividends') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={snapshot.netDividendsReceived} />
                    </td>
                  ) : null}
                  {showColumn('weightVsTarget') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.actualWeightPct}
                        kind="percent"
                        sensitive={false}
                        minimumFractionDigits={1}
                        maximumFractionDigits={1}
                      />
                      <span className="text-muted-foreground"> / </span>
                      <MoneyValue
                        value={snapshot.targetWeightPct}
                        kind="percent"
                        sensitive={false}
                        minimumFractionDigits={1}
                        maximumFractionDigits={1}
                      />
                    </td>
                  ) : null}
                  <td className="px-3 py-2.5 text-right">
                    <MoneyValue
                      value={snapshot.goalProgressPct}
                      kind="percent"
                      sensitive={false}
                      minimumFractionDigits={1}
                      maximumFractionDigits={1}
                      className="font-medium text-foreground"
                    />
                  </td>
                  {showColumn('ceilingStatus') ? (
                    <td className="px-3 py-2.5">
                      <StatusBadge status={snapshot.valuation.status} />
                    </td>
                  ) : null}
                  {showColumn('sector') ? (
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {sector || '—'}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : layout === 'grid' ? (
        <div
          data-testid="wallet-list"
          data-layout="grid"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => {
            const goalProgress = clampPctDecimal(snapshot.goalProgressPct);
            return (
              <Link
                key={snapshot.assetId}
                href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                data-testid={`wallet-asset-row-${snapshot.ticker}`}
                className="block min-w-0 rounded-xl border border-border bg-popover p-3 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold tracking-tight text-foreground">
                        {snapshot.ticker}
                      </span>
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[snapshot.assetClass]}
                      </Badge>
                      {inWatchlist ? <Badge variant="muted">Radar</Badge> : null}
                    </div>
                    {name ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                  </div>
                  {showColumn('ceilingStatus') ? (
                    <StatusBadge status={snapshot.valuation.status} />
                  ) : null}
                </div>

                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Qtd</dt>
                    <dd>
                      <MoneyValue
                        value={snapshot.qty}
                        kind="quantity"
                        className="font-medium text-foreground"
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      Valor de Mercado
                    </dt>
                    <dd>
                      <MoneyValue
                        value={snapshot.marketValue}
                        className="font-medium text-foreground"
                      />
                    </dd>
                  </div>
                  {snapshot.currency === 'USD' || snapshot.assetClass === 'INTERNATIONAL' ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Valor nativo (US$)
                      </dt>
                      <dd>
                        {zenMode ? (
                          <span className="font-medium text-foreground">US$ •••••</span>
                        ) : (
                          <MoneyValue
                            value={snapshot.nativeCurrentValue ?? snapshot.marketValue}
                            currency="USD"
                            kind="currency"
                            className="font-medium text-foreground"
                          />
                        )}
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('averagePrice') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Preço Médio
                      </dt>
                      <dd>
                        <MoneyValue value={snapshot.averagePrice} />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('currentPrice') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Cotação
                      </dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.currentPrice}
                          sensitive={
                            snapshot.assetClass === 'FIXED_INCOME' ||
                            snapshot.assetClass === 'FUND'
                          }
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('unrealizedPnL') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Lucro/Prejuízo
                      </dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.unrealizedPnL}
                          showSign
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('yoc') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">YoC</dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.yieldOnCostPct}
                          kind="percent"
                          sensitive={false}
                          placeholder="—"
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('dividends') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Proventos
                      </dt>
                      <dd>
                        <MoneyValue value={snapshot.netDividendsReceived} />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('weightVsTarget') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Peso Real × Meta
                      </dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.actualWeightPct}
                          kind="percent"
                          sensitive={false}
                          minimumFractionDigits={1}
                          maximumFractionDigits={1}
                        />
                        <span className="text-muted-foreground"> / </span>
                        <MoneyValue
                          value={snapshot.targetWeightPct}
                          kind="percent"
                          sensitive={false}
                          minimumFractionDigits={1}
                          maximumFractionDigits={1}
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('sector') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Setor
                      </dt>
                      <dd className="truncate">{sector || '—'}</dd>
                    </div>
                  ) : null}
                </dl>

                <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-muted-foreground">Meta</span>
                  <MoneyValue
                    value={snapshot.goalProgressPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-medium text-foreground"
                  />
                </div>
                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${snapshot.ticker}`}
                  className="mt-1 h-1.5"
                />
              </Link>
            );
          })}
        </div>
      ) : (
        <div
          data-testid="wallet-list"
          data-layout="cards"
          className="grid grid-cols-1 gap-3 lg:grid-cols-2"
        >
          {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => {
            const goalProgress = clampPctDecimal(snapshot.goalProgressPct);
            const unrealized = parseDecimalSafe(snapshot.unrealizedPnL);
            return (
              <Link
                key={snapshot.assetId}
                href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                data-testid={`wallet-asset-row-${snapshot.ticker}`}
                className="block min-w-0 rounded-xl border border-border bg-popover p-4 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold tracking-tight text-foreground">
                        {snapshot.ticker}
                      </span>
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[snapshot.assetClass]}
                      </Badge>
                      {inWatchlist ? <Badge variant="muted">Radar</Badge> : null}
                    </div>
                    {name ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                    {sector && showColumn('sector') ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Setor: {sector}
                      </p>
                    ) : null}
                  </div>
                  {showColumn('ceilingStatus') ? (
                    <StatusBadge status={snapshot.valuation.status} />
                  ) : null}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-muted-foreground">Qtd</p>
                    <MoneyValue
                      value={snapshot.qty}
                      kind="quantity"
                      className="font-medium text-foreground"
                    />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Valor de Mercado</p>
                    <MoneyValue
                      value={snapshot.marketValue}
                      kind="currency"
                      className="font-medium text-foreground"
                    />
                  </div>
                  {snapshot.currency === 'USD' || snapshot.assetClass === 'INTERNATIONAL' ? (
                    <div>
                      <p className="text-muted-foreground">Valor nativo (US$)</p>
                      {zenMode ? (
                        <span className="font-medium text-foreground">US$ •••••</span>
                      ) : (
                        <MoneyValue
                          value={snapshot.nativeCurrentValue ?? snapshot.marketValue}
                          currency="USD"
                          kind="currency"
                          className="font-medium text-foreground"
                        />
                      )}
                    </div>
                  ) : null}
                  <div>
                    <p className="text-muted-foreground">Progresso da Meta</p>
                    <MoneyValue
                      value={snapshot.goalProgressPct}
                      kind="percent"
                      sensitive={false}
                      minimumFractionDigits={1}
                      maximumFractionDigits={1}
                      className="font-medium text-foreground"
                    />
                  </div>
                  {showColumn('averagePrice') ? (
                    <div>
                      <p className="text-muted-foreground">Preço Médio</p>
                      <MoneyValue
                        value={snapshot.averagePrice}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('currentPrice') ? (
                    <div>
                      <p className="text-muted-foreground">Cotação pública</p>
                      <MoneyValue
                        value={snapshot.currentPrice}
                        kind="currency"
                        sensitive={
                          snapshot.assetClass === 'FIXED_INCOME' ||
                          snapshot.assetClass === 'FUND'
                        }
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('unrealizedPnL') ? (
                    <div>
                      <p className="text-muted-foreground">Lucro/Prejuízo</p>
                      <MoneyValue
                        value={snapshot.unrealizedPnL}
                        kind="currency"
                        showSign
                        className={
                          unrealized?.gte(0)
                            ? 'font-medium text-positive'
                            : 'font-medium text-negative'
                        }
                      />
                    </div>
                  ) : null}
                  {showColumn('yoc') ? (
                    <div>
                      <p className="text-muted-foreground">YoC</p>
                      <MoneyValue
                        value={snapshot.yieldOnCostPct}
                        kind="percent"
                        sensitive={false}
                        placeholder="—"
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('dividends') ? (
                    <div>
                      <p className="text-muted-foreground">Proventos</p>
                      <MoneyValue
                        value={snapshot.netDividendsReceived}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('weightVsTarget') ? (
                    <div>
                      <p className="text-muted-foreground">
                        Peso Real × Meta
                      </p>
                      <span className="font-medium text-foreground">
                        <MoneyValue
                          value={snapshot.actualWeightPct}
                          kind="percent"
                          sensitive={false}
                          minimumFractionDigits={1}
                          maximumFractionDigits={1}
                        />
                        <span className="text-muted-foreground"> / </span>
                        <MoneyValue
                          value={snapshot.targetWeightPct}
                          kind="percent"
                          sensitive={false}
                          minimumFractionDigits={1}
                          maximumFractionDigits={1}
                        />
                      </span>
                    </div>
                  ) : null}
                </div>

                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${snapshot.ticker}`}
                  className="mt-3 h-1.5"
                />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default WalletPage;