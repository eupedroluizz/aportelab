/**
 * Action Patch dry-run / diff / apply / undo engine.
 *
 * `simulatePatch` clones the state immutably, validates and applies each of the
 * 13 closed operations, then evaluates Before/After with an injected
 * `PortfolioEvaluator` (so Wave 1 tests can use a clean stub).
 */

import Decimal from 'decimal.js';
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
  type AssetConfig,
  type AssetCurrency,
  type CashLedgerEntry,
  type ChallengeCell,
  type CivilDate,
  type CorporateAction,
  type CustodyPool,
  type CustomGoal,
  type DecimalString,
  type DividendEvent,
  type IncomeSource,
  type IncomeOriginKind,
  type IncomeWaterfall,
  type Order,
  type PiggyBank,
  type PiggyBankEntry,
  type PlannedExpenseRule,
  type PortfolioState,
  type TickerSymbol,
  type MonthlyExecutionRecord,
} from '@/lib/domain/types';
import { D, ZERO, portfolioEvaluator } from '@/lib/finance';
import type { PortfolioEvaluation, PortfolioEvaluator } from '@/lib/finance/contracts';
import { computeWaterfallAllocation } from '@/lib/finance/monthly-planner';
import {
  applyPoolReportedBalanceDelta,
  findMinProjectedBalanceFromDate,
} from '@/lib/finance/piggybanks';
import {
  InsufficientPositionError,
  computeAssetPosition,
} from '@/lib/finance/position';
import type { MarketContext } from '@/lib/market/contracts';
import { resolveDefaultInvestmentCashId } from '@/lib/storage/migrations';
import type { PortfolioRepository } from '@/lib/storage/repository';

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

interface ApplyContext {
  now: Date;
  asOfDate?: CivilDate;
  market?: MarketContext;
}

interface OperationOutcome {
  summary: string;
  changes: string[];
  warnings: string[];
  affectedTickers: TickerSymbol[];
}

class OperationRejected extends Error {
  readonly warnings: string[];

  constructor(message: string, warnings: string[] = []) {
    super(message);
    this.name = 'OperationRejected';
    this.warnings = warnings;
  }
}

/**
 * Real calendar validation. Zod only checks the `YYYY-MM-DD` shape, so dates
 * such as `2026-02-31` or `2025-02-29` must be rejected here.
 */
export function isRealCivilDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1] ?? '');
  const month = Number(match[2] ?? '');
  const day = Number(match[3] ?? '');
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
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

function applyUpsertAsset(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_ASSET' }>,
): OperationOutcome {
  if (operation.targetDate !== undefined) {
    assertRealDate(operation.targetDate, 'targetDate');
  }
  const targetWeight = new Decimal(operation.targetWeightPct);
  if (targetWeight.lt(0) || targetWeight.gt(100)) {
    throw new OperationRejected(
      `targetWeightPct ${operation.targetWeightPct} must be between 0 and 100.`,
    );
  }

  const warnings: string[] = [];
  if (operation.status === 'watchlist' && targetWeight.gt(0)) {
    warnings.push(
      `${operation.ticker} is in the watchlist but has a non-zero target weight (${operation.targetWeightPct}%).`,
    );
  }

  const index = findAssetIndex(draft, operation);
  if (index >= 0) {
    const existing = draft.assets[index];
    if (!existing) throw new OperationRejected(`Asset ${operation.ticker} could not be read.`);
    const tickerChanged = existing.ticker !== operation.ticker;
    const updated: AssetConfig = {
      ...existing,
      ticker: operation.ticker,
      assetClass: operation.assetClass,
      status: operation.status,
      valuationProfile: operation.valuationProfile,
      valuationRule: operation.valuationRule,
      targetWeightPct: operation.targetWeightPct,
      ...(operation.name !== undefined ? { name: operation.name } : {}),
      ...(operation.sector !== undefined ? { sector: operation.sector } : {}),
      ...(operation.targetFixedAmount !== undefined
        ? { targetFixedAmount: operation.targetFixedAmount }
        : {}),
      ...(operation.goalBasis !== undefined ? { goalBasis: operation.goalBasis } : {}),
      ...(operation.targetShares !== undefined
        ? { targetShares: operation.targetShares }
        : {}),
      ...(operation.targetDate !== undefined ? { targetDate: operation.targetDate } : {}),
      ...(operation.priorityOrder !== undefined
        ? { priorityOrder: operation.priorityOrder }
        : {}),
      ...(operation.phaseGroup !== undefined ? { phaseGroup: operation.phaseGroup } : {}),
      ...(operation.manualOverrides !== undefined
        ? { manualOverrides: operation.manualOverrides }
        : {}),
      ...(operation.thesisNotes !== undefined ? { thesisNotes: operation.thesisNotes } : {}),
      tickerHistory: tickerChanged
        ? [...existing.tickerHistory, existing.ticker]
        : existing.tickerHistory,
    };
    draft.assets[index] = updated;

    return {
      summary: `Updated asset ${operation.ticker}`,
      changes: [
        `${operation.ticker}: weight ${existing.targetWeightPct}% → ${operation.targetWeightPct}%`,
        `status ${existing.status} → ${operation.status}`,
        ...(tickerChanged ? [`ticker ${existing.ticker} → ${operation.ticker}`] : []),
      ],
      warnings,
      affectedTickers: [operation.ticker],
    };
  }

  const created: AssetConfig = {
    id: operation.assetId ?? asAssetId(`asset-${operation.ticker.toLowerCase()}`),
    ticker: operation.ticker,
    tickerHistory: [],
    assetClass: operation.assetClass,
    status: operation.status,
    valuationProfile: operation.valuationProfile,
    valuationRule: operation.valuationRule,
    targetWeightPct: operation.targetWeightPct,
    ...(operation.name !== undefined ? { name: operation.name } : {}),
    ...(operation.sector !== undefined ? { sector: operation.sector } : {}),
    ...(operation.targetFixedAmount !== undefined
      ? { targetFixedAmount: operation.targetFixedAmount }
      : {}),
    ...(operation.goalBasis !== undefined ? { goalBasis: operation.goalBasis } : {}),
    ...(operation.targetShares !== undefined
      ? { targetShares: operation.targetShares }
      : {}),
    ...(operation.targetDate !== undefined ? { targetDate: operation.targetDate } : {}),
    ...(operation.priorityOrder !== undefined
      ? { priorityOrder: operation.priorityOrder }
      : {}),
    ...(operation.phaseGroup !== undefined ? { phaseGroup: operation.phaseGroup } : {}),
    ...(operation.manualOverrides !== undefined
      ? { manualOverrides: operation.manualOverrides }
      : {}),
    ...(operation.thesisNotes !== undefined ? { thesisNotes: operation.thesisNotes } : {}),
  };
  draft.assets.push(created);

  return {
    summary: `Created asset ${operation.ticker}`,
    changes: [
      `${operation.ticker}: ${operation.assetClass} · ${operation.status} · target ${operation.targetWeightPct}%`,
    ],
    warnings,
    affectedTickers: [operation.ticker],
  };
}

function applySetAssetStatus(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'SET_ASSET_STATUS' }>,
): OperationOutcome {
  const index = findAssetIndex(draft, operation);
  const asset = index >= 0 ? draft.assets[index] : undefined;
  if (!asset) throw new OperationRejected(`Asset ${operation.ticker} was not found.`);

  const qty = positionQty(draft, asset.id);
  if (operation.status === 'watchlist' && qty.gt(0) && operation.forceIfHasPosition !== true) {
    throw new OperationRejected(
      `Cannot move ${operation.ticker} to the watchlist while it holds ${qty.toFixed(0)} units. Set forceIfHasPosition to true to override.`,
    );
  }

  const previous = asset.status;
  asset.status = operation.status;
  const warnings: string[] = [];
  if (operation.status === 'watchlist' && qty.gt(0)) {
    warnings.push(
      `${operation.ticker} was moved to the watchlist with an open position of ${qty.toFixed(0)} units.`,
    );
  }

  return {
    summary: `Set ${operation.ticker} status to ${operation.status}`,
    changes: [`${operation.ticker}: ${previous} → ${operation.status}`],
    warnings,
    affectedTickers: [operation.ticker],
  };
}

