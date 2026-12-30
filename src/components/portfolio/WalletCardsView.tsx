'use client';

import Link from 'next/link';

import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  clampPctDecimal,
  parseDecimalSafe,
  type WalletColumnKey,
  type WalletRow,
} from './wallet-helpers';

interface WalletCardsViewProps {
  layout: string;
  visibleRows: WalletRow[];
  showColumn: (key: WalletColumnKey) => boolean;
  zenMode: boolean;
}

export function WalletCardsView({ layout, visibleRows, showColumn, zenMode }: WalletCardsViewProps) {
  if (layout === 'grid') {
    return (
        <div
          data-testid="wallet-list"
          data-layout="grid"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => {
            const goalProgress = clampPctDecimal(snapshot.goalProgressPct);
            return (
              <Link
                key={snapshot.assetId}
                href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                data-testid={`wallet-asset-row-${snapshot.ticker}`}
                className="block min-w-0 rounded-xl border border-border bg-popover p-3 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold tracking-tight text-foreground">
                        {snapshot.ticker}
                      </span>
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[snapshot.assetClass]}
                      </Badge>
                      {inWatchlist ? <Badge variant="muted">Radar</Badge> : null}
                    </div>
                    {name ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                  </div>
                  {showColumn('ceilingStatus') ? (
                    <StatusBadge status={snapshot.valuation.status} />
                  ) : null}
                </div>

                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Qtd</dt>
                    <dd>
                      <MoneyValue
                        value={snapshot.qty}
                        kind="quantity"
                        className="font-medium text-foreground"
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      Valor de Mercado
                    </dt>
                    <dd>
                      <MoneyValue
                        value={snapshot.marketValue}
                        className="font-medium text-foreground"
                      />
                    </dd>
                  </div>
                  {snapshot.currency === 'USD' || snapshot.assetClass === 'INTERNATIONAL' ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Valor nativo (US$)
                      </dt>
                      <dd>
                        {zenMode ? (
                          <span className="font-medium text-foreground">US$ •••••</span>
                        ) : (
                          <MoneyValue
                            value={snapshot.nativeCurrentValue ?? snapshot.marketValue}
                            currency="USD"
                            kind="currency"
                            className="font-medium text-foreground"
                          />
                        )}
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('averagePrice') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Preço Médio
                      </dt>
                      <dd>
                        <MoneyValue value={snapshot.averagePrice} />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('currentPrice') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Cotação
                      </dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.currentPrice}
                          sensitive={
                            snapshot.assetClass === 'FIXED_INCOME' ||
                            snapshot.assetClass === 'FUND'
                          }
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('unrealizedPnL') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Lucro/Prejuízo
                      </dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.unrealizedPnL}
                          showSign
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('yoc') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">YoC</dt>
                      <dd>
                        <MoneyValue
                          value={snapshot.yieldOnCostPct}
                          kind="percent"
                          sensitive={true}
                          placeholder="—"
                        />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('dividends') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Proventos
                      </dt>
                      <dd>
                        <MoneyValue value={snapshot.netDividendsReceived} />
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('weightVsTarget') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Peso Real × Meta
                      </dt>
                      <dd>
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
                      </dd>
                    </div>
                  ) : null}
                  {showColumn('sector') ? (
                    <div>
                      <dt className="text-[11px] text-muted-foreground">
                        Setor
                      </dt>
                      <dd className="truncate">{sector || '—'}</dd>
                    </div>
                  ) : null}
                </dl>

                <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-muted-foreground">Meta</span>
                  <MoneyValue
                    value={snapshot.goalProgressPct}
                    kind="percent"
                    sensitive={true}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-medium text-foreground"
                  />
                </div>
                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${snapshot.ticker}`}
                  className="mt-1 h-1.5"
                />
              </Link>
            );
          })}
        </div>
    );
  }
  return (
        <div
          data-testid="wallet-list"
          data-layout="cards"
          className="grid grid-cols-1 gap-3 lg:grid-cols-2"
        >
          {visibleRows.map(({ snapshot, name, sector, inWatchlist }) => {
            const goalProgress = clampPctDecimal(snapshot.goalProgressPct);
            const unrealized = parseDecimalSafe(snapshot.unrealizedPnL);
            return (
              <Link
                key={snapshot.assetId}
                href={`/ativos/${encodeURIComponent(snapshot.ticker)}`}
                data-testid={`wallet-asset-row-${snapshot.ticker}`}
                className="block min-w-0 rounded-xl border border-border bg-popover p-4 transition-colors outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold tracking-tight text-foreground">
                        {snapshot.ticker}
                      </span>
                      <Badge variant="muted">
                        {ASSET_CLASS_LABELS[snapshot.assetClass]}
                      </Badge>
                      {inWatchlist ? <Badge variant="muted">Radar</Badge> : null}
                    </div>
                    {name ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {name}
                      </p>
                    ) : null}
                    {sector && showColumn('sector') ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Setor: {sector}
                      </p>
                    ) : null}
                  </div>
                  {showColumn('ceilingStatus') ? (
                    <StatusBadge status={snapshot.valuation.status} />
                  ) : null}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-muted-foreground">Qtd</p>
                    <MoneyValue
                      value={snapshot.qty}
                      kind="quantity"
                      className="font-medium text-foreground"
                    />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Valor de Mercado</p>
                    <MoneyValue
                      value={snapshot.marketValue}
                      kind="currency"
                      className="font-medium text-foreground"
                    />
                  </div>
                  {snapshot.currency === 'USD' || snapshot.assetClass === 'INTERNATIONAL' ? (
                    <div>
                      <p className="text-muted-foreground">Valor nativo (US$)</p>
                      {zenMode ? (
                        <span className="font-medium text-foreground">US$ •••••</span>
                      ) : (
                        <MoneyValue
                          value={snapshot.nativeCurrentValue ?? snapshot.marketValue}
                          currency="USD"
                          kind="currency"
                          className="font-medium text-foreground"
                        />
                      )}
                    </div>
                  ) : null}
                  <div>
                    <p className="text-muted-foreground">Progresso da Meta</p>
                    <MoneyValue
                      value={snapshot.goalProgressPct}
                      kind="percent"
                      sensitive={true}
                      minimumFractionDigits={1}
                      maximumFractionDigits={1}
                      className="font-medium text-foreground"
                    />
                  </div>
                  {showColumn('averagePrice') ? (
                    <div>
                      <p className="text-muted-foreground">Preço Médio</p>
                      <MoneyValue
                        value={snapshot.averagePrice}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('currentPrice') ? (
                    <div>
                      <p className="text-muted-foreground">Cotação pública</p>
                      <MoneyValue
                        value={snapshot.currentPrice}
                        kind="currency"
                        sensitive={
                          snapshot.assetClass === 'FIXED_INCOME' ||
                          snapshot.assetClass === 'FUND'
                        }
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('unrealizedPnL') ? (
                    <div>
                      <p className="text-muted-foreground">Lucro/Prejuízo</p>
                      <MoneyValue
                        value={snapshot.unrealizedPnL}
                        kind="currency"
                        showSign
                        className={
                          unrealized?.gte(0)
                            ? 'font-medium text-positive'
                            : 'font-medium text-negative'
                        }
                      />
                    </div>
                  ) : null}
                  {showColumn('yoc') ? (
                    <div>
                      <p className="text-muted-foreground">YoC</p>
                      <MoneyValue
                        value={snapshot.yieldOnCostPct}
                        kind="percent"
                        sensitive={true}
                        placeholder="—"
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('dividends') ? (
                    <div>
                      <p className="text-muted-foreground">Proventos</p>
                      <MoneyValue
                        value={snapshot.netDividendsReceived}
                        kind="currency"
                        className="font-medium text-foreground"
                      />
                    </div>
                  ) : null}
                  {showColumn('weightVsTarget') ? (
                    <div>
                      <p className="text-muted-foreground">
                        Peso Real × Meta
                      </p>
                      <span className="font-medium text-foreground">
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
                      </span>
                    </div>
                  ) : null}
                </div>

                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${snapshot.ticker}`}
                  className="mt-3 h-1.5"
                />
              </Link>
            );
          })}
        </div>
  );
}
