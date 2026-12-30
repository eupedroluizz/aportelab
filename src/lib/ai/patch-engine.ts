/**
 * Action Patch dry-run / diff / apply / undo engine.
 *
 * `simulatePatch` clones the state immutably, validates and applies each of the
 * 24 closed operations, then evaluates Before/After with an injected
 * `PortfolioEvaluator` (so Wave 1 tests can use a clean stub).
 */

import {
  ActionPatchSchema,
  type ActionPatch,
  type PatchDiffReport,
  type PatchMetricDelta,
  type PatchOperation,
  type PatchOperationDiff,
} from '@/lib/ai/patch-schema';
import {
  asCivilDate,
  asDecimalString,
  type AppliedPatchRecord,
  type CivilDate,
  type PortfolioState,
} from '@/lib/domain/types';
import { portfolioEvaluator } from '@/lib/finance';
import type { PortfolioEvaluation, PortfolioEvaluator } from '@/lib/finance/contracts';
import type { MarketContext } from '@/lib/market/contracts';
import type { PortfolioRepository } from '@/lib/storage/repository';
import {
  OperationRejected,
  type ApplyContext,
  type OperationOutcome,
  sumDecimals,
  todayCivilDate,
} from './patch-ops-shared';
import {
  applyUpsertAsset,
  applySetAssetStatus,
  applyUpdatePortfolioGoals,
  applyConfigureChallenge,
  applyToggleChallengeCell,
  applySetManualOverrides,
  applyUpsertCustomGoal,
  applyDeleteCustomGoal,
} from './patch-ops-assets';
import {
  applyAddContributionSession,
  applyAddOrder,
  applyUpdateOrder,
  applyDeleteOrder,
  applyAddDividend,
  applyAddCashEntry,
  applyAddCorporateAction,
} from './patch-ops-transactions';
import {
  applyUpsertIncomeSource,
  applyUpsertIncomeWaterfall,
  applyUpsertMonthlyRule,
  applyExecuteMonthlyDistribution,
} from './patch-ops-planning';
import {
  applyUpsertPiggyBank,
  applyAddPiggyBankEntry,
  applyTransferPiggyBank,
} from './patch-ops-piggybanks';
import {
  applyUpsertCustodyPool,
  applyReconcileCustodyPool,
} from './patch-ops-custody-pools';

export { isRealCivilDate } from './patch-ops-shared';

export interface PatchSimulationOptions {
  selectedIndexes?: number[];
  market?: MarketContext;
  asOfDate?: CivilDate;
  now?: Date;
}

export interface ApplyPatchOptions extends PatchSimulationOptions {
  /** Extra warning appended to the report when the patch is rejected. */
  rejectionHint?: string;
}

export interface ApplyPatchResult {
  nextState: PortfolioState;
  report: PatchDiffReport;
  previousState: PortfolioState;
}

export interface CommitPatchResult extends ApplyPatchResult {
  persisted: boolean;
}

/**
 * Dry-run simulation returning the diff report AND the resulting state so
 * `applyPatch` can persist it without re-running the operations.
 */
