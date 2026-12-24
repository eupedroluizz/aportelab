'use client';

import * as React from 'react';
import { AlertTriangle, CircleCheck, Info } from 'lucide-react';

import type { DataFreshnessMeta } from '@/lib/market/contracts';
import { cn } from '@/lib/utils';

export interface FreshnessBadgeProps {
  meta: DataFreshnessMeta;
  className?: string;
  showIcon?: boolean;
}

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Renders `DataFreshnessMeta` as an explicit, screen-reader friendly status:
 * live timestamp, stale offline-cache warning, demo/manual notice, or an
 * explicit provider label (including proxy notes).
 */
export function FreshnessBadge({
  meta,
  className,
  showIcon = true,
}: FreshnessBadgeProps) {
  const fetchedAt = new Date(meta.fetchedAt);
  const isValidDate = !Number.isNaN(fetchedAt.getTime());
  const safeFetchedAt = isValidDate ? fetchedAt : new Date(0);

  let label: string;
  let tone: 'positive' | 'warning' | 'neutral';
  let Icon = Info;

  if (meta.label) {
    label = meta.label;
    tone = meta.isStale ? 'warning' : 'neutral';
    Icon = meta.isStale ? AlertTriangle : Info;
  } else if (!isValidDate) {
    label = 'Data de atualização indisponível';
    tone = 'warning';
    Icon = AlertTriangle;
  } else if (meta.isStale) {
    label = `Fechamento de ${dateFormatter.format(safeFetchedAt)} (cache offline)`;
    tone = 'warning';
    Icon = AlertTriangle;
  } else if (meta.source === 'DEMO_FIXTURE') {
    label = 'Dados demo';
    tone = 'neutral';
    Icon = Info;
  } else if (meta.source === 'MANUAL_OVERRIDE') {
    label = 'Valor manual';
    tone = 'neutral';
    Icon = Info;
  } else if (meta.source === 'ETL_SNAPSHOT') {
    label = `Fechamento de ${dateFormatter.format(safeFetchedAt)}`;
    tone = 'neutral';
    Icon = Info;
  } else if (meta.source === 'CACHE_EDGE') {
    label = `Cache de ${timeFormatter.format(safeFetchedAt)}`;
    tone = 'neutral';
    Icon = Info;
  } else {
    label = `Atualizado em ${timeFormatter.format(safeFetchedAt)}`;
    tone = 'positive';
    Icon = CircleCheck;
  }

  return (
    <span
      role="status"
      data-testid="freshness-badge"
      data-source={meta.source}
      data-stale={meta.isStale ? 'true' : 'false'}
      suppressHydrationWarning
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        tone === 'positive' && 'border-positive/30 bg-positive-bg text-positive',
        tone === 'warning' && 'border-warning/30 bg-warning-bg text-warning',
        tone === 'neutral' && 'border-border bg-muted text-muted-foreground',
        className,
      )}
    >
      {showIcon ? <Icon aria-hidden="true" className="size-3 shrink-0" /> : null}
      <span>{label}</span>
    </span>
  );
}
