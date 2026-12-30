'use client';

import * as React from 'react';
import { Check, RotateCcw, Settings } from 'lucide-react';

import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { TickerBarSkeleton } from '@/components/shared/Skeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type {
  MacroIndicatorValue,
  MacroSnapshot,
  MarketQuote,
} from '@/lib/market/contracts';
import { cn } from '@/lib/utils';

const TICKERBAR_PREFS_KEY = 'aportelab_ticker_bar_prefs_v1';
const TICKERBAR_PREFS_EVENT = 'aportelab:ticker-bar-prefs-change';
const MAX_FAVORITE_ASSETS = 5;

export interface TickerBarPrefs {
  visibleIndicators: string[];
  favoriteAssets: { ticker: string; enabled: boolean }[];
}

const DEFAULT_PREFS: TickerBarPrefs = {
  visibleIndicators: ['IBOV', 'IFIX', 'SP500', 'USDBRL', 'SELIC', 'CDI', 'IPCA'],
  favoriteAssets: [],
};

const DEFAULT_PREFS_JSON = JSON.stringify(DEFAULT_PREFS);

interface TickerItem {
  key: string;
  label: string;
  indicator: MacroIndicatorValue | null;
}

const FALLBACK_ITEMS: readonly Omit<TickerItem, 'indicator'>[] = [
  { key: 'IBOV', label: 'IBOV' },
  { key: 'IFIX', label: 'XFIX11 (Proxy IFIX)' },
  { key: 'SP500', label: 'S&P 500' },
  { key: 'USDBRL', label: 'USD/BRL' },
  { key: 'SELIC', label: 'SELIC' },
  { key: 'CDI', label: 'CDI' },
  { key: 'IPCA', label: 'IPCA 12m' },
];

const numberFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const brlTwoDigitsFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function readStoredPrefsJson(): string {
  if (typeof window === 'undefined') return DEFAULT_PREFS_JSON;
  try {
    return window.localStorage.getItem(TICKERBAR_PREFS_KEY) ?? DEFAULT_PREFS_JSON;
  } catch {
    return DEFAULT_PREFS_JSON;
  }
}

function subscribePrefs(callback: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== TICKERBAR_PREFS_KEY) return;
    callback();
  };
  window.addEventListener(TICKERBAR_PREFS_EVENT, callback);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(TICKERBAR_PREFS_EVENT, callback);
    window.removeEventListener('storage', handleStorage);
  };
}

function getServerPrefsJson(): string {
  return DEFAULT_PREFS_JSON;
}

function parsePrefs(raw: string): TickerBarPrefs {
  try {
    const parsed = JSON.parse(raw) as Partial<TickerBarPrefs>;
    const visibleIndicators = Array.isArray(parsed.visibleIndicators)
      ? parsed.visibleIndicators.filter((v): v is string => typeof v === 'string')
      : DEFAULT_PREFS.visibleIndicators;
    const favoriteAssets = Array.isArray(parsed.favoriteAssets)
      ? parsed.favoriteAssets
          .filter(
            (a): a is { ticker: string; enabled: boolean } =>
              Boolean(a) &&
              typeof a.ticker === 'string' &&
              typeof a.enabled === 'boolean',
          )
          .slice(0, MAX_FAVORITE_ASSETS)
      : [];
    return { visibleIndicators, favoriteAssets };
  } catch {
    return DEFAULT_PREFS;
  }
}

function formatIndicatorValue(
  key: string,
  indicator: MacroIndicatorValue | null,
): string {
  if (!indicator || indicator.value === null) return '—';

  const numeric = Number(indicator.value);
  if (!Number.isFinite(numeric)) return '—';

  switch (indicator.unit) {
    case 'BRL':
      return `R$ ${brlTwoDigitsFormatter.format(numeric)}`;
    case 'PCT_AA':
    case 'PCT_MONTHLY':
    case 'PCT_12M':
      return `${numberFormatter.format(numeric)}%`;
    case 'POINTS':
    default:
      return numberFormatter.format(numeric);
  }
}

interface ChangeDescriptor {
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
  arrow: '▲' | '▼' | '';
}

