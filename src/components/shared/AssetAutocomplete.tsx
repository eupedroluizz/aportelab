'use client';

import * as React from 'react';
import { Search } from 'lucide-react';
import {
  B3_CATALOG_SEED,
  searchB3Catalog,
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

/**
 * Autocomplete component for B3 assets.
 * Uses a local seed for 0ms initial response and fetches full catalog in background.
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
  const containerRef = React.useRef<HTMLDivElement>(null);

  const results = React.useMemo(
    () => (value.trim().length >= 1 ? searchB3Catalog(catalog, value, 8) : []),
    [catalog, value],
  );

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
          {results.map((entry) => (
            <li key={entry.ticker}>
              <button
                type="button"
                className="flex w-full flex-col items-start rounded-sm px-3 py-2 text-left transition-colors hover:bg-muted focus:bg-muted focus:outline-none"
                onClick={() => handleSelect(entry)}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-bold text-foreground">
                    {entry.ticker}
                  </span>
                  <span className="rounded bg-muted-foreground/10 px-1.5 text-[10px] font-medium uppercase text-muted-foreground">
                    {entry.assetClass}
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
          ))}
        </ul>
      )}

      {isOpen && results.length === 0 && value.trim().length > 0 && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-surface p-1 shadow-lg animate-in fade-in zoom-in-95">
          <div className="p-2 text-center text-xs text-muted-foreground">
            Não encontrado na lista B3 — você pode digitar o código livremente e cadastrar mesmo assim. Cotações automáticas para Renda Fixa, Cripto e Exterior chegam na v1.2.
          </div>
        </div>
      )}
    </div>
  );
}
