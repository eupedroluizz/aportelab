'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ArrowRight, PiggyBank as PiggyBankIcon, Plus, Wallet } from 'lucide-react';

import { formatCivilDateShort } from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  buildPiggyBankEvolutionSeries,
  evaluatePiggyBanks,
  getTodayCivilDateSaoPaulo,
  PIGGY_BANK_CATEGORY_LABELS,
  PIGGY_BANK_SCOPE_LABELS,
  type CustodyPoolEvaluation,
  type PiggyBankEvaluation,
} from '@/lib/finance';
import type {
  CustodyPool,
  PiggyBank,
  PiggyBankCategory,
  PiggyBankEntry,
  PiggyBankScope,
  PortfolioState,
} from '@/lib/domain/types';

import { CofrinhosEvolutionChart } from './CofrinhosEvolutionChart';
import { CofrinhosLedger } from './CofrinhosLedger';
import {
  DisbandPoolModal,
  PiggyBankFormModal,
  PoolFormModal,
  ReconcilePoolModal,
  TransactionModal,
  TransferModal,
  type BuiltEntries,
} from './CofrinhosModals';

type GroupBy = 'none' | 'scope' | 'category';

interface BankGroup {
  key: string;
  label: string;
  items: PiggyBankEvaluation[];
}

function groupBanks(
  items: PiggyBankEvaluation[],
  groupBy: GroupBy,
): BankGroup[] {
  if (groupBy === 'none') {
    return [{ key: 'all', label: '', items }];
  }
  const map = new Map<string, BankGroup>();
  for (const item of items) {
    if (groupBy === 'scope') {
      const key = item.piggyBank.scope as PiggyBankScope;
      const group = map.get(key) ?? {
        key,
        label: PIGGY_BANK_SCOPE_LABELS[key],
        items: [],
      };
      group.items.push(item);
      map.set(key, group);
    } else {
      const key = item.piggyBank.category as PiggyBankCategory;
      const group = map.get(key) ?? {
        key,
        label: PIGGY_BANK_CATEGORY_LABELS[key],
        items: [],
      };
      group.items.push(item);
      map.set(key, group);
    }
  }
  return Array.from(map.values());
}

function promoCountdown(daysUntilPromoEnd: number | null): string {
  if (daysUntilPromoEnd === null) return 'Sem data promocional';
  if (daysUntilPromoEnd < 0) {
    return `Promoção encerrada há ${Math.abs(daysUntilPromoEnd)} dia(s)`;
  }
  if (daysUntilPromoEnd === 0) return 'Promoção termina hoje';
  if (daysUntilPromoEnd === 1) return 'Promoção termina em 1 dia';
  return `Promoção termina em ${daysUntilPromoEnd} dias`;
}