function applyAddContributionSession(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_CONTRIBUTION_SESSION' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');

  const newCash = new Decimal(operation.newCashInjected);
  const challenge = draft.challenge;
  const selectedCells: ChallengeCell[] = [];

  for (const cellId of operation.challengeCellIds) {
    const cell = challenge.cells.find((candidate) => candidate.id === cellId);
    if (!cell) {
      throw new OperationRejected(`Challenge cell ${cellId} does not exist.`);
    }
    if (cell.status === 'COMPLETED') {
      throw new OperationRejected(`Challenge cell ${cellId} is already completed.`);
    }
    selectedCells.push(cell);
  }

  const cellsTotal = sumDecimals(selectedCells.map((cell) => cell.nominalValue));
  if (challenge.enforceFloorRule && cellsTotal.gt(newCash)) {
    throw new OperationRejected(
      `Challenge floor rule violated: selected cells total ${cellsTotal.toFixed(2)} exceeds newCashInjected ${newCash.toFixed(2)}.`,
    );
  }

  const sessionId = newId('session');
  const createdOrders: Order[] = [];
  let buyTotal = new Decimal(0);
  let sellTotal = new Decimal(0);
  const affectedTickers: TickerSymbol[] = [];
  const changes: string[] = [];

  for (const input of operation.orders) {
    const assetIndex = findAssetIndex(draft, {
      ticker: input.ticker,
      assetId: input.assetId,
    });
    const asset = assetIndex >= 0 ? draft.assets[assetIndex] : undefined;
    if (!asset) throw new OperationRejected(`Asset ${input.ticker} was not found.`);

    const qty = new Decimal(input.qty);
    const price = new Decimal(input.unitPrice);
    const fees = new Decimal(input.fees);

    if (input.side === 'SELL') {
      const available = positionQty(draft, asset.id);
      if (qty.gt(available)) {
        throw new OperationRejected(
          `Cannot sell ${qty.toFixed(0)} ${input.ticker}; current position is ${available.toFixed(0)}.`,
        );
      }
      const proceeds = qty.times(price).minus(fees);
      if (proceeds.lte(0)) {
        throw new OperationRejected(`Sale of ${input.ticker} has non-positive proceeds.`);
      }
      sellTotal = sellTotal.plus(proceeds);
    } else {
      buyTotal = buyTotal.plus(qty.times(price).plus(fees));
    }

    createdOrders.push({
      id: newId('order'),
      assetId: asset.id,
      sessionId,
      date: operation.date,
      side: input.side,
      qty: input.qty,
      unitPrice: input.unitPrice,
      fees: input.fees,
      isEstimatedPrice: input.isEstimatedPrice,
      fundedBy: input.fundedBy,
      sequence: draft.orders.length + createdOrders.length + 1,
      ...(input.note ? { note: input.note } : {}),
    });

    affectedTickers.push(asset.ticker);
    changes.push(
      `${asset.ticker}: ${input.side} ${input.qty} @ ${input.unitPrice} (fees ${input.fees})`,
    );
  }

  const cashDelta = newCash.minus(buyTotal).plus(sellTotal);
  const balanceAfter = cashBalance(draft).plus(cashDelta);
  if (balanceAfter.lt(0)) {
    throw new OperationRejected(
      `Contribution session would drive the Caixinha balance negative (${balanceAfter.toFixed(2)}).`,
    );
  }

  const ledgerEntries: CashLedgerEntry[] = [];
  if (newCash.gt(0)) {
    ledgerEntries.push({
      id: newId('cash'),
      date: operation.date,
      type: 'DEPOSIT',
      amount: asDecimalString(newCash.toFixed(2)),
      sessionId,
      ...(operation.note ? { note: operation.note } : {}),
    });
  }
  for (const order of createdOrders) {
    const gross = new Decimal(order.qty).times(order.unitPrice);
    if (order.side === 'SELL') {
      const credit = gross.minus(order.fees);
      if (credit.gt(0)) {
        ledgerEntries.push({
          id: newId('cash'),
          date: operation.date,
          type: 'SELL_CREDIT',
          amount: asDecimalString(credit.toFixed(2)),
          sessionId,
          orderId: order.id,
        });
      }
    } else {
      ledgerEntries.push({
        id: newId('cash'),
        date: operation.date,
        type: 'BUY_DEBIT',
        amount: asDecimalString(gross.plus(order.fees).toFixed(2)),
        sessionId,
        orderId: order.id,
      });
    }
  }

  draft.orders.push(...createdOrders);
  draft.cashLedger.push(...ledgerEntries);
  draft.contributionSessions.push({
    id: sessionId,
    date: operation.date,
    newCashInjected: operation.newCashInjected,
    cashDelta: asDecimalString(cashDelta.toFixed(2)),
    orderIds: createdOrders.map((order) => order.id),
    challengeCellIds: [...operation.challengeCellIds],
    ...(operation.sourceLabel !== undefined
      ? { sourceLabel: operation.sourceLabel }
      : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  });

  for (const cell of selectedCells) {
    cell.status = 'COMPLETED';
    cell.actualAmount = cell.nominalValue;
    cell.completedDate = operation.date;
    cell.sessionId = sessionId;
  }

  if (selectedCells.length > 0) {
    changes.push(
      `Challenge cells marked: ${selectedCells.map((cell) => cell.id).join(', ')}`,
    );
  }

  return {
    summary: `Contribution session on ${operation.date}: ${createdOrders.length} order(s), ${selectedCells.length} cell(s)`,
    changes,
    warnings: [],
    affectedTickers,
  };
}

