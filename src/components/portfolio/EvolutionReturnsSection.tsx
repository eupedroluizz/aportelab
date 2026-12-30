'use client';

import type { Dispatch, SetStateAction } from 'react';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import type { DailyEquityCurveResult } from '@/lib/finance/daily-curve';
import { cn } from '@/lib/utils';

interface EvolutionReturnsSectionProps {
  dailyCurve: DailyEquityCurveResult;
  realMode: boolean;
  setRealMode: Dispatch<SetStateAction<boolean>>;
}

export function EvolutionReturnsSection({
  dailyCurve,
  realMode,
  setRealMode,
}: EvolutionReturnsSectionProps) {
  return (
    <section
      aria-label="Retornos e comparativos"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Retornos e comparativos
          </h2>
          <p className="text-xs text-muted-foreground">
            TWR (Time-Weighted Return) isola a performance das decisões de
            investimento; MWR (XIRR) considera o momento dos aportes.
          </p>
        </div>
        <button
          type="button"
          aria-pressed={realMode}
          data-testid="evolution-real-toggle"
          onClick={() => setRealMode((current) => !current)}
          className={cn(
            'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            realMode
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-surface text-muted-foreground hover:text-foreground',
          )}
        >
          {realMode ? 'Retorno real (IPCA) ativo' : 'Ativar retorno real (IPCA)'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div
          data-testid="evolution-kpi-twr"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <span>TWR acumulado (período)</span>
            <GlossaryHelp termKey="twr" />
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue
              value={dailyCurve.metrics.twrPct}
              kind="percent"
              showSign
            />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {dailyCurve.metrics.horizonDays} dias corridos de série diária
          </p>
        </div>
        <div
          data-testid="evolution-kpi-mwr"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <span>MWR anualizado (XIRR)</span>
            <GlossaryHelp termKey="mwr_xirr" />
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue
              value={dailyCurve.metrics.mwrAnnualizedPct}
              kind="percent"
              showSign
              placeholder="—"
            />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {dailyCurve.metrics.mwrAnnualizedPct !== null
              ? 'Fluxos externos + patrimônio final; anualizado por XIRR.'
              : `Horizonte mínimo de ${dailyCurve.metrics.minimumXirrHorizonDays} dias para XIRR confiável.`}
          </p>
        </div>
        <div
          data-testid="evolution-kpi-retorno-real"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <span>
              {realMode ? 'Retorno real (Fisher / IPCA)' : 'Retorno nominal (TWR)'}
            </span>
            <GlossaryHelp termKey="retorno_real_ipca" />
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue
              value={
                realMode
                  ? dailyCurve.metrics.realReturnPct
                  : dailyCurve.metrics.twrPct
              }
              kind="percent"
              showSign
            />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            IPCA acumulado no período:{' '}
            <MoneyValue
              value={dailyCurve.metrics.accumulatedIpcaPct}
              kind="percent"
              showSign
            />
          </p>
        </div>
        <div
          data-testid="evolution-kpi-benchmarks"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="text-xs font-medium text-muted-foreground">
            Benchmarks no período
          </p>
          <dl className="mt-2 space-y-1 text-sm tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-xs text-muted-foreground">CDI</dt>
              <dd className="font-medium">
                <MoneyValue
                  value={dailyCurve.metrics.cdiPeriodPct}
                  kind="percent"
                  showSign
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-xs text-muted-foreground">IBOV</dt>
              <dd className="font-medium">
                <MoneyValue
                  value={dailyCurve.metrics.ibovPeriodPct}
                  kind="percent"
                  showSign
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-xs text-muted-foreground">IPCA</dt>
              <dd className="font-medium">
                <MoneyValue
                  value={dailyCurve.metrics.ipcaPeriodPct}
                  kind="percent"
                  showSign
                />
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div
        data-testid="evolution-piggybank-breakdown"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h3 className="text-sm font-semibold text-foreground">
          Cofrinhos e reservas
        </h3>
        <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border p-2">
            <dt className="text-xs text-muted-foreground">
              Cofrinhos pessoais
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              <MoneyValue
                value={dailyCurve.piggyBankBreakdown.totalPersonalBalance}
                kind="currency"
              />
            </dd>
          </div>
          <div className="rounded-lg border border-border p-2">
            <dt className="text-xs text-muted-foreground">
              Caixa de investimentos
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              <MoneyValue
                value={
                  dailyCurve.piggyBankBreakdown.totalInvestmentCashBalance
                }
                kind="currency"
              />
            </dd>
          </div>
          <div className="rounded-lg border border-border p-2">
            <dt className="text-xs text-muted-foreground">
              Rendimento livre em pools
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              <MoneyValue
                value={
                  dailyCurve.piggyBankBreakdown.totalUnallocatedPoolYield
                }
                kind="currency"
              />
            </dd>
          </div>
          <div className="rounded-lg border border-border p-2">
            <dt className="text-xs text-muted-foreground">
              Consolidado global
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              <MoneyValue
                value={
                  dailyCurve.piggyBankBreakdown.globalConsolidatedBalance
                }
                kind="currency"
              />
            </dd>
          </div>
        </dl>
        {dailyCurve.piggyBankBreakdown.banks.length > 0 ? (
          <ul className="mt-3 space-y-1.5">
            {dailyCurve.piggyBankBreakdown.banks.map((bank) => (
              <li
                key={bank.piggyBankId}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className="truncate text-muted-foreground">
                  {bank.name}
                </span>
                <span className="font-medium tabular-nums">
                  <MoneyValue value={bank.balance} kind="currency" />
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