function runSimulation(
  state: PortfolioState,
  patch: ActionPatch,
  evaluator: PortfolioEvaluator,
  options: PatchSimulationOptions = {},
): { report: PatchDiffReport; nextState: PortfolioState } {
  const now = options.now ?? new Date();
  const context: ApplyContext = {
    now,
    asOfDate: options.asOfDate,
    market: options.market,
  };

  const parsed = ActionPatchSchema.safeParse(patch);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    });
    const beforeEvaluation = safeEvaluate(evaluator, state, context);
    return {
      report: {
        patchId: typeof patch?.patchId === 'string' ? patch.patchId : 'invalid-patch',
        authorAgent:
          typeof patch?.authorAgent === 'string' ? patch.authorAgent : 'unknown',
        summary: typeof patch?.summary === 'string' ? patch.summary : 'Invalid patch',
        isValid: false,
        validCount: 0,
        rejectedCount: 0,
        operations: [],
        warnings: issues,
        metrics: zeroDelta(beforeEvaluation),
        beforeEvaluation,
        afterEvaluation: beforeEvaluation,
      },
      nextState: cloneState(state),
    };
  }

  const operations = parsed.data.operations;
  const allIndexes = operations.map((_, index) => index);
  const selected =
    options.selectedIndexes === undefined
      ? new Set(allIndexes)
      : new Set(
          options.selectedIndexes.filter(
            (index) => Number.isInteger(index) && index >= 0 && index < operations.length,
          ),
        );

  let working = cloneState(state);
  const diffs: PatchOperationDiff[] = [];
  const reportWarnings: string[] = [];

  if (selected.size === 0) {
    reportWarnings.push('No operation was selected; nothing will be applied.');
  } else if (selected.size < operations.length) {
    reportWarnings.push(
      `${operations.length - selected.size} of ${operations.length} operations were skipped by user selection.`,
    );
  }

  for (const index of allIndexes) {
    if (!selected.has(index)) continue;
    const operation = operations[index];
    if (!operation) continue;

    const candidate = cloneState(working);
    try {
      const outcome = applyOperation(candidate, operation, context);
      working = candidate;
      diffs.push({
        index,
        op: operation.op,
        status: 'VALID',
        summary: outcome.summary,
        changes: outcome.changes,
        warnings: outcome.warnings,
        affectedTickers: outcome.affectedTickers,
      });
      for (const warning of outcome.warnings) {
        if (!reportWarnings.includes(warning)) reportWarnings.push(warning);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const warnings = error instanceof OperationRejected ? error.warnings : [];
      diffs.push({
        index,
        op: operation.op,
        status: 'REJECTED',
        summary: `${operation.op} rejected: ${message}`,
        changes: [],
        warnings,
        error: message,
        affectedTickers: [],
      });
      for (const warning of warnings) {
        if (!reportWarnings.includes(warning)) reportWarnings.push(warning);
      }
    }
  }

  const activeWeightSum = sumDecimals(
    working.assets
      .filter((asset) => asset.status === 'portfolio')
      .map((asset) => asset.targetWeightPct),
  );
  if (!activeWeightSum.equals(100)) {
    const warning = `Active target weights sum to ${activeWeightSum.toFixed(2)}% (expected 100%).`;
    if (!reportWarnings.includes(warning)) reportWarnings.push(warning);
  }

  const validCount = diffs.filter((diff) => diff.status === 'VALID').length;
  const rejectedCount = diffs.filter((diff) => diff.status === 'REJECTED').length;
  const evalContext: ApplyContext =
    context.asOfDate !== undefined
      ? context
      : {
          ...context,
          asOfDate: resolveEvaluationAsOfDate(working, context),
        };
  const beforeEvaluation = safeEvaluate(evaluator, state, evalContext);
  const afterEvaluation =
    diffs.length > 0
      ? safeEvaluate(evaluator, working, evalContext, beforeEvaluation)
      : beforeEvaluation;

  return {
    report: {
      patchId: parsed.data.patchId,
      authorAgent: parsed.data.authorAgent,
      summary: parsed.data.summary,
      isValid: rejectedCount === 0 && validCount > 0,
      validCount,
      rejectedCount,
      operations: diffs,
      warnings: reportWarnings,
      metrics: buildMetricDelta(beforeEvaluation, afterEvaluation),
      beforeEvaluation,
      afterEvaluation,
    },
    nextState: working,
  };
}

/**
 * Pure dry-run: applies operations to an immutable clone and returns the diff
 * report only. Nothing is persisted.
 */
export function simulatePatch(
  state: PortfolioState,
  patch: ActionPatch,
  evaluator: PortfolioEvaluator = portfolioEvaluator,
  market?: MarketContext,
  selectedIndexes?: number[],
): PatchDiffReport {
  return runSimulation(state, patch, evaluator, { market, selectedIndexes }).report;
}

