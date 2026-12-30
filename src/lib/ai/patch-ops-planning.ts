/**
 * Monthly planning handlers extracted from `patch-engine.ts` (income sources,
 * waterfalls, expense rules, monthly execution).
 */

import Decimal from 'decimal.js';
import type {
  IncomeOriginKind,
  IncomeSource,
  IncomeWaterfall,
  MonthlyExecutionRecord,
  PlannedExpenseRule,
  PortfolioState,
} from '@/lib/domain/types';
import { asDecimalString } from '@/lib/domain/types';
import { computeWaterfallAllocation } from '@/lib/finance/monthly-planner';
import type { PatchOperation } from '@/lib/ai/patch-schema';
import {
  ApplyContext,
  OperationOutcome,
  OperationRejected,
  assertRealDate,
  newId,
} from './patch-ops-shared';

export function applyUpsertIncomeSource(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_INCOME_SOURCE' }>,
): OperationOutcome {
  const incomeSourceId = operation.id ?? newId('inc');
  const existingIndex = draft.monthlyPlanning.incomeSources.findIndex(
    (s) => s.id === incomeSourceId,
  );
  const existing = existingIndex >= 0 ? draft.monthlyPlanning.incomeSources[existingIndex] : undefined;

  const next: IncomeSource = {
    id: incomeSourceId,
    name: operation.name,
    kind: operation.kind,
    ...(operation.expectedAmount !== undefined
      ? { expectedAmount: operation.expectedAmount }
      : {}),
    ...(operation.expectedDayOfMonth !== undefined
      ? { expectedDayOfMonth: operation.expectedDayOfMonth }
      : {}),
    active: operation.active ?? true,
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };

  if (existing) {
    draft.monthlyPlanning.incomeSources[existingIndex] = next;
    return {
      summary: `Updated income source "${next.name}"`,
      changes: [`IncomeSource ${next.id}: ${next.name} (${next.kind})`],
      warnings: [],
      affectedTickers: [],
    };
  }

  draft.monthlyPlanning.incomeSources.push(next);
  return {
    summary: `Created income source "${next.name}"`,
    changes: [`IncomeSource ${next.id}: ${next.name} (${next.kind})`],
    warnings: [],
    affectedTickers: [],
  };
}

export function applyUpsertIncomeWaterfall(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_INCOME_WATERFALL' }>,
): OperationOutcome {
  for (const step of operation.steps) {
    const pb = draft.piggyBanks.find((p) => p.id === step.targetPiggyBankId);
    if (!pb) {
      throw new OperationRejected(`Piggy bank ${step.targetPiggyBankId} was not found.`);
    }
    if (pb.archived) {
      throw new OperationRejected(`Piggy bank "${pb.name}" is archived.`);
    }
  }

  const waterfallId = operation.id ?? newId('wf');
  const existingIndex = draft.monthlyPlanning.waterfalls.findIndex(
    (w) => w.id === waterfallId,
  );
  const existing = existingIndex >= 0 ? draft.monthlyPlanning.waterfalls[existingIndex] : undefined;

  const next: IncomeWaterfall = {
    id: waterfallId,
    name: operation.name,
    ...(operation.incomeSourceId !== undefined
      ? { incomeSourceId: operation.incomeSourceId }
      : {}),
    originKind: operation.originKind,
    steps: operation.steps.map((step) => ({
      id: step.id,
      priority: step.priority,
      label: step.label,
      targetPiggyBankId: step.targetPiggyBankId,
      ...(step.targetAmount !== undefined ? { targetAmount: step.targetAmount } : {}),
      ...(step.isRemainder !== undefined ? { isRemainder: step.isRemainder } : {}),
      ...(step.note !== undefined ? { note: step.note } : {}),
    })),
    active: operation.active ?? true,
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };

  if (existing) {
    draft.monthlyPlanning.waterfalls[existingIndex] = next;
    return {
      summary: `Updated income waterfall "${next.name}"`,
      changes: [`Waterfall ${next.id}: ${next.name} (${next.steps.length} step(s))`],
      warnings: [],
      affectedTickers: [],
    };
  }

  draft.monthlyPlanning.waterfalls.push(next);
  return {
    summary: `Created income waterfall "${next.name}"`,
    changes: [`Waterfall ${next.id}: ${next.name} (${next.steps.length} step(s))`],
    warnings: [],
    affectedTickers: [],
  };
}

