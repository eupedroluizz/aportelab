'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Coins,
  PiggyBank,
  SkipForward,
} from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
import { MoneyValue, redactMoneyText } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useZenMode } from '@/hooks/useZenMode';
import { asDecimalString } from '@/lib/domain/types';
import { portfolioEvaluator } from '@/lib/finance';
import type {
  SimulationPlanFlag,
  SimulationSkippedAsset,
} from '@/lib/finance/contracts';
import { cn } from '@/lib/utils';
import {
  isValidNonNegativeDecimal,
  normalizeDecimalInput,
  sanitizeMoneyInput,
} from './market-utils';

const SKIP_REASON_LABELS: Record<SimulationSkippedAsset['reason'], string> = {
  PAUSED_BY_USER_LIMIT: 'Pausado pelo seu limite',
  PRICE_EXCEEDS_BUDGET: 'Cota excede o orçamento',
  NO_MARKET_PRICE: 'Sem cotação disponível',
  GOAL_COMPLETED: 'Sem meta definida',
};

const FLAG_LABELS: Record<SimulationPlanFlag, string> = {
  BELOW_MIN_OPEN_CELL:
    'Dinheiro novo abaixo da menor casa aberta do Desafio; nenhuma casa será riscada.',
  BUDGET_BELOW_MIN_ASSET:
    'Orçamento abaixo do menor ativo elegível; o valor permanece na Caixinha.',
  BUDGET_BELOW_PRIORITY_ASSET:
    'Orçamento abaixo do ativo prioritário; veja as alternativas abaixo.',
  ALL_ASSETS_PAUSED_BY_LIMIT:
    'Todos os ativos elegíveis estão pausados pelos seus limites.',
  CHALLENGE_CELL_ELIGIBLE:
    'Há uma casa do Desafio elegível pelo dinheiro novo informado.',
};

/**
 * RF-07 — Simulador de Rebalanceamento (conforme suas metas).
 *
 * Calls `portfolioEvaluator.simulateContribution` live on every input change.
 * All sensitive outputs go through `<MoneyValue />`, and free-form evaluator
 * descriptions are redacted in Zen Mode.
 */
