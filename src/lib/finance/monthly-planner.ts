/**
 * Motor de Planejamento Mensal (v1.2a).
 *
 * 100% decimal.js (helpers de ./decimal), zero float64 para dinheiro,
 * zero new Date("YYYY-MM-DD") para datas de negócio. Função pura: sem React,
 * sem Dexie, sem fetch.
 *
 * Contratos: WaterfallAllocationResult, MonthlyChecklist, MonthlyPlanEvaluation,
 * MonthlyAuditIssue, MonthlyProjectionPoint, PlannedExpenseRule, IncomeWaterfall,
 * IncomeSource, MonthlyPlanTemplate, MonthlyExecutionRecord, PiggyBank.
 */

import type {
  CivilDate,
  DecimalString,
  IncomeWaterfall,
  MonthlyExecutionRecord,
  MonthlyPlanTemplate,
  PiggyBank,
  PlannedExpenseRule,
  PortfolioState,
} from '@/lib/domain/types';
import type {
  MonthlyAuditIssue,
  MonthlyAuditIssueCode,
  MonthlyChecklist,
  MonthlyChecklistItem,
  MonthlyPlanEvaluation,
  MonthlyProjectionPoint,
  WaterfallAllocationResult,
  WaterfallStepAllocation,
} from '@/lib/finance/contracts';
import {
  D,
  clampMinZero,
  getCivilDateMonth,
  maxDecimal,
  minDecimal,
  roundMoney,
  toDecimalString,
  type Decimal,
  type DecimalInput,
} from './decimal';
import { evaluatePiggyBanks } from './piggybanks';
import { resolveDefaultInvestmentCashId } from '@/lib/storage/migrations';

const ZERO: Decimal = D(0);

/**
 * Adiciona `delta` meses a uma string "YYYY-MM" (sem tocar em JS Date).
 */
