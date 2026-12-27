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
  type CashLedgerEntry,
  type ChallengeCell,
  type CivilDate,
  type CorporateAction,
  type CustomGoal,
  type DividendEvent,
  type Order,
  type PortfolioState,
  type TickerSymbol,
} from '@/lib/domain/types';
import { portfolioEvaluator } from '@/lib/finance';
import type { PortfolioEvaluation, PortfolioEvaluator } from '@/lib/finance/contracts';
import type { MarketContext } from '@/lib/market/contracts';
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
  const amount = new Decimal(operation.amount);
  const isDebit = operation.type === 'BUY_DEBIT' || operation.type === 'WITHDRAWAL';

  if (isDebit) {
    const balance = cashBalance(draft);
    if (amount.gt(balance)) {
      throw new OperationRejected(
        `Cash entry would drive the Caixinha balance negative (balance ${balance.toFixed(2)}, debit ${amount.toFixed(2)}).`,
      );
    }
  }

  draft.cashLedger.push({
    id: newId('cash'),
    date: operation.date,
    type: operation.type,
    amount: operation.amount,
    ...(operation.sessionId !== undefined ? { sessionId: operation.sessionId } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  });

  return {
    summary: `Added cash entry ${operation.type} on ${operation.date}`,
    changes: [`Caixinha ${isDebit ? '−' : '+'}${operation.amount} (${operation.type})`],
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
  let qty = new Decimal(0);
  for (const order of state.orders) {
    if (order.assetId !== assetId) continue;
    if (order.side === 'SELL') {
      qty = qty.minus(order.qty);
    } else {
      qty = qty.plus(order.qty);
    }
  }
  return qty;
}

function assertNoNegativePositions(state: PortfolioState): void {
  const sorted = [...state.orders].sort(compareOrders);
  const quantities = new Map<string, Decimal>();
  for (const order of sorted) {
    const current = quantities.get(order.assetId) ?? new Decimal(0);
    const next =
      order.side === 'SELL'
        ? current.minus(order.qty)
        : current.plus(order.qty);
    if (next.lt(0)) {
      const asset = state.assets.find((candidate) => candidate.id === order.assetId);
      throw new OperationRejected(
        `Order ${order.id} (${asset?.ticker ?? order.assetId}) would make the position negative on ${order.date}.`,
      );
    }
    quantities.set(order.assetId, next);
  }
}

function compareOrders(a: Order, b: Order): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const aSequence = a.sequence ?? Number.MAX_SAFE_INTEGER;
  const bSequence = b.sequence ?? Number.MAX_SAFE_INTEGER;
  if (aSequence !== bSequence) return aSequence - bSequence;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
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