export function applyUpsertMonthlyRule(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_MONTHLY_RULE' }>,
): OperationOutcome {
  const pb = draft.piggyBanks.find((p) => p.id === operation.piggyBankId);
  if (!pb) {
    throw new OperationRejected(`Piggy bank ${operation.piggyBankId} was not found.`);
  }
  if (pb.archived) {
    throw new OperationRejected(`Piggy bank "${pb.name}" is archived.`);
  }

  const ruleId = operation.id ?? newId('rule');
  const existingIndex = draft.monthlyPlanning.expenseRules.findIndex(
    (r) => r.id === ruleId,
  );
  const existing = existingIndex >= 0 ? draft.monthlyPlanning.expenseRules[existingIndex] : undefined;

  const next: PlannedExpenseRule = {
    id: ruleId,
    name: operation.name,
    piggyBankId: operation.piggyBankId,
    amount: operation.amount,
    ...(operation.dueDayOfMonth !== undefined
      ? { dueDayOfMonth: operation.dueDayOfMonth }
      : {}),
    leadTimeMonths: operation.leadTimeMonths,
    ...(operation.activeMonthsOfYear !== undefined
      ? { activeMonthsOfYear: operation.activeMonthsOfYear }
      : {}),
    ...(operation.excludedYearMonths !== undefined
      ? { excludedYearMonths: operation.excludedYearMonths }
      : {}),
    ...(operation.scheduledChanges !== undefined
      ? { scheduledChanges: operation.scheduledChanges }
      : {}),
    active: operation.active ?? true,
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };

  if (existing) {
    draft.monthlyPlanning.expenseRules[existingIndex] = next;
    return {
      summary: `Updated expense rule "${next.name}"`,
      changes: [`ExpenseRule ${next.id}: ${next.name} → piggy bank ${next.piggyBankId}`],
      warnings: [],
      affectedTickers: [],
    };
  }

  draft.monthlyPlanning.expenseRules.push(next);
  return {
    summary: `Created expense rule "${next.name}"`,
    changes: [`ExpenseRule ${next.id}: ${next.name} → piggy bank ${next.piggyBankId}`],
    warnings: [],
    affectedTickers: [],
  };
}

