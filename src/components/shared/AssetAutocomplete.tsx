'use client';

import * as React from 'react';
import { Search } from 'lucide-react';
import {
  B3_CATALOG_SEED,
  searchB3Catalog,
  type B3CatalogAssetClass,
  type B3CatalogEntry,
  type B3CatalogFile,
} from '@/lib/market/b3-catalog-seed';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface AssetAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (entry: B3CatalogEntry) => void;
  placeholder?: string;
  className?: string;
  isDemo?: boolean;
  id?: string;
  'data-testid'?: string;
  'aria-invalid'?: boolean;
}

type QuickFilter = 'todos' | 'b3' | 'cripto' | 'eua';

const QUICK_FILTERS: Array<{ id: QuickFilter; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'b3', label: 'B3' },
  { id: 'cripto', label: 'Cripto' },
  { id: 'eua', label: 'EUA' },
];

const B3_CLASSES: readonly B3CatalogAssetClass[] = [
  'STOCK',
  'FII',
  'ETF',
  'BDR',
];
const B3_CLASS_SET: ReadonlySet<string> = new Set(B3_CLASSES);

function quickFilterMatches(entryClass: B3CatalogAssetClass, filter: QuickFilter): boolean {
  if (filter === 'todos') return true;
  if (filter === 'b3') return B3_CLASS_SET.has(entryClass);
  if (filter === 'cripto') return entryClass === 'CRYPTO';
  return entryClass === 'INTERNATIONAL';
}

const CLASS_BADGE: Record<B3CatalogAssetClass, string> = {
  STOCK: 'Ação',
  FII: 'FII',
  ETF: 'ETF',
  BDR: 'BDR',
  CRYPTO: 'Cripto',
  INTERNATIONAL: 'EUA',
};

function currencyLabel(entry: B3CatalogEntry): string {
  if (entry.currency === 'USD') return 'USD';
  if (entry.currency === 'BRL') return 'BRL';
  return entry.assetClass === 'INTERNATIONAL' ? 'USD' : 'BRL';
}

function badgeLabel(entry: B3CatalogEntry): string {
  const cls = CLASS_BADGE[entry.assetClass] ?? entry.assetClass;
  const cur = currencyLabel(entry);
  if (entry.assetClass === 'INTERNATIONAL') return `${cls} · ${cur}`;
  if (entry.assetClass === 'CRYPTO') return `${cls} · ${cur}`;
  return cls;
}

/**
 * Autocomplete component for B3, Crypto and US International assets.
 * Uses a local seed for 0ms initial response and fetches full catalog in background.
 * Quick filters (Todos / B3 / Cripto / EUA) narrow the suggestion list.
 */
export function AssetAutocomplete({
  value,
  onChange,
  onSelect,
  placeholder = 'Ex.: ITSA4',
  className,
  isDemo = false,
  id,
  'data-testid': dataTestId,
  'aria-invalid': ariaInvalid,
}: AssetAutocompleteProps) {
  const [catalog, setCatalog] = React.useState<readonly B3CatalogEntry[]>(
    B3_CATALOG_SEED,
  );
  const [isOpen, setIsOpen] = React.useState(false);
  const [quickFilter, setQuickFilter] = React.useState<QuickFilter>('todos');
  const containerRef = React.useRef<HTMLDivElement>(null);

  const results = React.useMemo(() => {
    const filtered =
      quickFilter === 'todos'
        ? catalog
        : catalog.filter((entry) =>
            quickFilterMatches(entry.assetClass, quickFilter),
          );
    return value.trim().length >= 1
      ? searchB3Catalog(filtered, value, 8)
      : filtered.slice(0, 8);
  }, [catalog, value, quickFilter]);

  // Fetch full catalog in background (if not in demo mode)
  React.useEffect(() => {
    if (
      isDemo ||
      (typeof window !== 'undefined' &&
        window.location.search.includes('demo=1'))
    ) {
      return;
    }

    fetch('/api/market/catalog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: B3CatalogFile | null) => {
        if (data?.items && Array.isArray(data.items)) {
          setCatalog(data.items);
        }
      })
      .catch(() => {
        // Silently fallback to SEED if fetch fails
      });
  }, [isDemo]);

  // Close suggestions when clicking outside
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (entry: B3CatalogEntry) => {
    onSelect(entry);
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <div
        role="group"
        aria-label="Filtro rápido de classes"
        className="mb-1 flex flex-wrap gap-1"
      >
        {QUICK_FILTERS.map((filter) => {
          const active = quickFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              data-testid={`autocomplete-filter-${filter.id}`}
              aria-pressed={active}
              onClick={() => setQuickFilter(filter.id)}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5 transition-colors',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-surface text-muted-foreground hover:bg-muted',
              )}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Input
          id={id}
          data-testid={dataTestId}
          value={value}
          onChange={(e) => {
            onChange(e.target.value.toUpperCase());
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          autoComplete="off"
          className="pr-9"
          aria-invalid={ariaInvalid}
        />
        <Search
          aria-hidden="true"
          className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/50"
        />
      </div>

      {isOpen && results.length > 0 && (
        <ul className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-surface p-1 shadow-lg animate-in fade-in zoom-in-95">
          {results.map((entry) => {
            const badge = badgeLabel(entry);
            const isInternational = entry.assetClass === 'INTERNATIONAL';
            return (
              <li key={entry.ticker}>
                <button
                  type="button"
                  data-testid={`autocomplete-item-${entry.ticker}`}
                  className="flex w-full flex-col items-start rounded-sm px-3 py-2 text-left transition-colors hover:bg-muted focus:bg-muted focus:outline-none"
                  onClick={() => handleSelect(entry)}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-bold text-foreground">
                      {entry.ticker}
                    </span>
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide',
                        isInternational
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          : entry.assetClass === 'CRYPTO'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-muted-foreground/10 text-muted-foreground',
                      )}
                    >
                      {badge}
                    </span>
                  </div>
                  <span className="block truncate text-xs text-muted-foreground">
                    {entry.name}
                  </span>
                  <span className="block truncate text-[10px] text-muted-foreground/70">
                    {entry.sector}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {isOpen && results.length === 0 && value.trim().length > 0 && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-surface p-1 shadow-lg animate-in fade-in zoom-in-95">
          <div className="p-2 text-center text-xs text-muted-foreground">
            Não encontrado na lista — você pode digitar o código livremente e
            cadastrar mesmo assim.
          </div>
        </div>
      )}
    </div>
  );
}