function PoolBanner({
  poolEval,
  onReconcile,
  onDisband,
}: {
  poolEval: CustodyPoolEvaluation;
  onReconcile: () => void;
  onDisband: () => void;
}) {
  const pool = poolEval.pool;
  return (
    <section
      data-testid={`custody-pool-banner-${pool.id}`}
      aria-label={`Pool de custódia ${pool.name}`}
      className="rounded-xl border border-primary/40 bg-surface p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              {pool.name}
            </h2>
            <Badge variant="positive">Pool ativo</Badge>
            {pool.institution ? (
              <Badge variant="outline">{pool.institution}</Badge>
            ) : null}
            {pool.yieldRateCdiPct ? (
              <Badge variant="neutral">
                {pool.yieldRateCdiPct}% do CDI (estimativa)
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              Saldo real consolidado:{' '}
              <strong className="text-foreground tabular-nums">
                <MoneyValue
                  value={poolEval.reportedRealBalanceDecimalString}
                  kind="currency"
                />
              </strong>
            </span>
            <span>
              Soma virtual dos cofrinhos:{' '}
              <strong className="text-foreground tabular-nums">
                <MoneyValue
                  value={poolEval.virtualSumDecimalString}
                  kind="currency"
                />
              </strong>
            </span>
            <span>
              Rendimento livre:{' '}
              <strong className="text-foreground tabular-nums">
                <MoneyValue
                  value={poolEval.unallocatedYieldDecimalString}
                  kind="currency"
                  showSign
                />
              </strong>
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {promoCountdown(poolEval.daysUntilPromoEnd)}
            {pool.promoEndDate
              ? ` · data final ${formatCivilDateShort(pool.promoEndDate)}`
              : ''}
            {pool.lastReconciledAt
              ? ` · última conciliação em ${formatCivilDateShort(pool.lastReconciledAt)}`
              : ''}
            . Rendimento estimado por taxa CDI; não constitui garantia de retorno.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`pool-reconcile-${pool.id}`}
            onClick={onReconcile}
          >
            Reconciliar saldo real
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`pool-disband-${pool.id}`}
            onClick={onDisband}
          >
            Desmembrar Pool
          </Button>
        </div>
      </div>

      {poolEval.hasNegativeDivergence ? (
        <p
          role="alert"
          data-testid={`pool-negative-alert-${pool.id}`}
          className="mt-3 rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning"
        >
          Divergência negativa: o saldo real consolidado está abaixo da soma
          virtual dos cofrinhos. Revise a conciliação antes de novas
          movimentações.
        </p>
      ) : poolEval.requiresReconciliation ? (
        <p className="mt-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          Há rendimento livre de{' '}
          <MoneyValue
            value={poolEval.unallocatedYieldDecimalString}
            kind="currency"
          />{' '}
          aguardando alocação aos cofrinhos vinculados ou conciliação do saldo
          real.
        </p>
      ) : null}

      {poolEval.subBanks.length > 0 ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Cofrinho vinculado
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Categoria
                </th>
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                  Saldo virtual
                </th>
              </tr>
            </thead>
            <tbody>
              {poolEval.subBanks.map((sub) => (
                <tr key={sub.piggyBank.id} className="border-b border-border/50 last:border-b-0">
                  <td className="py-1.5 pr-3 font-medium">
                    {sub.piggyBank.name}
                  </td>
                  <td className="py-1.5 pr-3 text-muted-foreground">
                    {PIGGY_BANK_CATEGORY_LABELS[sub.piggyBank.category]}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    <MoneyValue value={sub.balanceDecimalString} kind="currency" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Nenhum cofrinho ativo vinculado a este pool.
        </p>
      )}
    </section>
  );
}

function PiggyBankCard({
  item,
  poolsById,
  onDeposit,
  onWithdraw,
  onTransfer,
  onEdit,
}: {
  item: PiggyBankEvaluation;
  poolsById: Map<string, CustodyPool>;
  onDeposit: () => void;
  onWithdraw: () => void;
  onTransfer: () => void;
  onEdit: () => void;
}) {
  const bank = item.piggyBank;
  const pool = item.custodyPoolId ? poolsById.get(item.custodyPoolId) : null;
  const progressValue = Math.min(100, Math.max(0, Number(item.progressPct.toString())));
  const hasTarget = item.targetAmount !== null;
  const remainingPositive = item.remainingAmount.gt(0);

  return (
    <Card
      data-testid={`piggybank-card-${bank.id}`}
      className={item.archived ? 'opacity-60' : undefined}
    >
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <CardTitle className="text-base">{bank.name}</CardTitle>
            <p className="text-[11px] text-muted-foreground">
              {PIGGY_BANK_SCOPE_LABELS[bank.scope]} ·{' '}
              {PIGGY_BANK_CATEGORY_LABELS[bank.category]}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {pool ? <Badge variant="outline">Pool: {pool.name}</Badge> : null}
            {item.status === 'A_REPOR' ? (
              <Badge variant="warning">A repor</Badge>
            ) : item.status === 'META_BATIDA' ? (
              <Badge variant="neutral">Meta batida</Badge>
            ) : (
              <Badge variant="muted">Em andamento</Badge>
            )}
            {item.archived ? <Badge variant="muted">Arquivado</Badge> : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div>
          <p className="text-xs text-muted-foreground">Saldo atual</p>
          <p className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">
            <MoneyValue value={item.balanceDecimalString} kind="currency" />
          </p>
          {item.status === 'A_REPOR' ? (
            <p className="mt-1 text-xs text-warning">
              Valor a repor:{' '}
              <MoneyValue
                value={item.overdraftAmountDecimalString}
                kind="currency"
              />
            </p>
          ) : null}
        </div>

        {hasTarget && item.targetAmount !== null ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Progresso da meta</span>
              <span className="font-medium tabular-nums">
                <MoneyValue
                  value={item.progressPctDecimalString}
                  kind="percent"
                />
              </span>
            </div>
            <Progress
              value={progressValue}
              aria-label={`Progresso de ${bank.name}`}
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>
                Meta:{' '}
                <MoneyValue
                  value={item.targetAmountDecimalString}
                  kind="currency"
                />
              </span>
              <span>
                {remainingPositive ? (
                  <>
                    Faltam{' '}
                    <MoneyValue
                      value={item.remainingAmountDecimalString}
                      kind="currency"
                    />
                  </>
                ) : (
                  'Meta atingida'
                )}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            Sem meta definida para este cofrinho.
          </p>
        )}

        {item.targetDate ? (
          <p className="text-[11px] text-muted-foreground">
            Data alvo: {formatCivilDateShort(item.targetDate)}
          </p>
        ) : null}

        {bank.note ? (
          <p className="text-[11px] text-muted-foreground">{bank.note}</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {!item.archived ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid={`piggybank-deposit-${bank.id}`}
                onClick={onDeposit}
              >
                + Depositar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid={`piggybank-withdraw-${bank.id}`}
                onClick={onWithdraw}
              >
                − Sacar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid={`piggybank-transfer-${bank.id}`}
                onClick={onTransfer}
              >
                ⇄ Transferir
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid={`piggybank-edit-${bank.id}`}
            onClick={onEdit}
          >
            Editar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function CofrinhosPage() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;
  const today = React.useMemo(() => getTodayCivilDateSaoPaulo(), []);

  const [groupBy, setGroupBy] = React.useState<GroupBy>('scope');
  const [bankFormOpen, setBankFormOpen] = React.useState(false);
  const [editingBank, setEditingBank] = React.useState<PiggyBank | null>(null);
  const [poolFormOpen, setPoolFormOpen] = React.useState(false);
  const [editingPool, setEditingPool] = React.useState<CustodyPool | null>(null);
  const [txState, setTxState] = React.useState<{
    mode: 'deposit' | 'withdraw';
    bank: PiggyBank;
  } | null>(null);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [transferSourceId, setTransferSourceId] = React.useState<string | null>(null);
  const [reconcilePool, setReconcilePool] = React.useState<CustodyPool | null>(null);
  const [disbandPool, setDisbandPool] = React.useState<CustodyPool | null>(null);

  const evaluation = React.useMemo(
    () => (state ? evaluatePiggyBanks(state, today) : null),
    [state, today],
  );
  const evolutionPoints = React.useMemo(
    () => (state ? buildPiggyBankEvolutionSeries(state, today) : []),
    [state, today],
  );
  const poolsById = React.useMemo(
    () => new Map((state?.custodyPools ?? []).map((pool) => [pool.id, pool])),
    [state?.custodyPools],
  );
  const activePools = React.useMemo(
    () =>
      evaluation
        ? evaluation.custodyPools.filter((item) => item.pool.status === 'ACTIVE')
        : [],
    [evaluation],
  );
  const disbandedPools = React.useMemo(
    () =>
      (state?.custodyPools ?? []).filter((pool) => pool.status === 'DISBANDED'),
    [state?.custodyPools],
  );

  const groups = React.useMemo(
    () => groupBanks(evaluation?.piggyBanks ?? [], groupBy),
    [evaluation, groupBy],
  );

  const applyEntries = React.useCallback(
    async (built: BuiltEntries) => {
      try {
        await portfolio.updatePortfolio(
          (current): PortfolioState => ({
            ...current,
            piggyBankEntries: [
              ...current.piggyBankEntries,
              ...built.piggyBankEntries,
            ],
            cashLedger: [...current.cashLedger, ...built.cashLedgerEntries],
          }),
        );
        setTxState(null);
        setTransferOpen(false);
        toast.success('Lançamento registrado.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível registrar o lançamento.',
        );
      }
    },
    [portfolio],
  );

  const persistBank = React.useCallback(
    async (bank: PiggyBank) => {
      try {
        await portfolio.updatePortfolio((current): PortfolioState => {
          const exists = current.piggyBanks.some((item) => item.id === bank.id);
          return {
            ...current,
            piggyBanks: exists
              ? current.piggyBanks.map((item) =>
                  item.id === bank.id ? bank : item,
                )
              : [...current.piggyBanks, bank],
          };
        });
        setBankFormOpen(false);
        setEditingBank(null);
        toast.success('Cofrinho salvo.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível salvar o cofrinho.',
        );
      }
    },
    [portfolio],
  );

  const persistPool = React.useCallback(
    async (pool: CustodyPool) => {
      try {
        await portfolio.updatePortfolio((current): PortfolioState => {
          const exists = current.custodyPools.some((item) => item.id === pool.id);
          return {
            ...current,
            custodyPools: exists
              ? current.custodyPools.map((item) =>
                  item.id === pool.id ? pool : item,
                )
              : [...current.custodyPools, pool],
          };
        });
        setPoolFormOpen(false);
        setEditingPool(null);
        toast.success('Pool salvo.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível salvar o pool.',
        );
      }
    },
    [portfolio],
  );

  const applyReconciliation = React.useCallback(
    async (nextPool: CustodyPool, entries: PiggyBankEntry[]) => {
      try {
        await portfolio.updatePortfolio(
          (current): PortfolioState => ({
            ...current,
            custodyPools: current.custodyPools.map((item) =>
              item.id === nextPool.id ? nextPool : item,
            ),
            piggyBankEntries: [...current.piggyBankEntries, ...entries],
          }),
        );
        setReconcilePool(null);
        toast.success('Saldo real reconciliado.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível reconciliar o pool.',
        );
      }
    },
    [portfolio],
  );

  const applyDisband = React.useCallback(
    async (
      nextPool: CustodyPool,
      unlinkPiggyBankIds: string[],
      entries: PiggyBankEntry[],
    ) => {
      try {
        await portfolio.updatePortfolio((current): PortfolioState => {
          const unlinkSet = new Set(unlinkPiggyBankIds);
          return {
            ...current,
            custodyPools: current.custodyPools.map((item) =>
              item.id === nextPool.id ? nextPool : item,
            ),
            piggyBanks: current.piggyBanks.map((bank) => {
              if (!unlinkSet.has(bank.id)) return bank;
              const nextBank: PiggyBank = { ...bank };
              delete nextBank.custodyPoolId;
              return nextBank;
            }),
            piggyBankEntries: [...current.piggyBankEntries, ...entries],
          };
        });
        setDisbandPool(null);
        toast.success('Pool desmembrado.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível desmembrar o pool.',
        );
      }
    },
    [portfolio],
  );

  if (!state || !evaluation) {
    return (
      <div data-testid="cofrinhos-page" className="mx-auto max-w-6xl space-y-5">
        {portfolio.isLoading ? (
          <EmptyState
            title="Carregando cofrinhos"
            description="Aguardando a leitura do armazenamento local."
            icon={Wallet}
          />
        ) : (
          <EmptyState
            title="Cofrinhos indisponíveis"
            description="Não foi possível carregar o estado atual da carteira."
            icon={PiggyBankIcon}
          />
        )}
      </div>
    );
  }

  return (
    <div data-testid="cofrinhos-page" className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Cofrinhos & Reservas
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Organize objetivos pessoais, reservas e o caixa de investimentos em
            cofrinhos separados, com metas, pools de custódia conciliáveis e
            transferências atômicas. Cofrinhos pessoais não interferem na
            rentabilidade da carteira.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/evolucao"
            className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Evolução detalhada
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="cofrinhos-new-pool"
            onClick={() => {
              setEditingPool(null);
              setPoolFormOpen(true);
            }}
          >
            <Plus aria-hidden="true" />
            Novo Pool
          </Button>
          <Button
            type="button"
            size="sm"
            data-testid="cofrinhos-new-bank"
            onClick={() => {
              setEditingBank(null);
              setBankFormOpen(true);
            }}
          >
            <Plus aria-hidden="true" />
            Novo Cofrinho
          </Button>
        </div>
      </header>

      <section
        aria-label="Resumo consolidado dos cofrinhos"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div
          data-testid="cofrinhos-kpi-personal"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="text-xs font-medium text-muted-foreground">
            Total Cofrinhos Pessoais
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue value={evaluation.totalPersonalBalanceDecimalString} kind="currency" />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Objetivos pessoais ativos, isolados do desempenho da carteira.
          </p>
        </div>
        <div
          data-testid="cofrinhos-kpi-investment"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="text-xs font-medium text-muted-foreground">
            Caixa de Investimentos
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue
              value={evaluation.totalInvestmentCashBalanceDecimalString}
              kind="currency"
            />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Saldo disponível nos cofrinhos de escopo INVESTMENT_CASH.
          </p>
        </div>
        <div
          data-testid="cofrinhos-kpi-pool-yield"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="text-xs font-medium text-muted-foreground">
            Rendimento Livre em Pools
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue
              value={evaluation.totalUnallocatedPoolYieldDecimalString}
              kind="currency"
              showSign
            />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Diferença entre saldo real consolidado e soma virtual dos cofrinhos.
          </p>
        </div>
        {evaluation.totalOverdraftToReplenish.gt(0) ? (
          <div
            data-testid="cofrinhos-kpi-overdraft"
            className="rounded-xl border border-warning/40 bg-warning-bg p-4"
          >
            <p className="text-xs font-medium text-warning">Total a Repor</p>
            <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums text-warning">
              <MoneyValue
                value={evaluation.totalOverdraftToReplenishDecimalString}
                kind="currency"
              />
            </p>
            <p className="mt-0.5 text-[11px] text-warning">
              Soma dos saldos negativos em cofrinhos com adiantamento temporário.
            </p>
          </div>
        ) : null}
        <div
          data-testid="cofrinhos-kpi-global"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="text-xs font-medium text-muted-foreground">
            Consolidado Global
          </p>
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
            <MoneyValue
              value={evaluation.globalConsolidatedBalanceDecimalString}
              kind="currency"
            />
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Cofrinhos pessoais + caixa de investimentos + rendimento livre.
          </p>
        </div>
      </section>

      {activePools.length > 0 ? (
        <div className="space-y-3">
          {activePools.map((poolEval) => (
            <PoolBanner
              key={poolEval.pool.id}
              poolEval={poolEval}
              onReconcile={() => setReconcilePool(poolEval.pool)}
              onDisband={() => setDisbandPool(poolEval.pool)}
            />
          ))}
        </div>
      ) : null}

      {disbandedPools.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-xs text-muted-foreground">
          <span>Pools desmembrados:</span>
          {disbandedPools.map((pool) => (
            <Badge key={pool.id} variant="muted">
              {pool.name}
            </Badge>
          ))}
        </div>
      ) : null}

      <section aria-label="Cofrinhos" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Cofrinhos</h2>
            <p className="text-xs text-muted-foreground">
              Agrupe por escopo ou categoria e use as ações rápidas para
              movimentar cada cofrinho.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="cofrinhos-group-by"
              className="text-xs text-muted-foreground"
            >
              Agrupar por
            </label>
            <select
              id="cofrinhos-group-by"
              data-testid="cofrinhos-group-by"
              value={groupBy}
              onChange={(event) => setGroupBy(event.target.value as GroupBy)}
              className="h-9 rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="none">Sem agrupamento</option>
              <option value="scope">Escopo</option>
              <option value="category">Categoria</option>
            </select>
          </div>
        </div>

        {evaluation.piggyBanks.length === 0 ? (
          <EmptyState
            title="Nenhum cofrinho cadastrado"
            description="Crie seu primeiro cofrinho para organizar reservas e objetivos."
            icon={PiggyBankIcon}
          />
        ) : (
          groups.map((group) => (
            <div key={group.key} className="space-y-3">
              {group.label ? (
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.label}
                </h3>
              ) : null}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {group.items.map((item) => (
                  <PiggyBankCard
                    key={item.piggyBank.id}
                    item={item}
                    poolsById={poolsById}
                    onDeposit={() =>
                      setTxState({ mode: 'deposit', bank: item.piggyBank })
                    }
                    onWithdraw={() =>
                      setTxState({ mode: 'withdraw', bank: item.piggyBank })
                    }
                    onTransfer={() => {
                      setTransferSourceId(item.piggyBank.id);
                      setTransferOpen(true);
                    }}
                    onEdit={() => {
                      setEditingBank(item.piggyBank);
                      setBankFormOpen(true);
                    }}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      <section
        aria-label="Evolução dos cofrinhos"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            Evolução diária dos cofrinhos
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Saldos consolidados, pessoais, caixa de investimentos e rendimento
            livre em pools ao longo do tempo. No Modo Zen a série é exibida em
            Base 100 relativa, sem valores monetários reais.
          </p>
        </div>
        <CofrinhosEvolutionChart points={evolutionPoints} />
      </section>

      <CofrinhosLedger state={state} today={today} />

      <footer className="rounded-xl border border-border bg-muted/20 px-4 py-3 text-[11px] text-muted-foreground">
        Ferramenta de organização pessoal e simulação matemática neutra. Não
        constitui recomendação de compra ou venda de ativos (CVM Res. 19/20).
        Rendimentos estimados por percentual de CDI são hipotéticos e não
        garantem rentabilidade futura.
      </footer>

      <PiggyBankFormModal
        open={bankFormOpen}
        onOpenChange={(open) => {
          setBankFormOpen(open);
          if (!open) setEditingBank(null);
        }}
        custodyPools={state.custodyPools}
        initial={editingBank}
        onSubmit={persistBank}
      />
      <PoolFormModal
        open={poolFormOpen}
        onOpenChange={(open) => {
          setPoolFormOpen(open);
          if (!open) setEditingPool(null);
        }}
        initial={editingPool}
        onSubmit={persistPool}
      />
      <TransactionModal
        open={txState !== null}
        onOpenChange={(open) => {
          if (!open) setTxState(null);
        }}
        state={state}
        mode={txState?.mode ?? 'deposit'}
        bank={txState?.bank ?? null}
        today={today}
        onSubmit={applyEntries}
      />
      <TransferModal
        open={transferOpen}
        onOpenChange={(open) => {
          setTransferOpen(open);
          if (!open) setTransferSourceId(null);
        }}
        state={state}
        today={today}
        preselectedSourceId={transferSourceId}
        onSubmit={applyEntries}
      />
      <ReconcilePoolModal
        open={reconcilePool !== null}
        onOpenChange={(open) => {
          if (!open) setReconcilePool(null);
        }}
        state={state}
        pool={reconcilePool}
        today={today}
        onSubmit={applyReconciliation}
      />
      <DisbandPoolModal
        open={disbandPool !== null}
        onOpenChange={(open) => {
          if (!open) setDisbandPool(null);
        }}
        state={state}
        pool={disbandPool}
        today={today}
        onSubmit={applyDisband}
      />
    </div>
  );
}
