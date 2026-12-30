import {
  asDecimalString,
  type CashLedgerEntry,
  type CivilDate,
  type DecimalString,
  type IncomeOriginKind,
  type IncomeWaterfall,
  type MonthlyExecutionRecord,
  type PiggyBank,
  type PiggyBankEntry,
  type PlannedExpenseRule,
  type WaterfallStep,
} from '@/lib/domain/types';
import type {
  MonthlyAuditIssueCode,
  WaterfallAllocationResult,
} from '@/lib/finance/contracts';
import { D, ZERO, roundMoney } from '@/lib/finance/decimal';

export const AUDIT_LABELS: Record<MonthlyAuditIssueCode, string> = {
  LEAD_TIME_VIOLATION: 'Falta cobertura antecipada',
  DISTRIBUTION_MISMATCH: 'Divergência na distribuição',
  PROJECTED_NEGATIVE_BALANCE: 'Saldo projetado negativo',
  ORIGIN_RESTRICTION_VIOLATION: 'Restrição de origem violada',
};

export const MONTH_SHORT_LABELS = [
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

export const ORIGIN_LABELS: Record<IncomeOriginKind, string> = {
  FIXED_RECURRING: 'Renda fixa',
  EXTRA_VARIABLE: 'Renda extra',
  YIELD: 'Rendimento',
  TRANSFER: 'Transferência',
};

export const DEFAULT_VISIBLE_ALERTS = 8;

export function formatYearMonth(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  return `${parts[1]}/${parts[0]}`;
}

export function addMonths(ym: string, delta: number): string {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const totalMonths = year * 12 + (month - 1) + delta;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths - targetYear * 12 + 1;
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}`;
}

export function isRuleActiveInYearMonth(rule: PlannedExpenseRule, ym: string): boolean {
  if (!rule.active) return false;
  if (rule.excludedYearMonths?.includes(ym)) return false;
  if (rule.activeMonthsOfYear && rule.activeMonthsOfYear.length > 0) {
    const month = Number(ym.slice(5, 7));
    return rule.activeMonthsOfYear.includes(month);
  }
  return true;
}

export function getEffectiveRuleAmount(rule: PlannedExpenseRule, ym: string): string {
  if (!rule.scheduledChanges || rule.scheduledChanges.length === 0) return rule.amount;
  const applicable = rule.scheduledChanges
    .filter((sc) => sc.effectiveFromYearMonth <= ym)
    .sort((a, b) => a.effectiveFromYearMonth.localeCompare(b.effectiveFromYearMonth));
  const last = applicable[applicable.length - 1];
  return last ? last.amount : rule.amount;
}

export function formatActiveMonthsSummary(months?: number[]): string {
  if (!months || months.length === 0 || months.length === 12) return 'Todos os meses';
  return [...months]
    .sort((a, b) => a - b)
    .map((m) => MONTH_SHORT_LABELS[m - 1] ?? String(m))
    .join(', ');
}

let planningIdSeq = 0;

export function makeId(prefix: string): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  planningIdSeq += 1;
  return `${prefix}-${Date.now()}-${planningIdSeq}`;
}

export interface WaterfallDraftStep {
  id: string;
  label: string;
  targetPiggyBankId: string;
  targetAmount: string;
  isRemainder: boolean;
}

export type WaterfallStepsBuildResult =
  | { ok: true; steps: WaterfallStep[] }
  | { ok: false; error: string };

export function buildWaterfallStepsFromDraft(
  drafts: WaterfallDraftStep[],
): WaterfallStepsBuildResult {
  const steps: WaterfallStep[] = [];
  for (let i = 0; i < drafts.length; i += 1) {
    const draft = drafts[i];
    if (!draft) continue;
    if (!draft.targetPiggyBankId) {
      return { ok: false, error: `Selecione um cofrinho destino na etapa #${i + 1}.` };
    }
    const normalized = draft.targetAmount.replace(',', '.').trim();
    if (!draft.isRemainder) {
      if (!/^\d+(?:\.\d{1,2})?$/.test(normalized) || D(normalized).lte(ZERO)) {
        return {
          ok: false,
          error: `Informe um valor-alvo positivo na etapa #${i + 1} ou marque "Recebe o restante".`,
        };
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
  return { ok: true, steps };
}

export type WaterfallDistributionPlan =
  | {
      ok: true;
      cashEntries: CashLedgerEntry[];
      piggyEntries: PiggyBankEntry[];
      execution: MonthlyExecutionRecord;
      generatedEntryIds: string[];
    }
  | { ok: false; toast: 'error' | 'info'; message: string };

export function planWaterfallDistribution(input: {
  waterfall: IncomeWaterfall;
  preview: WaterfallAllocationResult;
  received: DecimalString;
  piggyBanks: PiggyBank[];
  today: CivilDate;
  yearMonth: string;
}): WaterfallDistributionPlan {
  const { waterfall, preview, received, piggyBanks, today, yearMonth } = input;

  const generatedEntryIds: string[] = [];
  const newCashEntries: CashLedgerEntry[] = [];
  const newPiggyEntries: PiggyBankEntry[] = [];

  for (const step of preview.steps) {
    if (D(step.allocatedAmount).lte(ZERO)) continue;
    const bank = piggyBanks.find((pb) => pb.id === step.targetPiggyBankId);
    if (!bank) continue;

    if (
      bank.allowedIncomeKinds &&
      bank.allowedIncomeKinds.length > 0 &&
      !bank.allowedIncomeKinds.includes(waterfall.originKind)
    ) {
      return {
        ok: false,
        toast: 'error',
        message: `Cofrinho "${bank.name}" não aceita origem ${waterfall.originKind}.`,
      };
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
        note: `Cascata: ${waterfall.name} — ${step.label}`,
      });
    } else {
      newPiggyEntries.push({
        id: entryId,
        piggyBankId: bank.id,
        date: today,
        type: 'DEPOSIT',
        amount: step.allocatedAmount,
        originKind: waterfall.originKind,
        note: `Cascata: ${waterfall.name} — ${step.label}`,
      });
    }
  }

  if (generatedEntryIds.length === 0) {
    return { ok: false, toast: 'info', message: 'Nenhum depósito elegível para executar.' };
  }

  const execution: MonthlyExecutionRecord = {
    id: makeId('exec-wf'),
    yearMonth,
    date: today,
    kind: 'WATERFALL',
    waterfallId: waterfall.id,
    ...(waterfall.incomeSourceId ? { incomeSourceId: waterfall.incomeSourceId } : {}),
    actualAmount: received,
    generatedEntryIds,
    note: `Execução da cascata ${waterfall.name}`,
  };

  return {
    ok: true,
    cashEntries: newCashEntries,
    piggyEntries: newPiggyEntries,
    execution,
    generatedEntryIds,
  };
}

