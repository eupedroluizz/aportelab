'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Decimal from 'decimal.js';
import { X } from 'lucide-react';

import {
  buildSparklineValues,
  getChangePctFromQuote,
} from '@/components/charts/sparkline-data';
import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PositionSnapshot } from '@/lib/finance/contracts';
import type { MarketQuotesMap } from '@/lib/market/contracts';

export interface PositionsTableProps {
  positions: PositionSnapshot[];
  quotes?: MarketQuotesMap;
  assetNames?: Record<string, string>;
  emptyMessage?: string;
  showFilters?: boolean;
}

type HoldingFilter = 'ALL' | 'HELD' | 'ZERO';
type PositionClassFilter =
  | 'ALL'
  | 'STOCK'
  | 'FII'
  | 'ETF'
  | 'BDR'
  | 'FIXED_INCOME'
  | 'FUND'
  | 'CRYPTO'
  | 'INTERNATIONAL';
type PositionSortKey =
  | 'ticker'
  | 'marketValue'
  | 'totalReturnPct'
  | 'actualWeightPct';

const toolbarSelectClass =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:w-auto';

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

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const query = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  return isMobile;
}

function returnToneClass(value: string | null | undefined): string {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric) || numeric === 0) return 'text-muted-foreground';
  return numeric > 0 ? 'text-positive' : 'text-negative';
}

