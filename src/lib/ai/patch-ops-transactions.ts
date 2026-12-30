/**
 * Transaction handlers extracted from `patch-engine.ts` (orders, dividends,
 * cash, corporate actions, contribution sessions).
 */

import Decimal from 'decimal.js';
import type {
  CashLedgerEntry,
  ChallengeCell,
  CorporateAction,
  DividendEvent,
  Order,
  PortfolioState,
  TickerSymbol,
} from '@/lib/domain/types';
import { asDecimalString } from '@/lib/domain/types';
import { D, ZERO } from '@/lib/finance';
import { findMinProjectedBalanceFromDate } from '@/lib/finance/piggybanks';
import { resolveDefaultInvestmentCashId } from '@/lib/domain/piggybank-helpers';
import type { PatchOperation } from '@/lib/ai/patch-schema';
import {
  OperationOutcome,
  OperationRejected,
  assertNoNegativePositions,
  assertRealDate,
  assertRoundedPositiveAmount,
  cashBalance,
  findAssetIndex,
  newId,
  piggyBankBalance,
  positionQty,
  sumDecimals,
} from './patch-ops-shared';

export function applyAddContributionSession(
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

export function applyAddOrder(
  draft: PortfolioState,
  operation: Extract<PatchOperation, { op: 'ADD_ORDER' }>,
): OperationOutcome {
  assertRealDate(operation.date, 'date');
  const index = findAssetIndex(draft, operation);
  const asset = index >= 0 ? draft.assets[index] : undefined;
  if (!asset) throw new OperationRejected(`Asset ${operation.ticker} was not found.`);

  // M5: ordem em USD (operacao ou ativo) exige fxRateToBrl > 0, evitando
  // custo fiscal distorcido em 1 USD = 1 BRL.
  if (operation.currency === 'BRL' && asset.currency === 'USD') {
    throw new OperationRejected(
      `ADD_ORDER ${operation.ticker}: ativo em USD nao aceita currency 'BRL' explicita.`,
    );
  }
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
    ...(opUsd
      ? { currency: operation.currency ?? 'USD' }
      : operation.currency !== undefined
        ? { currency: operation.currency }
        : {}),
    ...(operation.fxRateToBrl !== undefined ? { fxRateToBrl: operation.fxRateToBrl } : {}),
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

export function applyUpdateOrder(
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

export function applyDeleteOrder(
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

export function applyAddDividend(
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
  if (operation.currency === 'BRL' && asset.currency === 'USD') {
    throw new OperationRejected(
      `ADD_DIVIDEND ${operation.ticker}: ativo em USD nao aceita currency 'BRL' explicita.`,
    );
  }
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
    ...(opUsd
      ? { currency: operation.currency ?? 'USD' }
      : operation.currency !== undefined
        ? { currency: operation.currency }
        : {}),
    ...(operation.fxRateToBrl !== undefined ? { fxRateToBrl: operation.fxRateToBrl } : {}),
    ...(operation.exDate !== undefined ? { exDate: operation.exDate } : {}),
    ...(operation.qtyAtExDate !== undefined ? { qtyAtExDate: operation.qtyAtExDate } : {}),
    ...(operation.perUnitGross !== undefined ? { perUnitGross: operation.perUnitGross } : {}),
    ...(operation.note !== undefined ? { note: operation.note } : {}),
  };
  draft.dividends.push(dividend);

  if (net.gt(0)) {
    const creditBrl = opUsd ? net.times(D(operation.fxRateToBrl!)) : net;
    draft.cashLedger.push({
      id: newId('cash'),
      date: operation.payDate,
      type: 'DIVIDEND_CREDIT',
      amount: asDecimalString(creditBrl.toFixed(2)),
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

export function applyAddCashEntry(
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

export function applyAddCorporateAction(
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