/**
 * Applies a patch when the simulation is fully valid. Returns the previous
 * state for an instant Undo and appends an audit entry to `appliedPatches`.
 */
export function applyPatch(
  state: PortfolioState,
  patch: ActionPatch,
  evaluator: PortfolioEvaluator = portfolioEvaluator,
  options: ApplyPatchOptions = {},
): ApplyPatchResult {
  const previousState = cloneState(state);
  const { report, nextState: simulated } = runSimulation(state, patch, evaluator, options);

  if (!report.isValid) {
    return { nextState: cloneState(state), report, previousState };
  }

  const appliedIndexes = report.operations.map((operation) => operation.index);
  const record: AppliedPatchRecord = {
    patchId: report.patchId,
    appliedAt: (options.now ?? new Date()).toISOString(),
    authorAgent: report.authorAgent,
    summary: report.summary,
    operationCount: appliedIndexes.length,
    appliedOperationIndexes: appliedIndexes,
  };

  const nextState = cloneState(simulated);
  nextState.appliedPatches = [...nextState.appliedPatches, record];

  return { nextState, report, previousState };
}

/**
 * Applies a patch and persists it through the repository in one ACID
 * transaction, recording the pre-patch state for Undo.
 */
export async function applyPatchToRepository(
  repository: PortfolioRepository,
  state: PortfolioState,
  patch: ActionPatch,
  evaluator: PortfolioEvaluator = portfolioEvaluator,
  options: ApplyPatchOptions = {},
): Promise<CommitPatchResult> {
  const result = applyPatch(state, patch, evaluator, options);
  if (!result.report.isValid) {
    return { ...result, persisted: false };
  }
  await repository.commitState(result.nextState, { recordUndo: true });
  return { ...result, persisted: true };
}

function applyOperation(
  draft: PortfolioState,
  operation: PatchOperation,
  context: ApplyContext,
): OperationOutcome {
  switch (operation.op) {
    case 'UPSERT_ASSET':
      return applyUpsertAsset(draft, operation);
    case 'SET_ASSET_STATUS':
      return applySetAssetStatus(draft, operation);
    case 'ADD_CONTRIBUTION_SESSION':
      return applyAddContributionSession(draft, operation);
    case 'ADD_ORDER':
      return applyAddOrder(draft, operation);
    case 'UPDATE_ORDER':
      return applyUpdateOrder(draft, operation);
    case 'DELETE_ORDER':
      return applyDeleteOrder(draft, operation);
    case 'ADD_DIVIDEND':
      return applyAddDividend(draft, operation);
    case 'ADD_CASH_ENTRY':
      return applyAddCashEntry(draft, operation);
    case 'ADD_CORPORATE_ACTION':
      return applyAddCorporateAction(draft, operation);
    case 'UPDATE_PORTFOLIO_GOALS':
      return applyUpdatePortfolioGoals(draft, operation);
    case 'CONFIGURE_CHALLENGE':
      return applyConfigureChallenge(draft, operation);
    case 'TOGGLE_CHALLENGE_CELL':
      return applyToggleChallengeCell(draft, operation, context);
    case 'SET_MANUAL_OVERRIDES':
      return applySetManualOverrides(draft, operation);
    case 'UPSERT_CUSTOM_GOAL':
      return applyUpsertCustomGoal(draft, operation);
    case 'DELETE_CUSTOM_GOAL':
      return applyDeleteCustomGoal(draft, operation);
    case 'UPSERT_PIGGY_BANK':
      return applyUpsertPiggyBank(draft, operation);
    case 'UPSERT_CUSTODY_POOL':
      return applyUpsertCustodyPool(draft, operation);
    case 'ADD_PIGGY_BANK_ENTRY':
      return applyAddPiggyBankEntry(draft, operation);
    case 'TRANSFER_PIGGY_BANK':
      return applyTransferPiggyBank(draft, operation);
    case 'RECONCILE_CUSTODY_POOL':
      return applyReconcileCustodyPool(draft, operation);
    case 'UPSERT_INCOME_SOURCE':
      return applyUpsertIncomeSource(draft, operation);
    case 'UPSERT_INCOME_WATERFALL':
      return applyUpsertIncomeWaterfall(draft, operation);
    case 'UPSERT_MONTHLY_RULE':
      return applyUpsertMonthlyRule(draft, operation);
    case 'EXECUTE_MONTHLY_DISTRIBUTION':
      return applyExecuteMonthlyDistribution(draft, operation, context);
    default:
      throw new OperationRejected('Unsupported patch operation.');
  }
}

