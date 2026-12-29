'use client';

import * as React from 'react';
import { Settings, Check, X } from 'lucide-react';

import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { TickerBarSkeleton } from '@/components/shared/Skeletons';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import type {
  MacroIndicatorValue,
  MacroSnapshot,
  MarketQuote,
} from '@/lib/market/contracts';
import { cn } from '@/lib/utils';

const TICKERBAR_PREFS_KEY = 'aportelab_ticker_bar_prefs_v1';

export interface TickerBarPrefs {
  visibleIndicators: string[];
  favoriteAssets: { ticker: string; enabled: boolean }[];
}

const DEFAULT_PREFS: TickerBarPrefs = {
  visibleIndicators: ['IBOV', 'IFIX', 'S&P 500', 'USD/BRL', 'SELIC', 'CDI', 'IPCA'],
  favoriteAssets: [],
};

const INDICATOR_LABELS: Record<string, string> = {
  IBOV: 'IBOV',
  IFIX: 'XFIX11 (Proxy IFIX)',
  'S&P 500': 'S&P 500',
  'USD/BRL': 'USD/BRL',
  SELIC: 'SELIC',
  CDI: 'CDI',
  IPCA: 'IPCA 12m',
};

interface TickerItem {
  key: string;
  label: string;
  indicator: MacroIndicatorValue | null;
}

const FALLBACK_ITEMS: readonly Omit<TickerItem, 'indicator'>[] = [
  { key: 'IBOV', label: 'IBOV' },
  { key: 'IFIX', label: 'XFIX11 (Proxy IFIX)' },
  { key: 'S&P 500', label: 'S&P 500' },
  { key: 'USDBRL', label: 'USD/BRL' },
  { key: 'SELIC', label: 'SELIC' },
  { key: 'CDI', label: 'CDI' },
  { key: 'IPCA', label: 'IPCA 12m' },
];

const numberFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

