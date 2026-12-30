'use client';

import Link from 'next/link';

import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { parseDecimalSafe, type WalletColumnKey, type WalletRow } from './wallet-helpers';

interface WalletTableViewProps {
  visibleRows: WalletRow[];
  showColumn: (key: WalletColumnKey) => boolean;
  zenMode: boolean;
}

export function WalletTableView({ visibleRows, showColumn, zenMode }: WalletTableViewProps) {
  return (
        <div
          data-testid="wallet-list"
          data-layout="table"
          className="overflow-x-auto min-w-full rounded-xl border border-border bg-popover"
        >
          <table className="w-full min-w-max border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] text-muted-foreground">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Ativo
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Qtd
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Valor de Mercado
                </th>
                {visibleRows.some(
                  (row) =>
                    row.snapshot.currency === 'USD' ||
                    row.snapshot.assetClass === 'INTERNATIONAL',
                ) ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Valor Nativo (US$)
                  </th>
                ) : null}
                {showColumn('averagePrice') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Preço Médio
                  </th>
                ) : null}
                {showColumn('currentPrice') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Cotação
                  </th>
                ) : null}
                {showColumn('unrealizedPnL') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Lucro/Prejuízo
                  </th>
                ) : null}
                {showColumn('yoc') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    YoC
                  </th>
                ) : null}
                {showColumn('dividends') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Proventos
                  </th>
                ) : null}
                {showColumn('weightVsTarget') ? (
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Peso Real × Meta
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Progresso da Meta
                </th>
                {showColumn('ceilingStatus') ? (
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">
                    Status vs. Teto
                  </th>
                ) : null}
                {showColumn('sector') ? (
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">
                    Setor
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => (
                <tr
                  key={snapshot.assetId}
                  data-testid={`wallet-asset-row-${snapshot.ticker}`}
                  className="border-b border-border-subtle last:border-b-0 hover:bg-muted/40"
                >
                  <td className="px-3 py-2.5">
                    <Link
                      href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                      className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {snapshot.ticker}
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[snapshot.assetClass]}
                      </Badge>
                      {inWatchlist ? <Badge variant="muted">Radar</Badge> : null}
                    </Link>
                    {name ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <MoneyValue
                      value={snapshot.qty}
                      kind="quantity"
                      className="font-medium text-foreground"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <MoneyValue
                      value={snapshot.marketValue}
                      className="font-medium text-foreground"
                    />
                  </td>
                  {visibleRows.some(
                    (row) =>
                      row.snapshot.currency === 'USD' ||
                      row.snapshot.assetClass === 'INTERNATIONAL',
                  ) ? (
                    <td className="px-3 py-2.5 text-right">
                      {snapshot.currency === 'USD' ||
                      snapshot.assetClass === 'INTERNATIONAL' ? (
                        zenMode ? (
                          <span className="text-xs font-medium text-foreground">
                            US$ •••••
                          </span>
                        ) : (
                          <MoneyValue
                            value={snapshot.nativeCurrentValue}
                            currency="USD"
                            kind="currency"
                            className="text-xs font-medium text-foreground"
                          />
                        )
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  ) : null}
                  {showColumn('averagePrice') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={snapshot.averagePrice} />
                    </td>
                  ) : null}
                  {showColumn('currentPrice') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.currentPrice}
                        sensitive={
                          snapshot.assetClass === 'FIXED_INCOME' ||
                          snapshot.assetClass === 'FUND'
                        }
                      />
                    </td>
                  ) : null}
                  {showColumn('unrealizedPnL') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.unrealizedPnL}
                        showSign
                        className={
                          parseDecimalSafe(snapshot.unrealizedPnL)?.gte(0)
                            ? 'text-positive'
                            : 'text-negative'
                        }
                      />
                    </td>
                  ) : null}
                  {showColumn('yoc') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.yieldOnCostPct}
                        kind="percent"
                        sensitive={true}
                        placeholder="—"
                      />
                    </td>
                  ) : null}
                  {showColumn('dividends') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue value={snapshot.netDividendsReceived} />
                    </td>
                  ) : null}
                  {showColumn('weightVsTarget') ? (
                    <td className="px-3 py-2.5 text-right">
                      <MoneyValue
                        value={snapshot.actualWeightPct}
                        kind="percent"
                        sensitive={true}
                        minimumFractionDigits={1}
                        maximumFractionDigits={1}
                      />
                      <span className="text-muted-foreground"> / </span>
                      <MoneyValue
                        value={snapshot.targetWeightPct}
                        kind="percent"
                        sensitive={true}
                        minimumFractionDigits={1}
                        maximumFractionDigits={1}
                      />
                    </td>
                  ) : null}
                  <td className="px-3 py-2.5 text-right">
                    <MoneyValue
                      value={snapshot.goalProgressPct}
                      kind="percent"
                      sensitive={true}
                      minimumFractionDigits={1}
                      maximumFractionDigits={1}
                      className="font-medium text-foreground"
                    />
                  </td>
                  {showColumn('ceilingStatus') ? (
                    <td className="px-3 py-2.5">
                      <StatusBadge status={snapshot.valuation.status} />
                    </td>
                  ) : null}
                  {showColumn('sector') ? (
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {sector || '—'}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
  );
}