export function PositionsTable({
  positions,
  quotes,
  assetNames,
  emptyMessage = 'Nenhuma posição cadastrada na carteira.',
  showFilters = true,
}: PositionsTableProps) {
  const router = useRouter();
  const isMobile = useIsMobile();
  const [holdingFilter, setHoldingFilter] = React.useState<HoldingFilter>('ALL');
  const [classFilter, setClassFilter] =
    React.useState<PositionClassFilter>('ALL');
  const [sortBy, setSortBy] = React.useState<PositionSortKey>('ticker');

  const sparklines = React.useMemo(() => {
    const map: Record<string, number[]> = {};
    for (const position of positions) {
      const quote = quotes?.[position.ticker];
      const changePct = quote?.changePct ?? null;
      // Build honest 2-point sparkline for daily variation display
      map[position.ticker] = buildSparklineValues({
        price: quote?.price ?? position.currentPrice,
        previousClose: quote?.previousClose,
        changePct,
        points: 2,
      });
    }
    return map;
  }, [positions, quotes]);

  // Build a map of daily change percentages from quotes for honest indicators
  const dailyChanges = React.useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const position of positions) {
      const quote = quotes?.[position.ticker];
      const change = getChangePctFromQuote(quote?.changePct);
      map[position.ticker] = change;
    }
    return map;
  }, [positions, quotes]);

  const hasActiveFilters =
    showFilters && (holdingFilter !== 'ALL' || classFilter !== 'ALL');

  // Helper to get the tone class for a change value
  const getChangeTone = (change: number | null | undefined): string => {
    if (change === null || change === undefined) return 'text-muted-foreground';
    return change > 0 ? 'text-positive' : change < 0 ? 'text-negative' : 'text-muted-foreground';
  };

  // Helper to format daily variation display
  const formatDailyChange = (position: PositionSnapshot) => {
    const change = dailyChanges[position.ticker];
    if (change === null || change === undefined) {
      return <span className="text-muted-foreground">—</span>;
    }
    const numericChange = Number(change);
    const tone = numericChange > 0 ? 'positive' : numericChange < 0 ? 'negative' : 'neutral';
    const ArrowIcon = numericChange > 0 ? '▲' : numericChange < 0 ? '▼' : '';
    return (
      <span
        className={cn(
          'flex items-center gap-0.5 text-xs font-medium',
          tone === 'positive' && 'text-positive',
          tone === 'negative' && 'text-negative',
          tone === 'neutral' && 'text-muted-foreground',
        )}
      >
        {ArrowIcon}
        <MoneyValue
          value={numericChange}
          kind="percent"
          sensitive={true}
          showSign
        />
      </span>
    );
  };

  const visiblePositions = React.useMemo(() => {
    if (!showFilters) return positions;

    const filtered = positions.filter((position) => {
      if (holdingFilter !== 'ALL') {
        const qty = parseDecimalSafe(position.qty) ?? new Decimal(0);
        if (holdingFilter === 'HELD' && !qty.gt(0)) return false;
        if (holdingFilter === 'ZERO' && !qty.lte(0)) return false;
      }

      if (classFilter !== 'ALL') {
        if (position.assetClass !== classFilter) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (sortBy === 'marketValue') {
        diff = compareDescDecimal(a.marketValue, b.marketValue);
      } else if (sortBy === 'totalReturnPct') {
        diff = compareDescDecimal(a.totalReturnPct, b.totalReturnPct);
      } else if (sortBy === 'actualWeightPct') {
        diff = compareDescDecimal(a.actualWeightPct, b.actualWeightPct);
      }
      if (diff !== 0) return diff;
      return a.ticker.localeCompare(b.ticker, 'pt-BR');
    });
  }, [positions, showFilters, holdingFilter, classFilter, sortBy]);

  const clearFilters = React.useCallback(() => {
    setHoldingFilter('ALL');
    setClassFilter('ALL');
  }, []);

  if (positions.length === 0) {
    return (
      <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-border bg-surface/60 p-6 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  const openAsset = (ticker: string) => {
    router.push(`/ativos/${encodeURIComponent(ticker)}`);
  };

  const toolbar = showFilters ? (
    <div
      role="region"
      aria-label="Filtros e ordenação das posições"
      className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
    >
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div>
          <label htmlFor="positions-holding-filter" className="sr-only">
            Filtrar por situação da posição
          </label>
          <select
            id="positions-holding-filter"
            data-testid="positions-holding-filter"
            aria-label="Filtrar por situação da posição"
            value={holdingFilter}
            onChange={(event) =>
              setHoldingFilter(event.target.value as HoldingFilter)
            }
            className={toolbarSelectClass}
          >
            <option value="ALL">Todas</option>
            <option value="HELD">Comprados (Qtd &gt; 0)</option>
            <option value="ZERO">Sem posição</option>
          </select>
        </div>

        <div>
          <label htmlFor="positions-class-filter" className="sr-only">
            Filtrar por classe de ativo
          </label>
          <select
            id="positions-class-filter"
            data-testid="positions-class-filter"
            aria-label="Filtrar por classe de ativo"
            value={classFilter}
            onChange={(event) =>
              setClassFilter(event.target.value as PositionClassFilter)
            }
            className={toolbarSelectClass}
          >
            <option value="ALL">Todas as classes</option>
            <option value="STOCK">Ações</option>
            <option value="FII">FIIs</option>
            <option value="ETF">ETFs</option>
            <option value="BDR">BDRs</option>
            <option value="FIXED_INCOME">Renda Fixa</option>
            <option value="FUND">Fundo</option>
            <option value="CRYPTO">Cripto</option>
            <option value="INTERNATIONAL">Exterior</option>
          </select>
        </div>

        {hasActiveFilters && visiblePositions.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="positions-clear-filters-btn"
            onClick={clearFilters}
            className="justify-center sm:justify-start"
          >
            <X aria-hidden="true" className="size-3.5" />
            Limpar filtros
          </Button>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <label
          htmlFor="positions-sort-select"
          className="shrink-0 text-xs text-muted-foreground"
        >
          Ordenar:
        </label>
        <select
          id="positions-sort-select"
          data-testid="positions-sort-select"
          aria-label="Ordenar posições"
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value as PositionSortKey)}
          className={toolbarSelectClass}
        >
          <option value="ticker">Ticker (A-Z)</option>
          <option value="marketValue">Valor de Mercado</option>
          <option value="totalReturnPct">Retorno %</option>
          <option value="actualWeightPct">Peso Real %</option>
        </select>
      </div>
    </div>
  ) : null;

  const emptyFiltered = (
    <div
      data-testid="positions-filter-empty"
      className="flex min-h-32 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface/60 p-6 text-center text-sm text-muted-foreground"
    >
      <p>Nenhuma posição corresponde aos filtros selecionados.</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="positions-clear-filters-btn"
        onClick={clearFilters}
      >
        Limpar filtros
      </Button>
    </div>
  );

  if (isMobile) {
    return (
      <div className="space-y-3">
        {toolbar}
        {visiblePositions.length === 0 ? (
          emptyFiltered
        ) : (
          <div data-testid="positions-cards" className="grid grid-cols-1 gap-3">
            {visiblePositions.map((position) => {
              const href = `/ativos/${encodeURIComponent(position.ticker)}`;
              const name = assetNames?.[position.assetId];
              return (
                <Link
                  key={position.assetId}
                  href={href}
                  data-testid={`asset-row-${position.ticker}`}
                  className="block rounded-xl border border-border bg-surface p-4 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tracking-tight text-foreground">
                          {position.ticker}
                        </span>
                        <Badge variant="muted">
                          {ASSET_CLASS_LABELS[position.assetClass]}
                        </Badge>
                      </div>
                      {name ? (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {name}
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={getChangeTone(dailyChanges[position.ticker])}
                      aria-label={`Variação de ${position.ticker}`}
                    >
                      {formatDailyChange(position)}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <p className="text-muted-foreground">Qtd</p>
                      <MoneyValue
                        value={position.qty}
                        kind="quantity"
                        className="font-medium text-foreground"
                      />
                    </div>
                    <div>
                      <p className="text-muted-foreground">PM</p>
                      <MoneyValue
                        value={position.averagePrice}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                    </div>
                    <div>
                      <p className="text-muted-foreground">Cotação pública</p>
                      <MoneyValue
                        value={position.currentPrice}
                        kind="currency"
                        sensitive={
                          position.assetClass === 'FIXED_INCOME' ||
                          position.assetClass === 'FUND'
                        }
                        className="font-medium text-foreground"
                      />
                    </div>
                    <div>
                      <p className="text-muted-foreground">Valor de Mercado</p>
                      <MoneyValue
                        value={position.marketValue}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                    </div>
                    {position.currency === 'USD' || position.assetClass === 'INTERNATIONAL' ? (
                      <div>
                        <p className="text-muted-foreground">Valor nativo (US$)</p>
                        <MoneyValue
                          value={position.nativeCurrentValue ?? position.marketValue}
                          currency="USD"
                          kind="currency"
                          className="font-medium text-foreground"
                        />
                      </div>
                    ) : null}
                    <div>
                      <p className="text-muted-foreground">Retorno Total</p>
                      <span className="flex flex-wrap items-baseline gap-1">
                        <MoneyValue
                          value={position.totalReturnAmount}
                          kind="currency"
                          showSign
                          className={cn(
                            'font-medium',
                            returnToneClass(position.totalReturnAmount),
                          )}
                        />
                        <MoneyValue
                          value={position.totalReturnPct}
                          kind="percent"
                          sensitive={false}
                          showSign
                          className={cn(
                            'text-[11px]',
                            returnToneClass(position.totalReturnPct),
                          )}
                        />
                      </span>
                    </div>
                    <div>
                      <p className="text-muted-foreground">YoC</p>
                      <MoneyValue
                        value={position.yieldOnCostPct}
                        kind="percent"
                        sensitive={false}
                        className="font-medium text-foreground"
                      />
                    </div>
                    <div>
                      <p className="text-muted-foreground">Peso Real vs Meta</p>
                      <span className="flex flex-wrap items-baseline gap-1 text-foreground">
                        <MoneyValue
                          value={position.actualWeightPct}
                          kind="percent"
                          sensitive={false}
                          minimumFractionDigits={1}
                          maximumFractionDigits={1}
                        />
                        <span className="text-muted-foreground">/</span>
                        <MoneyValue
                          value={position.targetWeightPct}
                          kind="percent"
                          sensitive={false}
                          minimumFractionDigits={1}
                          maximumFractionDigits={1}
                        />
                      </span>
                    </div>
                    <div className="flex items-end">
                      <StatusBadge status={position.valuation.status} />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {toolbar}
      {visiblePositions.length === 0 ? (
        emptyFiltered
      ) : (
        <div
          data-testid="positions-table"
          className="overflow-x-auto rounded-xl border border-border bg-surface"
        >
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2.5 font-medium">Ticker</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Classe</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Qtd</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">PM</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Cotação pública
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Valor de Mercado
                </th>
                {positions.some(
                  (p) =>
                    p.currency === 'USD' || p.assetClass === 'INTERNATIONAL',
                ) ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Valor Nativo (US$)
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Retorno Total
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">YoC</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Peso Real vs Meta %
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Variação do Dia
                </th>
              </tr>
            </thead>
            <tbody>
              {visiblePositions.map((position) => {
                const name = assetNames?.[position.assetId];
                return (
                  <tr
                    key={position.assetId}
                    role="link"
                    tabIndex={0}
                    aria-label={`Abrir detalhes de ${position.ticker}`}
                    data-testid={`asset-row-${position.ticker}`}
                    onClick={() => openAsset(position.ticker)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openAsset(position.ticker);
                      }
                    }}
                    className="cursor-pointer border-b border-border last:border-b-0 hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-none"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-semibold tracking-tight text-foreground">
                        {position.ticker}
                      </div>
                      {name ? (
                        <div className="max-w-[180px] truncate text-xs text-muted-foreground">
                          {name}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[position.assetClass]}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={position.qty} kind="quantity" />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={position.averagePrice} kind="currency" />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={position.currentPrice}
                        kind="currency"
                        sensitive={
                          position.assetClass === 'FIXED_INCOME' ||
                          position.assetClass === 'FUND'
                        }
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={position.marketValue} kind="currency" />
                    </td>
                    {positions.some(
                      (p) =>
                        p.currency === 'USD' ||
                        p.assetClass === 'INTERNATIONAL',
                    ) ? (
                      <td className="px-3 py-2.5 text-right">
                        {position.currency === 'USD' ||
                        position.assetClass === 'INTERNATIONAL' ? (
                          <MoneyValue
                            value={position.nativeCurrentValue}
                            currency="USD"
                            kind="currency"
                            className="font-medium text-foreground"
                          />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    ) : null}
                    <td className="px-3 py-2.5 text-right">
                      <div
                        className={cn(
                          'font-medium',
                          returnToneClass(position.totalReturnAmount),
                        )}
                      >
                        <MoneyValue
                          value={position.totalReturnAmount}
                          kind="currency"
                          showSign
                        />
                      </div>
                      <div
                        className={cn(
                          'text-xs',
                          returnToneClass(position.totalReturnPct),
                        )}
                      >
                        <MoneyValue
                          value={position.totalReturnPct}
                          kind="percent"
                          sensitive={true}
                          showSign
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={position.yieldOnCostPct}
                        kind="percent"
                        sensitive={true}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <MoneyValue
                        value={position.actualWeightPct}
                        kind="percent"
                        sensitive={true}
                        minimumFractionDigits={1}
                        maximumFractionDigits={1}
                      />
                      <span className="mx-1 text-muted-foreground">/</span>
                      <MoneyValue
                        value={position.targetWeightPct}
                        kind="percent"
                        sensitive={true}
                        minimumFractionDigits={1}
                        maximumFractionDigits={1}
                        className="text-muted-foreground"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={position.valuation.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={getChangeTone(dailyChanges[position.ticker])}
                        aria-label={`Variação de ${position.ticker}`}
                      >
                        {formatDailyChange(position)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
