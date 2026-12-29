'use client';

import * as React from 'react';
import { Activity, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  DataFreshnessMeta,
  MacroIndicatorValue,
  MacroSnapshot,
  MarketContext,
} from '@/lib/market/contracts';
import { cn } from '@/lib/utils';

export interface MacroPanelProps {
  macro: MacroSnapshot | null;
  context?: MarketContext;
  freshness?: DataFreshnessMeta | null;
  isLoading?: boolean;
  error?: string | null;
  onRefresh: () => void;
}

const MACRO_UNITS: Record<
  MacroIndicatorValue['unit'],
  { kind: 'plain' | 'currency' | 'percent'; digits: number }
> = {
  POINTS: { kind: 'plain', digits: 2 },
  BRL: { kind: 'currency', digits: 2 },
  PCT_AA: { kind: 'percent', digits: 2 },
  PCT_MONTHLY: { kind: 'percent', digits: 2 },
  PCT_12M: { kind: 'percent', digits: 2 },
};

function MacroValue({
  indicator,
  testIdPrefix,
}: {
  indicator: MacroIndicatorValue;
  testIdPrefix: string;
}) {
  const unit = MACRO_UNITS[indicator.unit];
  return (
    <div
      data-testid={`${testIdPrefix}-${indicator.symbol.replace(/[^A-Z0-9]/gi, '').toLowerCase()}`}
      className="rounded-lg border border-border bg-surface/60 p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          {indicator.symbol === 'IFIX' && indicator.isProxy
            ? 'XFIX11 (Proxy IFIX)'
            : indicator.label}
        </p>
        {indicator.isProxy ? (
          <span
            className="rounded-full border border-warning/30 bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning"
            title={indicator.proxyLabel ?? 'Indicador proxy'}
          >
            Proxy
          </span>
        ) : null}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-2">
        <MoneyValue
          value={indicator.value}
          kind={unit.kind}
          sensitive={false}
          minimumFractionDigits={unit.kind === 'percent' ? 2 : unit.digits}
          maximumFractionDigits={unit.digits}
          className="text-lg font-semibold tracking-tight"
        />
        {indicator.changePct !== null &&
        indicator.changePct !== undefined ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 text-xs font-medium tabular-nums',
              Number(indicator.changePct) > 0
                ? 'text-positive'
                : Number(indicator.changePct) < 0
                  ? 'text-negative'
                  : 'text-muted-foreground',
            )}
          >
            {Number(indicator.changePct) >= 0 ? (
              <TrendingUp aria-hidden="true" className="size-3" />
            ) : (
              <TrendingDown aria-hidden="true" className="size-3" />
            )}
            <MoneyValue
              value={indicator.changePct}
              kind="percent"
              sensitive={false}
              showSign
            />
          </span>
        ) : null}
      </div>
      {indicator.isProxy ? (
        <p className="mt-1 text-[11px] leading-snug text-warning">
          {indicator.proxyLabel ?? 'Proxy explícito (não é o índice oficial)'}
        </p>
      ) : null}
      {indicator.referenceDate ? (
        <p className="mt-1 text-[11px] text-muted-foreground">
          Ref.: {indicator.referenceDate}
        </p>
      ) : null}
    </div>
  );
}

/**
 * RF-01 — Complete macro indicator grid with freshness badge and manual
 * refresh. Public market data is never masked by Zen Mode.
 */
export function MacroPanel({
  macro,
  context,
  freshness,
  isLoading = false,
  error = null,
  onRefresh,
}: MacroPanelProps) {
  const snapshot = macro ?? context?.macro ?? null;
  const indicators = React.useMemo<MacroIndicatorValue[]>(() => {
    if (!snapshot) return [];
    return [
      snapshot.ibov,
      snapshot.ifix,
      snapshot.sp500,
      snapshot.usdBrl,
      snapshot.selic,
      snapshot.cdi,
      snapshot.ipcaMonthly,
      snapshot.ipca12m,
    ];
  }, [snapshot]);

  const meta = snapshot?.freshness ?? freshness ?? null;

  return (
    <section
      data-testid="macro-panel"
      aria-labelledby="macro-panel-title"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity aria-hidden="true" className="size-4 text-primary" />
          <h2
            id="macro-panel-title"
            className="text-sm font-semibold tracking-tight text-foreground"
          >
            Painel Macro
          </h2>
          {meta ? <FreshnessBadge meta={meta} /> : null}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="macro-refresh-button"
          onClick={onRefresh}
          disabled={isLoading}
        >
          <RefreshCw
            aria-hidden="true"
            className={cn('size-4', isLoading && 'animate-spin')}
          />
          Atualizar
        </Button>
      </div>

      {isLoading && indicators.length === 0 ? (
        <div
          data-testid="macro-loading"
          className="grid grid-cols-2 gap-3 md:grid-cols-4"
        >
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-[88px] rounded-lg" />
          ))}
        </div>
      ) : error && indicators.length === 0 ? (
        <EmptyState
          data-testid="macro-error"
          title="Não foi possível carregar os indicadores macro"
          description={error}
          icon={Activity}
          action={
            <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
              Tentar novamente
            </Button>
          }
        />
      ) : indicators.length === 0 ? (
        <EmptyState
          data-testid="macro-empty"
          title="Indicadores macro indisponíveis"
          description="Use o botão Atualizar para buscar os indicadores de mercado."
          icon={Activity}
          action={
            <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
              Atualizar agora
            </Button>
          }
        />
      ) : (
        <Card>
          <CardHeader className="sr-only">
            <CardTitle>Indicadores de mercado</CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {indicators.map((indicator) => (
                <MacroValue
                  key={indicator.symbol}
                  indicator={indicator}
                  testIdPrefix="macro-item"
                />
              ))}
            </div>
            {error ? (
              <p role="status" className="mt-3 text-xs text-warning">
                {error}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