function applyAddOrder(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_ORDER' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  const index = findAssetIndex(draft, operation);
  const asset = index >= 0 ? draft.assets[index] : undefined;
  if (!asset) throw new OperationRejected(`Asset ${operation.ticker} was not found.`);

  // M5: ordem em USD (operacao ou ativo) exige fxRateToBrl > 0, evitando
  // custo fiscal distorcido em 1 USD = 1 BRL.
  const opUsd = operation.currency === 'USD' || asset?.currency === 'USD';
  if (opUsd) {
    const fxRate = D(operation.fxRateToBrl ?? '0');
    if (!fxRate.isFinite() || fxRate.lte(ZERO)) {
      throw new OperationRejected(
        `ADD_ORDER ${operation.ticker} em USD requer fxRateToBrl > 0 (moeda USD ausente ou invalida).`,
      );
    }
  }

  const qty = new Decimal(operation.qty);
  if (operation.side === 'SELL') {
    const available = positionQty(draft, asset.id);
    if (qty.gt(available)) {
      throw new OperationRejected(
        `Cannot sell ${qty.toFixed(0)} ${operation.ticker}; current position is ${available.toFixed(0)}.`,
      );
    }
  }

  const order: Order = {
    id: newId('order'),
    assetId: asset.id,
    date: operation.date,
    side: operation.side,
    qty: operation.qty,
    unitPrice: operation.unitPrice,
    fees: operation.fees,
    isEstimatedPrice: operation.isEstimatedPrice,
    fundedBy: operation.fundedBy,
    sequence: draft.orders.length + 1,
    ...(operation.sessionId !== undefined ? { sessionId: operation.sessionId } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };
  draft.orders.push(order);
  assertNoNegativePositions(draft);

  const warnings: string[] = [];
  if (operation.isEstimatedPrice) {
    warnings.push(
      `${operation.ticker} order uses an estimated price (${operation.unitPrice}).`,
    );
  }
  if (operation.side !== 'SELL' && operation.fundedBy !== 'NEW_CASH') {
    const cost = qty.times(operation.unitPrice).plus(operation.fees);
    if (cost.gt(cashBalance(draft))) {
      warnings.push(
        `${operation.ticker} order cost ${cost.toFixed(2)} exceeds the current Caixinha balance.`,
      );
    }
  }

  return {
    summary: `${operation.side} ${operation.qty} ${operation.ticker} @ ${operation.unitPrice}`,
    changes: [
      `${operation.ticker}: ${operation.side} ${operation.qty} @ ${operation.unitPrice} (fees ${operation.fees})`,
    ],
    warnings,
    affectedTickers: [operation.ticker],
  };
}

function applyUpdateOrder(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPDATE_ORDER' }>,
): OperationOutcome {
  const order = draft.orders.find((candidate) => candidate.id === operation.orderId);
  if (!order) throw new OperationRejected(`Order ${operation.orderId} was not found.`);
  if (operation.date !== undefined) assertRealDate(operation.date, 'date');

  const asset = draft.assets.find((candidate) => candidate.id === order.assetId);
  const changes: string[] = [];

  if (operation.date !== undefined && operation.date !== order.date) {
    changes.push(`date ${order.date} → ${operation.date}`);
    order.date = operation.date;
  }
  if (operation.qty !== undefined && operation.qty !== order.qty) {
    changes.push(`qty ${order.qty} → ${operation.qty}`);
    order.qty = operation.qty;
  }
  if (operation.unitPrice !== undefined && operation.unitPrice !== order.unitPrice) {
    changes.push(`unitPrice ${order.unitPrice} → ${operation.unitPrice}`);
    order.unitPrice = operation.unitPrice;
  }
  if (operation.fees !== undefined && operation.fees !== order.fees) {
    changes.push(`fees ${order.fees} → ${operation.fees}`);
    order.fees = operation.fees;
  }
  if (operation.isEstimatedPrice !== undefined) {
    order.isEstimatedPrice = operation.isEstimatedPrice;
  }
  if (operation.fundedBy !== undefined) {
    order.fundedBy = operation.fundedBy;
  }
  if (operation.note !== undefined) {
    order.note = operation.note;
  }

  assertNoNegativePositions(draft);

  return {
    summary: `Updated order ${operation.orderId}`,
    changes: changes.length > 0 ? changes : ['No effective field change.'],
    warnings: [],
    affectedTickers: asset ? [asset.ticker] : [],
  };
}

function applyDeleteOrder(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'DELETE_ORDER' }>,
): OperationOutcome {
  const index = draft.orders.findIndex((candidate) => candidate.id === operation.orderId);
  if (index < 0) throw new OperationRejected(`Order ${operation.orderId} was not found.`);
  const order = draft.orders[index];
  const asset = draft.assets.find((candidate) => candidate.id === order?.assetId);

  draft.orders.splice(index, 1);
  assertNoNegativePositions(draft);

  return {
    summary: `Deleted order ${operation.orderId}`,
    changes: [
      `Removed ${order?.side ?? 'order'} ${order?.qty ?? ''} ${asset?.ticker ?? order?.assetId ?? ''}`.trim(),
      ...(operation.reason ? [`Reason: ${operation.reason}`] : []),
    ],
    warnings: [],
    affectedTickers: asset ? [asset.ticker] : [],
  };
}

