'use client';

import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { TickerBarSkeleton } from '@/components/shared/Skeletons';
import type {
  MacroIndicatorValue,
  MacroSnapshot,
} from '@/lib/market/contracts';
import { cn } from '@/lib/utils';

export interface TickerBarProps {
  macro?: MacroSnapshot | null;
  loading?: boolean;
  className?: string;
}

interface TickerItem {
  key: string;
  label: string;
  indicator: MacroIndicatorValue | null;
}

const FALLBACK_ITEMS: readonly Omit<TickerItem, 'indicator'>[] = [
  { key: 'IBOV', label: 'IBOV' },
  { key: 'IFIX', label: 'IFIX' },
  { key: 'SP500', label: 'S&P 500' },
  { key: 'USDBRL', label: 'USD/BRL' },
  { key: 'SELIC', label: 'SELIC' },
  { key: 'CDI', label: 'CDI' },
  { key: 'IPCA', label: 'IPCA' },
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

function buildItems(macro: MacroSnapshot | null): TickerItem[] {
  return FALLBACK_ITEMS.map((fallback) => {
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
      label: fallback.key === 'IPCA' ? 'IPCA 12m' : fallback.label,
      indicator: indicators[fallback.key] ?? null,
    };
  });
}

/**
 * Horizontal, snap-scrolling macro strip. Public market data is never masked
 * by Zen Mode. Shows a fixed-height skeleton while loading (anti-CLS).
 */
export function TickerBar({ macro = null, loading = false, className }: TickerBarProps) {
  if (loading) {
    return <TickerBarSkeleton className={className} />;
  }

  const items = buildItems(macro);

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

      {macro ? (
        <div className="ml-auto flex shrink-0 items-center pr-4 pl-2 md:ml-0 md:border-l md:border-border md:bg-surface md:pr-3 md:pl-3">
          <FreshnessBadge meta={macro.freshness} />
        </div>
      ) : null}
    </div>
  );
}
