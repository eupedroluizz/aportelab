'use client';

import Decimal from 'decimal.js';

import { ASSET_CLASS_LABELS } from '@/components/market/market-utils';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import type { PositionSnapshot } from '@/lib/finance/contracts';
import type { DailyEquityCurveResult } from '@/lib/finance/daily-curve';
import { HUNDRED, ZERO } from '@/lib/finance/decimal';

interface ConcentrationSlice {
  items: PositionSnapshot[];
  total: Decimal;
  pct: Decimal;
}

export interface EvolutionCompositionTabProps {
  dailyCurve: DailyEquityCurveResult | null;
  concentration: { top3: ConcentrationSlice; top5: ConcentrationSlice };
  liquidityMap: {
    caixa: Decimal;
    rfLiquidaDiaria: Decimal;
    rvLiquida: Decimal;
    rfVencimento: Decimal;
    fundosEOutros: Decimal;
    cofrinhos: Decimal;
    total: Decimal;
  };
  rendaOrigem: {
    entries: Array<{ ticker: string; total: Decimal }>;
    total: Decimal;
  };
}

export function EvolutionCompositionTab({
  dailyCurve,
  concentration,
  liquidityMap,
  rendaOrigem,
}: EvolutionCompositionTabProps) {
  return (
    <>
          <section
            aria-label="Composição por classe de ativo"
            data-testid="evolution-class-breakdown"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <div className="mb-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Composição por classe de ativo
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Valor de mercado e peso de cada classe sobre o patrimônio total.
                </p>
              </div>
            </div>
            {!dailyCurve || dailyCurve.assetClassBreakdown.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Sem posições em ativos para detalhar.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {dailyCurve.assetClassBreakdown.map((item) => (
                  <li
                    key={item.assetClass}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="font-medium">
                      {ASSET_CLASS_LABELS[item.assetClass]}
                    </span>
                    <span className="flex items-baseline gap-3 tabular-nums">
                      <span>
                        <MoneyValue value={item.value} kind="currency" />
                      </span>
                      <span className="w-20 text-right text-xs text-muted-foreground">
                        <MoneyValue
                          value={item.weightPct}
                          kind="percent"
                        />
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            aria-label="Concentração da carteira"
            className="rounded-xl border border-border bg-surface p-4 mt-4"
          >
            <div className="mb-3 flex items-center gap-1">
              <h2 className="text-sm font-semibold text-foreground">
                Concentração (Top 3 e Top 5)
              </h2>
              <GlossaryHelp termKey="concentracao_carteira" />
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Soma do valor de mercado dos maiores ativos sobre o total
              investido em ativos (excluindo caixa). Concentração elevada reduz a diversificação da carteira.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Top 3 ativos
                </p>
                <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={concentration.top3.total.toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums">
                  <MoneyValue
                    value={concentration.top3.pct.toFixed(2)}
                    kind="percent"
                  />
                  <span className="text-muted-foreground"> dos ativos investidos</span>
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {concentration.top3.items.map((p) => (
                    <li key={p.assetId} className="flex items-center justify-between gap-2">
                      <span className="truncate text-muted-foreground">
                        {p.ticker}
                      </span>
                      <span className="font-medium tabular-nums">
                        <MoneyValue value={p.marketValue} kind="currency" />
                      </span>
                      <span className="w-14 text-right text-xs text-muted-foreground">
                        <MoneyValue
                          value={p.actualWeightPct}
                          kind="percent"
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Top 5 ativos
                </p>
                <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={concentration.top5.total.toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums">
                  <MoneyValue
                    value={concentration.top5.pct.toFixed(2)}
                    kind="percent"
                  />
                  <span className="text-muted-foreground"> dos ativos investidos</span>
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {concentration.top5.items.map((p) => (
                    <li key={p.assetId} className="flex items-center justify-between gap-2">
                      <span className="truncate text-muted-foreground">
                        {p.ticker}
                      </span>
                      <span className="font-medium tabular-nums">
                        <MoneyValue value={p.marketValue} kind="currency" />
                      </span>
                      <span className="w-14 text-right text-xs text-muted-foreground">
                        <MoneyValue
                          value={p.actualWeightPct}
                          kind="percent"
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section
            aria-label="Mapa de liquidez"
            className="rounded-xl border border-border bg-surface p-4 mt-4"
          >
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-foreground">
                Mapa de Liquidez da Carteira
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                100% derivado do estado real da carteira. Não inclui projeções
                nem garantias de resgate.
              </p>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Caixa + RF Liquidez Diária
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={liquidityMap.caixa.plus(liquidityMap.rfLiquidaDiaria).toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Saldo livre + títulos com resgate diário
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Renda Variável líquida
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={liquidityMap.rvLiquida.toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Ações, FIIs, ETFs e BDRs em carteira
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  RF no Vencimento/Carência
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={liquidityMap.rfVencimento.toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Títulos com vencimento ou período de carência
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Fundos, Cripto e Internacional
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={liquidityMap.fundosEOutros.toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Fundos CVM, cripto e ativos internacionais
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Cofrinhos pessoais
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={liquidityMap.cofrinhos.toFixed(2)}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Metas pessoais isoladas (sem duplicar caixa)
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  Total consolidado
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue value={liquidityMap.total.toFixed(2)} kind="currency" />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Soma de todas as camadas acima
                </p>
              </div>
            </div>
          </section>

          <section
            aria-label="Origem da renda mensal estimada"
            className="rounded-xl border border-border bg-surface p-4 mt-4"
          >
            <div className="mb-3 flex items-center gap-1">
              <h2 className="text-sm font-semibold text-foreground">
                Origem da Renda Mensal Estimada
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Breakdown real por ativo dos últimos 12 meses (janela móvel):
              ticker, valor recebido no período e % da renda total.
            </p>
            {rendaOrigem.entries.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Sem proventos registrados nos últimos 12 meses para calcular a
                origem da renda.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {rendaOrigem.entries.map((entry) => {
                  const pct =
                    rendaOrigem.total.gt(ZERO)
                      ? entry.total.div(rendaOrigem.total).times(HUNDRED)
                      : ZERO;
                  return (
                    <div
                      key={entry.ticker}
                      className="flex items-center justify-between gap-3 text-sm border-b border-border/50 pb-2 last:border-0"
                    >
                      <span className="font-medium truncate">
                        {entry.ticker}
                      </span>
                      <span className="flex items-baseline gap-3 tabular-nums">
                        <span>
                          <MoneyValue value={entry.total.toFixed(2)} kind="currency" />
                        </span>
                        <span className="w-16 text-right text-xs text-muted-foreground">
                          <MoneyValue
                            value={pct.toFixed(2)}
                            kind="percent"
                          />
                        </span>
                      </span>
                    </div>
                  );
                })}
                <div className="mt-2 pt-2 border-t border-border text-sm font-semibold">
                  <span className="text-muted-foreground">Total 12 meses</span>
                  <span className="ml-2 tabular-nums">
                    <MoneyValue value={rendaOrigem.total.toFixed(2)} kind="currency" />
                  </span>
                </div>
              </div>
            )}
          </section>
    </>
  );
}