function applyAddDividend(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_DIVIDEND' }>,
): OperationOutcome {
  assertRealDate(operation.payDate, 'payDate');
  if (operation.exDate !== undefined) assertRealDate(operation.exDate, 'exDate');

  const index = findAssetIndex(draft, operation);
  const asset = index >= 0 ? draft.assets[index] : undefined;
  if (!asset) throw new OperationRejected(`Asset ${operation.ticker} was not found.`);

  // M5: dividendo em USD (operacao ou ativo) exige fxRateToBrl > 0, evitando
  // custo fiscal distorcido em 1 USD = 1 BRL.
  const opUsd = operation.currency === 'USD' || asset?.currency === 'USD';
  if (opUsd) {
    const fxRate = D(operation.fxRateToBrl ?? '0');
    if (!fxRate.isFinite() || fxRate.lte(ZERO)) {
      throw new OperationRejected(
        `ADD_DIVIDEND ${operation.ticker} em USD requer fxRateToBrl > 0 (moeda USD ausente ou invalida).`,
      );
    }
  }

  const gross = new Decimal(operation.grossAmount);
  const withholding = new Decimal(operation.withholdingTax);
  const net = new Decimal(operation.netAmount);
  if (withholding.gt(gross)) {
    throw new OperationRejected('withholdingTax cannot exceed grossAmount.');
  }
  if (net.gt(gross)) {
    throw new OperationRejected('netAmount cannot exceed grossAmount.');
  }

  const dividend: DividendEvent = {
    id: newId('dividend'),
    assetId: asset.id,
    payDate: operation.payDate,
    type: operation.type,
    grossAmount: operation.grossAmount,
    withholdingTax: operation.withholdingTax,
    netAmount: operation.netAmount,
    taxRate: operation.taxRate,
    ...(operation.exDate !== undefined ? { exDate: operation.exDate } : {}),
    ...(operation.qtyAtExDate !== undefined ? { qtyAtExDate: operation.qtyAtExDate } : {}),
    ...(operation.perUnitGross !== undefined ? { perUnitGross: operation.perUnitGross } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };
  draft.dividends.push(dividend);

  if (net.gt(0)) {
    draft.cashLedger.push({
      id: newId('cash'),
      date: operation.payDate,
      type: 'DIVIDEND_CREDIT',
      amount: asDecimalString(net.toFixed(2)),
      dividendId: dividend.id,
    });
  }

  return {
    summary: `Added ${operation.type} for ${operation.ticker} on ${operation.payDate}`,
    changes: [
      `${operation.ticker}: ${operation.type} gross ${operation.grossAmount} · net ${operation.netAmount}`,
    ],
    warnings: [],
    affectedTickers: [operation.ticker],
  };
}

function applyAddCashEntry(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_CASH_ENTRY' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  const amount = assertRoundedPositiveAmount(operation.amount, 'amount');
  const isDebit = operation.type === 'BUY_DEBIT' || operation.type === 'WITHDRAWAL';

  const defaultCashId = resolveDefaultInvestmentCashId(draft.piggyBanks);
  const targetPiggyBankId = operation.piggyBankId ?? defaultCashId;
  const targetPb = draft.piggyBanks.find((item) => item.id === targetPiggyBankId);

  if (operation.piggyBankId !== undefined) {
    if (!targetPb) {
      throw new OperationRejected(`Piggy bank ${operation.piggyBankId} was not found.`);
    }
    if (targetPb.scope !== 'INVESTMENT_CASH') {
      throw new OperationRejected(
        `Piggy bank ${targetPb.name} has scope PERSONAL_GOAL. Use ADD_PIGGY_BANK_ENTRY instead of ADD_CASH_ENTRY.`,
      );
    }
  }
  if (targetPb?.archived) {
    throw new OperationRejected(`Piggy bank "${targetPb.name}" is archived.`);
  }

  if (isDebit) {
    if (targetPb) {
      const minTargetBalance = findMinProjectedBalanceFromDate(
        draft,
        targetPb,
        operation.date,
        amount.neg(),
      );
      if (minTargetBalance.lt(0)) {
        const targetBalance = piggyBankBalance(draft, targetPb);
        throw new OperationRejected(
          `Cash entry would drive piggy bank "${targetPb.name}" balance negative (current ${targetBalance.toFixed(2)}, min projected ${minTargetBalance.toFixed(2)}, debit ${amount.toFixed(2)}).`,
        );
      }
    } else {
      const balance = cashBalance(draft);
      if (amount.gt(balance)) {
        throw new OperationRejected(
          `Cash entry would drive the Caixinha balance negative (balance ${balance.toFixed(2)}, debit ${amount.toFixed(2)}).`,
        );
      }
    }
  }

  const roundedAmount = asDecimalString(amount.toFixed(2));
  draft.cashLedger.push({
    id: newId('cash'),
    date: operation.date,
    type: operation.type,
    amount: roundedAmount,
    piggyBankId: targetPiggyBankId,
    ...(operation.sessionId !== undefined ? { sessionId: operation.sessionId } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  });

  return {
    summary: `Added cash entry ${operation.type} on ${operation.date}`,
    changes: [`Caixinha ${isDebit ? '−' : '+'}${roundedAmount} (${operation.type})`],
    warnings: [],
    affectedTickers: [],
  };
}

function applyAddCorporateAction(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_CORPORATE_ACTION' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  const index = findAssetIndex(draft, operation);
  const asset = index >= 0 ? draft.assets[index] : undefined;
  if (!asset) throw new OperationRejected(`Asset ${operation.ticker} was not found.`);

  if (operation.type === 'TICKER_CHANGE' && !operation.newTicker) {
    throw new OperationRejected('TICKER_CHANGE requires a newTicker.');
  }

  const factor = new Decimal(operation.factor);
  const warnings: string[] = [];
  if (operation.type === 'SPLIT' && factor.lte(1)) {
    warnings.push('SPLIT factor is not greater than 1.');
  }
  if (operation.type === 'REVERSE_SPLIT' && factor.gte(1)) {
    warnings.push('REVERSE_SPLIT factor is not lower than 1.');
  }

  const action: CorporateAction = {
    id: newId('corporate'),
    assetId: asset.id,
    date: operation.date,
    type: operation.type,
    factor: operation.factor,
    ...(operation.attributedUnitCost !== undefined
      ? { attributedUnitCost: operation.attributedUnitCost }
      : {}),
    ...(operation.cashAmount !== undefined ? { cashAmount: operation.cashAmount } : {}),
    ...(operation.unitCashAmount !== undefined
      ? { unitCashAmount: operation.unitCashAmount }
      : {}),
    ...(operation.newTicker !== undefined ? { newTicker: operation.newTicker } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };
  draft.corporateActions.push(action);
  const hasValidFactorForReplay =
    (operation.type === 'SPLIT' && factor.gt(1)) ||
    (operation.type === 'REVERSE_SPLIT' && factor.gt(0) && factor.lt(1)) ||
    (operation.type !== 'SPLIT' && operation.type !== 'REVERSE_SPLIT');
  if (hasValidFactorForReplay) {
    assertNoNegativePositions(draft);
  }

  return {
    summary: `Added ${operation.type} for ${operation.ticker} on ${operation.date}`,
    changes: [
      `${operation.ticker}: ${operation.type} factor ${operation.factor}${operation.newTicker ? ` → ${operation.newTicker}` : ''}`,
    ],
    warnings,
    affectedTickers: [operation.ticker],
  };
}

function applyUpdatePortfolioGoals(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPDATE_PORTFOLIO_GOALS' }>,
): OperationOutcome {
  const changes: string[] = [];
  if (operation.name !== undefined && operation.name !== draft.portfolio.name) {
    changes.push(`name updated`);
    draft.portfolio.name = operation.name;
  }
  if (operation.goalMode !== undefined && operation.goalMode !== draft.portfolio.goalMode) {
    changes.push(`goalMode ${draft.portfolio.goalMode} → ${operation.goalMode}`);
    draft.portfolio.goalMode = operation.goalMode;
  }
  if (operation.cycleTargetAmount !== undefined) {
    changes.push(`cycleTargetAmount → ${operation.cycleTargetAmount}`);
    draft.portfolio.cycleTargetAmount = operation.cycleTargetAmount;
  }
  if (operation.toleranceBandPct !== undefined) {
    changes.push(`toleranceBandPct → ${operation.toleranceBandPct}`);
    draft.portfolio.toleranceBandPct = operation.toleranceBandPct;
  }

  const warnings: string[] = [];
  const weightSum = sumDecimals(
    draft.assets
      .filter((asset) => asset.status === 'portfolio')
      .map((asset) => asset.targetWeightPct),
  );
  if (!weightSum.equals(100)) {
    warnings.push(`Active target weights sum to ${weightSum.toFixed(2)}% (expected 100%).`);
  }

  return {
    summary: 'Updated portfolio goals',
    changes: changes.length > 0 ? changes : ['No effective field change.'],
    warnings,
    affectedTickers: [],
  };
}

function applyConfigureChallenge(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'CONFIGURE_CHALLENGE' }>,
): OperationOutcome {
  const changes: string[] = [];
  const previousPreset = draft.challenge.preset;
  const preserveCompleted = operation.preserveCompletedCells !== false;

  draft.challenge.enabled = operation.enabled;
  changes.push(`enabled ${operation.enabled}`);

  if (operation.preset !== undefined) {
    draft.challenge.preset = operation.preset;
    if (operation.preset !== previousPreset) changes.push(`preset ${previousPreset} → ${operation.preset}`);
  }
  if (operation.cycleNumber !== undefined) {
    draft.challenge.cycleNumber = operation.cycleNumber;
    changes.push(`cycleNumber → ${operation.cycleNumber}`);
  }
  if (operation.enforceFloorRule !== undefined) {
    draft.challenge.enforceFloorRule = operation.enforceFloorRule;
    changes.push(`enforceFloorRule → ${operation.enforceFloorRule}`);
  }

  const customValues = operation.customNominalValues;
  if (customValues && customValues.length > 0) {
    draft.challenge.cells = buildCells(
      customValues.map((value) => value),
      draft.challenge.cells,
      preserveCompleted,
    );
    changes.push(`custom cells → ${customValues.length}`);
  } else if (draft.challenge.preset === '60_aportes' && draft.challenge.cells.length !== 60) {
    draft.challenge.cells = buildCells(
      Array.from({ length: 60 }, (_, index) => String(index + 1)),
      draft.challenge.cells,
      preserveCompleted,
    );
    changes.push('cells → 60');
  } else if (draft.challenge.preset === '52_semanas' && draft.challenge.cells.length !== 52) {
    draft.challenge.cells = buildCells(
      Array.from({ length: 52 }, (_, index) => String(index + 1)),
      draft.challenge.cells,
      preserveCompleted,
    );
    changes.push('cells → 52');
  }

  return {
    summary: `Configured challenge (${draft.challenge.preset}, cycle ${draft.challenge.cycleNumber})`,
    changes,
    warnings: [],
    affectedTickers: [],
  };
}

function applyToggleChallengeCell(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'TOGGLE_CHALLENGE_CELL' }>,
  context: ApplyContext,
): OperationOutcome {
  const cell = draft.challenge.cells.find((candidate) => candidate.id === operation.cellId);
  if (!cell) throw new OperationRejected(`Challenge cell ${operation.cellId} does not exist.`);
  if (operation.completedDate !== undefined) {
    assertRealDate(operation.completedDate, 'completedDate');
  }

  if (operation.status === 'COMPLETED') {
    if (draft.challenge.enforceFloorRule && operation.allowManualOverride !== true) {
      throw new OperationRejected(
        `Challenge floor rule is enforced; completing cell ${operation.cellId} requires allowManualOverride or a contribution session.`,
      );
    }
    cell.status = 'COMPLETED';
    cell.actualAmount = operation.actualAmount ?? cell.nominalValue;
    cell.completedDate =
      operation.completedDate ?? asCivilDate(todayCivilDate(context.now));
    if (operation.sessionId !== undefined) cell.sessionId = operation.sessionId;
  } else {
    cell.status = 'OPEN';
    delete cell.actualAmount;
    delete cell.completedDate;
    delete cell.sessionId;
  }

  return {
    summary: `Challenge cell ${operation.cellId} → ${operation.status}`,
    changes: [
      `Cell ${operation.cellId} (nominal ${cell.nominalValue}) is now ${operation.status}`,
    ],
    warnings: [],
    affectedTickers: [],
  };
}

function applySetManualOverrides(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'SET_MANUAL_OVERRIDES' }>,
): OperationOutcome {
  if (operation.overrides.vpReferenceDate !== undefined) {
    assertRealDate(operation.overrides.vpReferenceDate, 'vpReferenceDate');
  }
  const index = findAssetIndex(draft, operation);
  const asset = index >= 0 ? draft.assets[index] : undefined;
  if (!asset) throw new OperationRejected(`Asset ${operation.ticker} was not found.`);

  asset.manualOverrides = {
    ...asset.manualOverrides,
    ...operation.overrides,
  };

  return {
    summary: `Updated manual overrides for ${operation.ticker}`,
    changes: [
      `${operation.ticker}: overrides ${Object.keys(operation.overrides).join(', ') || 'none'}`,
    ],
    warnings: [],
    affectedTickers: [operation.ticker],
  };
}