export function applyExecuteMonthlyDistribution(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'EXECUTE_MONTHLY_DISTRIBUTION' }>,
  _context: ApplyContext,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(operation.yearMonth)) {
    throw new OperationRejected(
      `yearMonth inválido: "${operation.yearMonth}". Use YYYY-MM.`,
    );
  }

  const bankById = new Map(draft.piggyBanks.map((b) => [b.id, b]));
  const changes: string[] = [];
  const warnings: string[] = [];
  const generatedEntryIds: string[] = [];
  let totalAllocated = new Decimal(0);

  type SliceDraft = {
    piggyBankId: string;
    amount: string;
    originKind?: IncomeOriginKind;
  };

  let slices: SliceDraft[];
  if (operation.waterfallId) {
    if (operation.receivedAmount === undefined) {
      throw new OperationRejected(
        'EXECUTE_MONTHLY_DISTRIBUTION via waterfallId requer receivedAmount.',
      );
    }
    const waterfall = draft.monthlyPlanning.waterfalls.find(
      (w) => w.id === operation.waterfallId,
    );
    if (!waterfall) {
      throw new OperationRejected(`Waterfall ${operation.waterfallId} was not found.`);
    }
    if (!waterfall.active) {
      throw new OperationRejected(`Waterfall "${waterfall.name}" is not active.`);
    }
    const result = computeWaterfallAllocation(waterfall, operation.receivedAmount);
    slices = result.steps
      .filter((s) => new Decimal(s.allocatedAmount).gt(0))
      .map((s) => ({
        piggyBankId: s.targetPiggyBankId,
        amount: s.allocatedAmount,
        originKind: waterfall.originKind,
      }));
    totalAllocated = new Decimal(result.totalAllocated);
  } else if (operation.templateId) {
    const template = draft.monthlyPlanning.planTemplates.find(
      (t) => t.id === operation.templateId,
    );
    if (!template) {
      throw new OperationRejected(`Template ${operation.templateId} was not found.`);
    }
    if (!template.active) {
      throw new OperationRejected(`Template "${template.name}" is not active.`);
    }
    slices = template.slices.map((s) => ({
      piggyBankId: s.piggyBankId,
      amount: s.amount,
      originKind: s.originKind ?? operation.originKind,
    }));
    totalAllocated = slices.reduce(
      (acc, s) => acc.plus(new Decimal(s.amount)),
      new Decimal(0),
    );
  } else if (operation.slices && operation.slices.length > 0) {
    slices = operation.slices.map((s) => ({
      piggyBankId: s.piggyBankId,
      amount: s.amount,
      originKind: s.originKind ?? operation.originKind,
    }));
    totalAllocated = slices.reduce(
      (acc, s) => acc.plus(new Decimal(s.amount)),
      new Decimal(0),
    );
  } else {
    throw new OperationRejected(
      'EXECUTE_MONTHLY_DISTRIBUTION requer waterfallId, templateId ou slices.',
    );
  }

  for (const slice of slices) {
    const amount = new Decimal(slice.amount);
    if (!amount.isFinite() || amount.lte(0)) continue;

    const pb = bankById.get(slice.piggyBankId);
    if (!pb) {
      throw new OperationRejected(`Piggy bank ${slice.piggyBankId} was not found.`);
    }
    if (pb.archived) {
      throw new OperationRejected(`Piggy bank "${pb.name}" is archived.`);
    }

    const origin = slice.originKind ?? 'FIXED_RECURRING';
    if (pb.allowedIncomeKinds && pb.allowedIncomeKinds.length > 0) {
      if (!pb.allowedIncomeKinds.includes(origin)) {
        throw new OperationRejected(
          `Origem "${origin}" não permitida para o cofrinho "${pb.name}" (permitidas: ${pb.allowedIncomeKinds.join(', ')}).`,
        );
      }
    }

    const amountStr = asDecimalString(amount.toFixed(2));
    if (pb.scope === 'INVESTMENT_CASH') {
      draft.cashLedger.push({
        id: newId('cash'),
        date: operation.date,
        type: 'DEPOSIT',
        amount: amountStr,
        piggyBankId: pb.id,
        ...(operation.note ? { note: operation.note } : {}),
      });
      generatedEntryIds.push(draft.cashLedger[draft.cashLedger.length - 1]!.id);
      changes.push(`${pb.name} (Caixa): +${amountStr}`);
    } else {
      draft.piggyBankEntries.push({
        id: newId('pbe'),
        piggyBankId: pb.id,
        date: operation.date,
        type: 'DEPOSIT',
        amount: amountStr,
        originKind: origin,
        ...(operation.note ? { note: operation.note } : {}),
      });
      generatedEntryIds.push(
        draft.piggyBankEntries[draft.piggyBankEntries.length - 1]!.id,
      );
      changes.push(`${pb.name} (Pessoal): +${amountStr} [${origin}]`);
    }
  }

  const execution: MonthlyExecutionRecord = {
    id: newId('exec'),
    yearMonth: operation.yearMonth,
    date: operation.date,
    kind: 'DISTRIBUTION',
    ...(operation.waterfallId ? { waterfallId: operation.waterfallId } : {}),
    ...(operation.templateId ? { templateId: operation.templateId } : {}),
    ...(operation.incomeSourceId ? { incomeSourceId: operation.incomeSourceId } : {}),
    actualAmount: asDecimalString(totalAllocated.toFixed(2)),
    generatedEntryIds,
    ...(operation.note ? { note: operation.note } : {}),
  };
  draft.monthlyPlanning.executions.push(execution);
  changes.push(
    `Execução de distribuição registrada: ${execution.id} (${execution.actualAmount})`,
  );

  return {
    summary: `Execução de distribuição em ${operation.yearMonth}: ${slices.length} alocação(ões), total ${execution.actualAmount}`,
    changes,
    warnings,
    affectedTickers: [],
  };
}