function describeChangeValue(changePct: string | number | null | undefined): ChangeDescriptor {
  if (changePct === null || changePct === undefined) {
    return { text: '—', tone: 'neutral', arrow: '' };
  }

  const numeric = Number(changePct);
  if (!Number.isFinite(numeric)) {
    return { text: '—', tone: 'neutral', arrow: '' };
  }

  if (numeric > 0) {
    return {
      text: `+${numberFormatter.format(numeric)}%`,
      tone: 'positive',
      arrow: '▲',
    };
  }

  if (numeric < 0) {
    return {
      text: `−${numberFormatter.format(Math.abs(numeric))}%`,
      tone: 'negative',
      arrow: '▼',
    };
  }

  return { text: '0%', tone: 'neutral', arrow: '' };
}

function getMacroIndicator(
  macro: MacroSnapshot | null | undefined,
  key: string,
): MacroIndicatorValue | null {
  if (!macro) return null;
  switch (key) {
    case 'IBOV':
      return macro.ibov;
    case 'IFIX':
      return macro.ifix;
    case 'SP500':
      return macro.sp500;
    case 'USDBRL':
      return macro.usdBrl;
    case 'SELIC':
      return macro.selic;
    case 'CDI':
      return macro.cdi;
    case 'IPCA':
      return macro.ipca12m;
    default:
      return null;
  }
}

function buildItems(
  macro: MacroSnapshot | null,
  visibleKeys: Set<string>,
): TickerItem[] {
  return FALLBACK_ITEMS.filter((item) => visibleKeys.has(item.key)).map(
    (fallback) => {
      const indicator = getMacroIndicator(macro, fallback.key);
      const label =
        fallback.key === 'IFIX'
          ? indicator?.isProxy || indicator?.unit === 'BRL' || !indicator
            ? 'XFIX11 (Proxy IFIX)'
            : 'IFIX'
          : fallback.label;
      return {
        key: fallback.key,
        label,
        indicator,
      };
    },
  );
}

interface TickerBarCustomizeProps {
  macro?: MacroSnapshot | null;
  quotes?: Record<string, MarketQuote>;
  prefs: TickerBarPrefs;
  onSave: (prefs: TickerBarPrefs) => void;
  onReset: () => void;
}

