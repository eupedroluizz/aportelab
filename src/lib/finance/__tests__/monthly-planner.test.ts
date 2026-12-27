/**
 * Testes do Motor de Planejamento Mensal (v1.2a).
 *
 * Cobre: invariante da cascata (fast-check), execuções parciais,
 * computeEffectiveRuleAmount, buildMonthlyChecklist e auditMonthlyPlan.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  type CivilDate,
  type DecimalString,
  type IncomeOriginKind,
  type PortfolioState,
  type PiggyBank,
  type PlannedExpenseRule,
  type IncomeWaterfall,
  type WaterfallStep,
} from '@/lib/domain/types';
import {
  computeWaterfallAllocation,
  computeEffectiveRuleAmount,
  buildMonthlyChecklist,
  auditMonthlyPlan,
} from '@/lib/finance/monthly-planner';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';

const d = (value: string): DecimalString => value as DecimalString;
const c = (value: string): CivilDate => value as CivilDate;

function minimalState(overrides: Partial<PortfolioState> = {}): PortfolioState {
  const base: PortfolioState = {
    portfolio: {
      id: 'mp-1',
      name: 'MP',
      goalMode: 'percentage',
      toleranceBandPct: d('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    },
    assets: [],
    cashLedger: [],
    contributionSessions: [],
    orders: [],
    corporateActions: [],
    dividends: [],
    challenge: {
      enabled: false,
      preset: '60_aportes',
      cycleNumber: 1,
      enforceFloorRule: true,
      cells: [],
    },
    customGoals: [],
    piggyBanks: [],
    custodyPools: [],
    piggyBankEntries: [],
    monthlyPlanning: {
      enabled: true,
      defaultWithdrawalDay: 5,
      incomeSources: [],
      waterfalls: [],
      expenseRules: [],
      planTemplates: [],
      executions: [],
    },
    appliedPatches: [],
  };
  return { ...base, ...overrides };
}

function piggyBank(
  id: string,
  scope: 'INVESTMENT_CASH' | 'PERSONAL_GOAL' = 'PERSONAL_GOAL',
  allowedIncomeKinds?: IncomeOriginKind[],
  allowTemporaryOverdraft = false,
  archived = false,
): PiggyBank {
  return {
    id,
    name: id,
    scope,
    category: 'INVESTMENT_RESERVE',
    allowTemporaryOverdraft,
    archived,
    ...(allowedIncomeKinds ? { allowedIncomeKinds } : {}),
  };
}

describe('computeWaterfallAllocation', () => {
  const baseWaterfall: IncomeWaterfall = {
    id: 'wf-1',
    name: 'Cascata',
    originKind: 'FIXED_RECURRING',
    active: true,
    steps: [
      { id: 's1', priority: 1, label: 'Reserva', targetPiggyBankId: 'pb-a', targetAmount: d('400.00') },
      { id: 's2', priority: 2, label: 'Objetivo', targetPiggyBankId: 'pb-b', targetAmount: d('600.00') },
      { id: 's3', priority: 3, label: 'Restante', targetPiggyBankId: 'pb-c', isRemainder: true },
    ],
  };

  it('fast-check: soma das alocações + unallocatedRemainder === receivedAmount', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100000 }), (receivedCents) => {
        const received = d((receivedCents / 100).toFixed(2));
        const result = computeWaterfallAllocation(baseWaterfall, received);
        let totalAllocated = 0;
        for (const s of result.steps) {
          totalAllocated += Number(s.allocatedAmount);
        }
        const sumPlusRemainder = totalAllocated + Number(result.unallocatedRemainder);
        expect(sumPlusRemainder).toBeCloseTo(Number(received), 2);
      }),
    );
  });

  it('com isRemainder: soma das alocações === receivedAmount e unallocatedRemainder === 0.00', () => {
    const result = computeWaterfallAllocation(baseWaterfall, d('1000.00'));
    expect(result.unallocatedRemainder).toBe('0.00');
    let sum = 0;
    for (const s of result.steps) {
      sum += Number(s.allocatedAmount);
    }
    expect(sum).toBeCloseTo(1000, 2);
    expect(result.totalAllocated).toBe(d('1000.00'));
  });

  it('preenche cada step até o target descontando priorAllocated (execução parcial)', () => {
    const first = computeWaterfallAllocation(baseWaterfall, d('500.00'));
    expect(first.steps.find((s) => s.stepId === 's1')!.allocatedAmount).toBe(
      d('400.00'),
    );
    expect(first.steps.find((s) => s.stepId === 's2')!.allocatedAmount).toBe(
      d('100.00'),
    );
    expect(first.steps.find((s) => s.stepId === 's3')!.allocatedAmount).toBe(
      d('0.00'),
    );

    const second = computeWaterfallAllocation(baseWaterfall, d('700.00'), {
      s1: d('400.00'),
      s2: d('100.00'),
      s3: d('0.00'),
    });
    const s1 = second.steps.find((s) => s.stepId === 's1')!;
    const s2 = second.steps.find((s) => s.stepId === 's2')!;
    const s3 = second.steps.find((s) => s.stepId === 's3')!;
    expect(s1.alreadyFilled).toBe(d('400.00'));
    expect(s1.allocatedAmount).toBe(d('0.00'));
    expect(s2.allocatedAmount).toBe(d('500.00'));
    expect(s3.allocatedAmount).toBe(d('200.00'));
    expect(second.unallocatedRemainder).toBe(d('0.00'));
  });

  it('sem step isRemainder: o restante vai para unallocatedRemainder', () => {
    const wfNoRemainder: IncomeWaterfall = {
      ...baseWaterfall,
      id: 'wf-norem',
      steps: baseWaterfall.steps.filter((s): s is WaterfallStep => s.id !== 's3'),
    };
    const result = computeWaterfallAllocation(wfNoRemainder, d('1500.00'));
    let total = 0;
    for (const s of result.steps) {
      total += Number(s.allocatedAmount);
    }
    expect(total).toBeCloseTo(1000, 2);
    expect(result.unallocatedRemainder).toBe(d('500.00'));
    expect(Number(result.totalAllocated) + Number(result.unallocatedRemainder)).toBeCloseTo(
      1500,
      2,
    );
  });

  it('ordena por priority crescente com desempate por índice', () => {
    const wf: IncomeWaterfall = {
      id: 'wf-ord',
      name: 'Ordem',
      originKind: 'FIXED_RECURRING',
      active: true,
      steps: [
        { id: 'b', priority: 2, label: 'B', targetPiggyBankId: 'pb-a', targetAmount: d('100.00') },
        { id: 'a', priority: 1, label: 'A', targetPiggyBankId: 'pb-a', targetAmount: d('100.00') },
        { id: 'c', priority: 1, label: 'C', targetPiggyBankId: 'pb-a', targetAmount: d('100.00') },
      ],
    };
    const result = computeWaterfallAllocation(wf, d('150.00'));
    expect(result.steps[0]!.stepId).toBe('a');
    expect(result.steps[1]!.stepId).toBe('c');
    expect(result.steps[2]!.stepId).toBe('b');
    expect(result.steps[0]!.allocatedAmount).toBe(d('100.00'));
    expect(result.steps[1]!.allocatedAmount).toBe(d('50.00'));
    expect(result.steps[2]!.allocatedAmount).toBe(d('0.00'));
  });

  it('invariante: totalAllocated + unallocatedRemainder === receivedAmount em todos os casos', () => {
    const cases: [IncomeWaterfall, DecimalString][] = [
      [baseWaterfall, d('0.00')],
      [baseWaterfall, d('300.00')],
      [baseWaterfall, d('1000.00')],
      [baseWaterfall, d('2000.00')],
    ];
    for (const [wf, received] of cases) {
      const result = computeWaterfallAllocation(wf, received);
      const total = Number(result.totalAllocated);
      const rem = Number(result.unallocatedRemainder);
      expect(total + rem).toBeCloseTo(Number(received), 2);
    }
  });
});

describe('computeEffectiveRuleAmount', () => {
  const baseRule: PlannedExpenseRule = {
    id: 'rule-1',
    name: 'Regra',
    piggyBankId: 'pb-a',
    amount: d('250.00'),
    dueDayOfMonth: 10,
    leadTimeMonths: 1,
    active: true,
  };

  it('retorna null quando regra inativa', () => {
    expect(computeEffectiveRuleAmount({ ...baseRule, active: false }, '2026-01')).toBeNull();
  });

  it('retorna null quando mês está em excludedYearMonths', () => {
    const rule = { ...baseRule, excludedYearMonths: ['2026-01', '2026-02'] };
    expect(computeEffectiveRuleAmount(rule, '2026-01')).toBeNull();
    expect(computeEffectiveRuleAmount(rule, '2026-03')).toBe(d('250.00'));
  });

  it('respeita activeMonthsOfYear (sazonalidade)', () => {
    const rule = { ...baseRule, activeMonthsOfYear: [1, 7] };
    expect(computeEffectiveRuleAmount(rule, '2026-01')).toBe(d('250.00'));
    expect(computeEffectiveRuleAmount(rule, '2026-06')).toBeNull();
    expect(computeEffectiveRuleAmount(rule, '2026-07')).toBe(d('250.00'));
  });

  it('resolve scheduledChanges com maior effectiveFromYearMonth <= yearMonth', () => {
    const rule = {
      ...baseRule,
      scheduledChanges: [
        { effectiveFromYearMonth: '2026-01', amount: d('250.00') },
        { effectiveFromYearMonth: '2026-06', amount: d('300.00') },
        { effectiveFromYearMonth: '2026-09', amount: d('350.00') },
      ],
    };
    expect(computeEffectiveRuleAmount(rule, '2025-12')).toBe(d('250.00'));
    expect(computeEffectiveRuleAmount(rule, '2026-01')).toBe(d('250.00'));
    expect(computeEffectiveRuleAmount(rule, '2026-06')).toBe(d('300.00'));
    expect(computeEffectiveRuleAmount(rule, '2026-08')).toBe(d('300.00'));
    expect(computeEffectiveRuleAmount(rule, '2026-09')).toBe(d('350.00'));
    expect(computeEffectiveRuleAmount(rule, '2026-12')).toBe(d('350.00'));
  });

  it('usa rule.amount quando não há scheduledChanges aplicável', () => {
    const rule = {
      ...baseRule,
      scheduledChanges: [{ effectiveFromYearMonth: '2027-01', amount: d('999.00') }],
    };
    expect(computeEffectiveRuleAmount(rule, '2026-03')).toBe(d('250.00'));
  });
});

describe('buildMonthlyChecklist', () => {
  function checklistState(
    executions: PortfolioState['monthlyPlanning']['executions'] = [],
  ): PortfolioState {
    return minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 5,
        incomeSources: [],
        waterfalls: [],
        expenseRules: [
          {
            id: 'rule-maint',
            name: 'Manutenção',
            piggyBankId: 'pb-recurring',
            amount: d('250.00'),
            dueDayOfMonth: 10,
            leadTimeMonths: 1,
            active: true,
          },
        ],
        planTemplates: [],
        executions,
      },
      piggyBanks: [piggyBank('pb-recurring')],
    });
  }

  it('calcula economia quando actualAmount < plannedAmount', () => {
    const state = checklistState([
      {
        id: 'exec-1',
        yearMonth: '2026-01',
        date: c('2026-01-10'),
        kind: 'EXPENSE_CHECKLIST',
        ruleId: 'rule-maint',
        actualAmount: d('100.00'),
        generatedEntryIds: [],
      },
    ]);
    const checklist = buildMonthlyChecklist(state, '2026-01');
    const item = checklist.plannedWithdrawals[0]!;
    expect(item.plannedAmount).toBe(d('250.00'));
    expect(item.actualAmount).toBe(d('100.00'));
    expect(item.completed).toBe(true);
    expect(item.executionId).toBe('exec-1');
    expect(item.savingsAmount).toBe(d('150.00'));
    expect(checklist.totalSavings).toBe(d('150.00'));
    expect(checklist.totalActualWithdrawals).toBe(d('100.00'));
    expect(checklist.totalPlannedWithdrawals).toBe(d('250.00'));
  });

  it('sem execução: actualAmount null e savings 0.00', () => {
    const state = checklistState([]);
    const checklist = buildMonthlyChecklist(state, '2026-01');
    const item = checklist.plannedWithdrawals[0]!;
    expect(item.actualAmount).toBeNull();
    expect(item.completed).toBe(false);
    expect(item.savingsAmount).toBe(d('0.00'));
  });

  it('planeja inflow de fontes ativas com expectedAmount e registra inflow de execuções', () => {
    const state = minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 5,
        incomeSources: [
          { id: 'inc-1', name: 'Salário', kind: 'FIXED_RECURRING', expectedAmount: d('2500.00'), expectedDayOfMonth: 5, active: true },
          { id: 'inc-2', name: 'Extra', kind: 'EXTRA_VARIABLE', expectedAmount: d('600.00'), active: true },
          { id: 'inc-3', name: 'Inativa', kind: 'FIXED_RECURRING', expectedAmount: d('100.00'), active: false },
        ],
        waterfalls: [],
        expenseRules: [],
        planTemplates: [],
        executions: [
          {
            id: 'exec-wf',
            yearMonth: '2026-01',
            date: c('2026-01-05'),
            kind: 'WATERFALL',
            actualAmount: d('1000.00'),
            generatedEntryIds: [],
          },
          {
            id: 'exec-dist',
            yearMonth: '2026-01',
            date: c('2026-01-06'),
            kind: 'DISTRIBUTION',
            actualAmount: d('500.00'),
            generatedEntryIds: [],
          },
          {
            id: 'exec-other',
            yearMonth: '2026-02',
            date: c('2026-02-05'),
            kind: 'WATERFALL',
            actualAmount: d('9999.00'),
            generatedEntryIds: [],
          },
        ],
      },
      piggyBanks: [],
    });
    const checklist = buildMonthlyChecklist(state, '2026-01');
    expect(checklist.plannedInflows).toBe(d('3100.00'));
    expect(checklist.recordedInflows).toBe(d('1500.00'));
  });
});

describe('auditMonthlyPlan', () => {
  function demoState(): PortfolioState {
    return createDemoPortfolioState();
  }

  it('cenário blindado: isShielded true sem issues', () => {
    const state = demoState();
    const result = auditMonthlyPlan(state, c('2026-12-20'), 1);
    expect(result.isShielded).toBe(true);
    expect(result.currentYearMonth).toBe('2026-12');
    expect(result.checklist.yearMonth).toBe('2026-12');
    expect(result.projection.length).toBe(1);
  });

  it('emite ORIGIN_RESTRICTION_VIOLATION quando origem não permitida no cofrinho destino', () => {
    const state = minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 5,
        incomeSources: [],
        waterfalls: [
          {
            id: 'wf-bad',
            name: 'Cascata Ruim',
            originKind: 'FIXED_RECURRING',
            active: true,
            steps: [
              {
                id: 'step-bad',
                priority: 1,
                label: 'Step',
                targetPiggyBankId: 'pb-restricted',
                targetAmount: d('100.00'),
              },
            ],
          },
        ],
        expenseRules: [],
        planTemplates: [],
        executions: [],
      },
      piggyBanks: [
        piggyBank('pb-restricted', 'PERSONAL_GOAL', ['EXTRA_VARIABLE', 'YIELD']),
        piggyBank('pb-cash', 'INVESTMENT_CASH'),
      ],
    });
    const result = auditMonthlyPlan(state, c('2026-01-10'), 3);
    const originIssues = result.issues.filter((i) => i.code === 'ORIGIN_RESTRICTION_VIOLATION');
    expect(originIssues.length).toBeGreaterThan(0);
    expect(result.isShielded).toBe(false);
  });

  it('emite PROJECTED_NEGATIVE_BALANCE quando cofrinho sem overdraft fica negativo', () => {
    const state = minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 5,
        incomeSources: [],
        waterfalls: [],
        expenseRules: [
          {
            id: 'rule-big',
            name: 'Despesa Grande',
            piggyBankId: 'pb-negative',
            amount: d('5000.00'),
            dueDayOfMonth: 10,
            leadTimeMonths: 0,
            active: true,
          },
        ],
        planTemplates: [],
        executions: [],
      },
      piggyBanks: [piggyBank('pb-negative', 'PERSONAL_GOAL', undefined, false)],
      cashLedger: [],
    });
    const result = auditMonthlyPlan(state, c('2026-01-10'), 3);
    const negIssues = result.issues.filter((i) => i.code === 'PROJECTED_NEGATIVE_BALANCE');
    expect(negIssues.length).toBeGreaterThan(0);
    expect(result.isShielded).toBe(false);
  });

  it('emite LEAD_TIME_VIOLATION quando saldo insuficiente com antecedência', () => {
    const state = minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 5,
        incomeSources: [],
        waterfalls: [],
        expenseRules: [
          {
            id: 'rule-late',
            name: 'Despesa com Lead Time',
            piggyBankId: 'pb-lead',
            amount: d('1000.00'),
            dueDayOfMonth: 10,
            leadTimeMonths: 1,
            active: true,
          },
        ],
        planTemplates: [],
        executions: [],
      },
      piggyBanks: [piggyBank('pb-lead', 'PERSONAL_GOAL', undefined, false)],
      cashLedger: [],
    });
    const result = auditMonthlyPlan(state, c('2026-01-10'), 3);
    const leadIssues = result.issues.filter((i) => i.code === 'LEAD_TIME_VIOLATION');
    expect(leadIssues.length).toBeGreaterThan(0);
    expect(leadIssues[0]!.shortfallAmount).toBeDefined();
    expect(result.isShielded).toBe(false);
  });

  it('emite DISTRIBUTION_MISMATCH quando soma de slices diverge de receitas fixas', () => {
    const state = minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 5,
        incomeSources: [
          { id: 'inc-1', name: 'Salário', kind: 'FIXED_RECURRING', expectedAmount: d('2000.00'), expectedDayOfMonth: 5, active: true },
        ],
        waterfalls: [],
        expenseRules: [],
        planTemplates: [
          {
            id: 'tpl-bad',
            name: 'Template Ruim',
            incomeSourceId: 'inc-1',
            active: true,
            slices: [
              { id: 'sl-1', piggyBankId: 'pb-a', amount: d('1000.00'), originKind: 'FIXED_RECURRING' },
              { id: 'sl-2', piggyBankId: 'pb-b', amount: d('500.00'), originKind: 'FIXED_RECURRING' },
            ],
          },
        ],
        executions: [],
      },
      piggyBanks: [piggyBank('pb-a'), piggyBank('pb-b')],
    });
    const result = auditMonthlyPlan(state, c('2026-01-10'), 3);
    const mismatchIssues = result.issues.filter((i) => i.code === 'DISTRIBUTION_MISMATCH');
    expect(mismatchIssues.length).toBeGreaterThan(0);
    expect(result.isShielded).toBe(false);
  });

  it('cobre disabled, waterfall com origin violation, template sem incomeSourceId e step sem targetAmount', () => {
    const base = minimalState();
    const disabled = auditMonthlyPlan(
      { ...base, monthlyPlanning: { ...base.monthlyPlanning, enabled: false } },
      c('2026-01-10'),
      0,
    );
    expect(disabled.enabled).toBe(false);
    expect(disabled.isShielded).toBe(true);

    const wf: IncomeWaterfall = {
      id: 'wf-edge',
      name: 'Edge',
      originKind: 'FIXED_RECURRING',
      active: true,
      steps: [
        { id: 's1', priority: 1, label: 'Sem limite', targetPiggyBankId: 'pb-extra' },
      ],
    };
    const alloc = computeWaterfallAllocation(wf, '500.00');
    expect(alloc.totalAllocated).toBe(d('500.00'));
    expect(alloc.unallocatedRemainder).toBe(d('0.00'));

    const violationState = minimalState({
      monthlyPlanning: {
        enabled: true,
        defaultWithdrawalDay: 1,
        incomeSources: [
          { id: 'inc-fix', name: 'Fixa', kind: 'FIXED_RECURRING', expectedAmount: d('1000.00'), active: true },
          { id: 'inc-off', name: 'Inativa', kind: 'FIXED_RECURRING', expectedAmount: d('500.00'), active: false },
        ],
        waterfalls: [wf],
        expenseRules: [
          { id: 'r-off', name: 'Inativa', piggyBankId: 'pb-extra', amount: d('100.00'), leadTimeMonths: 0, active: false },
          { id: 'r-excl', name: 'Excluída', piggyBankId: 'pb-extra', amount: d('100.00'), leadTimeMonths: 1, excludedYearMonths: ['2026-01'], active: true },
        ],
        planTemplates: [
          {
            id: 'tpl-global',
            name: 'Global',
            active: true,
            slices: [
              { id: 'sl-g', piggyBankId: 'pb-extra', amount: d('800.00'), originKind: 'FIXED_RECURRING' },
            ],
          },
        ],
        executions: [
          {
            id: 'ex-1',
            yearMonth: '2026-01',
            date: c('2026-01-05'),
            kind: 'WATERFALL',
            waterfallId: 'wf-edge',
            actualAmount: d('500.00'),
            generatedEntryIds: ['e1'],
          },
        ],
      },
      piggyBanks: [piggyBank('pb-extra', 'PERSONAL_GOAL', ['EXTRA_VARIABLE'], false)],
    });

    const audited = auditMonthlyPlan(violationState, c('2026-01-10'), 2);
    expect(audited.issues.some((i) => i.code === 'ORIGIN_RESTRICTION_VIOLATION')).toBe(true);
    expect(audited.issues.some((i) => i.code === 'DISTRIBUTION_MISMATCH')).toBe(true);
    expect(audited.checklist.recordedInflows).toBe(d('500.00'));
  });
});
