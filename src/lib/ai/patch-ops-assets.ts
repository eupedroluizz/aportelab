/**
 * Asset / portfolio-goal / challenge / custom-goal handlers extracted from
 * `patch-engine.ts`.
 */

import Decimal from 'decimal.js';
import type { PortfolioState, AssetConfig, CustomGoal } from '@/lib/domain/types';
import { asCivilDate } from '@/lib/domain/types';
import type { PatchOperation } from '@/lib/ai/patch-schema';
import {
  ApplyContext,
  OperationOutcome,
  OperationRejected,
  asAssetId,
  assertRealDate,
  buildCells,
  findAssetIndex,
  newId,
  positionQty,
  sumDecimals,
  todayCivilDate,
} from './patch-ops-shared';

export function applyUpsertAsset(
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

export function applySetAssetStatus(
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

export function applyUpdatePortfolioGoals(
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

export function applyConfigureChallenge(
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

export function applyToggleChallengeCell(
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

export function applySetManualOverrides(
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

export function applyUpsertCustomGoal(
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

export function applyDeleteCustomGoal(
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
