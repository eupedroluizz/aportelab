import Decimal from 'decimal.js';
import { asDecimalString, type CustodyPool, type PiggyBank, type PiggyBankEntry, type PortfolioState } from '@/lib/domain/types';
import { findMinProjectedBalanceFromDate } from '@/lib/finance/piggybanks';
import { resolveDefaultInvestmentCashId } from '@/lib/domain/piggybank-helpers';
import type { PatchOperation } from '@/lib/ai/patch-schema';
import { OperationOutcome, OperationRejected, adjustCustodyPoolReportedBalance, assertRealDate, assertRoundedPositiveAmount, newId, piggyBankBalance } from './patch-ops-shared';
export function applyUpsertPiggyBank(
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

export function applyUpsertCustodyPool(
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

export function applyAddPiggyBankEntry(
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

export function applyTransferPiggyBank(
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

export function applyReconcileCustodyPool(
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
