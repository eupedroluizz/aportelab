'use client';

import * as React from 'react';
import Decimal from 'decimal.js';

import { toOptionalChartNumber } from '@/components/charts/chart-format';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import type { AssetConfig } from '@/lib/domain/types';
import type { PositionSnapshot, ValuationEvaluation } from '@/lib/finance/contracts';
import { cn } from '@/lib/utils';

import { RULE_LABELS, toneFromSigned } from './asset-detail-helpers';

interface AssetDetailKpisProps {
  asset: AssetConfig;
  snapshot: PositionSnapshot;
  valuation: ValuationEvaluation;
  changePct: number | null;
  changeAmount: number | null;
  currentPrice: string | null;
  goalProgress: number;
  magicProgress: number;
  isFixedIncomeOrFund: boolean;
  isCrypto: boolean;
  isInternational: boolean;
}

interface AssetKpiCardProps {
  testId: string;
  title: string;
  children: React.ReactNode;
}

function AssetKpiCard({ testId, title, children }: AssetKpiCardProps) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-32 flex-col gap-2 rounded-xl border border-border bg-surface p-4"
    >
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <div className="flex flex-1 flex-col justify-between gap-2">{children}</div>
    </div>
  );
}

export function AssetDetailKpis({ asset, snapshot, valuation, changePct, changeAmount, currentPrice, goalProgress, magicProgress, isFixedIncomeOrFund, isCrypto, isInternational }: AssetDetailKpisProps) {
  return (
    <>
      <section aria-label="Indicadores do ativo">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <AssetKpiCard testId="asset-kpi-quote" title={'Cotação & Variação'}>
            <div>
              {isInternational ? (
                <>
                  <p className="text-xs font-medium text-muted-foreground">
                    Preço unitário (US$) · Câmbio:{' '}
                    <span className="text-xs text-muted-foreground">
                      <MoneyValue
                        value={snapshot.fxRateUsed ?? null}
                        kind="plain"
                        maximumFractionDigits={4}
                      />{' '}
                      BRL
                    </span>
                  </p>
                  <p className="text-xl font-semibold tracking-tight tabular-nums">
                    <MoneyValue
                      value={snapshot.nativePrice ?? currentPrice}
                      currency="USD"
                      kind="currency"
                      sensitive={true}
                    />
                  </p>
                  <p className="mt-0.5 text-sm font-medium tabular-nums text-foreground">
                    Equivalente patrimonial: <MoneyValue
                      value={snapshot.marketValue}
                      kind="currency"
                      className="font-semibold"
                    />
                  </p>
                </>
              ) : (
                <p className="text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={currentPrice}
                    kind="currency"
                    sensitive={isFixedIncomeOrFund}
                  />
                </p>
              )}
              <p
                className={cn(
                  'mt-0.5 flex flex-wrap items-baseline gap-1.5 text-xs font-medium tabular-nums',
                  toneFromSigned(changePct),
                )}
              >
                <MoneyValue
                  value={changePct}
                  kind="percent"
                  sensitive={isFixedIncomeOrFund}
                  showSign
                  placeholder="—"
                />
                {changeAmount !== null ? (
                  <MoneyValue
                    value={changeAmount}
                    kind="currency"
                    sensitive={isFixedIncomeOrFund}
                    showSign
                    className="text-[11px]"
                  />
                ) : null}
              </p>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-position" title={'Preço Médio & Posição'}>
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">PM</span>
                <MoneyValue
                  value={snapshot.averagePrice}
                  kind="currency"
                  className="font-semibold text-foreground"
                />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">Qtd</span>
                <MoneyValue
                  value={snapshot.qty}
                  kind="quantity"
                  className="font-semibold text-foreground"
                />
              </div>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-return" title={'Retorno Total & YoC'}>
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <MoneyValue
                  value={snapshot.totalReturnAmount}
                  kind="currency"
                  showSign
                  className={cn(
                    'font-semibold',
                    toneFromSigned(
                      toOptionalChartNumber(snapshot.totalReturnAmount),
                    ),
                  )}
                />
                <MoneyValue
                  value={snapshot.totalReturnPct}
                  kind="percent"
                  sensitive={true}
                  showSign
                  className={cn(
                    'text-xs',
                    toneFromSigned(
                      toOptionalChartNumber(snapshot.totalReturnPct),
                    ),
                  )}
                />
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">YoC</span>
                <MoneyValue
                  value={snapshot.yieldOnCostPct}
                  kind="percent"
                  sensitive={true}
                  className="font-medium text-foreground"
                />
              </div>
            </div>
          </AssetKpiCard>

          {!isFixedIncomeOrFund && !isCrypto && !isInternational ? (
          <AssetKpiCard testId="asset-kpi-criteria" title={'Critério & Teto'}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={valuation.status} />
                {asset.valuationRule.type ? (
                  <span className="text-[11px] text-muted-foreground">
                    {RULE_LABELS[asset.valuationRule.type] ?? asset.valuationRule.type}
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Teto vigente</span>
                <MoneyValue
                  value={valuation.activeCeiling}
                  kind="currency"
                  sensitive={true}
                  className="font-semibold text-foreground"
                />
              </div>
              <dl className="grid grid-cols-3 gap-2 border-t border-border-subtle pt-2 text-[11px]">
                <div>
                  <dt className="text-muted-foreground">Bazin</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.bazin.value}
                      kind="currency"
                      sensitive={true}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Graham</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.graham.value}
                      kind="currency"
                      sensitive={true}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">P/VP</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.pvp.value}
                      kind="plain"
                      sensitive={true}
                    />
                  </dd>
                </div>
              </dl>
            </div>
          </AssetKpiCard>
          ) : null}

          <AssetKpiCard
            testId="asset-kpi-goal"
            title={
              isFixedIncomeOrFund || isCrypto || isInternational
                ? 'Progresso p/ Meta'
                : 'Progresso p/ Meta / Magic Number'
            }
          >
            <div className="space-y-2">
              <div>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Meta</span>
                  <MoneyValue
                    value={snapshot.goalProgressPct}
                    kind="percent"
                    sensitive={true}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-semibold text-foreground"
                  />
                </div>
                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${asset.ticker}`}
                  className="mt-1 h-1.5"
                />
                <div className="mt-1 flex items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    Falta{' '}
                    <MoneyValue
                      value={snapshot.remainingToGoalAmount}
                      kind="currency"
                    />
                  </span>
                  <span>
                    Alvo{' '}
                    <MoneyValue
                      value={snapshot.goalTargetAmount}
                      kind="currency"
                    />
                  </span>
                </div>
              </div>
              {!isFixedIncomeOrFund && !isCrypto && !isInternational ? (
              <div className="border-t border-border-subtle pt-2">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Magic Number</span>
                  <MoneyValue
                    value={valuation.magicNumber.progressPct}
                    kind="percent"
                    sensitive={true}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-semibold text-foreground"
                  />
                </div>
                <Progress
                  value={magicProgress}
                  aria-label={`Progresso do Magic Number de ${asset.ticker}`}
                  className="mt-1 h-1.5"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {valuation.magicNumber.sharesNeeded !== null ? (
                    (() => {
                      let remainingShares: Decimal | null = null;
                      try {
                        remainingShares = new Decimal(valuation.magicNumber.sharesNeeded).minus(
                          new Decimal(snapshot.qty || '0'),
                        );
                      } catch {
                        remainingShares = null;
                      }
                      if (remainingShares !== null && remainingShares.lte(0)) {
                        return (
                          <>
                            <strong className="font-medium text-positive">
                              Meta atingida!
                            </strong>{' '}
                            · renda mensal por cota{' '}
                            <MoneyValue
                              value={valuation.magicNumber.monthlyIncomePerShare}
                              kind="currency"
                              sensitive={true}
                            />
                          </>
                        );
                      }
                      const displayRemaining = remainingShares
                        ? remainingShares.toFixed(0)
                        : valuation.magicNumber.sharesNeeded;
                      return (
                        <>
                          Faltam{' '}
                          <MoneyValue
                            value={displayRemaining}
                            kind="quantity"
                          />{' '}
                          cotas · renda mensal por cota{' '}
                          <MoneyValue
                            value={valuation.magicNumber.monthlyIncomePerShare}
                            kind="currency"
                            sensitive={true}
                          />
                        </>
                      );
                    })()
                  ) : (
                    'Magic Number não aplicável a este perfil.'
                  )}
                </p>
              </div>
              ) : null}
            </div>
          </AssetKpiCard>
        </div>
      </section>
    </>
  );
}

interface AssetFiscalSectionProps {
  isCrypto: boolean;
  isInternational: boolean;
}

export function AssetFiscalSection({
  isCrypto,
  isInternational,
}: AssetFiscalSectionProps) {
  return (
    <>
      {(isCrypto || isInternational) && (
        <section
          data-testid="asset-fiscal-enquadramento"
          aria-label="Enquadramento fiscal do ativo"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Enquadramento fiscal
            </h2>
            <Badge variant="neutral">Informação educativa</Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Regras tributárias aplicáveis ao ativo, com base no seu cadastro.
            Não constitui cálculo tributário nem recomendação.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {isCrypto && (
              <div
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Criptoativos no Brasil (DARF 4600)
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  Isenção de ganho de capital em vendas de até R$ 35 mil por
                  mês; acima do limite, alíquota inicial de 15% apurada
                  mensalmente via DARF 4600.
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  <GlossaryHelp termKey="darf_4600" />
                </p>
              </div>
            )}
            {isCrypto || isInternational ? (
              <div
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Ativos no Exterior / Offshore (Lei 14.754/2023)
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  Tributação anual de 15% sobre ganhos e rendimentos de ativos
                  mantidos no exterior (incluindo cripto em exchanges
                  estrangeiras), apurada na Declaração de Ajuste Anual do IRPF.
                  Sem isenção mensal de R$ 35 mil.
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  <GlossaryHelp termKey="lei_14754_offshore" />
                </p>
              </div>
            ) : null}
            {isInternational ? (
              <div
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Retenção na fonte EUA (Withholding)
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  Dividendos pagos por empresas dos EUA podem estar sujeitos à
                  retenção de 30% na fonte antes do crédito do valor líquido,
                  conforme as regras tributárias americanas.
                </p>
              </div>
            ) : null}
          </div>
        </section>
      )}
    </>
  );
}
