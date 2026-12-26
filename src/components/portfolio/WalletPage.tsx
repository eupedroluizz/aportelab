'use client';

import * as React from 'react';
import Link from 'next/link';
import Decimal from 'decimal.js';
import { Plus, Search, Wallet, X } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { AddAssetDialog } from '@/components/market/AddAssetDialog';
import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import type { AssetClass, AssetConfig } from '@/lib/domain/types';
import type { PositionSnapshot } from '@/lib/finance/contracts';

type WalletTab = 'owned' | 'watchlist' | 'all';
type WalletSortKey = 'marketValue' | 'ticker' | 'actualWeightPct' | 'goalProgressPct';
type WalletClassFilter = 'ALL' | AssetClass;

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
  'INTERNATIONAL',
  'CRYPTO',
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

function compareDescDecimal(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  const decA = parseDecimalSafe(a);
  const decB = parseDecimalSafe(b);
  if (decA && decB) return decB.comparedTo(decA);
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

/**
 * `/carteira` — dedicated wallet view with owned assets, radar watchlist and
 * all assets, plus search, class/sector filters and sorting. Every monetary
 * value and owned quantity is rendered through `<MoneyValue />` so Zen Mode
 * removes real figures from the DOM.
 */
export function WalletPage() {
  const { portfolio, evaluation } = useAppWorkspace();
  const state = portfolio.state;

  const [tab, setTab] = React.useState<WalletTab>('owned');
  const [search, setSearch] = React.useState('');
  const [classFilter, setClassFilter] = React.useState<WalletClassFilter>('ALL');
  const [sectorFilter, setSectorFilter] = React.useState<string>('ALL');
  const [sortBy, setSortBy] = React.useState<WalletSortKey>('marketValue');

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

  const baseRows = tab === 'owned' ? ownedRows : tab === 'watchlist' ? watchlistRows : allRows;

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
      if (classFilter !== 'ALL' && row.snapshot.assetClass !== classFilter) {
        return false;
      }
      if (sectorFilter !== 'ALL') {
        if ((row.sector?.trim() ?? '') !== sectorFilter) return false;
      }
      if (query.length > 0) {
        const haystack = normalizeSearch(
          [row.snapshot.ticker, row.name ?? '', row.sector ?? ''].join(' '),
        );
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (sortBy === 'marketValue') {
        diff = compareDescDecimal(a.snapshot.marketValue, b.snapshot.marketValue);
      } else if (sortBy === 'actualWeightPct') {
        diff = compareDescDecimal(a.snapshot.actualWeightPct, b.snapshot.actualWeightPct);
      } else if (sortBy === 'goalProgressPct') {
        diff = compareDescDecimal(a.snapshot.goalProgressPct, b.snapshot.goalProgressPct);
      }
      if (diff !== 0) return diff;
      return a.snapshot.ticker.localeCompare(b.snapshot.ticker, 'pt-BR');
    });
  }, [baseRows, classFilter, sectorFilter, search, sortBy]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    classFilter !== 'ALL' ||
    sectorFilter !== 'ALL';

  const clearFilters = React.useCallback(() => {
    setSearch('');
    setClassFilter('ALL');
    setSectorFilter('ALL');
  }, []);

  if (portfolio.isLoading && !state) {
    return (
      <div data-testid="wallet-loading" className="mx-auto w-full max-w-6xl space-y-4">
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
    <div data-testid="wallet-page" className="mx-auto w-full max-w-6xl space-y-5">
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
                  ? 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:flex-none'
                  : 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground sm:flex-none'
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
        role="region"
        aria-label="Filtros e ordenação da carteira"
        className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
      >
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 sm:w-64">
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
          </select>
        </div>
      </div>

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
      ) : (
        <div data-testid="wallet-list" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => {
            const goalProgress = Math.min(
              100,
              Math.max(0, Number(parseDecimalSafe(snapshot.goalProgressPct) ?? 0)),
            );
            return (
              <Link
                key={snapshot.assetId}
                href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                data-testid={`wallet-asset-row-${snapshot.ticker}`}
                className="block min-w-0 rounded-xl border border-border bg-surface p-4 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
                    {sector ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Setor: {sector}
                      </p>
                    ) : null}
                  </div>
                  <StatusBadge status={snapshot.valuation.status} />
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
                    <p className="text-muted-foreground">PM</p>
                    <MoneyValue
                      value={snapshot.averagePrice}
                      kind="currency"
                      className="font-medium text-foreground"
                    />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Cotação pública</p>
                    <MoneyValue
                      value={snapshot.currentPrice}
                      kind="currency"
                      sensitive={false}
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
                  <div>
                    <p className="text-muted-foreground">Peso Atual</p>
                    <MoneyValue
                      value={snapshot.actualWeightPct}
                      kind="percent"
                      sensitive={false}
                      minimumFractionDigits={1}
                      maximumFractionDigits={1}
                      className="font-medium text-foreground"
                    />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Meta</p>
                    <MoneyValue
                      value={snapshot.goalProgressPct}
                      kind="percent"
                      sensitive={false}
                      minimumFractionDigits={1}
                      maximumFractionDigits={1}
                      className="font-medium text-foreground"
                    />
                  </div>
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