function resolveEvaluationAsOfDate(
  state: PortfolioState,
  context: ApplyContext,
): CivilDate {
  let latest: string = context.market?.asOfDate ?? todayCivilDate(context.now);
  const today = todayCivilDate(context.now);
  if (today > latest) latest = today;

  for (const order of state.orders) {
    if (order.date > latest) latest = order.date;
  }
  for (const entry of state.cashLedger) {
    if (entry.date > latest) latest = entry.date;
  }
  for (const dividend of state.dividends) {
    if (dividend.payDate > latest) latest = dividend.payDate;
  }
  for (const action of state.corporateActions) {
    if (action.date > latest) latest = action.date;
  }
  return asCivilDate(latest);
}

function cloneState(state: PortfolioState): PortfolioState {
  return JSON.parse(JSON.stringify(state)) as PortfolioState;
}

function safeEvaluate(
  evaluator: PortfolioEvaluator,
  state: PortfolioState,
  context: ApplyContext,
  fallback?: PortfolioEvaluation,
): PortfolioEvaluation {
  try {
    return evaluator.evaluate(state, context.market, context.asOfDate);
  } catch {
    if (fallback) return fallback;
    return createEmptyEvaluation(context);
  }
}

function createEmptyEvaluation(context: ApplyContext): PortfolioEvaluation {
  const zero = asDecimalString('0');
  return {
    asOfDate: context.asOfDate ?? asCivilDate(todayCivilDate(context.now)),
    summary: {
      totalMarketValue: zero,
      cashBalance: zero,
      totalEquity: zero,
      netExternalCashFlow: zero,
      totalFiscalCostBasis: zero,
      totalUnrealizedPnL: zero,
      totalRealizedPnL: zero,
      totalNetDividends: zero,
      totalReturnAmount: zero,
      totalReturnPct: null,
      portfolioYieldOnCostPct: null,
      totalTargetWeightPct: zero,
      targetWeightWarning: false,
      overallGoalProgressPct: zero,
      monthlyPassiveIncomeRunRate: zero,
    },
    positions: [],
    watchlist: [],
    evolution: [],
    challenge: {
      enabled: false,
      completedCount: 0,
      totalCount: 0,
      completedNominalTotal: zero,
      completedActualTotal: zero,
      remainingNominalTotal: zero,
      progressPct: zero,
      minOpenCellValue: null,
      invariantSatisfied: true,
    },
    customGoals: [],
  };
}

function zeroDelta(evaluation: PortfolioEvaluation): PatchMetricDelta {
  return buildMetricDelta(evaluation, evaluation);
}

function buildMetricDelta(
  before: PortfolioEvaluation,
  after: PortfolioEvaluation,
): PatchMetricDelta {
  return {
    totalEquityBefore: before.summary.totalEquity,
    totalEquityAfter: after.summary.totalEquity,
    cashBalanceBefore: before.summary.cashBalance,
    cashBalanceAfter: after.summary.cashBalance,
    netExternalCashFlowBefore: before.summary.netExternalCashFlow,
    netExternalCashFlowAfter: after.summary.netExternalCashFlow,
    completedChallengeCellsBefore: before.challenge.completedCount,
    completedChallengeCellsAfter: after.challenge.completedCount,
  };
}