function CustomizePopover({
  macro,
  quotes,
  prefs,
  onSave,
  onReset,
}: TickerBarCustomizeProps) {
  const [localPrefs, setLocalPrefs] = React.useState<TickerBarPrefs>(prefs);

  const handleIndicatorToggle = (key: string) => {
    setLocalPrefs((prev) => {
      const newSet = new Set(prev.visibleIndicators);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return { ...prev, visibleIndicators: Array.from(newSet) };
    });
  };

  const handleFavoriteToggle = (ticker: string) => {
    setLocalPrefs((prev) => {
      const existing = prev.favoriteAssets.find((a) => a.ticker === ticker);
      if (existing) {
        return {
          ...prev,
          favoriteAssets: prev.favoriteAssets.filter((a) => a.ticker !== ticker),
        };
      }
      const enabledCount = prev.favoriteAssets.filter((a) => a.enabled).length;
      if (enabledCount >= MAX_FAVORITE_ASSETS) return prev;
      return {
        ...prev,
        favoriteAssets: [...prev.favoriteAssets, { ticker, enabled: true }],
      };
    });
  };

  const availableTickers = React.useMemo(() => {
    if (!quotes) return [];
    return Object.values(quotes)
      .map((q) => q.ticker)
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [quotes]);

  const enabledFavoritesCount = localPrefs.favoriteAssets.filter(
    (a) => a.enabled,
  ).length;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1 text-sm font-medium text-foreground">
          Indicadores macro
        </h3>
        <p className="mb-2.5 text-xs text-muted-foreground">
          Escolha quais indicadores aparecem na barra superior.
        </p>
        <div className="flex max-h-60 flex-col gap-2 overflow-y-auto pr-0.5">
          {FALLBACK_ITEMS.map((item) => {
            const checked = localPrefs.visibleIndicators.includes(item.key);
            const indicator = getMacroIndicator(macro, item.key);
            const value = formatIndicatorValue(item.key, indicator);
            const change = describeChangeValue(indicator?.changePct);
            const switchId = `ticker-toggle-${item.key.toLowerCase()}`;

            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted/40 px-3 py-2"
              >
                <label
                  htmlFor={switchId}
                  className="flex flex-1 cursor-pointer items-center gap-2"
                >
                  <span className="min-w-28 text-xs font-medium text-foreground">
                    {item.label}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {value}
                  </span>
                  {change.text !== '—' ? (
                    <span
                      className={cn(
                        'text-[11px] tabular-nums',
                        change.tone === 'positive' && 'text-positive',
                        change.tone === 'negative' && 'text-negative',
                        change.tone === 'neutral' && 'text-muted-foreground',
                      )}
                    >
                      {change.arrow}
                      {change.text}
                    </span>
                  ) : null}
                </label>
                <Switch
                  id={switchId}
                  data-testid={`tickerbar-toggle-${item.key}`}
                  checked={checked}
                  onCheckedChange={() => handleIndicatorToggle(item.key)}
                  aria-label={`Mostrar ${item.label}`}
                />
              </div>
            );
          })}
        </div>
      </div>

      {availableTickers.length > 0 ? (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-sm font-medium text-foreground">
              Ativos da carteira
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {enabledFavoritesCount}/{MAX_FAVORITE_ASSETS}
            </span>
          </div>
          <p className="mb-2.5 text-xs text-muted-foreground">
            Fixe até {MAX_FAVORITE_ASSETS} ativos para acompanhar a cotação pública na barra.
          </p>
          <div className="flex max-h-40 flex-col gap-2 overflow-y-auto pr-0.5">
            {availableTickers.map((ticker) => {
              const favorite = localPrefs.favoriteAssets.find(
                (a) => a.ticker === ticker && a.enabled,
              );
              const quote = quotes?.[ticker];
              if (!quote) return null;
              const isChecked = Boolean(favorite);
              const disabled =
                !isChecked && enabledFavoritesCount >= MAX_FAVORITE_ASSETS;
              const switchId = `ticker-fav-${ticker.toLowerCase()}`;

              return (
                <div
                  key={ticker}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted/40 px-3 py-2"
                >
                  <label
                    htmlFor={switchId}
                    className="flex flex-1 cursor-pointer items-center gap-2"
                  >
                    <Badge variant="muted" className="text-xs">
                      {ticker}
                    </Badge>
                    <span className="text-xs text-foreground tabular-nums">
                      <MoneyValue
                        value={quote.price}
                        kind="currency"
                        currency={quote.currency === 'USD' ? 'USD' : 'BRL'}
                        sensitive={false}
                      />
                    </span>
                  </label>
                  <Switch
                    id={switchId}
                    data-testid={`tickerbar-fav-${ticker}`}
                    checked={isChecked}
                    disabled={disabled}
                    onCheckedChange={() => handleFavoriteToggle(ticker)}
                    aria-label={`Fixar ${ticker} na barra`}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex justify-between gap-2 border-t border-border pt-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="tickerbar-reset-btn"
          onClick={() => {
            onReset();
            setLocalPrefs(DEFAULT_PREFS);
          }}
        >
          <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" />
          Restaurar padrão
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="tickerbar-save-btn"
          onClick={() => onSave(localPrefs)}
        >
          <Check className="mr-1.5 size-3.5" aria-hidden="true" />
          Salvar
        </Button>
      </div>
    </div>
  );
}

/**
 * Horizontal, snap-scrolling macro strip with customizable modal.
 * Public market data is never masked by Zen Mode.
 */
export function TickerBar({
  macro = null,
  loading = false,
  className,
  quotes,
}: {
  macro?: MacroSnapshot | null;
  loading?: boolean;
  className?: string;
  quotes?: Record<string, MarketQuote>;
}) {
  const prefsJson = React.useSyncExternalStore(
    subscribePrefs,
    readStoredPrefsJson,
    getServerPrefsJson,
  );
  const prefs = React.useMemo(() => parsePrefs(prefsJson), [prefsJson]);
  const [customizeOpen, setCustomizeOpen] = React.useState(false);

  const handlePrefsChange = React.useCallback((newPrefs: TickerBarPrefs) => {
    try {
      window.localStorage.setItem(TICKERBAR_PREFS_KEY, JSON.stringify(newPrefs));
    } catch {
      // Storage unavailable
    }
    window.dispatchEvent(new Event(TICKERBAR_PREFS_EVENT));
    setCustomizeOpen(false);
  }, []);

  const handleResetPrefs = React.useCallback(() => {
    try {
      window.localStorage.removeItem(TICKERBAR_PREFS_KEY);
    } catch {
      // Storage unavailable
    }
    window.dispatchEvent(new Event(TICKERBAR_PREFS_EVENT));
  }, []);

  const visibleKeys = React.useMemo(
    () => new Set(prefs.visibleIndicators),
    [prefs.visibleIndicators],
  );
  const items = React.useMemo(
    () => buildItems(macro, visibleKeys),
    [macro, visibleKeys],
  );

  const pinnedQuotes = React.useMemo(() => {
    if (!quotes) return [];
    return prefs.favoriteAssets
      .filter((a) => a.enabled && Object.hasOwn(quotes, a.ticker))
      .slice(0, MAX_FAVORITE_ASSETS)
      .map((a) => quotes[a.ticker])
      .filter((q): q is MarketQuote => Boolean(q));
  }, [prefs.favoriteAssets, quotes]);

  if (loading) {
    return <TickerBarSkeleton className={className} />;
  }

  return (
    <div
      data-testid="ticker-bar"
      role="group"
      aria-label="Indicadores de mercado"
      className={cn(
        'flex h-11 min-w-0 items-center border-b border-border bg-surface',
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 snap-x snap-mandatory items-center gap-0.5 overflow-x-auto overscroll-x-contain pr-2 pl-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => {
          const change = describeChangeValue(item.indicator?.changePct);
          const value = formatIndicatorValue(item.key, item.indicator);
          const proxy = item.indicator?.isProxy === true;

          return (
            <div
              key={item.key}
              data-testid={`ticker-item-${item.key}`}
              aria-label={`${item.label}: ${value}${change.text !== '—' ? `, variação ${change.text}` : ''}${proxy ? ', valor proxy' : ''}`}
              className="flex shrink-0 snap-start items-center gap-1 border-r border-border px-1.5 last:border-r-0"
            >
              <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {item.label}
              </span>
              <span className="text-xs font-semibold text-foreground tabular-nums">
                {value}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'flex items-center gap-0.5 text-[11px] font-medium tabular-nums',
                  change.tone === 'positive' && 'text-positive',
                  change.tone === 'negative' && 'text-negative',
                  change.tone === 'neutral' && 'text-muted-foreground',
                )}
              >
                {change.arrow ? <span>{change.arrow}</span> : null}
                <span>{change.text}</span>
              </span>
              {proxy ? (
                <span
                  title={item.indicator?.proxyLabel ?? 'Valor proxy'}
                  className="rounded-full bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning"
                >
                  proxy
                </span>
              ) : null}
            </div>
          );
        })}

        {pinnedQuotes.map((quote) => {
          const change = describeChangeValue(quote.changePct);
          return (
            <div
              key={`fav-${quote.ticker}`}
              data-testid={`ticker-fav-${quote.ticker}`}
              className="flex shrink-0 snap-start items-center gap-1.5 border-r border-border px-2.5 last:border-r-0"
            >
              <span className="text-[11px] font-semibold tracking-wide text-primary uppercase">
                {quote.ticker}
              </span>
              <span className="text-xs font-semibold text-foreground tabular-nums">
                <MoneyValue
                  value={quote.price}
                  kind="currency"
                  currency={quote.currency === 'USD' ? 'USD' : 'BRL'}
                  sensitive={false}
                />
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'flex items-center gap-0.5 text-[11px] font-medium tabular-nums',
                  change.tone === 'positive' && 'text-positive',
                  change.tone === 'negative' && 'text-negative',
                  change.tone === 'neutral' && 'text-muted-foreground',
                )}
              >
                {change.arrow ? <span>{change.arrow}</span> : null}
                <span>{change.text}</span>
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-1 border-l border-border bg-surface pl-2">
        <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
          <DialogTrigger asChild>
            <button
              type="button"
              data-testid="tickerbar-customize-btn"
              aria-label="Personalizar barra de indicadores"
              title="Personalizar"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent/50 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Settings className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Personalizar</span>
            </button>
          </DialogTrigger>
          <DialogContent className="max-w-md border border-border bg-surface shadow-xl">
            <DialogHeader>
              <DialogTitle>Personalizar barra de indicadores</DialogTitle>
              <DialogDescription>
                Suas preferências ficam salvas apenas neste navegador.
              </DialogDescription>
            </DialogHeader>
            <CustomizePopover
              key={prefsJson}
              macro={macro}
              quotes={quotes}
              prefs={prefs}
              onSave={handlePrefsChange}
              onReset={handleResetPrefs}
            />
            <DialogClose asChild>
              <button
                type="button"
                data-testid="tickerbar-customize-close"
                aria-label="Fechar"
                className="absolute top-4 right-4 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none"
              >
                <X className="size-4" />
                <span className="sr-only">Fechar</span>
              </button>
            </DialogClose>
          </DialogContent>
        </Dialog>

        {macro ? (
          <div className="flex shrink-0 items-center border-l border-border pl-2 pr-2">
            <FreshnessBadge meta={macro.freshness} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
