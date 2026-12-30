'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { RefreshCw } from 'lucide-react';

import { DividendCalendar } from '@/components/calendar/DividendCalendar';
import { type DividendCalendarEntry } from '@/components/calendar/dividend-estimates';
import { AssetHistoryChart } from '@/components/charts/AssetHistoryChart';
import { LightweightAssetChart } from '@/components/charts/LightweightAssetChart';
import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { ChartSkeleton } from '@/components/shared/Skeletons';
import { formatCivilDateShort } from '@/components/charts/chart-format';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { type AssetConfig, type DividendEvent, type Order } from '@/lib/domain/types';
import { type PositionSnapshot, type ValuationEvaluation } from '@/lib/finance/contracts';
import { type AssetHistoryRange } from './demo-history';
import { type AssetHistorySeries } from '@/lib/market/contracts';
import { DIVIDEND_TYPE_LABELS, HISTORY_RANGE_OPTIONS, ORDER_SIDE_LABELS } from './asset-detail-helpers';
import { cn } from '@/lib/utils';

interface AssetDetailIncomeHistoryProps {
  asset: AssetConfig;
  snapshot: PositionSnapshot;
  valuation: ValuationEvaluation;
  isFixedIncomeOrFund: boolean;
  isCrypto: boolean;
  supportsMarketHistory: boolean;
  series: AssetHistorySeries | null;
  range: AssetHistoryRange;
  setRange: React.Dispatch<React.SetStateAction<AssetHistoryRange>>;
  historyLoading: boolean;
  historyError: string | null;
  setReloadNonce: React.Dispatch<React.SetStateAction<number>>;
  assetOrders: Order[];
  hasIncomeData: boolean;
  lastDividend: DividendEvent | null;
  lastPerUnit: Decimal | null;
  estimatedMonthlyIncome: Decimal | null;
  effectivePerUnit: Decimal | null;
  usedMarketFallback: boolean;
  nextProbablePay: string | null;
  isFii: boolean;
  simQtyInput: string;
  setSimQtyInput: React.Dispatch<React.SetStateAction<string>>;
  addSimQty: (delta: number) => void;
  simQtyDecimal: Decimal | null;
  simulatedMonthlyIncome: Decimal | null;
  calendarEntries: DividendCalendarEntry[];
  portfolio: { isDemoMode: boolean };
}

interface AssetDetailOrdersDividendsProps {
  asset: AssetConfig;
  isFixedIncomeOrFund: boolean;
  assetOrders: Order[];
  assetDividends: DividendEvent[];
  assetIsUsd: boolean;
}