function formatIndicatorValue(indicator: MacroIndicatorValue | null): string {
  if (!indicator || indicator.value === null) return '—';

  const numeric = Number(indicator.value);
  if (!Number.isFinite(numeric)) return '—';

  switch (indicator.unit) {
    case 'BRL':
      return `R$ ${currencyFormatter.format(numeric)}`;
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

function describeChange(indicator: MacroIndicatorValue | null): ChangeDescriptor {
  if (!indicator || indicator.changePct === null || indicator.changePct === undefined) {
    return { text: '—', tone: 'neutral', arrow: '' };
  }

  const numeric = Number(indicator.changePct);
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

function buildItems(
  macro: MacroSnapshot | null,
  visibleKeys: Set<string>,
): TickerItem[] {
  return FALLBACK_ITEMS.filter((item) => visibleKeys.has(item.key))
    .map((fallback) => {
      if (!macro) return { ...fallback, indicator: null };

      const indicators: Record<string, MacroIndicatorValue> = {
        IBOV: macro.ibov,
        IFIX: macro.ifix,
        SP500: macro.sp500,
        USDBRL: macro.usdBrl,
        SELIC: macro.selic,
        CDI: macro.cdi,
        IPCA: macro.ipca12m,
      };

      return {
        key: fallback.key,
        label: fallback.label,
        indicator: indicators[fallback.key] ?? null,
      };
    });
}

interface TickerBarCustomizeProps {
  macro?: MacroSnapshot | null;
  quotes?: Record<string, MarketQuote>;
  visibleIndicators: Set<string>;
  favoriteAssets: { ticker: string; enabled: boolean }[];
  onSave: (prefs: TickerBarPrefs) => void;
  onReset: () => void;
}

function CustomizePopover({
  macro,
  quotes,
  visibleIndicators,
  favoriteAssets,
  onSave,
  onReset,
}: TickerBarCustomizeProps) {
  const [localPrefs, setLocalPrefs] = React.useState<TickerBarPrefs>({
    visibleIndicators: Array.from(visibleIndicators),
    favoriteAssets: favoriteAssets.length > 0 ? favoriteAssets : [],
  });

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
          favoriteAssets: prev.favoriteAssets.map((a) =>
            a.ticker === ticker ? { ...a, enabled: !a.enabled } : a
          ),
        };
      }
      if (prev.favoriteAssets.length >= 5) return prev;
      return {
        ...prev,
        favoriteAssets: [...prev.favoriteAssets, { ticker, enabled: true }],
      };
    });
  };

  const handleSave = () => {
    onSave(localPrefs);
  };

  const handleReset = () => {
    onReset();
    setLocalPrefs(DEFAULT_PREFS);
  };

  // Get available tickers from quotes
  const availableTickers = React.useMemo(() => {
    if (!quotes) return [];
    return Object.values(quotes)
      .map((q) => q.ticker)
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [quotes]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium text-foreground mb-2">Indicadores</h3>
        <p className="text-xs text-muted-foreground mb-3">
          Controle quais indicadores macro aparecem na barra superior.
        </p>
        <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
          {FALLBACK_ITEMS.map((item) => {
            const checked = localPrefs.visibleIndicators.includes(item.key);
            const indicator = macro?.[`${item.key.toLowerCase() as keyof typeof macro}`] as
              | MacroIndicatorValue
              | undefined;
            const value = indicator ? formatIndicatorValue(indicator) : '';
            const change = indicator ? describeChange(indicator) : { text: '', tone: 'neutral', arrow: '' };

            return (
              <label
                key={item.key}
                className="flex items-center justify-between rounded-lg border border-border bg-surface-muted/30 px-3 py-2 hover:bg-accent/20"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground w-16">
                    {INDICATOR_LABELS[item.key] || item.key}
                  </span>
                  <span className="text-xs tabular-nums text-foreground">
                    {value}
                  </span>
                  <span
                    className={cn(
                      'text-[11px]',
                      change.tone === 'positive' && 'text-positive',
                      change.tone === 'negative' && 'text-negative',
                      change.tone === 'neutral' && 'text-muted-foreground',
                    )}
                  >
                    {change.arrow}
                    {change.text}
                  </span>
                </div>
                <Switch
                  checked={checked}
                  onCheckedChange={(checked) => handleIndicatorToggle(item.key)}
                  aria-label={`Mostrar ${item.label}`}
                />
              </label>
            );
          })}
        </div>
      </div>

      {availableTickers.length > 0 ? (
        <div>
          <h3 className="text-sm font-medium text-foreground mb-2">Favoritos</h3>
          <p className="text-xs text-muted-foreground mb-3">
            Adicione até 5 ativos da carteira para monitorar sua cotação.
          </p>
          <div className="flex flex-col gap-2 max-h-40 overflow-y-auto">
            {availableTickers.map((ticker) => {
              const favorite = localPrefs.favoriteAssets.find((a) => a.ticker === ticker);
              const quote = quotes?.[ticker];
              if (!quote) return null;

              return (
                <label
                  key={ticker}
                  className="flex items-center justify-between rounded-lg border border-border bg-surface-muted/30 px-3 py-2 hover:bg-accent/20"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="muted" className="text-xs">{ticker}</Badge>
                    <span className="text-xs tabular-nums text-foreground">
                      <MoneyValue value={quote.price} kind="currency" sensitive={true} />
                    </span>
                  </div>
                  <Switch
                    checked={favorite?.enabled ?? false}
                    onCheckedChange={() => handleFavoriteToggle(ticker)}
                    aria-label={`Monitorar ${ticker}`}
                  />
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex justify-end gap-2 pt-2 border-t border-border">
        <Button variant="ghost" size="sm" onClick={handleReset}>
          <X className="size-4 mr-1.5" />
          Restaurar padrão
        </Button>
        <Button size="sm" onClick={handleSave}>
          <Check className="size-4 mr-1.5" />
          Salvar
        </Button>
      </div>
    </div>
  );
}

/**
 * Horizontal, snap-scrolling macro strip with customizable popover.
 * Public market data is never masked by Zen Mode.
 */
export function TickerBar({ macro = null, loading = false, className }: {
  macro?: MacroSnapshot | null;
  loading?: boolean;
  className?: string;
  quotes?: Record<string, MarketQuote>;
}) {
  const [prefs, setPrefs] = React.useState<TickerBarPrefs>(DEFAULT_PREFS);
  const [customizeOpen, setCustomizeOpen] = React.useState(false);

  React.useEffect(() => {
    try {
      const stored = localStorage.getItem(TICKERBAR_PREFS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as TickerBarPrefs;
        setPrefs(parsed);
      }
    } catch {
      // Use defaults
    }
  }, []);

  const handlePrefsChange = (newPrefs: TickerBarPrefs) => {
    setPrefs(newPrefs);
    try {
      localStorage.setItem(TICKERBAR_PREFS_KEY, JSON.stringify(newPrefs));
    } catch {
      // Storage unavailable
    }
  };

  const handleResetPrefs = () => {
    setPrefs(DEFAULT_PREFS);
    try {
      localStorage.removeItem(TICKERBAR_PREFS_KEY);
    } catch {
      // Storage unavailable
    }
  };

  const visibleKeys = React.useMemo(() => new Set(prefs.visibleIndicators), [prefs.visibleIndicators]);
  const items = buildItems(macro, visibleKeys);

  if (loading) {
    return <TickerBarSkeleton className={className} />;
  }

  return (
    <div
      data-testid="ticker-bar"
      role="group"
      aria-label="Indicadores de mercado"
      className={cn(
        'flex h-11 min-w-0 items-center overflow-x-auto overscroll-x-contain border-b border-border bg-surface [scrollbar-width:none] md:overflow-x-visible [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      <div className="flex shrink-0 snap-x snap-mandatory items-center gap-1.5 pr-4 pl-3 md:min-w-0 md:flex-1 md:shrink md:overflow-x-auto md:overscroll-x-contain md:pr-8 md:[mask-image:linear-gradient(to_right,black_calc(100%-1.75rem),transparent)] md:[scrollbar-width:none] md:[-webkit-mask-image:linear-gradient(to_right,black_calc(100%-1.75rem),transparent)] md:[&::-webkit-scrollbar]:hidden">
        {items.map((item) => {
          const change = describeChange(item.indicator);
          const value = formatIndicatorValue(item.indicator);
          const proxy = item.indicator?.isProxy === true;

          return (
            <div
              key={item.key}
              data-testid={`ticker-item-${item.key}`}
              aria-label={`${item.label}: ${value}${change.text !== '—' ? `, variação ${change.text}` : ''}${proxy ? ', valor proxy' : ''}`}
              className="flex shrink-0 snap-start items-center gap-1.5 border-r border-border px-2.5 last:border-r-0"
            >
              <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {item.label}
              </span>
              <span className="text-xs font-semibold tabular-nums text-foreground">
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
      </div>

      <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
        <DialogTrigger asChild>
          <button
            data-testid="tickerbar-customize-btn"
            aria-label="Personalizar barra de indicadores"
            title="Personalizar"
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Settings className="size-4" />
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Personalizar Barra de Indicadores</DialogTitle>
          </DialogHeader>
          <CustomizePopover
            macro={macro}
            visibleIndicators={visibleKeys}
            favoriteAssets={prefs.favoriteAssets}
            onSave={handlePrefsChange}
            onReset={handleResetPrefs}
          />
        </DialogContent>
      </Dialog>

      {macro ? (
        <div className="ml-auto flex shrink-0 items-center pr-4 pl-2 md:ml-0 md:border-l md:border-border md:bg-surface md:pr-3 md:pl-3">
          <FreshnessBadge meta={macro.freshness} />
        </div>
      ) : null}
    </div>
  );
}