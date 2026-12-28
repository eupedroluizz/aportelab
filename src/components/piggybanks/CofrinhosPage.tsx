'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, Calendar, PiggyBank as PiggyBankIcon, Plus, Wallet } from 'lucide-react';

import { formatCivilDateShort } from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EmptyState } from '@/components/shared/EmptyState';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import {
  applyPoolReportedBalanceDelta,
  buildPiggyBankEvolutionSeries,
  D,
  Decimal,
  evaluatePiggyBanks,
  getTodayCivilDateSaoPaulo,
  PIGGY_BANK_CATEGORY_LABELS,
  PIGGY_BANK_SCOPE_LABELS,
  type CustodyPoolEvaluation,
  type PiggyBankEvaluation,
} from '@/lib/finance';
import type {
  CashLedgerEntry,
  CustodyPool,
  PiggyBank,
  PiggyBankCategory,
  PiggyBankEntry,
  PiggyBankScope,
  PortfolioState,
} from '@/lib/domain/types';

import { CofrinhosEvolutionChart } from './CofrinhosEvolutionChart';
import {
  CofrinhosLedger,
  type CofrinhosLedgerDeleteTarget,
} from './CofrinhosLedger';
import {
  DisbandPoolModal,
  PiggyBankFormModal,
  PoolFormModal,
  ReconcilePoolModal,
  TransactionModal,
  TransferModal,
  type BuiltEntries,
} from './CofrinhosModals';
import { MonthlyPlanningTab } from './MonthlyPlanningTab';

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
  isEssential,
  onEdit,
  onReconcile,
  onDisband,
}: {
  poolEval: CustodyPoolEvaluation;
  isEssential: boolean;
  onEdit: () => void;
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
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              {pool.name}
              <GlossaryHelp termKey="custody_pool" />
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
            {!isEssential ? (
              <>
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
              </>
            ) : null}
          </div>
          {!isEssential ? (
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
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`pool-edit-${pool.id}`}
            onClick={onEdit}
          >
            Editar
          </Button>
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

function computePoolBalanceDeltas(
  current: PortfolioState,
  piggyBankEntries: PiggyBankEntry[],
  cashLedgerEntries: CashLedgerEntry[],
  sign: 1 | -1 = 1,
): Map<string, Decimal> {
  const bankMap = new Map(current.piggyBanks.map((b) => [b.id, b]));
  const deltaMap = new Map<string, Decimal>();

  const addDelta = (poolId: string | undefined, amount: Decimal) => {
    if (!poolId || amount.eq(0)) return;
    const prev = deltaMap.get(poolId) ?? D(0);
    deltaMap.set(poolId, prev.plus(amount.times(sign)));
  };

  const resolvePoolId = (entry: PiggyBankEntry): string | undefined => {
    if (entry.custodyPoolId) return entry.custodyPoolId;
    return bankMap.get(entry.piggyBankId)?.custodyPoolId;
  };

  // Track transfer entries grouped by linkedTransferId across both ledgers
  const transferGroups = new Map<
    string,
    { outPoolId?: string; inPoolId?: string; amount?: Decimal }
  >();

  for (const entry of piggyBankEntries) {
    const amount = D(entry.amount);
    if (entry.type === 'DEPOSIT' || entry.type === 'REIMBURSEMENT') {
      addDelta(resolvePoolId(entry), amount);
    } else if (entry.type === 'WITHDRAWAL') {
      addDelta(resolvePoolId(entry), amount.neg());
    } else if (
      (entry.type === 'TRANSFER_OUT' || entry.type === 'TRANSFER_IN') &&
      entry.linkedTransferId
    ) {
      const group = transferGroups.get(entry.linkedTransferId) ?? {};
      group.amount = amount;
      if (entry.type === 'TRANSFER_OUT') {
        group.outPoolId = resolvePoolId(entry);
      } else {
        group.inPoolId = resolvePoolId(entry);
      }
      transferGroups.set(entry.linkedTransferId, group);
    }
    // YIELD_CREDIT comes from inside the pool itself -> delta 0
  }

  for (const entry of cashLedgerEntries) {
    if (!entry.linkedTransferId) continue;
    const group = transferGroups.get(entry.linkedTransferId) ?? {};
    group.amount = D(entry.amount);
    // Cash ledger is INVESTMENT_CASH (outside custody pools)
    if (entry.type === 'WITHDRAWAL') {
      group.outPoolId = undefined;
    } else if (entry.type === 'DEPOSIT') {
      group.inPoolId = undefined;
    }
    transferGroups.set(entry.linkedTransferId, group);
  }

  for (const group of transferGroups.values()) {
    if (!group.amount) continue;
    // Transfer between two sub-banks of the same pool -> delta 0
    if (group.outPoolId && group.inPoolId && group.outPoolId === group.inPoolId) {
      continue;
    }
    if (group.outPoolId) addDelta(group.outPoolId, group.amount.neg());
    if (group.inPoolId) addDelta(group.inPoolId, group.amount);
  }

  return deltaMap;
}

function applyPoolBalanceDeltas(
  pools: CustodyPool[],
  deltaMap: Map<string, Decimal>,
): CustodyPool[] {
  if (deltaMap.size === 0) return pools;
  return pools.map((pool) => {
    if (pool.status !== 'ACTIVE' || pool.lastReportedRealBalance === undefined) {
      return pool;
    }
    const delta = deltaMap.get(pool.id);
    if (!delta || delta.eq(0)) return pool;
    return {
      ...pool,
      lastReportedRealBalance: applyPoolReportedBalanceDelta(
        pool.lastReportedRealBalance,
        delta,
      ),
    };
  });
}

export function CofrinhosPage() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;
  const today = React.useMemo(() => getTodayCivilDateSaoPaulo(), []);
  const router = useRouter();

  const { mode: experienceMode } = useExperienceMode();
  const isEssential = experienceMode === 'essential';

  // Tab state synchronized with URL ?tab=...
  // Initialize from URL on first client render (avoids SSR issues with useSearchParams)
  const [activeTab, setActiveTab] = React.useState<'cofrinhos' | 'extrato' | 'planejamento'>('cofrinhos');
  const [isMounted, setIsMounted] = React.useState(false);

  React.useEffect(() => {
    setIsMounted(true);
    // Read URL on mount
    const urlParams = new URLSearchParams(window.location.search);
    const tab = urlParams.get('tab') as 'cofrinhos' | 'extrato' | 'planejamento' | null;
    if (tab && ['cofrinhos', 'extrato', 'planejamento'].includes(tab)) {
      setActiveTab(tab);
    }
  }, []);

  const handleTabChange = (tab: 'cofrinhos' | 'extrato' | 'planejamento') => {
    setActiveTab(tab);
    router.replace(`/cofrinhos?tab=${tab}`, { scroll: false });
  };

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

  const showUndoToast = React.useCallback(
    (message: string) => {
      toast.success(message, {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void portfolio.undo().then((restored) => {
              if (restored) toast.success('Alteração desfeita.');
            });
          },
        },
      });
    },
    [portfolio],
  );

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
        await portfolio.updatePortfolio((current): PortfolioState => {
          const deltaMap = computePoolBalanceDeltas(
            current,
            built.piggyBankEntries,
            built.cashLedgerEntries,
            1,
          );
          return {
            ...current,
            piggyBankEntries: [
              ...current.piggyBankEntries,
              ...built.piggyBankEntries,
            ],
            cashLedger: [...current.cashLedger, ...built.cashLedgerEntries],
            custodyPools: applyPoolBalanceDeltas(current.custodyPools, deltaMap),
          };
        });
        setTxState(null);
        setTransferOpen(false);
        showUndoToast('Lançamento registrado.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível registrar o lançamento.',
        );
      }
    },
    [portfolio, showUndoToast],
  );

  const deleteLedgerEntry = React.useCallback(
    async (target: CofrinhosLedgerDeleteTarget) => {
      try {
        await portfolio.updatePortfolio((current): PortfolioState => {
          const removedPiggy = target.linkedTransferId
            ? current.piggyBankEntries.filter(
                (entry) => entry.linkedTransferId === target.linkedTransferId,
              )
            : current.piggyBankEntries.filter((entry) => entry.id === target.id);
          const removedCash = target.linkedTransferId
            ? current.cashLedger.filter(
                (entry) => entry.linkedTransferId === target.linkedTransferId,
              )
            : [];
          const removedPiggyIds = new Set(removedPiggy.map((e) => e.id));
          const removedCashIds = new Set(removedCash.map((e) => e.id));
          const deltaMap = computePoolBalanceDeltas(
            current,
            removedPiggy,
            removedCash,
            -1,
          );
          return {
            ...current,
            piggyBankEntries: current.piggyBankEntries.filter(
              (entry) => !removedPiggyIds.has(entry.id),
            ),
            cashLedger: current.cashLedger.filter(
              (entry) => !removedCashIds.has(entry.id),
            ),
            custodyPools: applyPoolBalanceDeltas(current.custodyPools, deltaMap),
          };
        });
        showUndoToast(
          target.linkedTransferId
            ? 'Transferência excluída (ambos os lados).'
            : 'Lançamento excluído.',
        );
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível excluir o lançamento.',
        );
      }
    },
    [portfolio, showUndoToast],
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
        showUndoToast('Cofrinho salvo.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível salvar o cofrinho.',
        );
      }
    },
    [portfolio, showUndoToast],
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
        showUndoToast('Pool salvo.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível salvar o pool.',
        );
      }
    },
    [portfolio, showUndoToast],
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
        showUndoToast('Saldo real reconciliado.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível reconciliar o pool.',
        );
      }
    },
    [portfolio, showUndoToast],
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
        showUndoToast('Pool desmembrado.');
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível desmembrar o pool.',
        );
      }
    },
    [portfolio, showUndoToast],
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
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground">
            Cofrinhos & Reservas
            <GlossaryHelp termKey="cofrinhos" />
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
          <Link
            href="/impostos"
            className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Impostos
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
            Saldo disponível nos cofrinhos de escopo {PIGGY_BANK_SCOPE_LABELS.INVESTMENT_CASH}.
          </p>
        </div>
        {!isEssential ? (
          <div
            data-testid="cofrinhos-kpi-pool-yield"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              Rendimento Livre em Pools
              <GlossaryHelp termKey="custody_pool" />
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
        ) : null}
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
              isEssential={isEssential}
              onEdit={() => {
                setEditingPool(poolEval.pool);
                setPoolFormOpen(true);
              }}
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

      {/* Tab navigation at the top */}
      <Tabs
        value={activeTab}
        onValueChange={(value) => handleTabChange(value as 'cofrinhos' | 'extrato' | 'planejamento')}
        className="w-full"
      >
        <TabsList className="mb-4">
          <TabsTrigger value="cofrinhos" data-testid="tab-cofrinhos">
            <PiggyBankIcon className="mr-1.5 h-4 w-4" />
            Meus Cofrinhos
          </TabsTrigger>
          <TabsTrigger value="extrato" data-testid="tab-extrato">
            <Wallet className="mr-1.5 h-4 w-4" />
            Livro-Caixa
          </TabsTrigger>
          <TabsTrigger value="planejamento" data-testid="tab-planejamento">
            <Calendar className="mr-1.5 h-4 w-4" />
            Planejamento Mensal
          </TabsTrigger>
        </TabsList>

        {/* Tab Content: Meus Cofrinhos */}
        <TabsContent value="cofrinhos" className="space-y-4">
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
                  className="shrink-0 text-xs text-muted-foreground"
                >
                  Agrupar por
                </label>
                <select
                  id="cofrinhos-group-by"
                  data-testid="cofrinhos-group-by"
                  value={groupBy}
                  onChange={(event) => setGroupBy(event.target.value as GroupBy)}
                  className="h-9 self-center rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
        </TabsContent>

        {/* Tab Content: Livro-Caixa */}
        <TabsContent value="extrato">
          <CofrinhosLedger
            state={state}
            today={today}
            onDeleteEntry={deleteLedgerEntry}
          />
        </TabsContent>

        {/* Tab Content: Planejamento Mensal */}
        <TabsContent value="planejamento">
          {state.monthlyPlanning.enabled ? (
            <section
              aria-label="Planejamento Mensal e Cascata"
              data-testid="cofrinhos-monthly-section"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  data-testid="tab-monthly-planning"
                  className="text-base font-semibold text-foreground"
                >
                  Planejamento Mensal &amp; Cascata
                </h2>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void portfolio.updatePortfolio((current) => ({
                      ...current,
                      monthlyPlanning: {
                        ...current.monthlyPlanning,
                        enabled: false,
                      },
                    }));
                  }}
                >
                  Ocultar módulo
                </Button>
              </div>
              <MonthlyPlanningTab
                state={state}
                today={today}
                canUndo={portfolio.canUndo}
                onUndo={async () => {
                  await portfolio.undo();
                }}
                onUpdateState={async (updater) => {
                  await portfolio.updatePortfolio(updater);
                }}
              />
            </section>
          ) : (
            <section
              data-testid="enable-monthly-planning-cta"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-surface/60 p-4"
            >
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-foreground">
                  Planejamento Mensal &amp; Cascata (opcional)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Ative para distribuir receitas por prioridade entre cofrinhos, acompanhar saques
                  sazonais e auditar a blindagem dos próximos 12 meses.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="enable-monthly-planning-btn"
                onClick={() => {
                  void portfolio.updatePortfolio((current) => ({
                    ...current,
                    monthlyPlanning: {
                      ...current.monthlyPlanning,
                      enabled: true,
                    },
                  }));
                }}
              >
                Ativar Planejamento Mensal
              </Button>
            </section>
          )}
        </TabsContent>
      </Tabs>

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
        currentBalance={
          editingBank
            ? evaluation.piggyBanks.find(
                (item) => item.piggyBank.id === editingBank.id,
              )?.balanceDecimalString
            : undefined
        }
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