export function AssetDetailIncomeHistory({
  asset,
  snapshot,
  valuation,
  isFixedIncomeOrFund,
  isCrypto,
  supportsMarketHistory,
  series,
  range,
  setRange,
  historyLoading,
  historyError,
  setReloadNonce,
  assetOrders,
  hasIncomeData,
  lastDividend,
  lastPerUnit,
  estimatedMonthlyIncome,
  effectivePerUnit,
  usedMarketFallback,
  nextProbablePay,
  isFii,
  simQtyInput,
  setSimQtyInput,
  addSimQty,
  simQtyDecimal,
  simulatedMonthlyIncome,
  calendarEntries,
  portfolio,
}: AssetDetailIncomeHistoryProps) {
  return (
    <>
      {!isFixedIncomeOrFund && !isCrypto ? (
      <section
        aria-label={`Quanto recebo e quando — ${asset.ticker}`}
        data-testid="asset-income-when"
        className="rounded-xl border border-primary/40 bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Quanto recebo e quando?
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Renda de proventos com base nos seus registros e no histórico
              recente do ativo.
            </p>
          </div>
          <Badge variant="neutral" data-testid="asset-income-estimate-badge">
            Estimativa matemática com base no histórico recente
          </Badge>
        </div>

        {!hasIncomeData ? (
          <p
            data-testid="asset-income-empty"
            className="mt-3 rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground"
          >
            Nenhum provento registrado para este ativo ainda. Registre proventos
            em Lançamentos para estimar a renda mensal e projetar o calendário de
            pagamentos.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
            <div className="space-y-3">
              {lastDividend ? (
                <div className="rounded-lg border border-border-subtle bg-background p-3">
                  <p className="text-xs text-muted-foreground">
                    Último rendimento por cota
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    <MoneyValue
                      value={lastPerUnit ? lastPerUnit.toFixed(4) : null}
                      maximumFractionDigits={4}
                      placeholder="—"
                    />
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Pago em {formatCivilDateShort(lastDividend.payDate)} ·{' '}
                    {DIVIDEND_TYPE_LABELS[lastDividend.type] ?? lastDividend.type}
                  </p>
                </div>
              ) : null}

              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  <span>
                    Renda mensal estimada (Qtd atual × valor típico por cota)
                  </span>
                  <GlossaryHelp termKey="renda_mensal_estimada" />
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  <MoneyValue
                    value={
                      estimatedMonthlyIncome
                        ? estimatedMonthlyIncome.toFixed(2)
                        : null
                    }
                    placeholder="—"
                  />
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                  Qtd atual{' '}
                  <MoneyValue value={snapshot.qty} kind="quantity" />
                  {effectivePerUnit ? (
                    <>
                      {' '}
                      × valor típico por cota de{' '}
                      <MoneyValue
                        value={effectivePerUnit.toFixed(4)}
                        maximumFractionDigits={4}
                      />
                    </>
                  ) : null}
                </p>
                {usedMarketFallback ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <Badge
                      variant="neutral"
                      data-testid="asset-income-market-fallback-badge"
                    >
                      Estimativa com dados públicos de mercado
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      Provento público dos últimos 12 meses ÷ 12 (sem proventos
                      manuais nos últimos 12 meses).
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  Próxima data provável de pagamento
                </p>
                {nextProbablePay ? (
                  <p className="mt-1 text-sm font-semibold tabular-nums">
                    {formatCivilDateShort(nextProbablePay)}{' '}
                    <Badge variant="outline">Projetado</Badge>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sem histórico de datas suficiente para estimar a próxima
                    data de pagamento.
                  </p>
                )}
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Baseada no dia típico dos últimos pagamentos registrados.
                </p>
              </div>

              {isFii ? (
                <div
                  data-testid="asset-fii-simulator"
                  className="rounded-lg border border-border-subtle bg-background p-3"
                >
                  <p className="text-xs font-medium text-muted-foreground">
                    Simulador rápido de cotas (FII)
                  </p>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                      Cotas
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        data-testid="fii-simulator-qty-input"
                        aria-label="Quantidade de cotas para simular"
                        value={simQtyInput}
                        onChange={(event) =>
                          setSimQtyInput(
                            event.target.value.replace(/\D/g, '').slice(0, 9),
                          )
                        }
                        className="h-8 w-24 rounded-md border border-border bg-surface px-2 text-sm font-medium tabular-nums text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      />
                    </label>
                    <div
                      role="group"
                      aria-label="Atalhos de quantidade de cotas"
                      className="flex flex-wrap gap-1"
                    >
                      {[10, 50, 100].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          data-testid={`fii-simulator-add-${delta}`}
                          onClick={() => addSimQty(delta)}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        >
                          +{delta}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p
                    data-testid="fii-simulator-result"
                    className="mt-2 text-sm font-semibold text-foreground"
                  >
                    {simQtyDecimal && simulatedMonthlyIncome ? (
                      <>
                        Com{' '}
                        <MoneyValue
                          value={simQtyDecimal.toFixed(0)}
                          kind="quantity"
                        />{' '}
                        cotas → estimativa matemática de ~
                        <MoneyValue
                          value={simulatedMonthlyIncome.toFixed(2)}
                          kind="currency"
                        />
                        /mês
                      </>
                    ) : (
                      <span className="text-xs font-normal text-muted-foreground">
                        Informe uma quantidade de cotas para ver a estimativa
                        matemática.
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Referência histórica pelo valor típico por cota dos últimos
                    12 meses. Não constitui recomendação nem garantia de
                    pagamentos futuros.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-border-subtle bg-background p-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                Calendário de Proventos (DOM–SÁB)
              </p>
              <DividendCalendar
                entries={calendarEntries}
                data-testid="asset-dividend-calendar"
              />
            </div>
          </div>
        )}
      </section>
      ) : null}

      {supportsMarketHistory ? (
      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Histórico de preços
              </h2>
              <p className="text-xs text-muted-foreground">
                Fechamento ajustado por split com referências de PM e teto
                vigente.
              </p>
            </div>
            <div
              role="group"
              aria-label="Período do histórico"
              className="flex flex-wrap items-center gap-1.5"
            >
              {HISTORY_RANGE_OPTIONS.map((option) => {
                const active = option.id === range;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`history-range-${option.id}`}
                    onClick={() => setRange(option.id)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {portfolio.isDemoMode ? (
              <Badge variant="neutral" data-testid="history-demo-badge">
                Série sintética offline (Modo Demo)
              </Badge>
            ) : null}
            {series ? <FreshnessBadge meta={series.freshness} /> : null}
            {series?.hasSplitAfterStart ? (
              <Badge variant="warning" data-testid="split-alert">
                Desdobramento (split) no período
              </Badge>
            ) : null}
          </div>
        </div>

        {historyLoading ? (
          <ChartSkeleton className="h-80" />
        ) : historyError ? (
          <div
            data-testid="asset-history-error"
            role="alert"
            className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface p-6 text-center"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Não foi possível carregar o histórico de {asset.ticker}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {historyError}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadNonce((value) => value + 1)}
            >
              <RefreshCw aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        ) : (
          <AssetHistoryChart
            ticker={asset.ticker}
            bars={series?.bars ?? []}
            averagePrice={snapshot.averagePrice}
            activeCeiling={valuation.activeCeiling}
          />
        )}
      </section>
      ) : null}

      {supportsMarketHistory && !historyLoading && !historyError ? (
        <section
          data-testid="asset-lightweight-chart-section"
          aria-label={`Curva de preços e marcações de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-foreground">
              Curva de preços com marcações de operações
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Marcadores de compra, subscrição e venda posicionados sobre o
              histórico de fechamento do período selecionado. No Modo Zen a
              curva é normalizada em Base 100 relativa.
            </p>
          </div>
          <LightweightAssetChart
            ticker={asset.ticker}
            bars={series?.bars ?? []}
            orders={assetOrders}
            averagePrice={snapshot.averagePrice}
            activeCeiling={valuation.activeCeiling}
            height={360}
          />
        </section>
      ) : null}

      {/* O painel agrega os Overrides Manuais de Renda Variável
          (LPA/VPA/DPA/Teto), inaplicáveis a Renda Fixa e Fundos. */}
    </>
  );
}

export function AssetDetailOrdersDividends({
  asset,
  isFixedIncomeOrFund,
  assetOrders,
  assetDividends,
  assetIsUsd,
}: AssetDetailOrdersDividendsProps) {
  return (
    <>
      <section
        aria-label={`Operações de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de operações
        </h2>
        {assetOrders.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhuma operação registrada para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-orders-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Data</th>
                  <th scope="col" className="px-3 py-2 font-medium">Operação</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Qtd</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Preço unitário
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Taxas</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Estimado
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(order.date)}
                    </td>
                    <td className="px-3 py-2">
                      {ORDER_SIDE_LABELS[order.side] ?? order.side}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={order.qty} kind="quantity" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={order.unitPrice}
                        kind="currency"
                        currency={order.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={order.fees}
                        kind="currency"
                        currency={order.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {order.isEstimatedPrice ? (
                        <Badge variant="warning">Estimado</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!isFixedIncomeOrFund ? (
      <section
        aria-label={`Proventos de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de proventos
        </h2>
        {assetDividends.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhum provento registrado para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-dividends-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Pagamento</th>
                  <th scope="col" className="px-3 py-2 font-medium">Tipo</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor bruto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">IR</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor líquido
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetDividends.map((dividend) => (
                  <tr
                    key={dividend.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(dividend.payDate)}
                    </td>
                    <td className="px-3 py-2">
                      {DIVIDEND_TYPE_LABELS[dividend.type] ?? dividend.type}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.grossAmount}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.withholdingTax}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.netAmount}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      ) : null}
    </>
  );
}
