'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ListChecks,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useZenMode } from '@/hooks/useZenMode';
import {
  asDecimalString,
  type CashLedgerEntry,
  type CivilDate,
  type IncomeSource,
  type IncomeSourceKind,
  type MonthlyExecutionRecord,
  type PiggyBankEntry,
  type PlannedExpenseRule,
  type PortfolioState,
} from '@/lib/domain/types';
import { D, ZERO, roundMoney } from '@/lib/finance/decimal';
import {
  auditMonthlyPlan,
  computeWaterfallAllocation,
} from '@/lib/finance/monthly-planner';
import type { MonthlyAuditIssueCode } from '@/lib/finance/contracts';

export interface MonthlyPlanningTabProps {
  state: PortfolioState;
  today: CivilDate;
  canUndo: boolean;
  onUndo: () => Promise<void>;
  onUpdateState: (updater: (current: PortfolioState) => PortfolioState) => Promise<void>;
}

const AUDIT_LABELS: Record<MonthlyAuditIssueCode, string> = {
  LEAD_TIME_VIOLATION: 'Falta cobertura antecipada',
  DISTRIBUTION_MISMATCH: 'Divergência na distribuição',
  PROJECTED_NEGATIVE_BALANCE: 'Saldo projetado negativo',
  ORIGIN_RESTRICTION_VIOLATION: 'Restrição de origem violada',
};

