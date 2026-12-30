'use client';

import * as React from 'react';
import { Plus, Wallet } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { AddAssetDialog } from '@/components/market/AddAssetDialog';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { useZenMode } from '@/hooks/useZenMode';
import { Skeleton } from '@/components/ui/skeleton';
import Decimal from 'decimal.js';
import { toDecimalString } from '@/lib/finance/decimal';
import { type AssetConfig, type UiPreferences, type WalletLayout } from '@/lib/domain/types';
import {
  DEFAULT_VISIBLE_COLUMNS,
  ESSENTIAL_HIDDEN_COLUMNS,
  compareDecimal,
  normalizeSearch,
  normalizeVisibleColumns,
  parseDecimalSafe,
  type WalletCeilingFilter,
  type WalletClassFilter,
  type WalletColumnKey,
  type WalletGoalFilter,
  type WalletRow,
  type WalletSortDirection,
  type WalletSortKey,
  type WalletTab,
} from './wallet-helpers';
import { WalletTableView } from './WalletTableView';
import { WalletCardsView } from './WalletCardsView';
import { WalletFiltersBar } from './WalletFiltersBar';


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

      <WalletFiltersBar
        layout={layout}
        handleLayoutChange={handleLayoutChange}
        visibleColumns={visibleColumns}
        toggleColumn={toggleColumn}
        experienceMode={experienceMode}
        applyColumnPreset={applyColumnPreset}
        search={search}
        setSearch={setSearch}
        classFilter={classFilter}
        setClassFilter={setClassFilter}
        sectorFilter={sectorFilter}
        setSectorFilter={setSectorFilter}
        ceilingFilter={ceilingFilter}
        setCeilingFilter={setCeilingFilter}
        goalFilter={goalFilter}
        setGoalFilter={setGoalFilter}
        sectorOptions={sectorOptions}
        hasActiveFilters={hasActiveFilters}
        clearFilters={clearFilters}
        sortBy={sortBy}
        setSortBy={setSortBy}
        sortDirection={sortDirection}
        toggleSortDirection={toggleSortDirection}
      />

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
        <WalletTableView visibleRows={visibleRows} showColumn={showColumn} zenMode={zenMode} />
      ) : (
        <WalletCardsView layout={layout} visibleRows={visibleRows} showColumn={showColumn} zenMode={zenMode} />
      )}
    </div>
  );
}

export default WalletPage;
