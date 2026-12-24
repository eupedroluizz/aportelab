'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { SparklineSvg } from '@/components/charts/SparklineSvg';
import { buildSparklineValues } from '@/components/charts/sparkline-data';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { PositionSnapshot } from '@/lib/finance/contracts';
import type { MarketQuotesMap } from '@/lib/market/contracts';

export interface PositionsTableProps {
  positions: PositionSnapshot[];
  quotes?: MarketQuotesMap;
  assetNames?: Record<string, string>;
  emptyMessage?: string;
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
}: PositionsTableProps) {
  const router = useRouter();
  const isMobile = useIsMobile();

  const sparklines = React.useMemo(() => {
    const map: Record<string, number[]> = {};
    for (const position of positions) {
      const quote = quotes?.[position.ticker];
      map[position.ticker] = buildSparklineValues({
        price: quote?.price ?? position.currentPrice,
        previousClose: quote?.previousClose,
        changePct: quote?.changePct,
        seed: position.ticker,
      });
    }
    return map;
  }, [positions, quotes]);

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

  if (isMobile) {
    return (
      <div data-testid="positions-cards" className="grid grid-cols-1 gap-3">
        {positions.map((position) => {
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
                    <Badge variant="muted">{position.assetClass}</Badge>
                  </div>
                  {name ? (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {name}
                    </p>
                  ) : null}
                </div>
                <SparklineSvg
                  values={sparklines[position.ticker] ?? []}
                  width={72}
                  height={24}
                  className="shrink-0"
                  ariaLabel={`Mini tendência de ${position.ticker}`}
                />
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
                    sensitive={false}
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
    );
  }

  return (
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
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Retorno Total
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">YoC</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Peso Real vs Meta %
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Tendência
            </th>
          </tr>
        </thead>
        <tbody>
          {positions.map((position) => {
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
                  <Badge variant="muted">{position.assetClass}</Badge>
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
                    sensitive={false}
                  />
                </td>
                <td className="px-3 py-2.5 text-right">
                  <MoneyValue value={position.marketValue} kind="currency" />
                </td>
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
                      sensitive={false}
                      showSign
                    />
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right">
                  <MoneyValue
                    value={position.yieldOnCostPct}
                    kind="percent"
                    sensitive={false}
                  />
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  <MoneyValue
                    value={position.actualWeightPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                  />
                  <span className="mx-1 text-muted-foreground">/</span>
                  <MoneyValue
                    value={position.targetWeightPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="text-muted-foreground"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge status={position.valuation.status} />
                </td>
                <td className="px-3 py-2.5 text-right">
                  <SparklineSvg
                    values={sparklines[position.ticker] ?? []}
                    width={88}
                    height={26}
                    className="ml-auto"
                    ariaLabel={`Mini tendência de ${position.ticker}`}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