function applyUpsertCustomGoal(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_CUSTOM_GOAL' }>,
): OperationOutcome {
  if (operation.targetDate !== undefined) {
    assertRealDate(operation.targetDate, 'targetDate');
  }
  if (operation.type === 'CLASS_EQUITY' && operation.assetClass === undefined) {
    throw new OperationRejected('CLASS_EQUITY custom goals require an assetClass.');
  }

  const goalId = operation.id ?? newId('goal');
  const nextGoal: CustomGoal = {
    id: goalId,
    title: operation.title,
    type: operation.type,
    targetAmount: operation.targetAmount,
    ...(operation.targetDate !== undefined ? { targetDate: operation.targetDate } : {}),
    ...(operation.assetClass !== undefined ? { assetClass: operation.assetClass } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };

  const existingIndex = draft.customGoals.findIndex((goal) => goal.id === goalId);
  if (existingIndex >= 0) {
    draft.customGoals[existingIndex] = nextGoal;
    return {
      summary: `Updated custom goal "${operation.title}"`,
      changes: [
        `Custom goal ${goalId}: ${operation.type} target ${operation.targetAmount}`,
      ],
      warnings: [],
      affectedTickers: [],
    };
  }

  draft.customGoals.push(nextGoal);
  return {
    summary: `Created custom goal "${operation.title}"`,
    changes: [
      `Custom goal ${goalId}: ${operation.type} target ${operation.targetAmount}`,
    ],
    warnings: [],
    affectedTickers: [],
  };
}

function applyDeleteCustomGoal(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'DELETE_CUSTOM_GOAL' }>,
): OperationOutcome {
  const index = draft.customGoals.findIndex((goal) => goal.id === operation.goalId);
  if (index < 0) {
    throw new OperationRejected(`Custom goal ${operation.goalId} was not found.`);
  }
  const removed = draft.customGoals[index];
  draft.customGoals.splice(index, 1);

  return {
    summary: `Deleted custom goal "${removed?.title ?? operation.goalId}"`,
    changes: [`Removed custom goal ${operation.goalId}`],
    warnings: [],
    affectedTickers: [],
  };
}

