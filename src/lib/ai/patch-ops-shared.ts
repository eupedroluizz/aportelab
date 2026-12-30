/**
 * Shared types and helpers for the patch-ops-* modules. Extracted from
 * `patch-engine.ts` to keep each domain module focused and small.
 */

import Decimal from 'decimal.js';
import type {
  AssetConfig,
  ChallengeCell,
  CivilDate,
  PiggyBank,
  PortfolioState,
  TickerSymbol,
} from '@/lib/domain/types';
import { asDecimalString } from '@/lib/domain/types';
import { InsufficientPositionError, computeAssetPosition } from '@/lib/finance/position';
import { applyPoolReportedBalanceDelta } from '@/lib/finance/piggybanks';
import { resolveDefaultInvestmentCashId } from '@/lib/domain/piggybank-helpers';
import type { MarketContext } from '@/lib/market/contracts';

export interface ApplyContext {
  now: Date;
  asOfDate?: CivilDate;
  market?: MarketContext;
}

export interface OperationOutcome {
  summary: string;
  changes: string[];
  warnings: string[];
  affectedTickers: TickerSymbol[];
}

export class OperationRejected extends Error {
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

export function adjustCustodyPoolReportedBalance(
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

export function assertRoundedPositiveAmount(raw: string, field: string): Decimal {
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

export function piggyBankBalance(state: PortfolioState, pb: PiggyBank): Decimal {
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

export function findAssetIndex(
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

export function cashBalance(state: PortfolioState): Decimal {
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

export function positionQty(state: PortfolioState, assetId: string): Decimal {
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

export function assertNoNegativePositions(state: PortfolioState): void {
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

export function assertRealDate(value: string, field: string): void {
  if (!isRealCivilDate(value)) {
    throw new OperationRejected(`${field} "${value}" is not a real calendar date.`);
  }
}

export function buildCells(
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

export function sumDecimals(values: readonly string[]): Decimal {
  return values.reduce((total, value) => total.plus(value), new Decimal(0));
}

export function todayCivilDate(now: Date): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function newId(prefix: string): string {
  const uuid =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}

export function asAssetId(value: string): AssetConfig['id'] {
  return value as AssetConfig['id'];
}