function formatYearMonth(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  return `${parts[1]}/${parts[0]}`;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function MonthlyPlanningTab({
  state,
  today,
  canUndo,
  onUndo,
  onUpdateState,
}: MonthlyPlanningTabProps) {
  const { zenMode } = useZenMode();
  const mp = state.monthlyPlanning;

  const evaluation = React.useMemo(
    () => auditMonthlyPlan(state, today, 12),
    [state, today],
  );

  // Alerts "view all" state
  const [showAllAlerts, setShowAllAlerts] = React.useState(false);
  const totalAlerts = evaluation.issues.length;

  // Checklist year-month state (separate from evaluation for navigation)
  const [checklistYearMonth, setChecklistYearMonth] = React.useState(
    evaluation.currentYearMonth,
  );

  // Helper: add/subtract months to year-month string
  const addMonths = (ym: string, delta: number): string => {
    const year = Number(ym.slice(0, 4));
    const month = Number(ym.slice(5, 7));
    const totalMonths = year * 12 + (month - 1) + delta;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = totalMonths - targetYear * 12 + 1;
    return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}`;
  };

  const prevYearMonth = addMonths(evaluation.currentYearMonth, -1);
  const nextYearMonth = addMonths(evaluation.currentYearMonth, 1);

  const piggyBankNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const pb of state.piggyBanks) {
      map.set(pb.id, pb.name);
    }
    return map;
  }, [state.piggyBanks]);

  // Distribution / Waterfall execution panel state
  const [distOpen, setDistOpen] = React.useState(false);
  const [selectedWaterfallId, setSelectedWaterfallId] = React.useState<string>(
    () => mp.waterfalls.find((w) => w.active)?.id ?? mp.waterfalls[0]?.id ?? '',
  );
  const [receivedInput, setReceivedInput] = React.useState<string>(() => {
    const firstWf = mp.waterfalls.find((w) => w.active) ?? mp.waterfalls[0];
    const linkedSrc = mp.incomeSources.find((s) => s.id === firstWf?.incomeSourceId);
    return linkedSrc?.expectedAmount ?? '1000.00';
  });

  // Checklist actual amount inputs
  const [actualInputs, setActualInputs] = React.useState<Record<string, string>>({});
  const [redirectBankByRule, setRedirectBankByRule] = React.useState<Record<string, string>>({});

  // Quick-add IncomeSource form
  const [newSourceName, setNewSourceName] = React.useState('');
  const [newSourceKind, setNewSourceKind] = React.useState<IncomeSourceKind>('FIXED_RECURRING');
  const [newSourceAmount, setNewSourceAmount] = React.useState('');

  // Quick-add ExpenseRule form
  const [newRuleName, setNewRuleName] = React.useState('');
  const [newRuleAmount, setNewRuleAmount] = React.useState('');
  const [newRuleBankId, setNewRuleBankId] = React.useState<string>(
    () => state.piggyBanks.find((pb) => !pb.archived)?.id ?? '',
  );
  const [newRuleLeadTime, setNewRuleLeadTime] = React.useState('1');

  const selectedWaterfall = React.useMemo(
    () => mp.waterfalls.find((w) => w.id === selectedWaterfallId) ?? mp.waterfalls[0] ?? null,
    [mp.waterfalls, selectedWaterfallId],
  );

  const parsedReceived = React.useMemo(() => {
    const normalized = receivedInput.replace(',', '.').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
    const dec = D(normalized);
    return dec.gt(ZERO) ? roundMoney(dec) : null;
  }, [receivedInput]);

  const waterfallPreview = React.useMemo(() => {
    if (!selectedWaterfall || !parsedReceived) return null;
    return computeWaterfallAllocation(selectedWaterfall, parsedReceived);
  }, [selectedWaterfall, parsedReceived]);

  const handleConfirmDistribution = async () => {
    if (!selectedWaterfall || !waterfallPreview || !parsedReceived) return;

    const generatedEntryIds: string[] = [];
    const newCashEntries: CashLedgerEntry[] = [];
    const newPiggyEntries: PiggyBankEntry[] = [];

    for (const step of waterfallPreview.steps) {
      if (D(step.allocatedAmount).lte(ZERO)) continue;
      const bank = state.piggyBanks.find((pb) => pb.id === step.targetPiggyBankId);
      if (!bank) continue;

      if (
        bank.allowedIncomeKinds &&
        bank.allowedIncomeKinds.length > 0 &&
        !bank.allowedIncomeKinds.includes(selectedWaterfall.originKind)
      ) {
        toast.error(
          `Cofrinho "${bank.name}" não aceita origem ${selectedWaterfall.originKind}.`,
        );
        return;
      }

      const entryId = makeId('mp-dist');
      generatedEntryIds.push(entryId);
      if (bank.scope === 'INVESTMENT_CASH') {
        newCashEntries.push({
          id: entryId,
          date: today,
          type: 'DEPOSIT',
          amount: step.allocatedAmount,
          piggyBankId: bank.id,
          note: `Cascata: ${selectedWaterfall.name} — ${step.label}`,
        });
      } else {
        newPiggyEntries.push({
          id: entryId,
          piggyBankId: bank.id,
          date: today,
          type: 'DEPOSIT',
          amount: step.allocatedAmount,
          originKind: selectedWaterfall.originKind,
          note: `Cascata: ${selectedWaterfall.name} — ${step.label}`,
        });
      }
    }

    if (generatedEntryIds.length === 0) {
      toast.info('Nenhum depósito elegível para executar.');
      return;
    }

    const execution: MonthlyExecutionRecord = {
      id: makeId('exec-wf'),
      yearMonth: evaluation.currentYearMonth,
      date: today,
      kind: 'WATERFALL',
      waterfallId: selectedWaterfall.id,
      ...(selectedWaterfall.incomeSourceId
        ? { incomeSourceId: selectedWaterfall.incomeSourceId }
        : {}),
      actualAmount: parsedReceived,
      generatedEntryIds,
      note: `Execução da cascata ${selectedWaterfall.name}`,
    };

    await onUpdateState((current) => ({
      ...current,
      cashLedger: [...current.cashLedger, ...newCashEntries],
      piggyBankEntries: [...current.piggyBankEntries, ...newPiggyEntries],
      monthlyPlanning: {
        ...current.monthlyPlanning,
        executions: [...current.monthlyPlanning.executions, execution],
      },
    }));

    setDistOpen(false);
    toast.success(
      zenMode
        ? `Distribuição aplicada em ${generatedEntryIds.length} cofrinho(s).`
        : `Distribuição "${selectedWaterfall.name}" aplicada (${generatedEntryIds.length} lançamento(s)).`,
      {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void onUndo();
          },
        },
      },
    );
  };

  const handleRecordChecklistExpense = async (
    ruleId: string,
    ruleName: string,
    piggyBankId: string,
    plannedAmount: string,
  ) => {
    const raw = (actualInputs[ruleId] ?? plannedAmount).replace(',', '.').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
      toast.error('Informe um valor válido.');
      return;
    }
    const actualDec = D(raw);
    const plannedDec = D(plannedAmount);
    const savingsDec = actualDec.lt(plannedDec) ? plannedDec.minus(actualDec) : ZERO;
    const redirectId = redirectBankByRule[ruleId] || undefined;

    const generatedEntryIds: string[] = [];
    const newPiggyEntries: PiggyBankEntry[] = [];
    const newCashEntries: CashLedgerEntry[] = [];

    if (actualDec.gt(ZERO)) {
      const wId = makeId('mp-exp');
      generatedEntryIds.push(wId);
      const bank = state.piggyBanks.find((pb) => pb.id === piggyBankId);
      if (bank?.scope === 'INVESTMENT_CASH') {
        newCashEntries.push({
          id: wId,
          date: today,
          type: 'WITHDRAWAL',
          amount: roundMoney(actualDec),
          piggyBankId,
          note: `Checklist mensal: ${ruleName}`,
        });
      } else {
        newPiggyEntries.push({
          id: wId,
          piggyBankId,
          date: today,
          type: 'WITHDRAWAL',
          amount: roundMoney(actualDec),
          note: `Checklist mensal: ${ruleName}`,
        });
      }
    }

    if (savingsDec.gt(ZERO) && redirectId && redirectId !== piggyBankId) {
      const transferId = makeId('mp-sav-tr');
      const outId = makeId('mp-sav-out');
      const inId = makeId('mp-sav-in');
      const sourceBank = state.piggyBanks.find((pb) => pb.id === piggyBankId);
      const targetBank = state.piggyBanks.find((pb) => pb.id === redirectId);
      if (sourceBank && targetBank) {
        generatedEntryIds.push(outId, inId);
        // Debit savings from source piggy bank so redirecting never duplicates money.
        if (sourceBank.scope === 'INVESTMENT_CASH') {
          newCashEntries.push({
            id: outId,
            date: today,
            type: 'WITHDRAWAL',
            amount: roundMoney(savingsDec),
            piggyBankId,
            linkedTransferId: transferId,
            note: `Economia redirecionada para ${targetBank.name}: ${ruleName}`,
          });
        } else {
          newPiggyEntries.push({
            id: outId,
            piggyBankId,
            date: today,
            type: 'TRANSFER_OUT',
            amount: roundMoney(savingsDec),
            originKind: 'TRANSFER',
            linkedTransferId: transferId,
            note: `Economia redirecionada para ${targetBank.name}: ${ruleName}`,
          });
        }

        // Credit savings into target piggy bank.
        if (targetBank.scope === 'INVESTMENT_CASH') {
          newCashEntries.push({
            id: inId,
            date: today,
            type: 'DEPOSIT',
            amount: roundMoney(savingsDec),
            piggyBankId: redirectId,
            linkedTransferId: transferId,
            note: `Economia redirecionada: ${ruleName}`,
          });
        } else {
          newPiggyEntries.push({
            id: inId,
            piggyBankId: redirectId,
            date: today,
            type: 'TRANSFER_IN',
            amount: roundMoney(savingsDec),
            originKind: 'TRANSFER',
            linkedTransferId: transferId,
            note: `Economia redirecionada: ${ruleName}`,
          });
        }
      }
    }

    const record: MonthlyExecutionRecord = {
      id: makeId('exec-exp'),
      yearMonth: evaluation.currentYearMonth,
      date: today,
      kind: 'EXPENSE_CHECKLIST',
      ruleId,
      plannedAmount: asDecimalString(plannedAmount),
      actualAmount: roundMoney(actualDec),
      ...(savingsDec.gt(ZERO) ? { savingsAmount: roundMoney(savingsDec) } : {}),
      ...(savingsDec.gt(ZERO) && redirectId ? { savingsRedirectPiggyBankId: redirectId } : {}),
      generatedEntryIds,
    };

    await onUpdateState((current) => ({
      ...current,
      cashLedger: [...current.cashLedger, ...newCashEntries],
      piggyBankEntries: [...current.piggyBankEntries, ...newPiggyEntries],
      monthlyPlanning: {
        ...current.monthlyPlanning,
        executions: [...current.monthlyPlanning.executions, record],
      },
    }));

    toast.success(`Compromisso "${ruleName}" registrado no checklist.`);
  };

  const handleAddIncomeSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSourceName.trim();
    if (!name) return;
    const normalized = newSourceAmount.replace(',', '.').trim();
    const hasAmount = /^\d+(?:\.\d{1,2})?$/.test(normalized) && D(normalized).gt(ZERO);

    const source: IncomeSource = {
      id: makeId('inc'),
      name,
      kind: newSourceKind,
      ...(hasAmount ? { expectedAmount: roundMoney(D(normalized)) } : {}),
      active: true,
    };

    await onUpdateState((current) => ({
      ...current,
      monthlyPlanning: {
        ...current.monthlyPlanning,
        incomeSources: [...current.monthlyPlanning.incomeSources, source],
      },
    }));
    setNewSourceName('');
    setNewSourceAmount('');
    toast.success('Fonte de receita adicionada.');
  };

  const handleAddExpenseRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newRuleName.trim();
    const normalized = newRuleAmount.replace(',', '.').trim();
    if (!name || !newRuleBankId || !/^\d+(?:\.\d{1,2})?$/.test(normalized) || D(normalized).lte(ZERO)) {
      toast.error('Preencha nome, cofrinho e valor positivo da regra.');
      return;
    }
    const lead = Math.max(0, Math.min(24, Number.parseInt(newRuleLeadTime, 10) || 0));
    const rule: PlannedExpenseRule = {
      id: makeId('rule'),
      name,
      piggyBankId: newRuleBankId,
      amount: roundMoney(D(normalized)),
      leadTimeMonths: lead,
      active: true,
    };

    await onUpdateState((current) => ({
      ...current,
      monthlyPlanning: {
        ...current.monthlyPlanning,
        expenseRules: [...current.monthlyPlanning.expenseRules, rule],
      },
    }));
    setNewRuleName('');
    setNewRuleAmount('');
    toast.success('Regra mensal adicionada.');
  };

  const activeBanks = state.piggyBanks.filter((pb) => !pb.archived);

  return (
    <div data-testid="monthly-planning-tab" className="min-w-0 space-y-6">
      {/* Header & Action Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Painel de Planejamento Mensal ({formatYearMonth(evaluation.currentYearMonth)})
            </h2>
            {evaluation.isShielded ? (
              <Badge variant="positive" data-testid="monthly-shield-badge">
                <ShieldCheck aria-hidden="true" className="size-3.5" />
                ✓ Blindagem ativa
              </Badge>
            ) : (
              <Badge variant="warning" data-testid="monthly-shield-badge">
                <AlertTriangle aria-hidden="true" className="size-3.5" />
                {totalAlerts > 0 ? (
                  <>
                    {showAllAlerts ? (
                      `${totalAlerts} alerta(s) de blindagem`
                    ) : '8 alertas mostradas de blindagem'}
                    {totalAlerts > 8 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-xs"
                        onClick={() => setShowAllAlerts((prev) => !prev)}
                      >
                        {showAllAlerts ? ('Mostrar menos') : ('Ver todos os alertas')}
                      </Button>
                    )}
                  </>
                ) : null}
              </Badge>
            )}
            <GlossaryHelp termKey="blindagem_antecedencia" />
          </div>
          <p className="text-xs text-muted-foreground">
            Distribua receitas por cascata de prioridades e acompanhe a cobertura antecipada dos seus
            compromissos para os próximos 12 meses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUndo ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="monthly-undo-btn"
              onClick={() => {
                void onUndo();
              }}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              Desfazer
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            data-testid="execute-monthly-distribution-btn"
            disabled={mp.waterfalls.length === 0}
            onClick={() => setDistOpen((prev) => !prev)}
          >
            <Sparkles aria-hidden="true" className="size-3.5" />
            Recebi receita — Distribuir
          </Button>

          {/* Checklist month navigation arrows */}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            data-testid="month-nav-prev"
            onClick={() => setChecklistYearMonth(prevYearMonth)}
            disabled={prevYearMonth === '0000-00'}
            className="h-8 w-8"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
          </Button>
          <span className="text-xs text-muted-foreground mx-2">
            {formatYearMonth(checklistYearMonth)}
          </span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            data-testid="month-nav-next"
            onClick={() => setChecklistYearMonth(nextYearMonth)}
            className="h-8 w-8"
          >
            <ArrowRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </section>

      {/* Waterfall Execution Panel */}
      {distOpen && selectedWaterfall ? (
        <section
          data-testid="waterfall-execution-panel"
          className="rounded-xl border border-primary/40 bg-surface p-4 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Wallet aria-hidden="true" className="size-4 text-primary" />
              Executar Cascata de Prioridades
              <GlossaryHelp termKey="cascata_prioridade" />
            </h3>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setDistOpen(false)}
            >
              Fechar
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="wf-select">Cascata</Label>
              <select
                id="wf-select"
                value={selectedWaterfall.id}
                onChange={(e) => setSelectedWaterfallId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {mp.waterfalls.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="wf-amount">Valor recebido (R$)</Label>
              <Input
                id="wf-amount"
                data-testid="waterfall-amount-input"
                type="text"
                inputMode="decimal"
                value={receivedInput}
                onChange={(e) => setReceivedInput(e.target.value)}
                placeholder="Ex.: 2500.00"
              />
            </div>
          </div>

          {waterfallPreview ? (
            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold text-foreground">
                Prévia da distribuição (ordem de prioridade):
              </p>
              <ul className="space-y-1.5 text-xs">
                {waterfallPreview.steps.map((step) => (
                  <li
                    key={step.stepId}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-foreground">
                      <span className="font-mono text-muted-foreground">#{step.priority}</span>{' '}
                      {step.label}{' '}
                      <ArrowRight aria-hidden="true" className="inline size-3 text-muted-foreground" />{' '}
                      <strong>
                        {piggyBankNameById.get(step.targetPiggyBankId) ?? step.targetPiggyBankId}
                      </strong>
                    </span>
                    <span className="font-semibold text-positive">
                      <MoneyValue value={step.allocatedAmount} kind="currency" />
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="sm"
                  data-testid="confirm-monthly-distribution-btn"
                  onClick={() => {
                    void handleConfirmDistribution();
                  }}
                >
                  Confirmar distribuição
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Audit Issues */}
      {evaluation.issues.length > 0 ? (
        <section
          aria-label="Alertas de auditoria de blindagem"
          className="rounded-xl border border-warning/40 bg-warning-bg p-4 space-y-2"
        >
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-warning">
            <AlertTriangle aria-hidden="true" className="size-4" />
            Diagnóstico de Blindagem
          </h3>
          <ul className="space-y-1.5 text-xs text-warning">
            {evaluation.issues.slice(0, 8).map((issue, idx) => (
              <li
                key={`${issue.code}-${issue.yearMonth}-${idx}`}
                className="flex flex-wrap items-center gap-2"
              >
                <Badge variant="warning">⚠ {AUDIT_LABELS[issue.code]}</Badge>
                <span className="font-mono">{formatYearMonth(issue.yearMonth)}</span>
                <span>{issue.message}</span>
                {issue.shortfallAmount ? (
                  <span className="font-semibold">
                    (Déficit: <MoneyValue value={issue.shortfallAmount} kind="currency" />)
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Checklist do Mês Atual */}
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ListChecks aria-hidden="true" className="size-4 text-primary" />
            Checklist de Compromissos — {formatYearMonth(evaluation.checklist.yearMonth)}
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>
              Previsto:{' '}
              <strong className="text-foreground">
                <MoneyValue value={evaluation.checklist.totalPlannedWithdrawals} kind="currency" />
              </strong>
            </span>
            <span>
              Economia:{' '}
              <strong className="text-positive">
                <MoneyValue value={evaluation.checklist.totalSavings} kind="currency" />
              </strong>
            </span>
          </div>
        </div>

        {evaluation.checklist.plannedWithdrawals.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhum compromisso previsto para este mês.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {evaluation.checklist.plannedWithdrawals.map((item) => (
              <li
                key={item.ruleId}
                className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{item.name}</span>
                    {item.completed ? (
                      <Badge variant="positive">
                        <CheckCircle2 aria-hidden="true" className="size-3" />
                        Registrado
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground">
                    Cofrinho: {piggyBankNameById.get(item.piggyBankId) ?? item.piggyBankId} ·
                    Previsto: <MoneyValue value={item.plannedAmount} kind="currency" />
                    {item.actualAmount !== null ? (
                      <>
                        {' '}
                        · Real: <MoneyValue value={item.actualAmount} kind="currency" />
                      </>
                    ) : null}
                  </p>
                </div>

                {!item.completed ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Valor real de ${item.name}`}
                      type="text"
                      inputMode="decimal"
                      className="h-8 w-28 text-xs"
                      value={actualInputs[item.ruleId] ?? item.plannedAmount}
                      onChange={(e) =>
                        setActualInputs((prev) => ({ ...prev, [item.ruleId]: e.target.value }))
                      }
                    />
                    <select
                      aria-label={`Redirecionar economia de ${item.name}`}
                      value={redirectBankByRule[item.ruleId] ?? ''}
                      onChange={(e) =>
                        setRedirectBankByRule((prev) => ({
                          ...prev,
                          [item.ruleId]: e.target.value,
                        }))
                      }
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      <option value="">Manter economia</option>
                      {activeBanks
                        .filter((pb) => pb.id !== item.piggyBankId)
                        .map((pb) => (
                          <option key={pb.id} value={pb.id}>
                            Sobras → {pb.name}
                          </option>
                        ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void handleRecordChecklistExpense(
                          item.ruleId,
                          item.name,
                          item.piggyBankId,
                          item.plannedAmount,
                        );
                      }}
                    >
                      Confirmar
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Projeção 12 Meses */}
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <CalendarClock aria-hidden="true" className="size-4 text-primary" />
          Projeção de 12 Meses (Saldo Consolidado dos Cofrinhos)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Mês</th>
                <th className="py-2 pr-3 text-right font-medium">Entradas Previstas</th>
                <th className="py-2 pr-3 text-right font-medium">Saídas Previstas</th>
                <th className="py-2 pr-3 text-right font-medium">Fluxo Líquido</th>
                <th className="py-2 text-right font-medium">Saldo Final Projetado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {evaluation.projection.map((point) => (
                <tr key={point.yearMonth}>
                  <td className="py-2 pr-3 font-mono text-foreground">
                    {formatYearMonth(point.yearMonth)}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <MoneyValue value={point.totalInflows} kind="currency" />
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <MoneyValue value={point.totalOutflows} kind="currency" />
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <MoneyValue value={point.netFlow} kind="currency" showSign />
                  </td>
                  <td className="py-2 text-right font-semibold">
                    <MoneyValue value={point.totalEndingBalance} kind="currency" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Gestão de Fontes & Regras */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Fontes de Receita */}
        <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Fontes de Receita</h3>
          <ul className="space-y-1.5 text-xs">
            {mp.incomeSources.map((src) => (
              <li
                key={src.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
              >
                <div>
                  <span className="font-medium text-foreground">{src.name}</span>
                  <span className="ml-2 text-muted-foreground">
                    ({src.kind === 'FIXED_RECURRING' ? 'Fixa' : 'Extra'})
                  </span>
                  {src.expectedAmount ? (
                    <span className="ml-2">
                      <MoneyValue value={src.expectedAmount} kind="currency" />
                    </span>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Remover fonte ${src.name}`}
                  onClick={() => {
                    void onUpdateState((current) => ({
                      ...current,
                      monthlyPlanning: {
                        ...current.monthlyPlanning,
                        incomeSources: current.monthlyPlanning.incomeSources.filter(
                          (item) => item.id !== src.id,
                        ),
                      },
                    }));
                  }}
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void handleAddIncomeSource(e)} className="flex flex-wrap gap-2">
            <Input
              aria-label="Nome da fonte de receita"
              placeholder="Ex.: Salário mensal"
              value={newSourceName}
              onChange={(e) => setNewSourceName(e.target.value)}
              className="h-8 flex-1 min-w-[140px] text-xs"
            />
            <select
              aria-label="Tipo de receita"
              value={newSourceKind}
              onChange={(e) => setNewSourceKind(e.target.value as IncomeSourceKind)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              <option value="FIXED_RECURRING">Fixa</option>
              <option value="EXTRA_VARIABLE">Extra</option>
            </select>
            <Input
              aria-label="Valor esperado"
              placeholder="Valor (opcional)"
              value={newSourceAmount}
              onChange={(e) => setNewSourceAmount(e.target.value)}
              className="h-8 w-28 text-xs"
            />
            <Button type="submit" size="sm" variant="outline">
              <Plus aria-hidden="true" className="size-3.5" />
              Adicionar
            </Button>
          </form>
        </section>

        {/* Regras Sazonais & Compromissos */}
        <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
          <h3 className="text-sm font-semibold text-foreground">
            Regras Sazonais &amp; Compromissos
          </h3>
          <ul className="space-y-1.5 text-xs">
            {mp.expenseRules.map((rule) => (
              <li
                key={rule.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
              >
                <div>
                  <span className="font-medium text-foreground">{rule.name}</span>
                  <span className="ml-2 text-muted-foreground">
                    · <MoneyValue value={rule.amount} kind="currency" /> · antecedência{' '}
                    {rule.leadTimeMonths}m
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Remover regra ${rule.name}`}
                  onClick={() => {
                    void onUpdateState((current) => ({
                      ...current,
                      monthlyPlanning: {
                        ...current.monthlyPlanning,
                        expenseRules: current.monthlyPlanning.expenseRules.filter(
                          (item) => item.id !== rule.id,
                        ),
                      },
                    }));
                  }}
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void handleAddExpenseRule(e)} className="flex flex-wrap gap-2">
            <Input
              aria-label="Nome da regra mensal"
              placeholder="Ex.: Seguro anual"
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              className="h-8 flex-1 min-w-[130px] text-xs"
            />
            <select
              aria-label="Cofrinho da regra"
              value={newRuleBankId}
              onChange={(e) => setNewRuleBankId(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              {activeBanks.map((pb) => (
                <option key={pb.id} value={pb.id}>
                  {pb.name}
                </option>
              ))}
            </select>
            <Input
              aria-label="Valor da regra"
              placeholder="Valor"
              value={newRuleAmount}
              onChange={(e) => setNewRuleAmount(e.target.value)}
              className="h-8 w-24 text-xs"
            />
            <Input
              aria-label="Antecedência em meses"
              type="number"
              min={0}
              max={24}
              value={newRuleLeadTime}
              onChange={(e) => setNewRuleLeadTime(e.target.value)}
              className="h-8 w-16 text-xs"
            />
            <Button type="submit" size="sm" variant="outline">
              <Plus aria-hidden="true" className="size-3.5" />
              Adicionar
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
