'use client';

import type { Dispatch, SetStateAction } from 'react';

import {
  clampPct,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import { MoneyValue } from '@/components/shared/MoneyValue';
import type { AssetClass } from '@/lib/domain/types';
import type { PiggyBanksEvaluation, PositionSnapshot } from '@/lib/finance';

export type PatrimonialViewMode = 'consolidated' | 'assets' | 'piggybanks';

const PATRIMONIAL_VIEW_OPTIONS: readonly {
  id: PatrimonialViewMode;
  label: string;
}[] = [
  { id: 'consolidated', label: 'Consolidado (Ativos + Cofrinhos)' },
  { id: 'assets', label: 'Apenas Ativos' },
  { id: 'piggybanks', label: 'Apenas Cofrinhos' },
];

const ASSET_CLASS_META: Record<
  AssetClass,
  { label: string; colorClass: string }
> = {
  STOCK: { label: 'Ações', colorClass: 'bg-sky-500' },
  FII: { label: 'FIIs', colorClass: 'bg-emerald-500' },
  ETF: { label: 'ETFs', colorClass: 'bg-indigo-500' },
  BDR: { label: 'BDRs', colorClass: 'bg-cyan-500' },
  FIXED_INCOME: { label: 'Renda Fixa', colorClass: 'bg-amber-500' },
  FUND: { label: 'Fundos', colorClass: 'bg-violet-500' },
  CRYPTO: { label: 'Cripto', colorClass: 'bg-orange-500' },
  INTERNATIONAL: { label: 'Exterior', colorClass: 'bg-rose-500' },
};

interface HomePatrimonialSectionProps {
  patrimonialView: PatrimonialViewMode;
  setPatrimonialView: Dispatch<SetStateAction<PatrimonialViewMode>>;
  zenMode: boolean;
  positions: PositionSnapshot[];
  piggyBanksEval: PiggyBanksEvaluation | null;
  assetsTotalBrl: number;
  caixinhaAporteBrl: number;
  cofrinhosPessoaisBrl: number;
  piggyBanksTotalBrl: number;
  consolidatedTotalBrl: number;
}

export function HomePatrimonialSection({
  patrimonialView,
  setPatrimonialView,
  zenMode,
  positions,
  piggyBanksEval,
  assetsTotalBrl,
  caixinhaAporteBrl,
  cofrinhosPessoaisBrl,
  piggyBanksTotalBrl,
  consolidatedTotalBrl,
}: HomePatrimonialSectionProps) {
  const assetsSharePct =
    consolidatedTotalBrl > 0 ? (assetsTotalBrl / consolidatedTotalBrl) * 100 : 0;
  const caixinhaSharePct =
    consolidatedTotalBrl > 0 ? (caixinhaAporteBrl / consolidatedTotalBrl) * 100 : 0;
  const cofrinhosSharePct =
    consolidatedTotalBrl > 0
      ? (cofrinhosPessoaisBrl / consolidatedTotalBrl) * 100
      : 0;

  const classTotalsMap = new Map<AssetClass, number>();
  for (const pos of positions) {
    const val = toOptionalChartNumber(pos.marketValue) ?? 0;
    if (val <= 0) continue;
    classTotalsMap.set(pos.assetClass, (classTotalsMap.get(pos.assetClass) ?? 0) + val);
  }
  const assetClassBreakdown = Array.from(classTotalsMap.entries())
    .map(([assetClass, amount]) => ({
      assetClass,
      label: ASSET_CLASS_META[assetClass].label,
      colorClass: ASSET_CLASS_META[assetClass].colorClass,
      amount,
      pct: assetsTotalBrl > 0 ? (amount / assetsTotalBrl) * 100 : 0,
    }))
    .sort((a, b) =>
      zenMode ? a.label.localeCompare(b.label, 'pt-BR') : b.amount - a.amount,
    );

  const unallocatedPoolYieldAmount =
    Number(piggyBanksEval?.totalUnallocatedPoolYieldDecimalString ?? '0') || 0;

  const activePiggyBanksBreakdown = [
    ...(piggyBanksEval?.activePiggyBanks ?? []).map((pb) => {
      const amount = Math.max(0, Number(pb.balanceDecimalString) || 0);
      return {
        id: pb.piggyBank.id,
        name: pb.piggyBank.name,
        scope: pb.scope,
        amount,
        pct: piggyBanksTotalBrl > 0 ? (amount / piggyBanksTotalBrl) * 100 : 0,
      };
    }),
    ...(unallocatedPoolYieldAmount !== 0
      ? [
          {
            id: '__unallocated_pool_yield__',
            name:
              unallocatedPoolYieldAmount > 0
                ? 'Rendimento não alocado (Pools)'
                : 'Divergência negativa (Pools)',
            scope: 'PERSONAL_GOAL' as const,
            amount: unallocatedPoolYieldAmount,
            pct:
              piggyBanksTotalBrl > 0
                ? (unallocatedPoolYieldAmount / piggyBanksTotalBrl) * 100
                : 0,
          },
        ]
      : []),
  ]
    .filter((pb) => pb.amount !== 0)
    .sort((a, b) =>
      zenMode ? a.name.localeCompare(b.name, 'pt-BR') : b.amount - a.amount,
    );

  return (
    <section
      aria-label="Distribuição patrimonial"
      data-testid="home-patrimonial-chart"
      className="rounded-xl border border-border bg-surface p-4"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Distribuição do Patrimônio
          </h2>
          <p className="text-xs text-muted-foreground">
            Compare ativos investidos, classes da carteira e cofrinhos sem misturar a rentabilidade.
          </p>
          <p
            data-testid="home-patrimonial-total-geral"
            className="mt-1 text-xs font-medium text-foreground tabular-nums"
          >
            Total Geral (Carteira + Cofrinhos Pessoais):{' '}
            <MoneyValue value={consolidatedTotalBrl.toFixed(2)} kind="currency" />
          </p>
        </div>
        <div
          role="group"
          aria-label="Modo de visualização do patrimônio"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-surface-muted/40 p-1"
        >
          {PATRIMONIAL_VIEW_OPTIONS.map((option) => {
            const active = patrimonialView === option.id;
            return (
              <button
                key={option.id}
                type="button"
                data-testid={`home-patrimonial-mode-${option.id}`}
                aria-pressed={active}
                onClick={() => setPatrimonialView(option.id)}
                className={
                  active
                    ? 'inline-flex min-h-8 items-center rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
                    : 'inline-flex min-h-8 items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
                }
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {patrimonialView === 'consolidated' ? (
        <div data-testid="home-patrimonial-consolidated" className="space-y-3">
          <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-muted">
            {zenMode ? (
              <div className="h-full w-full bg-muted-foreground/20" />
            ) : consolidatedTotalBrl > 0 ? (
              <>
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${assetsSharePct.toFixed(2)}%` }}
                  title="Ativos Investidos"
                />
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${caixinhaSharePct.toFixed(2)}%` }}
                  title="Caixinha p/ Aporte"
                />
                <div
                  className="h-full bg-violet-500 transition-all"
                  style={{ width: `${cofrinhosSharePct.toFixed(2)}%` }}
                  title="Cofrinhos Pessoais"
                />
              </>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-muted/30 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="size-3 shrink-0 rounded-sm bg-primary" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-foreground">Ativos Investidos</p>
                  <p className="text-[11px] text-muted-foreground">Posições da carteira</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-foreground tabular-nums">
                  <MoneyValue value={assetsTotalBrl.toFixed(2)} kind="currency" />
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  <MoneyValue value={assetsSharePct.toFixed(1)} kind="percent" sensitive />
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-muted/30 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="size-3 shrink-0 rounded-sm bg-amber-500" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-foreground">Caixinha p/ Aporte</p>
                  <p className="text-[11px] text-muted-foreground">Reservas p/ próximos aportes</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-foreground tabular-nums">
                  <MoneyValue value={caixinhaAporteBrl.toFixed(2)} kind="currency" />
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  <MoneyValue value={caixinhaSharePct.toFixed(1)} kind="percent" sensitive />
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-muted/30 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="size-3 shrink-0 rounded-sm bg-violet-500" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-foreground">Cofrinhos Pessoais</p>
                  <p className="text-[11px] text-muted-foreground">Metas pessoais fora da carteira</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-foreground tabular-nums">
                  <MoneyValue value={cofrinhosPessoaisBrl.toFixed(2)} kind="currency" />
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  <MoneyValue value={cofrinhosSharePct.toFixed(1)} kind="percent" sensitive />
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {patrimonialView === 'assets' ? (
        <div data-testid="home-patrimonial-assets" className="space-y-2.5">
          {assetClassBreakdown.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhum ativo com valor de mercado registrado no momento.
            </p>
          ) : (
            assetClassBreakdown.map((item) => (
              <div key={item.assetClass} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <span
                      className={`size-2.5 shrink-0 rounded-sm ${item.colorClass}`}
                      aria-hidden="true"
                    />
                    {item.label}
                  </span>
                  <span className="flex items-center gap-2 tabular-nums">
                    <MoneyValue
                      value={item.amount.toFixed(2)}
                      kind="currency"
                      className="font-medium text-foreground"
                    />
                    <MoneyValue
                      value={item.pct.toFixed(1)}
                      kind="percent"
                      sensitive
                      className="text-muted-foreground"
                    />
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${zenMode ? 'bg-muted-foreground/20' : item.colorClass}`}
                    style={{ width: zenMode ? '0%' : `${clampPct(item.pct)}%` }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {patrimonialView === 'piggybanks' ? (
        <div data-testid="home-patrimonial-piggybanks" className="space-y-2.5">
          {activePiggyBanksBreakdown.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhum cofrinho com saldo positivo no momento.
            </p>
          ) : (
            activePiggyBanksBreakdown.map((pb) => (
              <div key={pb.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <span
                      className={`size-2.5 shrink-0 rounded-sm ${pb.scope === 'INVESTMENT_CASH' ? 'bg-primary' : 'bg-amber-500'}`}
                      aria-hidden="true"
                    />
                    {pb.name}
                  </span>
                  <span className="flex items-center gap-2 tabular-nums">
                    <MoneyValue
                      value={pb.amount.toFixed(2)}
                      kind="currency"
                      className="font-medium text-foreground"
                    />
                    <MoneyValue
                      value={pb.pct.toFixed(1)}
                      kind="percent"
                      sensitive
                      className="text-muted-foreground"
                    />
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${zenMode ? 'bg-muted-foreground/20' : pb.scope === 'INVESTMENT_CASH' ? 'bg-primary' : 'bg-amber-500'}`}
                    style={{ width: zenMode ? '0%' : `${clampPct(pb.pct)}%` }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </section>
  );
}