export type ChecklistExpenseEffect =
  | {
      ok: true;
      cashEntries: CashLedgerEntry[];
      piggyEntries: PiggyBankEntry[];
      execution: MonthlyExecutionRecord;
    }
  | { ok: false };

export function buildChecklistExpenseEffect(input: {
  ruleId: string;
  ruleName: string;
  piggyBankId: string;
  plannedAmount: string;
  actualAmount: string;
  redirectBankId?: string;
  piggyBanks: PiggyBank[];
  today: CivilDate;
  yearMonth: string;
}): ChecklistExpenseEffect {
  const {
    ruleId,
    ruleName,
    piggyBankId,
    plannedAmount,
    actualAmount,
    redirectBankId,
    piggyBanks,
    today,
    yearMonth,
  } = input;

  const raw = actualAmount.replace(',', '.').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
    return { ok: false };
  }
  const actualDec = D(raw);
  const plannedDec = D(plannedAmount);
  const savingsDec = actualDec.lt(plannedDec) ? plannedDec.minus(actualDec) : ZERO;
  const redirectId = redirectBankId;

  const generatedEntryIds: string[] = [];
  const newPiggyEntries: PiggyBankEntry[] = [];
  const newCashEntries: CashLedgerEntry[] = [];

  if (actualDec.gt(ZERO)) {
    const wId = makeId('mp-exp');
    generatedEntryIds.push(wId);
    const bank = piggyBanks.find((pb) => pb.id === piggyBankId);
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
    const sourceBank = piggyBanks.find((pb) => pb.id === piggyBankId);
    const targetBank = piggyBanks.find((pb) => pb.id === redirectId);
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
    yearMonth,
    date: today,
    kind: 'EXPENSE_CHECKLIST',
    ruleId,
    plannedAmount: asDecimalString(plannedAmount),
    actualAmount: roundMoney(actualDec),
    ...(savingsDec.gt(ZERO) ? { savingsAmount: roundMoney(savingsDec) } : {}),
    ...(savingsDec.gt(ZERO) && redirectId ? { savingsRedirectPiggyBankId: redirectId } : {}),
    generatedEntryIds,
  };

  return {
    ok: true,
    cashEntries: newCashEntries,
    piggyEntries: newPiggyEntries,
    execution: record,
  };
}