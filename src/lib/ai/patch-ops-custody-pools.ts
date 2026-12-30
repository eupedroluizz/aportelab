import Decimal from 'decimal.js';
import { asDecimalString, type CustodyPool, type PortfolioState } from '@/lib/domain/types';
import type { PatchOperation } from '@/lib/ai/patch-schema';
import {
  OperationOutcome,
  OperationRejected,
  assertRealDate,
  assertRoundedPositiveAmount,
  newId,
  piggyBankBalance,
} from './patch-ops-shared';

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
