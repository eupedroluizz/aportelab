'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
  X,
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
  type IncomeOriginKind,
  type IncomeSource,
  type IncomeSourceKind,
  type IncomeWaterfall,
  type MonthlyExecutionRecord,
  type PiggyBankEntry,
  type PlannedExpenseRule,
  type PortfolioState,
  type WaterfallStep,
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

const MONTH_SHORT_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

const ORIGIN_LABELS: Record<IncomeOriginKind, string> = {
  FIXED_RECURRING: 'Renda fixa',
  EXTRA_VARIABLE: 'Renda extra',
  YIELD: 'Rendimento',
  TRANSFER: 'Transferência',
};

const DEFAULT_VISIBLE_ALERTS = 8;

function formatYearMonth(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  return `${parts[1]}/${parts[0]}`;
}

function addMonths(ym: string, delta: number): string {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const totalMonths = year * 12 + (month - 1) + delta;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths - targetYear * 12 + 1;
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}`;
}

function isRuleActiveInYearMonth(rule: PlannedExpenseRule, ym: string): boolean {
  if (!rule.active) return false;
  if (rule.excludedYearMonths?.includes(ym)) return false;
  if (rule.activeMonthsOfYear && rule.activeMonthsOfYear.length > 0) {
    const month = Number(ym.slice(5, 7));
    return rule.activeMonthsOfYear.includes(month);
  }
  return true;
}

function getEffectiveRuleAmount(rule: PlannedExpenseRule, ym: string): string {
  if (!rule.scheduledChanges || rule.scheduledChanges.length === 0) return rule.amount;
  const applicable = rule.scheduledChanges
    .filter((sc) => sc.effectiveFromYearMonth <= ym)
    .sort((a, b) => a.effectiveFromYearMonth.localeCompare(b.effectiveFromYearMonth));
  const last = applicable[applicable.length - 1];
  return last ? last.amount : rule.amount;
}

function formatActiveMonthsSummary(months?: number[]): string {
  if (!months || months.length === 0 || months.length === 12) return 'Todos os meses';
  return [...months]
    .sort((a, b) => a - b)
    .map((m) => MONTH_SHORT_LABELS[m - 1] ?? String(m))
    .join(', ');
}

let planningIdSeq = 0;

function makeId(prefix: string): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  planningIdSeq += 1;
  return `${prefix}-${Date.now()}-${planningIdSeq}`;
}

interface WaterfallDraftStep {
  id: string;
  label: string;
  targetPiggyBankId: string;
  targetAmount: string;
  isRemainder: boolean;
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

  const activeBanks = React.useMemo(
    () => state.piggyBanks.filter((pb) => !pb.archived),
    [state.piggyBanks],
  );

  const piggyBankNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const pb of state.piggyBanks) {
      map.set(pb.id, pb.name);
    }
    return map;
  }, [state.piggyBanks]);

  const evaluation = React.useMemo(
    () => auditMonthlyPlan(state, today, 12),
    [state, today],
  );

  // Alerts expand/collapse
  const [showAllAlerts, setShowAllAlerts] = React.useState(false);
  const totalAlerts = evaluation.issues.length;
  const visibleIssues = showAllAlerts
    ? evaluation.issues
    : evaluation.issues.slice(0, DEFAULT_VISIBLE_ALERTS);

  // Navigable Checklist month
  const [checklistYearMonth, setChecklistYearMonth] = React.useState(
    evaluation.currentYearMonth,
  );

  const checklistView = React.useMemo(() => {
    const executionsForMonth = mp.executions.filter(
      (ex) => ex.kind === 'EXPENSE_CHECKLIST' && ex.yearMonth === checklistYearMonth,
    );
    const items = mp.expenseRules
      .filter((rule) => isRuleActiveInYearMonth(rule, checklistYearMonth))
      .map((rule) => {
        const plannedAmount = getEffectiveRuleAmount(rule, checklistYearMonth);
        const exec = executionsForMonth.find((ex) => ex.ruleId === rule.id);
        return {
          ruleId: rule.id,
          name: rule.name,
          piggyBankId: rule.piggyBankId,
          plannedAmount,
          actualAmount: exec?.actualAmount ?? null,
          savingsAmount: exec?.savingsAmount ?? null,
          completed: Boolean(exec),
        };
      });

    let totalPlanned = ZERO;
    let totalSavings = ZERO;
    for (const item of items) {
      totalPlanned = totalPlanned.plus(D(item.plannedAmount));
      if (item.savingsAmount) totalSavings = totalSavings.plus(D(item.savingsAmount));
    }

    return {
      yearMonth: checklistYearMonth,
      items,
      totalPlannedWithdrawals: roundMoney(totalPlanned),
      totalSavings: roundMoney(totalSavings),
    };
  }, [checklistYearMonth, mp.executions, mp.expenseRules]);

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

  // Inline Waterfall CRUD state
  const [wfEditorOpen, setWfEditorOpen] = React.useState(false);
  const [editingWaterfallId, setEditingWaterfallId] = React.useState<string | null>(null);
  const [wfName, setWfName] = React.useState('');
  const [wfOriginKind, setWfOriginKind] = React.useState<IncomeOriginKind>('FIXED_RECURRING');
  const [wfIncomeSourceId, setWfIncomeSourceId] = React.useState('');
  const [wfSteps, setWfSteps] = React.useState<WaterfallDraftStep[]>([]);

  // Checklist actual amount inputs
  const [actualInputs, setActualInputs] = React.useState<Record<string, string>>({});
  const [redirectBankByRule, setRedirectBankByRule] = React.useState<Record<string, string>>({});

  // IncomeSource form state (create/edit)
  const [editingSourceId, setEditingSourceId] = React.useState<string | null>(null);
  const [sourceName, setSourceName] = React.useState('');
  const [sourceKind, setSourceKind] = React.useState<IncomeSourceKind>('FIXED_RECURRING');
  const [sourceAmount, setSourceAmount] = React.useState('');

  // ExpenseRule form state (create/edit)
  const [editingRuleId, setEditingRuleId] = React.useState<string | null>(null);
  const [ruleName, setRuleName] = React.useState('');
  const [ruleAmount, setRuleAmount] = React.useState('');
  const [ruleBankId, setRuleBankId] = React.useState<string>(
    () => activeBanks[0]?.id ?? '',
  );
  const [ruleLeadTime, setRuleLeadTime] = React.useState('1');
  const [ruleActiveMonths, setRuleActiveMonths] = React.useState<number[]>([]);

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

  // --- Waterfall CRUD handlers ---
  const openCreateWaterfall = () => {
    const defaultBankId = activeBanks[0]?.id ?? '';
    setEditingWaterfallId(null);
    setWfName('');
    setWfOriginKind('FIXED_RECURRING');
    setWfIncomeSourceId('');
    setWfSteps([
      {
        id: makeId('wfstep'),
        label: 'Etapa 1',
        targetPiggyBankId: defaultBankId,
        targetAmount: '',
        isRemainder: true,
      },
    ]);
    setWfEditorOpen(true);
  };

  const openEditWaterfall = (wf: IncomeWaterfall) => {
    setEditingWaterfallId(wf.id);
    setWfName(wf.name);
    setWfOriginKind(wf.originKind);
    setWfIncomeSourceId(wf.incomeSourceId ?? '');
    setWfSteps(
      [...wf.steps]
        .sort((a, b) => a.priority - b.priority)
        .map((step) => ({
          id: step.id,
          label: step.label,
          targetPiggyBankId: step.targetPiggyBankId,
          targetAmount: step.targetAmount ?? '',
          isRemainder: Boolean(step.isRemainder),
        })),
    );
    setWfEditorOpen(true);
  };

  const closeWaterfallEditor = () => {
    setWfEditorOpen(false);
    setEditingWaterfallId(null);
    setWfName('');
    setWfSteps([]);
  };

  const addDraftStep = () => {
    setWfSteps((prev) => [
      ...prev,
      {
        id: makeId('wfstep'),
        label: `Etapa ${prev.length + 1}`,
        targetPiggyBankId: activeBanks[0]?.id ?? '',
        targetAmount: '',
        isRemainder: false,
      },
    ]);
  };

  const moveDraftStep = (index: number, direction: -1 | 1) => {
    setWfSteps((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const currentItem = next[index];
      const swapItem = next[target];
      if (!currentItem || !swapItem) return prev;
      next[index] = swapItem;
      next[target] = currentItem;
      return next;
    });
  };

  const handleSaveWaterfall = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = wfName.trim();
    if (!trimmedName) {
      toast.error('Informe o nome da cascata.');
      return;
    }
    if (wfSteps.length === 0) {
      toast.error('Adicione pelo menos uma etapa à cascata.');
      return;
    }

    const remainderIndexes = wfSteps
      .map((draft, idx) => (draft?.isRemainder ? idx : -1))
      .filter((idx) => idx >= 0);
    if (remainderIndexes.length > 1) {
      toast.error('Marque "Recebe o restante" em no máximo uma etapa da cascata.');
      return;
    }
    if (
      remainderIndexes.length === 1 &&
      remainderIndexes[0] !== wfSteps.length - 1
    ) {
      toast.error('A etapa marcada como "Recebe o restante" deve ficar por último na ordem de prioridade.');
      return;
    }

    const steps: WaterfallStep[] = [];
    for (let i = 0; i < wfSteps.length; i += 1) {
      const draft = wfSteps[i];
      if (!draft) continue;
      if (!draft.targetPiggyBankId) {
        toast.error(`Selecione um cofrinho destino na etapa #${i + 1}.`);
        return;
      }
      const normalized = draft.targetAmount.replace(',', '.').trim();
      if (!draft.isRemainder) {
        if (!/^\d+(?:\.\d{1,2})?$/.test(normalized) || D(normalized).lte(ZERO)) {
          toast.error(`Informe um valor-alvo positivo na etapa #${i + 1} ou marque "Recebe o restante".`);
          return;
        }
      }
      steps.push({
        id: draft.id,
        priority: i + 1,
        label: draft.label.trim() || `Etapa ${i + 1}`,
        targetPiggyBankId: draft.targetPiggyBankId,
        ...(draft.isRemainder
          ? { isRemainder: true }
          : { targetAmount: roundMoney(D(normalized)), isRemainder: false }),
      });
    }

    const targetId = editingWaterfallId ?? makeId('wf');

    await onUpdateState((current) => {
      const existing = current.monthlyPlanning.waterfalls.find(
        (wf) => wf.id === targetId,
      );
      const nextWaterfall: IncomeWaterfall = {
        ...(existing ?? {}),
        id: targetId,
        name: trimmedName,
        originKind: wfOriginKind,
        steps,
        active: existing ? existing.active : true,
      };
      if (wfIncomeSourceId) {
        nextWaterfall.incomeSourceId = wfIncomeSourceId;
      } else {
        delete nextWaterfall.incomeSourceId;
      }
      return {
        ...current,
        monthlyPlanning: {
          ...current.monthlyPlanning,
          waterfalls: existing
            ? current.monthlyPlanning.waterfalls.map((wf) =>
                wf.id === targetId ? nextWaterfall : wf,
              )
            : [...current.monthlyPlanning.waterfalls, nextWaterfall],
        },
      };
    });

    setSelectedWaterfallId(targetId);
    closeWaterfallEditor();
    toast.success(editingWaterfallId ? 'Cascata atualizada.' : 'Cascata criada.');
  };

  const handleDeleteWaterfall = async (wf: IncomeWaterfall) => {
    await onUpdateState((current) => ({
      ...current,
      monthlyPlanning: {
        ...current.monthlyPlanning,
        waterfalls: current.monthlyPlanning.waterfalls.filter((item) => item.id !== wf.id),
      },
    }));
    if (selectedWaterfallId === wf.id) {
      setSelectedWaterfallId('');
    }
    toast.success('Cascata removida.');
  };

  // --- Distribution handler ---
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

  // --- Checklist expense handler ---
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
      yearMonth: checklistYearMonth,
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

  // --- IncomeSource CRUD handlers ---
  const resetSourceForm = () => {
    setEditingSourceId(null);
    setSourceName('');
    setSourceKind('FIXED_RECURRING');
    setSourceAmount('');
  };

  const startEditSource = (src: IncomeSource) => {
    setEditingSourceId(src.id);
    setSourceName(src.name);
    setSourceKind(src.kind);
    setSourceAmount(src.expectedAmount ?? '');
  };

  const handleSaveIncomeSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = sourceName.trim();
    if (!name) return;
    const normalized = sourceAmount.replace(',', '.').trim();
    const hasAmount = /^\d+(?:\.\d{1,2})?$/.test(normalized) && D(normalized).gt(ZERO);

    const targetId = editingSourceId ?? makeId('inc');

    await onUpdateState((current) => {
      const existing = current.monthlyPlanning.incomeSources.find(
        (item) => item.id === targetId,
      );
      const source: IncomeSource = {
        ...(existing ?? {}),
        id: targetId,
        name,
        kind: sourceKind,
        active: existing ? existing.active : true,
      };
      if (hasAmount) {
        source.expectedAmount = roundMoney(D(normalized));
      } else {
        delete source.expectedAmount;
      }
      return {
        ...current,
        monthlyPlanning: {
          ...current.monthlyPlanning,
          incomeSources: existing
            ? current.monthlyPlanning.incomeSources.map((item) =>
                item.id === targetId ? source : item,
              )
            : [...current.monthlyPlanning.incomeSources, source],
        },
      };
    });

    const wasEditing = Boolean(editingSourceId);
    resetSourceForm();
    toast.success(wasEditing ? 'Fonte de receita atualizada.' : 'Fonte de receita adicionada.');
  };

  // --- ExpenseRule CRUD handlers ---
  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleAmount('');
    setRuleBankId(activeBanks[0]?.id ?? '');
    setRuleLeadTime('1');
    setRuleActiveMonths([]);
  };

  const startEditRule = (rule: PlannedExpenseRule) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleAmount(rule.amount);
    setRuleBankId(rule.piggyBankId);
    setRuleLeadTime(String(rule.leadTimeMonths));
    setRuleActiveMonths(rule.activeMonthsOfYear ? [...rule.activeMonthsOfYear] : []);
  };

  const toggleRuleMonth = (monthNumber: number) => {
    setRuleActiveMonths((prev) =>
      prev.includes(monthNumber)
        ? prev.filter((m) => m !== monthNumber)
        : [...prev, monthNumber].sort((a, b) => a - b),
    );
  };

  const handleSaveExpenseRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = ruleName.trim();
    const normalized = ruleAmount.replace(',', '.').trim();
    if (!name || !ruleBankId || !/^\d+(?:\.\d{1,2})?$/.test(normalized) || D(normalized).lte(ZERO)) {
      toast.error('Preencha nome, cofrinho e valor positivo da regra.');
      return;
    }
    const lead = Math.max(0, Math.min(24, Number.parseInt(ruleLeadTime, 10) || 0));
    const sortedMonths = [...ruleActiveMonths].sort((a, b) => a - b);
    const hasCustomMonths = sortedMonths.length > 0 && sortedMonths.length < 12;

    const targetId = editingRuleId ?? makeId('rule');

    await onUpdateState((current) => {
      const existing = current.monthlyPlanning.expenseRules.find(
        (item) => item.id === targetId,
      );
      const rule: PlannedExpenseRule = {
        ...(existing ?? {}),
        id: targetId,
        name,
        piggyBankId: ruleBankId,
        amount: roundMoney(D(normalized)),
        leadTimeMonths: lead,
        active: existing ? existing.active : true,
      };
      if (hasCustomMonths) {
        rule.activeMonthsOfYear = sortedMonths;
      } else {
        delete rule.activeMonthsOfYear;
      }
      return {
        ...current,
        monthlyPlanning: {
          ...current.monthlyPlanning,
          expenseRules: existing
            ? current.monthlyPlanning.expenseRules.map((item) =>
                item.id === targetId ? rule : item,
              )
            : [...current.monthlyPlanning.expenseRules, rule],
        },
      };
    });

    const wasEditing = Boolean(editingRuleId);
    resetRuleForm();
    toast.success(wasEditing ? 'Regra mensal atualizada.' : 'Regra mensal adicionada.');
  };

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
                {totalAlerts} alerta(s) de blindagem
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
        </div>
      </section>

      {/* Waterfall Execution Panel */}
      {distOpen && selectedWaterfall ? (
        <section
          data-testid="waterfall-execution-panel"
          className="space-y-4 rounded-xl border border-primary/40 bg-surface p-4 shadow-sm"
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
                value={zenMode ? '' : receivedInput}
                onChange={(e) => setReceivedInput(e.target.value)}
                placeholder={zenMode ? '•••••' : 'Ex.: 2500.00'}
                disabled={zenMode}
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
      {totalAlerts > 0 ? (
        <section
          aria-label="Alertas de auditoria de blindagem"
          data-testid="monthly-shield-alerts"
          className="space-y-2 rounded-xl border border-warning/40 bg-warning-bg p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-warning">
              <AlertTriangle aria-hidden="true" className="size-4" />
              Diagnóstico de Blindagem ({totalAlerts})
            </h3>
            {totalAlerts > DEFAULT_VISIBLE_ALERTS ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="toggle-all-shield-alerts-btn"
                onClick={() => setShowAllAlerts((prev) => !prev)}
                className="h-7 text-xs text-warning hover:text-warning"
              >
                {showAllAlerts ? 'Mostrar menos' : `Ver todos os alertas (${totalAlerts})`}
              </Button>
            ) : null}
          </div>
          <ul className="space-y-1.5 text-xs text-warning">
            {visibleIssues.map((issue, idx) => (
              <li
                key={`${issue.code}-${issue.yearMonth}-${idx}`}
                className="flex flex-wrap items-center gap-2"
              >
                <Badge variant="warning">⚠ {AUDIT_LABELS[issue.code]}</Badge>
                <span className="font-mono">{formatYearMonth(issue.yearMonth)}</span>
                <span>
                  {zenMode
                    ? issue.message.replace(/\(\s*\d[\d.,]*\s*\)/g, '(•••••)')
                    : issue.message}
                </span>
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

      {/* Cascatas de Prioridade (CRUD inline) */}
      <section
        data-testid="waterfall-crud-section"
        className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Wallet aria-hidden="true" className="size-4 text-primary" />
              Cascatas de Prioridade
              <GlossaryHelp termKey="cascata_prioridade" />
            </h3>
            <p className="text-xs text-muted-foreground">
              Defina a ordem de preenchimento dos cofrinhos quando uma receita entrar.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="create-waterfall-btn"
            onClick={openCreateWaterfall}
          >
            <Plus aria-hidden="true" className="size-3.5" />
            Nova cascata
          </Button>
        </div>

        {mp.waterfalls.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhuma cascata configurada. Crie uma para distribuir receitas em 1 clique.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {mp.waterfalls.map((wf) => (
              <div
                key={wf.id}
                data-testid={`waterfall-card-${wf.id}`}
                className="space-y-2 rounded-lg border border-border bg-muted/20 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{wf.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Origem: {ORIGIN_LABELS[wf.originKind]} · {wf.steps.length} etapa(s)
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      data-testid={`edit-waterfall-${wf.id}`}
                      aria-label={`Editar cascata ${wf.name}`}
                      onClick={() => openEditWaterfall(wf)}
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 text-muted-foreground hover:text-negative"
                      data-testid={`delete-waterfall-${wf.id}`}
                      aria-label={`Excluir cascata ${wf.name}`}
                      onClick={() => void handleDeleteWaterfall(wf)}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>
                </div>
                <ol className="space-y-1 text-xs">
                  {[...wf.steps]
                    .sort((a, b) => a.priority - b.priority)
                    .map((step) => (
                      <li
                        key={step.id}
                        className="flex flex-wrap items-center justify-between gap-1 text-muted-foreground"
                      >
                        <span className="text-foreground">
                          <span className="font-mono text-muted-foreground">#{step.priority}</span>{' '}
                          {step.label} →{' '}
                          <strong>
                            {piggyBankNameById.get(step.targetPiggyBankId) ?? step.targetPiggyBankId}
                          </strong>
                        </span>
                        <span className="font-medium text-foreground">
                          {step.isRemainder ? (
                            'Restante'
                          ) : step.targetAmount ? (
                            <MoneyValue value={step.targetAmount} kind="currency" />
                          ) : (
                            '—'
                          )}
                        </span>
                      </li>
                    ))}
                </ol>
              </div>
            ))}
          </div>
        )}

        {wfEditorOpen ? (
          <form
            onSubmit={(e) => void handleSaveWaterfall(e)}
            data-testid="waterfall-editor-form"
            className="space-y-3 rounded-lg border border-primary/40 bg-background p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">
                {editingWaterfallId ? 'Editar cascata' : 'Nova cascata de prioridades'}
              </p>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Cancelar edição de cascata"
                onClick={closeWaterfallEditor}
              >
                <X aria-hidden="true" className="size-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="wf-editor-name" className="text-xs">
                  Nome da cascata
                </Label>
                <Input
                  id="wf-editor-name"
                  data-testid="waterfall-name-input"
                  value={wfName}
                  onChange={(e) => setWfName(e.target.value)}
                  placeholder="Ex.: Salário Mensal"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wf-editor-origin" className="text-xs">
                  Tipo de origem
                </Label>
                <select
                  id="wf-editor-origin"
                  value={wfOriginKind}
                  onChange={(e) => setWfOriginKind(e.target.value as IncomeOriginKind)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="FIXED_RECURRING">Renda fixa</option>
                  <option value="EXTRA_VARIABLE">Renda extra</option>
                  <option value="YIELD">Rendimento</option>
                  <option value="TRANSFER">Transferência</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wf-editor-source" className="text-xs">
                  Fonte vinculada (opcional)
                </Label>
                <select
                  id="wf-editor-source"
                  value={wfIncomeSourceId}
                  onChange={(e) => setWfIncomeSourceId(e.target.value)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">Sem vínculo específico</option>
                  {mp.incomeSources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">Etapas (ordem de prioridade)</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  data-testid="add-waterfall-step-btn"
                  onClick={addDraftStep}
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  Adicionar etapa
                </Button>
              </div>

              {wfSteps.map((step, index) => (
                <div
                  key={step.id}
                  className="grid grid-cols-1 gap-2 rounded-md border border-border bg-muted/20 p-2 sm:grid-cols-[auto_1fr_1fr_120px_auto_auto] sm:items-end"
                >
                  <div className="flex items-center gap-1">
                    <span className="w-6 font-mono text-xs font-semibold text-muted-foreground">
                      #{index + 1}
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={`Subir prioridade da etapa ${index + 1}`}
                      disabled={index === 0}
                      onClick={() => moveDraftStep(index, -1)}
                    >
                      <ArrowUp aria-hidden="true" className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={`Descer prioridade da etapa ${index + 1}`}
                      disabled={index === wfSteps.length - 1}
                      onClick={() => moveDraftStep(index, 1)}
                    >
                      <ArrowDown aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`step-label-${step.id}`} className="text-[11px]">
                      Descrição
                    </Label>
                    <Input
                      id={`step-label-${step.id}`}
                      value={step.label}
                      onChange={(e) =>
                        setWfSteps((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, label: e.target.value } : item,
                          ),
                        )
                      }
                      placeholder="Ex.: Custos fixos"
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`step-bank-${step.id}`} className="text-[11px]">
                      Cofrinho destino
                    </Label>
                    <select
                      id={`step-bank-${step.id}`}
                      value={step.targetPiggyBankId}
                      onChange={(e) =>
                        setWfSteps((prev) =>
                          prev.map((item, i) =>
                            i === index
                              ? { ...item, targetPiggyBankId: e.target.value }
                              : item,
                          ),
                        )
                      }
                      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      {activeBanks.map((pb) => (
                        <option key={pb.id} value={pb.id}>
                          {pb.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`step-amt-${step.id}`} className="text-[11px]">
                      Alvo (R$)
                    </Label>
                    <Input
                      id={`step-amt-${step.id}`}
                      value={step.targetAmount}
                      disabled={step.isRemainder}
                      onChange={(e) =>
                        setWfSteps((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, targetAmount: e.target.value } : item,
                          ),
                        )
                      }
                      placeholder={step.isRemainder ? 'Restante' : '500.00'}
                      className="h-8 text-xs"
                    />
                  </div>

                  <label className="flex h-8 cursor-pointer items-center gap-1.5 text-[11px] text-foreground">
                    <input
                      type="checkbox"
                      checked={step.isRemainder}
                      onChange={(e) =>
                        setWfSteps((prev) =>
                          prev.map((item, i) =>
                            i === index
                              ? { ...item, isRemainder: e.target.checked }
                              : item,
                          ),
                        )
                      }
                    />
                    Restante
                  </label>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8 text-muted-foreground hover:text-negative"
                    aria-label={`Remover etapa ${index + 1}`}
                    disabled={wfSteps.length <= 1}
                    onClick={() =>
                      setWfSteps((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={closeWaterfallEditor}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" data-testid="save-waterfall-btn">
                {editingWaterfallId ? 'Salvar alterações' : 'Criar cascata'}
              </Button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Checklist do Mês Navegável */}
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <ListChecks aria-hidden="true" className="size-4 text-primary" />
              Checklist de Compromissos
            </h3>
            <div className="flex items-center gap-1 rounded-md border border-border bg-background px-1 py-0.5">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                data-testid="month-nav-prev"
                aria-label="Mês anterior"
                onClick={() => setChecklistYearMonth((prev) => addMonths(prev, -1))}
                className="size-7"
              >
                <ArrowLeft aria-hidden="true" className="size-3.5" />
              </Button>
              <span
                data-testid="checklist-current-month"
                className="min-w-[68px] text-center font-mono text-xs font-semibold text-foreground"
              >
                {formatYearMonth(checklistView.yearMonth)}
              </span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                data-testid="month-nav-next"
                aria-label="Próximo mês"
                onClick={() => setChecklistYearMonth((prev) => addMonths(prev, 1))}
                className="size-7"
              >
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>
              Previsto:{' '}
              <strong className="text-foreground">
                <MoneyValue value={checklistView.totalPlannedWithdrawals} kind="currency" />
              </strong>
            </span>
            <span>
              Economia:{' '}
              <strong className="text-positive">
                <MoneyValue value={checklistView.totalSavings} kind="currency" />
              </strong>
            </span>
          </div>
        </div>

        {checklistView.items.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhum compromisso previsto para {formatYearMonth(checklistView.yearMonth)}.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {checklistView.items.map((item) => (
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
                      data-testid={`checklist-amount-input-${item.ruleId}`}
                      type="text"
                      inputMode="decimal"
                      className="h-8 w-28 text-xs"
                      value={zenMode ? '' : (actualInputs[item.ruleId] ?? item.plannedAmount)}
                      placeholder={zenMode ? '•••••' : undefined}
                      disabled={zenMode}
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
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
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
        <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-foreground">Fontes de Receita</h3>
          <ul className="space-y-1.5 text-xs">
            {mp.incomeSources.map((src) => (
              <li
                key={src.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
              >
                <div className="min-w-0">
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
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`Editar fonte ${src.name}`}
                    onClick={() => startEditSource(src)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 text-muted-foreground hover:text-negative"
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
                </div>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void handleSaveIncomeSource(e)} className="space-y-2.5 pt-1">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="income-source-name" className="text-xs">
                  Nome da fonte
                </Label>
                <Input
                  id="income-source-name"
                  placeholder="Ex.: Salário mensal"
                  value={sourceName}
                  onChange={(e) => setSourceName(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="income-source-kind" className="text-xs">
                  Tipo
                </Label>
                <select
                  id="income-source-kind"
                  value={sourceKind}
                  onChange={(e) => setSourceKind(e.target.value as IncomeSourceKind)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="FIXED_RECURRING">Fixa</option>
                  <option value="EXTRA_VARIABLE">Extra</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="income-source-amount" className="text-xs">
                  Valor esperado (R$, opcional)
                </Label>
                <Input
                  id="income-source-amount"
                  placeholder={zenMode ? '•••••' : 'Opcional'}
                  value={zenMode ? '' : sourceAmount}
                  onChange={(e) => setSourceAmount(e.target.value)}
                  disabled={zenMode}
                  className="h-8 w-40 text-xs"
                />
              </div>
              <Button type="submit" size="sm" variant="outline">
                {editingSourceId ? (
                  'Salvar fonte'
                ) : (
                  <>
                    <Plus aria-hidden="true" className="size-3.5" />
                    Adicionar
                  </>
                )}
              </Button>
              {editingSourceId ? (
                <Button type="button" size="sm" variant="ghost" onClick={resetSourceForm}>
                  Cancelar
                </Button>
              ) : null}
            </div>
          </form>
        </section>

        {/* Regras Sazonais & Compromissos */}
        <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-foreground">
            Regras Sazonais &amp; Compromissos
          </h3>
          <ul className="space-y-1.5 text-xs">
            {mp.expenseRules.map((rule) => (
              <li
                key={rule.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-foreground">
                    {rule.name}{' '}
                    <span className="font-normal text-muted-foreground">
                      · <MoneyValue value={rule.amount} kind="currency" />
                    </span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Cofrinho: <strong>{piggyBankNameById.get(rule.piggyBankId) ?? rule.piggyBankId}</strong> ·
                    Antecedência: {rule.leadTimeMonths}m ·{' '}
                    {formatActiveMonthsSummary(rule.activeMonthsOfYear)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    data-testid={`edit-rule-${rule.id}`}
                    aria-label={`Editar regra ${rule.name}`}
                    onClick={() => startEditRule(rule)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 text-muted-foreground hover:text-negative"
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
                </div>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void handleSaveExpenseRule(e)} className="space-y-2.5 pt-1">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="rule-name-input" className="text-xs">
                  Nome do compromisso
                </Label>
                <Input
                  id="rule-name-input"
                  placeholder="Ex.: Seguro anual"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rule-bank-select" className="text-xs">
                  Cofrinho vinculado
                </Label>
                <select
                  id="rule-bank-select"
                  value={ruleBankId}
                  onChange={(e) => setRuleBankId(e.target.value)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  {activeBanks.map((pb) => (
                    <option key={pb.id} value={pb.id}>
                      {pb.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="rule-amount-input" className="text-xs">
                  Valor (R$)
                </Label>
                <Input
                  id="rule-amount-input"
                  disabled={zenMode}
                  placeholder={zenMode ? '•••••' : 'Ex.: 1200.00'}
                  value={zenMode ? '' : ruleAmount}
                  onChange={(e) => setRuleAmount(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rule-lead-time-input" className="text-xs">
                  Antecedência (meses)
                </Label>
                <Input
                  id="rule-lead-time-input"
                  type="number"
                  min={0}
                  max={24}
                  value={ruleLeadTime}
                  onChange={(e) => setRuleLeadTime(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Meses ativos</Label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="rule-months-all"
                  onClick={() => setRuleActiveMonths([])}
                  aria-pressed={ruleActiveMonths.length === 0}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    ruleActiveMonths.length === 0
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Todos os meses
                </button>
                {MONTH_SHORT_LABELS.map((label, idx) => {
                  const monthNum = idx + 1;
                  const active = ruleActiveMonths.includes(monthNum);
                  return (
                    <button
                      key={label}
                      type="button"
                      data-testid={`rule-month-${monthNum}`}
                      aria-pressed={active}
                      onClick={() => toggleRuleMonth(monthNum)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" variant="outline" data-testid="save-rule-btn">
                {editingRuleId ? (
                  'Salvar regra'
                ) : (
                  <>
                    <Plus aria-hidden="true" className="size-3.5" />
                    Adicionar
                  </>
                )}
              </Button>
              {editingRuleId ? (
                <Button type="button" size="sm" variant="ghost" onClick={resetRuleForm}>
                  Cancelar
                </Button>
              ) : null}
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
