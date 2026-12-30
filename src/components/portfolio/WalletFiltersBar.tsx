import type { Dispatch, SetStateAction } from 'react';
import {
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
  Table,
  X,
} from 'lucide-react';

import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { STATUS_BADGE_CONFIG } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import type { ExperienceMode } from '@/hooks/useExperienceMode';
import type { WalletLayout } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  ALL_ASSET_CLASSES,
  COLUMN_PRESETS,
  ESSENTIAL_HIDDEN_COLUMNS,
  WALLET_COLUMNS,
  WALLET_LAYOUTS,
  selectClass,
  type WalletCeilingFilter,
  type WalletClassFilter,
  type WalletColumnKey,
  type WalletGoalFilter,
  type WalletSortDirection,
  type WalletSortKey,
} from './wallet-helpers';

interface WalletFiltersBarProps {
  layout: WalletLayout;
  handleLayoutChange: (nextLayout: WalletLayout) => void;
  visibleColumns: WalletColumnKey[];
  toggleColumn: (key: WalletColumnKey) => void;
  experienceMode: ExperienceMode;
  applyColumnPreset: (preset: WalletColumnKey[]) => void;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  classFilter: WalletClassFilter;
  setClassFilter: Dispatch<SetStateAction<WalletClassFilter>>;
  sectorFilter: string;
  setSectorFilter: Dispatch<SetStateAction<string>>;
  ceilingFilter: WalletCeilingFilter;
  setCeilingFilter: Dispatch<SetStateAction<WalletCeilingFilter>>;
  goalFilter: WalletGoalFilter;
  setGoalFilter: Dispatch<SetStateAction<WalletGoalFilter>>;
  sectorOptions: string[];
  hasActiveFilters: boolean;
  clearFilters: () => void;
  sortBy: WalletSortKey;
  setSortBy: Dispatch<SetStateAction<WalletSortKey>>;
  sortDirection: WalletSortDirection;
  toggleSortDirection: () => void;
}

export function WalletFiltersBar({
  layout,
  handleLayoutChange,
  visibleColumns,
  toggleColumn,
  experienceMode,
  applyColumnPreset,
  search,
  setSearch,
  classFilter,
  setClassFilter,
  sectorFilter,
  setSectorFilter,
  ceilingFilter,
  setCeilingFilter,
  goalFilter,
  setGoalFilter,
  sectorOptions,
  hasActiveFilters,
  clearFilters,
  sortBy,
  setSortBy,
  sortDirection,
  toggleSortDirection,
}: WalletFiltersBarProps) {
  return (
    <>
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

    </>
  );
}