function addMonthsToYearMonth(yearMonth: string, delta: number): string {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  const totalMonths = year * 12 + (month - 1) + delta;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths - targetYear * 12 + 1;
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}`;
}

/**
 * Verifica se uma regra de despesa está ativa num dado mês (YYYY-MM).
 * Respeita activeMonthsOfYear (1..12) e excludedYearMonths.
 */
function isRuleActiveInMonth(rule: PlannedExpenseRule, yearMonth: string): boolean {
  const month = Number(yearMonth.slice(5, 7)); // 1..12
  if (rule.activeMonthsOfYear && rule.activeMonthsOfYear.length > 0) {
    if (!rule.activeMonthsOfYear.includes(month)) return false;
  }
  if (rule.excludedYearMonths?.includes(yearMonth)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// 1. computeWaterfallAllocation
// ---------------------------------------------------------------------------

interface WaterfallStepDraft {
  step: IncomeWaterfall['steps'][number];
  index: number;
  alreadyFilled: Decimal;
}

/**
 * Aloca `receivedAmount` numa cascata (waterfall), respeitando execuções
 * parciais anteriores (`priorAllocatedByStepId`) e um step de resto
 * (`isRemainder`, ou o último step sem `targetAmount`).
 *
 * Invariante obrigatória: totalAllocated + unallocatedRemainder === receivedAmount.
 * Quando existe step isRemainder: sum(allocated) === receivedAmount e
 * unallocatedRemainder === '0.00'.
 */
export function computeWaterfallAllocation(
  waterfall: IncomeWaterfall,
  receivedAmount: DecimalInput,
  priorAllocatedByStepId: Record<string, DecimalInput> = {},
): WaterfallAllocationResult {
  const received = D(receivedAmount);

  const drafts: WaterfallStepDraft[] = waterfall.steps.map((step, index) => ({
    step,
    index,
    alreadyFilled: clampMinZero(D(priorAllocatedByStepId[step.id] ?? '0')),
  }));

  // Ordena por priority crescente; desempate pelo índice original.
  drafts.sort((a, b) => {
    if (a.step.priority !== b.step.priority) return a.step.priority - b.step.priority;
    return a.index - b.index;
  });

  // Identifica o step de "restante": isRemainder === true, senão o último
  // step sem targetAmount.
  let remainderDraftIndex = -1;
  for (let i = drafts.length - 1; i >= 0; i--) {
    if (drafts[i]!.step.isRemainder === true) {
      remainderDraftIndex = i;
      break;
    }
  }
  if (remainderDraftIndex < 0) {
    for (let i = drafts.length - 1; i >= 0; i--) {
      if (drafts[i]!.step.targetAmount == null) {
        remainderDraftIndex = i;
        break;
      }
    }
  }

  const isRemainder = (i: number) => i === remainderDraftIndex;

  let remaining = received;
  const allocations: WaterfallStepAllocation[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i]!;
    const { step, alreadyFilled } = draft;
    const target = step.targetAmount == null ? null : D(step.targetAmount);

    let allocated = ZERO;
    let remainingToFill = ZERO;

    if (isRemainder(i)) {
      // O step de restante recebe tudo o que sobrou.
      allocated = remaining;
      remaining = ZERO;
      remainingToFill = ZERO;
    } else if (target !== null) {
      const capacity = maxDecimal(ZERO, target.minus(alreadyFilled));
      allocated = minDecimal(capacity, remaining);
      remaining = remaining.minus(allocated);
      remainingToFill = maxDecimal(ZERO, target.minus(alreadyFilled).minus(allocated));
    } else {
      // Sem target e não é o restante: não recebe alocação.
      allocated = ZERO;
      remainingToFill = ZERO;
    }

    allocations.push({
      stepId: step.id,
      priority: step.priority,
      label: step.label,
      targetPiggyBankId: step.targetPiggyBankId,
      targetAmount: step.targetAmount ?? null,
      alreadyFilled: toDecimalString(alreadyFilled, 2),
      allocatedAmount: toDecimalString(allocated, 2),
      remainingToFill: toDecimalString(remainingToFill, 2),
      isRemainder: isRemainder(i),
    });
  }

  const totalAllocated = allocations.reduce(
    (acc, item) => acc.plus(D(item.allocatedAmount)),
    ZERO,
  );
  const unallocatedRemainder = remaining;

  // Garante a invariante: totalAllocated + unallocatedRemainder === received.
  // (Pela construção acima isso já vale; a linha abaixo é uma assertiva de segurança.)
  if (!totalAllocated.plus(unallocatedRemainder).equals(received)) {
    throw new RangeError(
      `Waterfall allocation invariant violated: allocated ${totalAllocated.toFixed(2)} + remainder ${unallocatedRemainder.toFixed(2)} !== received ${received.toFixed(2)}.`,
    );
  }

  return {
    waterfallId: waterfall.id,
    receivedAmount: toDecimalString(received, 2),
    totalAllocated: toDecimalString(totalAllocated, 2),
    unallocatedRemainder: toDecimalString(unallocatedRemainder, 2),
    steps: allocations,
  };
}

// ---------------------------------------------------------------------------
// 2. computeEffectiveRuleAmount
// ---------------------------------------------------------------------------

/**
 * Resolve o valor efetivo de uma regra de despesa planejada para um mês
 * (YYYY-MM). Retorna null quando a regra não se aplica ao mês.
 *
 * Regras:
 * - !active => null
 * - excludedYearMonths inclui yearMonth => null
 * - activeMonthsOfYear não vazio e o mês (1..12) não está na lista => null
 * - scheduledChanges: pega a mudança com maior effectiveFromYearMonth <= yearMonth;
 *   se não houver, usa rule.amount.
 */
export function computeEffectiveRuleAmount(
  rule: PlannedExpenseRule,
  yearMonth: string,
): DecimalString | null {
  if (!rule.active) return null;
  if (rule.excludedYearMonths?.includes(yearMonth)) return null;
  if (rule.activeMonthsOfYear && rule.activeMonthsOfYear.length > 0) {
    const month = Number(yearMonth.slice(5, 7));
    if (!rule.activeMonthsOfYear.includes(month)) return null;
  }

  let amount = rule.amount;
  const changes = rule.scheduledChanges ?? [];
  if (changes.length > 0) {
    const applicable = changes.filter((c) => c.effectiveFromYearMonth <= yearMonth);
    if (applicable.length > 0) {
      applicable.sort(
        (a, b) => a.effectiveFromYearMonth.localeCompare(b.effectiveFromYearMonth),
      );
      amount = applicable[applicable.length - 1]!.amount;
    }
  }
  return amount;
}

// ---------------------------------------------------------------------------
// 3. buildMonthlyChecklist
// ---------------------------------------------------------------------------

function findExecution(
  state: PortfolioState,
  yearMonth: string,
  ruleId: string,
): MonthlyExecutionRecord | undefined {
  return state.monthlyPlanning.executions.find(
    (e) =>
      e.kind === 'EXPENSE_CHECKLIST' &&
      e.yearMonth === yearMonth &&
      e.ruleId === ruleId,
  );
}

/**
 * Constrói o checklist mensal de despesas planejadas para `yearMonth`.
 *
 * - Para cada regra ativa no mês, plannedAmount = computeEffectiveRuleAmount.
 * - actualAmount / completed / executionId preenchidos a partir de execuções
 *   EXPENSE_CHECKLIST do mesmo yearMonth e ruleId.
 * - savings = max(0, planned - actual) quando actual != null && actual < planned.
 * - plannedInflows = soma de expectedAmount de fontes ativas.
 * - recordedInflows = soma de execuções WATERFALL/DISTRIBUTION do yearMonth.
 */
export function buildMonthlyChecklist(
  state: PortfolioState,
  yearMonth: string,
): MonthlyChecklist {
  const items: MonthlyChecklistItem[] = [];
  let totalPlanned = ZERO;
  let totalActual = ZERO;
  let totalSavings = ZERO;

  for (const rule of state.monthlyPlanning.expenseRules) {
    const planned = computeEffectiveRuleAmount(rule, yearMonth);
    if (planned === null) continue;

    const plannedDecimal = D(planned);
    totalPlanned = totalPlanned.plus(plannedDecimal);

    const execution = findExecution(state, yearMonth, rule.id);

    let actualAmount: DecimalString | null = null;
    let completed = false;
    let savings = ZERO;

    if (execution) {
      actualAmount = execution.actualAmount;
      completed = true;
      const actualDecimal = D(actualAmount);
      totalActual = totalActual.plus(actualDecimal);
      if (actualDecimal.lt(plannedDecimal)) {
        savings = plannedDecimal.minus(actualDecimal);
      }
    } else {
      completed = false;
      // Sem execução: actualAmount null => savings = 0 (apenas quando actual < planned).
    }

    items.push({
      ruleId: rule.id,
      name: rule.name,
      piggyBankId: rule.piggyBankId,
      ...(rule.dueDayOfMonth !== undefined ? { dueDayOfMonth: rule.dueDayOfMonth } : {}),
      plannedAmount: toDecimalString(plannedDecimal, 2),
      actualAmount,
      savingsAmount: toDecimalString(savings, 2),
      completed,
      ...(execution ? { executionId: execution.id } : {}),
    });

    totalSavings = totalSavings.plus(savings);
  }

  // plannedInflows: fontes ativas com expectedAmount.
  let plannedInflows = ZERO;
  for (const source of state.monthlyPlanning.incomeSources) {
    if (!source.active) continue;
    if (source.expectedAmount !== undefined) {
      plannedInflows = plannedInflows.plus(D(source.expectedAmount));
    }
  }

  // recordedInflows: execuções WATERFALL ou DISTRIBUTION do yearMonth.
  let recordedInflows = ZERO;
  for (const exec of state.monthlyPlanning.executions) {
    if (exec.yearMonth !== yearMonth) continue;
    if (exec.kind !== 'WATERFALL' && exec.kind !== 'DISTRIBUTION') continue;
    recordedInflows = recordedInflows.plus(D(exec.actualAmount));
  }

  return {
    yearMonth,
    plannedWithdrawals: items,
    totalPlannedWithdrawals: toDecimalString(totalPlanned, 2),
    totalActualWithdrawals: toDecimalString(totalActual, 2),
    totalSavings: toDecimalString(totalSavings, 2),
    plannedInflows: toDecimalString(plannedInflows, 2),
    recordedInflows: toDecimalString(recordedInflows, 2),
  };
}

// ---------------------------------------------------------------------------
// 4. auditMonthlyPlan
// ---------------------------------------------------------------------------

function issue(
  code: MonthlyAuditIssueCode,
  severity: 'WARNING' | 'CRITICAL',
  yearMonth: string,
  message: string,
  fields: {
    piggyBankId?: string;
    ruleId?: string;
    templateId?: string;
    shortfallAmount?: DecimalString;
  } = {},
): MonthlyAuditIssue {
  return {
    code,
    severity,
    yearMonth,
    message,
    ...fields,
  };
}

/**
 * Audita o planejamento mensal: simula `horizonMonths` meses a partir do
 * yearMonth de `asOfDate`, partindo dos saldos reais atuais dos piggyBanks
 * (evaluatePiggyBanks) e emite MonthlyAuditIssue objetivos.
 *
 * Retorna projection (mês a mês), checklist do mês atual, issues e
 * isShielded = issues.length === 0.
 */
export function auditMonthlyPlan(
  state: PortfolioState,
  asOfDate: CivilDate,
  horizonMonths: number = 12,
): MonthlyPlanEvaluation {
  const currentYearMonth = getCivilDateMonth(asOfDate);
  const evaluation = evaluatePiggyBanks(state, asOfDate);
  const bankById = new Map(state.piggyBanks.map((b) => [b.id, b]));
  const defaultCashId = resolveDefaultInvestmentCashId(state.piggyBanks);

  // Saldos reais atuais (ponte de partida da projeção).
  const balances = new Map<string, Decimal>();
  for (const item of evaluation.piggyBanks) {
    balances.set(item.piggyBank.id, item.balance);
  }

  const issues: MonthlyAuditIssue[] = [];

  // --- DISTRIBUTION_MISMATCH (estático, mês corrente) ---
  // 1) planTemplate ativo com incomeSourceId cuja expectedAmount diverge da soma de slices.
  for (const template of state.monthlyPlanning.planTemplates) {
    if (!template.active) continue;
    if (!template.incomeSourceId) continue;
    const source = state.monthlyPlanning.incomeSources.find(
      (s) => s.id === template.incomeSourceId,
    );
    if (!source) continue;
    const expected = source.expectedAmount == null ? ZERO : D(source.expectedAmount);
    const slicesSum = template.slices.reduce(
      (acc, s) => acc.plus(D(s.amount)),
      ZERO,
    );
    if (!expected.equals(slicesSum)) {
      issues.push(
        issue(
          'DISTRIBUTION_MISMATCH',
          'CRITICAL',
          currentYearMonth,
          `Template "${template.name}": expectedAmount do income source (${toDecimalString(expected, 2)}) diverge da soma das slices (${toDecimalString(slicesSum, 2)}).`,
          { templateId: template.id },
        ),
      );
    }
  }

  // 2) Soma de slices de templates ativos difere da soma das receitas fixas esperadas no mês.
  const activeTemplateSlicesSum = state.monthlyPlanning.planTemplates
    .filter((t) => t.active)
    .reduce((acc, t) => acc.plus(t.slices.reduce((s, sl) => s.plus(D(sl.amount)), ZERO)), ZERO);
  const fixedRecurringExpected = state.monthlyPlanning.incomeSources
    .filter((s) => s.active && s.kind === 'FIXED_RECURRING' && s.expectedAmount != null)
    .reduce((acc, s) => acc.plus(D(s.expectedAmount!)), ZERO);
  if (!activeTemplateSlicesSum.equals(fixedRecurringExpected)) {
    issues.push(
      issue(
        'DISTRIBUTION_MISMATCH',
        'CRITICAL',
        currentYearMonth,
        `Soma das slices de templates ativos (${toDecimalString(activeTemplateSlicesSum, 2)}) difere da soma das receitas fixas esperadas no mês (${toDecimalString(fixedRecurringExpected, 2)}).`,
      ),
    );
  }

  // --- ORIGIN_RESTRICTION_VIOLATION (estático) ---
  // Fatia de template com originKind não permitido no cofrinho destino.
  for (const template of state.monthlyPlanning.planTemplates) {
    if (!template.active) continue;
    for (const slice of template.slices) {
      const origin = slice.originKind ?? 'FIXED_RECURRING';
      const bank = bankById.get(slice.piggyBankId);
      if (!bank) continue;
      if (bank.allowedIncomeKinds && bank.allowedIncomeKinds.length > 0) {
        if (!bank.allowedIncomeKinds.includes(origin)) {
          issues.push(
            issue(
              'ORIGIN_RESTRICTION_VIOLATION',
              'CRITICAL',
              currentYearMonth,
              `Template "${template.name}" slice → cofrinho "${bank.name}" não permite a origem "${origin}" (permitidas: ${bank.allowedIncomeKinds.join(', ')}).`,
              { piggyBankId: bank.id, templateId: template.id },
            ),
          );
        }
      }
    }
  }

  // Step de waterfall: verifica originKind do waterfall vs allowedIncomeKinds de cada step target.
  for (const waterfall of state.monthlyPlanning.waterfalls) {
    if (!waterfall.active) continue;
    const origin = waterfall.originKind;
    for (const step of waterfall.steps) {
      const bank = bankById.get(step.targetPiggyBankId);
      if (!bank) continue;
      if (bank.allowedIncomeKinds && bank.allowedIncomeKinds.length > 0) {
        if (!bank.allowedIncomeKinds.includes(origin)) {
          issues.push(
            issue(
              'ORIGIN_RESTRICTION_VIOLATION',
              'CRITICAL',
              currentYearMonth,
              `Waterfall "${waterfall.name}" step "${step.label}" → cofrinho "${bank.name}" não permite a origem "${origin}" (permitidas: ${bank.allowedIncomeKinds.join(', ')}).`,
              { piggyBankId: bank.id },
            ),
          );
        }
      }
    }
  }

  // --- Projeção mês a mês + LEAD_TIME_VIOLATION + PROJECTED_NEGATIVE_BALANCE ---
  const projection: MonthlyProjectionPoint[] = [];
  let currentYM = currentYearMonth;

  for (let m = 0; m < horizonMonths; m++) {
    // Inflows do mês: fontes ativas com expectedAmount.
    let totalInflows = ZERO;
    for (const source of state.monthlyPlanning.incomeSources) {
      if (!source.active) continue;
      if (source.expectedAmount !== undefined) {
        totalInflows = totalInflows.plus(D(source.expectedAmount));
      }
    }

    // Snapshot do saldo antes das saídas deste mês (para checar lead time).
    const balancesAtMonthStart = new Map(balances);

    // Outflows do mês: regras de despesa ativas neste mês.
    let totalOutflows = ZERO;
    const outflowsByBank = new Map<string, Decimal>();

    for (const rule of state.monthlyPlanning.expenseRules) {
      if (!rule.active) continue;
      if (!isRuleActiveInMonth(rule, currentYM)) continue;

      const amount = D(computeEffectiveRuleAmount(rule, currentYM) ?? '0');
      totalOutflows = totalOutflows.plus(amount);

      const prev = outflowsByBank.get(rule.piggyBankId) ?? ZERO;
      outflowsByBank.set(rule.piggyBankId, prev.plus(amount));

      // LEAD_TIME_VIOLATION: saldo projetado do cofrinho antes do vencimento
      // (com leadTimeMonths de antecedência) insuficiente.
      if (rule.leadTimeMonths >= 1) {
        const bank = bankById.get(rule.piggyBankId);
        if (!bank) continue;
        // Saldo disponível no início do mês corrente (antes das saídas deste mês),
        // que representa a posição projetada com antecedência.
        const available = balancesAtMonthStart.get(rule.piggyBankId) ?? ZERO;
        if (available.lt(amount)) {
          const shortfall = amount.minus(available);
          issues.push(
            issue(
              'LEAD_TIME_VIOLATION',
              'CRITICAL',
              currentYM,
              `Regra "${rule.name}": saldo projetado do cofrinho "${bank.name}" (${toDecimalString(available, 2)}) insuficiente para a despesa de ${toDecimalString(amount, 2)} com ${rule.leadTimeMonths} mês(es) de antecedência.`,
              {
                piggyBankId: bank.id,
                ruleId: rule.id,
                shortfallAmount: toDecimalString(shortfall, 2),
              },
            ),
          );
        }
      }
    }

    // Aplica saídas aos saldos.
    for (const [bankId, outflow] of outflowsByBank) {
      const cur = balances.get(bankId) ?? ZERO;
      balances.set(bankId, cur.minus(outflow));
    }

    // Aplica entradas ao caixa de investimento padrão (destino genérico dos aportes).
    if (!totalInflows.isZero()) {
      const cur = balances.get(defaultCashId) ?? ZERO;
      balances.set(defaultCashId, cur.plus(totalInflows));
    }

    // PROJECTED_NEGATIVE_BALANCE: cofrinho sem adiantamento temporário fica negativo.
    for (const bank of state.piggyBanks) {
      if (bank.archived) continue;
      const bal = balances.get(bank.id) ?? ZERO;
      if (bank.allowTemporaryOverdraft === false && bal.lt(ZERO)) {
        issues.push(
          issue(
            'PROJECTED_NEGATIVE_BALANCE',
            'CRITICAL',
            currentYM,
            `Cofrinho "${bank.name}" projeta saldo negativo (${toDecimalString(bal, 2)}) no mês ${currentYM} e não permite adiantamento temporário.`,
            { piggyBankId: bank.id },
          ),
        );
      }
    }

    // Monta o ponto de projeção deste mês.
    const endingByBank: Record<string, DecimalString> = {};
    let totalEnding = ZERO;
    for (const bank of state.piggyBanks) {
      if (bank.archived) continue;
      const bal = balances.get(bank.id) ?? ZERO;
      endingByBank[bank.id] = toDecimalString(bal, 2);
      totalEnding = totalEnding.plus(bal);
    }

    projection.push({
      yearMonth: currentYM,
      totalInflows: toDecimalString(totalInflows, 2),
      totalOutflows: toDecimalString(totalOutflows, 2),
      netFlow: toDecimalString(totalInflows.minus(totalOutflows), 2),
      endingBalanceByPiggyBank: endingByBank,
      totalEndingBalance: toDecimalString(totalEnding, 2),
    });

    currentYM = addMonthsToYearMonth(currentYM, 1);
  }

  const checklist = buildMonthlyChecklist(state, currentYearMonth);

  return {
    enabled: state.monthlyPlanning.enabled,
    asOfDate,
    currentYearMonth,
    checklist,
    issues,
    projection,
    isShielded: issues.length === 0,
  };
}

// Re-exportar o tipo Decimal usado internamente (evita import duplicado).
export type { Decimal };