export function RebalanceSimulator() {
  const { portfolio, market } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const [newCashInput, setNewCashInput] = React.useState('500');
  const [useCashBalance, setUseCashBalance] = React.useState(false);
  const [respectUserLimits, setRespectUserLimits] = React.useState(true);
  const [respectPhases, setRespectPhases] = React.useState(true);

  const normalizedCash = normalizeDecimalInput(newCashInput);
  const isBlank = newCashInput.trim().length === 0;
  const isValid = !isBlank && isValidNonNegativeDecimal(normalizedCash);

  const plan = React.useMemo(() => {
    if (!state || !isValid) return null;
    try {
      return portfolioEvaluator.simulateContribution(
        state,
        {
          newCashAmount: asDecimalString(normalizedCash),
          useCashBalance,
          respectUserLimits,
          respectPhases,
        },
        market.context,
      );
    } catch {
      return null;
    }
  }, [
    state,
    isValid,
    normalizedCash,
    useCashBalance,
    respectUserLimits,
    respectPhases,
    market.context,
  ]);

  const safeText = (text: string): string =>
    zenMode ? redactMoneyText(text) : text;

  return (
    <section
      id="simulador"
      data-testid="rebalance-simulator"
      aria-labelledby="rebalance-simulator-title"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Calculator aria-hidden="true" className="size-4 text-primary" />
        <h2
          id="rebalance-simulator-title"
          className="text-sm font-semibold tracking-tight text-foreground"
        >
          Simulador de Rebalanceamento (conforme suas metas)
        </h2>
        <EducationalTooltip
          term="Simulador de Rebalanceamento"
          description="Calcula uma combinação de cotas inteiras dentro do seu orçamento estrito, respeitando suas metas, fases, travas e a invariante do Desafio de Aportes. É uma simulação matemática, não uma recomendação."
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Parâmetros da simulação</CardTitle>
          <CardDescription>
            O cálculo considera apenas cotas inteiras e nunca inclui ativos
            acima dos seus tetos ou pausados por você.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="simulator-new-cash">
                Novo valor disponível (R$)
              </Label>
              <Input
                id="simulator-new-cash"
                data-testid="simulator-new-cash"
                inputMode="decimal"
                value={newCashInput}
                onChange={(event) =>
                  setNewCashInput(sanitizeMoneyInput(event.target.value))
                }
                placeholder="Ex.: 500,00"
                aria-invalid={!isBlank && !isValid}
                aria-describedby={
                  !isBlank && !isValid ? 'simulator-new-cash-error' : undefined
                }
              />
              {!isBlank && !isValid ? (
                <p
                  id="simulator-new-cash-error"
                  role="alert"
                  className="text-xs text-negative"
                >
                  Informe um valor válido maior ou igual a zero (ex.: 500,00).
                </p>
              ) : null}
            </div>

            <div className="grid gap-2.5 self-end">
              <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2">
                <Label
                  htmlFor="simulator-use-cash"
                  className="cursor-pointer text-sm font-normal"
                >
                  Usar saldo da Caixinha
                </Label>
                <Switch
                  id="simulator-use-cash"
                  data-testid="simulator-use-cash"
                  checked={useCashBalance}
                  onCheckedChange={setUseCashBalance}
                />
              </div>
              <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2">
                <Label
                  htmlFor="simulator-respect-limits"
                  className="cursor-pointer text-sm font-normal"
                >
                  Respeitar limites do usuário
                </Label>
                <Switch
                  id="simulator-respect-limits"
                  data-testid="simulator-respect-limits"
                  checked={respectUserLimits}
                  onCheckedChange={setRespectUserLimits}
                />
              </div>
              <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2">
                <Label
                  htmlFor="simulator-respect-phases"
                  className="cursor-pointer text-sm font-normal"
                >
                  Respeitar fases
                </Label>
                <Switch
                  id="simulator-respect-phases"
                  data-testid="simulator-respect-phases"
                  checked={respectPhases}
                  onCheckedChange={setRespectPhases}
                />
              </div>
            </div>
          </div>

          {isBlank ? (
            <div
              data-testid="simulator-empty"
              className="rounded-lg border border-dashed border-border bg-surface/60 p-4 text-sm text-muted-foreground"
            >
              Informe o novo valor disponível para simular a distribuição do
              aporte.
            </div>
          ) : !isValid || !plan ? (
            <div
              data-testid="simulator-invalid"
              className="rounded-lg border border-negative/30 bg-negative-bg p-4 text-sm text-negative"
            >
              Valor informado inválido. Use apenas números, vírgula ou ponto
              decimal.
            </div>
          ) : (
            <div className="space-y-5" data-testid="simulator-results">
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-lg border border-border bg-surface/60 p-3">
                  <dt className="text-xs text-muted-foreground">
                    Orçamento efetivo
                  </dt>
                  <dd className="mt-1 text-sm font-semibold">
                    <MoneyValue
                      value={plan.effectiveBudget}
                      data-testid="simulator-effective-budget"
                    />
                  </dd>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Base: Patrimônio da Carteira após o novo aporte
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface/60 p-3">
                  <dt className="text-xs text-muted-foreground">
                    Dinheiro novo
                  </dt>
                  <dd className="mt-1 text-base font-semibold">
                    <MoneyValue value={plan.newCashAmount} />
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-surface/60 p-3">
                  <dt className="text-xs text-muted-foreground">
                    Saldo usado da Caixinha
                  </dt>
                  <dd className="mt-1 text-base font-semibold">
                    <MoneyValue value={plan.cashBalanceUsed} />
                  </dd>
                </div>
                <div className="rounded-lg border border-border bg-surface/60 p-3">
                  <dt className="text-xs text-muted-foreground">
                    Sobra para a Caixinha
                  </dt>
                  <dd className="mt-1 text-base font-semibold">
                    <MoneyValue
                      value={plan.leftoverToCash}
                      data-testid="simulator-leftover"
                    />
                  </dd>
                </div>
              </dl>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Coins aria-hidden="true" className="size-4 text-primary" />
                  Alocação sugerida em cotas inteiras
                </h3>
                {plan.allocations.length === 0 ? (
                  <p
                    data-testid="simulator-no-allocations"
                    className="rounded-lg border border-dashed border-border bg-surface/60 p-4 text-sm text-muted-foreground"
                  >
                    Nenhum ativo elegível foi alocado com o orçamento efetivo
                    atual. O valor fica disponível na Caixinha.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table
                      data-testid="simulator-allocations"
                      className="w-full min-w-[560px] text-left text-sm"
                    >
                      <thead>
                        <tr className="border-b border-border text-xs text-muted-foreground">
                          <th scope="col" className="px-3 py-2 font-medium">
                            Ativo
                          </th>
                          <th scope="col" className="px-3 py-2 font-medium">
                            Cotas
                          </th>
                          <th scope="col" className="px-3 py-2 font-medium">
                            Preço unitário
                          </th>
                          <th scope="col" className="px-3 py-2 font-medium">
                            Custo estimado
                          </th>
                          <th scope="col" className="px-3 py-2 font-medium">
                            Taxas estimadas
                          </th>
                          <th scope="col" className="px-3 py-2 font-medium">
                            Critério da alocação
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {plan.allocations.map((allocation) => (
                          <tr
                            key={allocation.assetId}
                            data-testid={`simulator-allocation-${allocation.ticker}`}
                            className="border-b border-border/60 last:border-b-0"
                          >
                            <td className="px-3 py-2 font-mono font-semibold">
                              <Link
                                href={`/ativos/${allocation.ticker}`}
                                className="underline-offset-4 hover:text-primary hover:underline"
                              >
                                {allocation.ticker}
                              </Link>
                            </td>
                            <td className="px-3 py-2">
                              <MoneyValue
                                value={allocation.qty}
                                kind="quantity"
                                minimumFractionDigits={0}
                                maximumFractionDigits={0}
                                className="font-medium"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <MoneyValue
                                value={allocation.unitPrice}
                                kind="currency"
                                sensitive={false}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <MoneyValue
                                value={allocation.estimatedCost}
                                className="font-medium"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <MoneyValue value={allocation.estimatedFees} />
                            </td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">
                              {safeText(allocation.reason)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-border bg-surface/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Custo total alocado
                    </dt>
                    <dd className="mt-1 text-sm font-semibold">
                      <MoneyValue value={plan.totalAllocatedCost} />
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border bg-surface/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Taxas estimadas
                    </dt>
                    <dd className="mt-1 text-sm font-semibold">
                      <MoneyValue value={plan.totalEstimatedFees} />
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border bg-surface/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Total custo + taxas
                    </dt>
                    <dd className="mt-1 text-sm font-semibold">
                      <MoneyValue
                        value={
                          Number(plan.totalAllocatedCost) +
                          Number(plan.totalEstimatedFees)
                        }
                      />
                    </dd>
                  </div>
                </dl>
              </div>

              <div
                data-testid="simulator-challenge"
                className={cn(
                  'rounded-lg border p-3',
                  plan.challengeCellToMark !== null
                    ? 'border-positive/30 bg-positive-bg/40'
                    : 'border-border bg-surface/60',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {plan.challengeCellToMark !== null ? (
                    <CheckCircle2
                      aria-hidden="true"
                      className="size-4 text-positive"
                    />
                  ) : (
                    <PiggyBank
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                  )}
                  <h3 className="text-sm font-semibold text-foreground">
                    Desafio de Aportes
                  </h3>
                </div>
                {plan.challengeCellToMark !== null ? (
                  <p
                    data-testid="simulator-challenge-cell"
                    className="mt-1 text-sm text-foreground"
                  >
                    Casa elegível para marcar:{' '}
                    <span className={zenMode ? 'font-medium text-muted-foreground' : 'font-semibold'}>
                      {zenMode ? '•••••' : `#${plan.challengeCellToMark}`}
                    </span>
                    {plan.challengeCellNominalValue !== null ? (
                      <>
                        {' '}
                        — valor da casa{' '}
                        <MoneyValue
                          value={zenMode ? '' : plan.challengeCellNominalValue}
                          className={zenMode ? 'font-semibold text-muted-foreground' : 'font-semibold'}
                        />
                      </>
                    ) : null}
                    . A casa é limitada exclusivamente pelo dinheiro novo do
                    dia (regra anti-duplicação da Caixinha).
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {state?.challenge.enabled
                      ? 'Nenhuma casa aberta é elegível pelo dinheiro novo informado.'
                      : 'Desafio de Aportes desativado nas metas.'}
                  </p>
                )}
              </div>

              {plan.flags.length > 0 ? (
                <div className="space-y-2" data-testid="simulator-flags">
                  {plan.flags.map((flag) => (
                    <div
                      key={flag}
                      data-testid={`simulator-flag-${flag}`}
                      className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg/40 p-3 text-xs text-warning"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0"
                      />
                      <span>{FLAG_LABELS[flag]}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {plan.alternatives.length > 0 ? (
                <div className="space-y-2" data-testid="simulator-alternatives">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <ArrowRight aria-hidden="true" className="size-4 text-primary" />
                    Caminhos alternativos
                  </h3>
                  {plan.alternatives.map((alternative, index) => (
                    <div
                      key={`${alternative.kind}-${alternative.targetTicker ?? index}`}
                      data-testid={`simulator-alternative-${alternative.kind}`}
                      className="rounded-lg border border-border bg-surface/60 p-3 text-sm"
                    >
                      <p className="text-foreground">
                        {safeText(alternative.description)}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline">
                          {alternative.kind === 'ACCUMULATE_FOR_PRIORITY'
                            ? 'Acumular para o prioritário'
                            : 'Combinar com a Caixinha'}
                        </Badge>
                        {alternative.targetTicker ? (
                          <span className="font-mono">
                            {alternative.targetTicker}
                          </span>
                        ) : null}
                        {alternative.missingAmount !== undefined ? (
                          <span>
                            Faltam{' '}
                            <MoneyValue
                              value={alternative.missingAmount}
                              className="font-medium text-foreground"
                            />
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {plan.skippedAssets.length > 0 ? (
                <div className="space-y-2" data-testid="simulator-skipped">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <SkipForward
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                    Ativos não alocados
                  </h3>
                  <ul className="space-y-2">
                    {plan.skippedAssets.map((skipped) => (
                      <li
                        key={`${skipped.assetId}-${skipped.reason}`}
                        data-testid={`simulator-skipped-${skipped.ticker}`}
                        className="rounded-lg border border-border bg-surface/60 p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold">
                            {skipped.ticker}
                          </span>
                          <Badge variant="outline" className="text-xs">
                            {SKIP_REASON_LABELS[skipped.reason]}
                          </Badge>
                          {skipped.missingForOneShare !== undefined ? (
                            <span className="text-xs text-muted-foreground">
                              Faltam{' '}
                              <MoneyValue
                                value={skipped.missingForOneShare}
                                className="font-medium text-foreground"
                              />
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {(() => {
                            const assetCfg = state?.assets.find(
                              (a) => a.id === skipped.assetId,
                            );
                            const hasZeroTarget =
                              assetCfg &&
                              (!assetCfg.targetWeightPct ||
                                Number(assetCfg.targetWeightPct) <= 0) &&
                              assetCfg.goalBasis !== 'VALUE' &&
                              assetCfg.goalBasis !== 'SHARES';
                            if (skipped.reason === 'GOAL_COMPLETED' && hasZeroTarget) {
                              return `Defina uma meta em Metas para incluir ${skipped.ticker} na simulação.`;
                            }
                            return safeText(skipped.detail);
                          })()}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

export default RebalanceSimulator;