function applyUpsertPiggyBank(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_PIGGY_BANK' }>,
): OperationOutcome {
  if (operation.targetDate !== undefined && operation.targetDate !== null) {
    assertRealDate(operation.targetDate, 'targetDate');
  }

  const piggyBankId = operation.id ?? newId('pb');
  const existingIndex = draft.piggyBanks.findIndex((pb) => pb.id === piggyBankId);
  const existing = existingIndex >= 0 ? draft.piggyBanks[existingIndex] : undefined;

  const effectivePoolId =
    operation.custodyPoolId === null
      ? undefined
      : operation.custodyPoolId !== undefined
        ? operation.custodyPoolId
        : existing?.custodyPoolId;

  if (operation.scope === 'INVESTMENT_CASH' && effectivePoolId !== undefined) {
    throw new OperationRejected(
      'INVESTMENT_CASH piggy banks cannot be linked to a custodyPoolId.',
    );
  }

  if (operation.custodyPoolId !== undefined && operation.custodyPoolId !== null) {
    const pool = draft.custodyPools.find((p) => p.id === operation.custodyPoolId);
    if (!pool) {
      throw new OperationRejected(`Custody pool ${operation.custodyPoolId} was not found.`);
    }
    if (pool.status === 'DISBANDED') {
      throw new OperationRejected(`Custody pool "${pool.name}" is DISBANDED and cannot accept piggy banks.`);
    }
  }

  if (existing) {
    const defaultCashId = resolveDefaultInvestmentCashId(draft.piggyBanks);
    const hasEntries =
      existing.scope === 'INVESTMENT_CASH'
        ? draft.cashLedger.some((e) => (e.piggyBankId ?? defaultCashId) === existing.id)
        : draft.piggyBankEntries.some((e) => e.piggyBankId === existing.id);

    if (existing.scope !== operation.scope && hasEntries) {
      throw new OperationRejected(
        `Cannot change scope of piggy bank "${existing.name}" because it already has recorded entries.`,
      );
    }

    if (operation.archived === true && !existing.archived) {
      const currentBalance = piggyBankBalance(draft, existing);
      if (!currentBalance.isZero()) {
        throw new OperationRejected(
          `Cannot archive piggy bank "${existing.name}" while its balance is non-zero (${currentBalance.toFixed(2)}).`,
        );
      }
    }

    const willBeDefault =
      operation.isDefaultInvestmentCash !== undefined
        ? operation.isDefaultInvestmentCash
        : existing.isDefaultInvestmentCash;

    if (
      existing.isDefaultInvestmentCash &&
      (willBeDefault === false || operation.scope !== 'INVESTMENT_CASH' || operation.archived === true)
    ) {
      const hasOtherDefault = draft.piggyBanks.some(
        (pb) => pb.id !== existing.id && pb.scope === 'INVESTMENT_CASH' && pb.isDefaultInvestmentCash && !pb.archived,
      );
      if (!hasOtherDefault) {
        throw new OperationRejected(
          'At least one active default INVESTMENT_CASH piggy bank must exist.',
        );
      }
    }

    const updated: PiggyBank = {
      ...existing,
      name: operation.name,
      scope: operation.scope,
      category: operation.category,
      allowTemporaryOverdraft:
        operation.allowTemporaryOverdraft ?? existing.allowTemporaryOverdraft,
      archived: operation.archived ?? existing.archived,
      ...(willBeDefault !== undefined ? { isDefaultInvestmentCash: willBeDefault } : {}),
      ...(operation.colorToken !== undefined ? { colorToken: operation.colorToken } : {}),
      ...(operation.iconName !== undefined ? { iconName: operation.iconName } : {}),
      ...(operation.priorityOrder !== undefined ? { priorityOrder: operation.priorityOrder } : {}),
      ...(operation.note !== undefined ? { note: operation.note } : {}),
    };

    if (operation.custodyPoolId === null) {
      delete updated.custodyPoolId;
    } else if (operation.custodyPoolId !== undefined) {
      updated.custodyPoolId = operation.custodyPoolId;
    }

    if (operation.targetAmount === null) {
      delete updated.targetAmount;
    } else if (operation.targetAmount !== undefined) {
      updated.targetAmount = operation.targetAmount;
    }

    if (operation.targetDate === null) {
      delete updated.targetDate;
    } else if (operation.targetDate !== undefined) {
      updated.targetDate = operation.targetDate;
    }

    if (operation.allowedIncomeKinds === null) {
      delete updated.allowedIncomeKinds;
    } else if (operation.allowedIncomeKinds !== undefined) {
      updated.allowedIncomeKinds = operation.allowedIncomeKinds;
    }

    if (operation.yieldRateCdiPct === null) {
      delete updated.yieldRateCdiPct;
    } else if (operation.yieldRateCdiPct !== undefined) {
      updated.yieldRateCdiPct = operation.yieldRateCdiPct;
    }

    draft.piggyBanks[existingIndex] = updated;
    return {
      summary: `Updated piggy bank "${updated.name}"`,
      changes: [`PiggyBank ${updated.id}: ${updated.name} (${updated.scope} · ${updated.category})`],
      warnings: [],
      affectedTickers: [],
    };
  }

  const created: PiggyBank = {
    id: piggyBankId,
    name: operation.name,
    scope: operation.scope,
    category: operation.category,
    allowTemporaryOverdraft: operation.allowTemporaryOverdraft ?? false,
    archived: operation.archived ?? false,
    ...(operation.isDefaultInvestmentCash !== undefined
      ? { isDefaultInvestmentCash: operation.isDefaultInvestmentCash }
      : {}),
    ...(operation.custodyPoolId ? { custodyPoolId: operation.custodyPoolId } : {}),
    ...(operation.targetAmount ? { targetAmount: operation.targetAmount } : {}),
    ...(operation.targetDate ? { targetDate: operation.targetDate } : {}),
    ...(operation.allowedIncomeKinds ? { allowedIncomeKinds: operation.allowedIncomeKinds } : {}),
    ...(operation.yieldRateCdiPct ? { yieldRateCdiPct: operation.yieldRateCdiPct } : {}),
    ...(operation.colorToken !== undefined ? { colorToken: operation.colorToken } : {}),
    ...(operation.iconName !== undefined ? { iconName: operation.iconName } : {}),
    ...(operation.priorityOrder !== undefined ? { priorityOrder: operation.priorityOrder } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };

  draft.piggyBanks.push(created);
  return {
    summary: `Created piggy bank "${created.name}"`,
    changes: [`PiggyBank ${created.id}: ${created.name} (${created.scope} · ${created.category})`],
    warnings: [],
    affectedTickers: [],
  };
}

function applyUpsertCustodyPool(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'UPSERT_CUSTODY_POOL' }>,
): OperationOutcome {
  if (operation.promoEndDate !== undefined) {
    assertRealDate(operation.promoEndDate, 'promoEndDate');
  }
  if (operation.lastReconciledAt !== undefined) {
    assertRealDate(operation.lastReconciledAt, 'lastReconciledAt');
  }

  const poolId = operation.id ?? newId('pool');
  const existingIndex = draft.custodyPools.findIndex((p) => p.id === poolId);
  const existing = existingIndex >= 0 ? draft.custodyPools[existingIndex] : undefined;
  const nextStatus = operation.status ?? existing?.status ?? 'ACTIVE';
  const changes: string[] = [];

  if (existing) {
    const updated: CustodyPool = {
      ...existing,
      name: operation.name,
      status: nextStatus,
      ...(operation.institution !== undefined ? { institution: operation.institution } : {}),
      ...(operation.yieldRateCdiPct !== undefined ? { yieldRateCdiPct: operation.yieldRateCdiPct } : {}),
      ...(operation.promoEndDate !== undefined ? { promoEndDate: operation.promoEndDate } : {}),
      ...(operation.lastReportedRealBalance !== undefined
        ? { lastReportedRealBalance: operation.lastReportedRealBalance }
        : {}),
      ...(operation.lastReconciledAt !== undefined
        ? { lastReconciledAt: operation.lastReconciledAt }
        : {}),
      ...(operation.note !== undefined ? { note: operation.note } : {}),
    };
    draft.custodyPools[existingIndex] = updated;
    changes.push(`CustodyPool ${updated.id}: ${updated.name} (${updated.status})`);

    if (nextStatus === 'DISBANDED') {
      let unlinked = 0;
      for (const pb of draft.piggyBanks) {
        if (pb.custodyPoolId === poolId) {
          delete pb.custodyPoolId;
          unlinked += 1;
        }
      }
      if (unlinked > 0) {
        changes.push(`Unlinked ${unlinked} piggy bank(s) from disbanded pool ${poolId}`);
      }
    }

    return {
      summary: `Updated custody pool "${updated.name}"`,
      changes,
      warnings: [],
      affectedTickers: [],
    };
  }

  const created: CustodyPool = {
    id: poolId,
    name: operation.name,
    allocatedYieldTotal: asDecimalString('0.00'),
    status: nextStatus,
    ...(operation.institution !== undefined ? { institution: operation.institution } : {}),
    ...(operation.yieldRateCdiPct !== undefined ? { yieldRateCdiPct: operation.yieldRateCdiPct } : {}),
    ...(operation.promoEndDate !== undefined ? { promoEndDate: operation.promoEndDate } : {}),
    ...(operation.lastReportedRealBalance !== undefined
      ? { lastReportedRealBalance: operation.lastReportedRealBalance }
      : {}),
    ...(operation.lastReconciledAt !== undefined
      ? { lastReconciledAt: operation.lastReconciledAt }
      : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };
  draft.custodyPools.push(created);

  return {
    summary: `Created custody pool "${created.name}"`,
    changes: [`CustodyPool ${created.id}: ${created.name} (${created.status})`],
    warnings: [],
    affectedTickers: [],
  };
}

function applyAddPiggyBankEntry(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_PIGGY_BANK_ENTRY' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  const amount = assertRoundedPositiveAmount(operation.amount, 'amount');
  const pb = draft.piggyBanks.find((item) => item.id === operation.piggyBankId);
  if (!pb) {
    throw new OperationRejected(`Piggy bank ${operation.piggyBankId} was not found.`);
  }
  if (pb.scope !== 'PERSONAL_GOAL') {
    throw new OperationRejected(
      `Piggy bank "${pb.name}" has scope INVESTMENT_CASH. Use ADD_CASH_ENTRY instead.`,
    );
  }
  if (pb.archived) {
    throw new OperationRejected(`Piggy bank "${pb.name}" is archived.`);
  }

  if (operation.custodyPoolId !== undefined) {
    if (operation.custodyPoolId !== pb.custodyPoolId) {
      throw new OperationRejected(
        `Custody pool ${operation.custodyPoolId} does not match piggy bank "${pb.name}" custodyPoolId (${pb.custodyPoolId ?? 'none'}).`,
      );
    }
    const pool = draft.custodyPools.find((p) => p.id === operation.custodyPoolId);
    if (!pool) {
      throw new OperationRejected(`Custody pool ${operation.custodyPoolId} was not found.`);
    }
    if (pool.status !== 'ACTIVE') {
      throw new OperationRejected(`Custody pool "${pool.name}" is not ACTIVE.`);
    }
  }

  if (
    operation.type === 'DEPOSIT' &&
    pb.allowedIncomeKinds &&
    pb.allowedIncomeKinds.length > 0
  ) {
    if (operation.originKind === undefined) {
      throw new OperationRejected(
        `Origin is required for DEPOSIT into piggy bank "${pb.name}" (allowed: ${pb.allowedIncomeKinds.join(', ')}).`,
      );
    }
    if (!pb.allowedIncomeKinds.includes(operation.originKind)) {
      throw new OperationRejected(
        `Origin "${operation.originKind}" is not allowed for piggy bank "${pb.name}" (allowed: ${pb.allowedIncomeKinds.join(', ')}).`,
      );
    }
  }

  if (
    operation.type === 'TRANSFER_IN' &&
    pb.allowedIncomeKinds &&
    pb.allowedIncomeKinds.length > 0 &&
    !pb.allowedIncomeKinds.includes('TRANSFER')
  ) {
    throw new OperationRejected(
      `TRANSFER_IN is not allowed for piggy bank "${pb.name}" (allowed: ${pb.allowedIncomeKinds.join(', ')}).`,
    );
  }

  const currentBalance = piggyBankBalance(draft, pb);
  const isDebit = operation.type === 'WITHDRAWAL' || operation.type === 'TRANSFER_OUT';
  const delta = isDebit ? amount.neg() : amount;
  const nextBalance = currentBalance.plus(delta);
  const minProjected = findMinProjectedBalanceFromDate(
    draft,
    pb,
    operation.date,
    delta,
  );

  if (delta.lt(0) && minProjected.lt(0) && !pb.allowTemporaryOverdraft) {
    throw new OperationRejected(
      `Entry would drive piggy bank "${pb.name}" negative (${minProjected.toFixed(2)}) and allowTemporaryOverdraft is false.`,
    );
  }

  const effectivePoolId = operation.custodyPoolId ?? pb.custodyPoolId;
  const entry: PiggyBankEntry = {
    id: newId('pbe'),
    piggyBankId: pb.id,
    date: operation.date,
    type: operation.type,
    amount: asDecimalString(amount.toFixed(2)),
    ...(operation.originKind !== undefined ? { originKind: operation.originKind } : {}),
    ...(effectivePoolId !== undefined ? { custodyPoolId: effectivePoolId } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };
  draft.piggyBankEntries.push(entry);

  // Keep active CustodyPool.lastReportedRealBalance consistent for external inflows/outflows
  // (YIELD_CREDIT is already contained in the real bank balance).
  if (effectivePoolId !== undefined && operation.type !== 'YIELD_CREDIT') {
    adjustCustodyPoolReportedBalance(draft, effectivePoolId, delta);
  }

  const warnings: string[] = [];
  if (nextBalance.lt(0) || minProjected.lt(0)) {
    const worst = Decimal.min(nextBalance, minProjected);
    warnings.push(
      `Piggy bank "${pb.name}" is in temporary overdraft (${worst.toFixed(2)} — A repor).`,
    );
  }

  return {
    summary: `${operation.type} ${amount.toFixed(2)} on piggy bank "${pb.name}"`,
    changes: [
      `${pb.name}: ${currentBalance.toFixed(2)} → ${nextBalance.toFixed(2)} (${isDebit ? '−' : '+'}${amount.toFixed(2)})`,
    ],
    warnings,
    affectedTickers: [],
  };
}

function applyTransferPiggyBank(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'TRANSFER_PIGGY_BANK' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  if (operation.fromPiggyBankId === operation.toPiggyBankId) {
    throw new OperationRejected('fromPiggyBankId and toPiggyBankId must be different.');
  }

  const fromPb = draft.piggyBanks.find((pb) => pb.id === operation.fromPiggyBankId);
  const toPb = draft.piggyBanks.find((pb) => pb.id === operation.toPiggyBankId);
  if (!fromPb) {
    throw new OperationRejected(`Source piggy bank ${operation.fromPiggyBankId} was not found.`);
  }
  if (!toPb) {
    throw new OperationRejected(`Destination piggy bank ${operation.toPiggyBankId} was not found.`);
  }
  if (fromPb.archived || toPb.archived) {
    throw new OperationRejected('Cannot transfer to or from an archived piggy bank.');
  }
  if (
    toPb.scope === 'PERSONAL_GOAL' &&
    toPb.allowedIncomeKinds &&
    toPb.allowedIncomeKinds.length > 0 &&
    !toPb.allowedIncomeKinds.includes('TRANSFER')
  ) {
    throw new OperationRejected(
      `Destination piggy bank "${toPb.name}" does not allow TRANSFER entries (allowed: ${toPb.allowedIncomeKinds.join(', ')}).`,
    );
  }

  const amount = assertRoundedPositiveAmount(operation.amount, 'amount');
  const amountStr = asDecimalString(amount.toFixed(2));
  const fromBalanceBefore = piggyBankBalance(draft, fromPb);
  const fromBalanceAfter = fromBalanceBefore.minus(amount);
  const minFromBalance = findMinProjectedBalanceFromDate(
    draft,
    fromPb,
    operation.date,
    amount.neg(),
  );
  const toBalanceBefore = piggyBankBalance(draft, toPb);
  const toBalanceAfter = toBalanceBefore.plus(amount);

  if (minFromBalance.lt(0)) {
    if (fromPb.scope === 'INVESTMENT_CASH' || !fromPb.allowTemporaryOverdraft) {
      throw new OperationRejected(
        `Transfer would drive "${fromPb.name}" negative (${minFromBalance.toFixed(2)}).`,
      );
    }
  }

  const linkedTransferId = newId('xfer');
  const note = operation.note ?? `Transferência: ${fromPb.name} → ${toPb.name}`;

  if (fromPb.scope === 'PERSONAL_GOAL') {
    draft.piggyBankEntries.push({
      id: newId('pbe'),
      piggyBankId: fromPb.id,
      date: operation.date,
      type: 'TRANSFER_OUT',
      amount: amountStr,
      originKind: 'TRANSFER',
      linkedTransferId,
      ...(fromPb.custodyPoolId !== undefined
        ? { custodyPoolId: fromPb.custodyPoolId }
        : {}),
      note,
    });
  } else {
    draft.cashLedger.push({
      id: newId('cash'),
      date: operation.date,
      type: 'WITHDRAWAL',
      amount: amountStr,
      piggyBankId: fromPb.id,
      linkedTransferId,
      note,
    });
  }

  if (toPb.scope === 'PERSONAL_GOAL') {
    draft.piggyBankEntries.push({
      id: newId('pbe'),
      piggyBankId: toPb.id,
      date: operation.date,
      type: 'TRANSFER_IN',
      amount: amountStr,
      originKind: 'TRANSFER',
      linkedTransferId,
      ...(toPb.custodyPoolId !== undefined
        ? { custodyPoolId: toPb.custodyPoolId }
        : {}),
      note,
    });
  } else {
    draft.cashLedger.push({
      id: newId('cash'),
      date: operation.date,
      type: 'DEPOSIT',
      amount: amountStr,
      piggyBankId: toPb.id,
      linkedTransferId,
      note,
    });
  }

  // Keep active CustodyPool.lastReportedRealBalance consistent:
  // net delta is 0 when transferring between two sub-banks of the same pool.
  const fromPoolId = fromPb.scope === 'PERSONAL_GOAL' ? fromPb.custodyPoolId : undefined;
  const toPoolId = toPb.scope === 'PERSONAL_GOAL' ? toPb.custodyPoolId : undefined;
  if (fromPoolId !== toPoolId) {
    if (fromPoolId !== undefined) {
      adjustCustodyPoolReportedBalance(draft, fromPoolId, amount.neg());
    }
    if (toPoolId !== undefined) {
      adjustCustodyPoolReportedBalance(draft, toPoolId, amount);
    }
  }

  const warnings: string[] = [];
  if (fromBalanceAfter.lt(0) || minFromBalance.lt(0)) {
    const worst = Decimal.min(fromBalanceAfter, minFromBalance);
    warnings.push(
      `Source piggy bank "${fromPb.name}" is in temporary overdraft (${worst.toFixed(2)} — A repor).`,
    );
  }

  const changes = [
    `${fromPb.name} (${fromPb.scope}): ${fromBalanceBefore.toFixed(2)} → ${fromBalanceAfter.toFixed(2)}`,
    `${toPb.name} (${toPb.scope}): ${toBalanceBefore.toFixed(2)} → ${toBalanceAfter.toFixed(2)}`,
    `Linked transfer ID: ${linkedTransferId}`,
  ];

  return {
    summary: `Transferred ${amountStr} from "${fromPb.name}" to "${toPb.name}"`,
    changes,
    warnings,
    affectedTickers: [],
  };
}

function applyReconcileCustodyPool(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'RECONCILE_CUSTODY_POOL' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  const pool = draft.custodyPools.find((p) => p.id === operation.custodyPoolId);
  if (!pool) {
    throw new OperationRejected(`Custody pool ${operation.custodyPoolId} was not found.`);
  }
  if (pool.status !== 'ACTIVE') {
    throw new OperationRejected(`Custody pool "${pool.name}" is not ACTIVE.`);
  }

  const members = draft.piggyBanks.filter(
    (pb) =>
      pb.scope === 'PERSONAL_GOAL' &&
      pb.custodyPoolId === pool.id &&
      !pb.archived,
  );
  const virtualSum = members.reduce(
    (acc, pb) => acc.plus(piggyBankBalance(draft, pb)),
    new Decimal(0),
  );
  const reported = new Decimal(operation.reportedRealBalance);
  const unallocatedYield = reported.minus(virtualSum);

  const warnings: string[] = [];
  const changes: string[] = [
    `Pool "${pool.name}": reported real balance ${reported.toFixed(2)} vs virtual sum ${virtualSum.toFixed(2)} (unallocated yield: ${unallocatedYield.toFixed(2)})`,
  ];

  if (unallocatedYield.lt(0)) {
    warnings.push(
      `Divergência detectada no pool "${pool.name}": falta lançar saída de ${unallocatedYield.abs().toFixed(2)} no extrato do pool.`,
    );
  }

  if (
    operation.allocateToPiggyBankId !== undefined ||
    operation.allocateAmount !== undefined
  ) {
    if (!operation.allocateToPiggyBankId || !operation.allocateAmount) {
      throw new OperationRejected(
        'Both allocateToPiggyBankId and allocateAmount must be provided together.',
      );
    }
    const targetPb = draft.piggyBanks.find(
      (pb) => pb.id === operation.allocateToPiggyBankId,
    );
    if (
      !targetPb ||
      targetPb.scope !== 'PERSONAL_GOAL' ||
      targetPb.custodyPoolId !== pool.id ||
      targetPb.archived
    ) {
      throw new OperationRejected(
        `Target piggy bank ${operation.allocateToPiggyBankId} must be an active PERSONAL_GOAL member of pool "${pool.name}".`,
      );
    }
    const alloc = assertRoundedPositiveAmount(operation.allocateAmount, 'allocateAmount');
    if (unallocatedYield.lte(0) || alloc.gt(unallocatedYield)) {
      throw new OperationRejected(
        `Cannot allocate ${alloc.toFixed(2)}; available unallocated yield is ${Decimal.max(0, unallocatedYield).toFixed(2)}.`,
      );
    }

    draft.piggyBankEntries.push({
      id: newId('pbe'),
      piggyBankId: targetPb.id,
      date: operation.date,
      type: 'YIELD_CREDIT',
      amount: asDecimalString(alloc.toFixed(2)),
      originKind: 'YIELD',
      custodyPoolId: pool.id,
      note: operation.note ?? `Rendimento CDI alocado de ${pool.name}`,
    });

    const nextAllocatedTotal = new Decimal(pool.allocatedYieldTotal).plus(alloc);
    pool.allocatedYieldTotal = asDecimalString(nextAllocatedTotal.toFixed(2));
    changes.push(
      `Allocated ${alloc.toFixed(2)} yield to "${targetPb.name}" (remaining unallocated: ${unallocatedYield.minus(alloc).toFixed(2)})`,
    );
  }

  pool.lastReportedRealBalance = operation.reportedRealBalance;
  pool.lastReconciledAt = operation.date;

  return {
    summary: `Reconciled custody pool "${pool.name}" on ${operation.date}`,
    changes,
    warnings,
    affectedTickers: [],
  };
}

function applyUpsertIncomeSource(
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

function applyUpsertIncomeWaterfall(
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

function applyUpsertMonthlyRule(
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

function applyExecuteMonthlyDistribution(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'EXECUTE_MONTHLY_DISTRIBUTION' }>,
  context: ApplyContext,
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

function adjustCustodyPoolReportedBalance(
  state: PortfolioState,
  poolId: string,
  delta: Decimal,
): void {
  if (delta.isZero()) return;
  const pool = state.custodyPools.find((p) => p.id === poolId);
  if (!pool || pool.status !== 'ACTIVE' || pool.lastReportedRealBalance === undefined) {
    return;
  }
  pool.lastReportedRealBalance = applyPoolReportedBalanceDelta(
    pool.lastReportedRealBalance,
    delta,
  );
}

function assertRoundedPositiveAmount(raw: string, field: string): Decimal {
  const parsed = new Decimal(raw);
  if (!parsed.isFinite() || parsed.lte(0)) {
    throw new OperationRejected(`${field} must be a positive number.`);
  }
  const rounded = parsed.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (rounded.lte(0)) {
    throw new OperationRejected(
      `${field} "${raw}" rounds to 0.00 and must be at least 0.01.`,
    );
  }
  return rounded;
}

function piggyBankBalance(state: PortfolioState, pb: PiggyBank): Decimal {
  if (pb.scope === 'INVESTMENT_CASH') {
    const defaultCashId = resolveDefaultInvestmentCashId(state.piggyBanks);
    let balance = new Decimal(0);
    for (const entry of state.cashLedger) {
      const entryPbId = entry.piggyBankId ?? defaultCashId;
      if (entryPbId !== pb.id) continue;
      const amount = new Decimal(entry.amount);
      switch (entry.type) {
        case 'DEPOSIT':
        case 'DIVIDEND_CREDIT':
        case 'SELL_CREDIT':
          balance = balance.plus(amount);
          break;
        case 'BUY_DEBIT':
        case 'WITHDRAWAL':
          balance = balance.minus(amount);
          break;
      }
    }
    return balance;
  }

  let balance = new Decimal(0);
  for (const entry of state.piggyBankEntries) {
    if (entry.piggyBankId !== pb.id) continue;
    const amount = new Decimal(entry.amount);
    switch (entry.type) {
      case 'DEPOSIT':
      case 'TRANSFER_IN':
      case 'YIELD_CREDIT':
      case 'REIMBURSEMENT':
        balance = balance.plus(amount);
        break;
      case 'WITHDRAWAL':
      case 'TRANSFER_OUT':
        balance = balance.minus(amount);
        break;
    }
  }
  return balance;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function findAssetIndex(
  state: PortfolioState,
  operation: { ticker?: string; assetId?: string },
): number {
  if (operation.assetId) {
    const byId = state.assets.findIndex((asset) => asset.id === operation.assetId);
    if (byId >= 0) return byId;
  }
  if (operation.ticker) {
    return state.assets.findIndex((asset) => asset.ticker === operation.ticker);
  }
  return -1;
}

function cashBalance(state: PortfolioState): Decimal {
  let balance = new Decimal(0);
  for (const entry of state.cashLedger) {
    const amount = new Decimal(entry.amount);
    switch (entry.type) {
      case 'DEPOSIT':
      case 'DIVIDEND_CREDIT':
      case 'SELL_CREDIT':
        balance = balance.plus(amount);
        break;
      case 'BUY_DEBIT':
      case 'WITHDRAWAL':
        balance = balance.minus(amount);
        break;
    }
  }
  return balance;
}

function positionQty(state: PortfolioState, assetId: string): Decimal {
  const asset = state.assets.find((candidate) => candidate.id === assetId);
  if (!asset) return new Decimal(0);
  try {
    return computeAssetPosition({
      asset,
      orders: state.orders,
      corporateActions: state.corporateActions,
      dividends: state.dividends,
    }).qty;
  } catch (error) {
    if (error instanceof InsufficientPositionError) {
      throw new OperationRejected(error.message);
    }
    throw error;
  }
}

function assertNoNegativePositions(state: PortfolioState): void {
  for (const asset of state.assets) {
    try {
      computeAssetPosition({
        asset,
        orders: state.orders,
        corporateActions: state.corporateActions,
        dividends: state.dividends,
      });
    } catch (error) {
      if (error instanceof InsufficientPositionError || error instanceof RangeError) {
        throw new OperationRejected(error.message);
      }
      throw error;
    }
  }
}

function assertRealDate(value: string, field: string): void {
  if (!isRealCivilDate(value)) {
    throw new OperationRejected(`${field} "${value}" is not a real calendar date.`);
  }
}

function buildCells(
  nominalValues: readonly string[],
  existing: readonly ChallengeCell[],
  preserveCompleted: boolean,
): ChallengeCell[] {
  const completedById = new Map<number, ChallengeCell>();
  if (preserveCompleted) {
    for (const cell of existing) {
      if (cell.status === 'COMPLETED') completedById.set(cell.id, cell);
    }
  }

  return nominalValues.map((nominalValue, index) => {
    const id = index + 1;
    const completed = completedById.get(id);
    if (completed) return { ...completed, nominalValue: asDecimalString(nominalValue) };
    return {
      id,
      nominalValue: asDecimalString(nominalValue),
      status: 'OPEN',
    };
  });
}

function sumDecimals(values: readonly string[]): Decimal {
  return values.reduce((total, value) => total.plus(value), new Decimal(0));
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

function todayCivilDate(now: Date): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function newId(prefix: string): string {
  const uuid =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}

function asAssetId(value: string): AssetConfig['id'] {
  return value as AssetConfig['id'];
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
