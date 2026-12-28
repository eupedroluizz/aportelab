import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  asCivilDate,
  asDecimalString,
  type CashLedgerEntry,
  type CustodyPool,
  type PiggyBank,
  type PiggyBankEntry,
  type PortfolioState,
} from '@/lib/domain/types';
import {
  D,
  ZERO,
  applyPoolReportedBalanceDelta,
  buildDisbandPoolPlan,
  buildPiggyBankEvolutionSeries,
  buildPoolReconciliationPlan,
  buildTransferEntries,
  computePiggyBankBalance,
  evaluatePiggyBanks,
  portfolioEvaluator,
  validatePiggyBankEntry,
} from '@/lib/finance';
import {
  createDemoMarketContext,
  createDemoPortfolioState,
} from '@/lib/storage/demo-fixtures';

function makeState(overrides: Partial<PortfolioState> = {}): PortfolioState {
  return {
    portfolio: {
      id: 'p-test',
      name: 'Test Portfolio',
      goalMode: 'percentage',
      toleranceBandPct: asDecimalString('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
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
      enforceFloorRule: false,
      cells: [],
    },
    customGoals: [],
    piggyBanks: [],
    custodyPools: [],
    piggyBankEntries: [],
    monthlyPlanning: {
      enabled: false,
      defaultWithdrawalDay: 1,
      incomeSources: [],
      waterfalls: [],
      expenseRules: [],
      planTemplates: [],
      executions: [],
    },
    appliedPatches: [],
    ...overrides,
  };
}

function makeBank(overrides: Partial<PiggyBank> & { id: string }): PiggyBank {
  return {
    name: overrides.name ?? overrides.id,
    scope: 'PERSONAL_GOAL',
    category: 'EMERGENCY_BUFFER',
    allowTemporaryOverdraft: false,
    archived: false,
    ...overrides,
  };
}

function makePool(overrides: Partial<CustodyPool> & { id: string }): CustodyPool {
  return {
    name: overrides.name ?? overrides.id,
    allocatedYieldTotal: asDecimalString('0.00'),
    status: 'ACTIVE',
    ...overrides,
  };
}

function cash(
  id: string,
  date: string,
  type: CashLedgerEntry['type'],
  amount: string,
  piggyBankId?: string,
): CashLedgerEntry {
  return {
    id,
    date: asCivilDate(date),
    type,
    amount: asDecimalString(amount),
    ...(piggyBankId ? { piggyBankId } : {}),
  };
}

function pbe(
  id: string,
  bankId: string,
  type: PiggyBankEntry['type'],
  amount: string,
  date = '2026-01-10',
  extra: Partial<PiggyBankEntry> = {},
): PiggyBankEntry {
  return {
    id,
    piggyBankId: bankId,
    date: asCivilDate(date),
    type,
    amount: asDecimalString(amount),
    ...extra,
  };
}

describe('piggybanks engine', () => {
  it('computes investment cash balance from attributed cash ledger (default fallback) and personal balances', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({
          id: 'default-investment-cash',
          scope: 'INVESTMENT_CASH',
          isDefaultInvestmentCash: true,
          category: 'INVESTMENT_RESERVE',
        }),
        makeBank({ id: 'inv-extra', scope: 'INVESTMENT_CASH', category: 'INVESTMENT_RESERVE' }),
        makeBank({ id: 'emergency' }),
      ],
      cashLedger: [
        cash('c1', '2026-01-01', 'DEPOSIT', '1000.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '250.00'),
        cash('c3', '2026-01-03', 'DIVIDEND_CREDIT', '30.00'),
        cash('c4', '2026-01-04', 'SELL_CREDIT', '70.00'),
        cash('c5', '2026-01-05', 'WITHDRAWAL', '50.00'),
        cash('c6', '2026-01-06', 'DEPOSIT', '200.00', 'inv-extra'),
        cash('c7', '2026-02-01', 'DEPOSIT', '999.00'),
      ],
      piggyBankEntries: [
        pbe('e1', 'emergency', 'DEPOSIT', '500.00', '2026-01-10'),
        pbe('e2', 'emergency', 'YIELD_CREDIT', '12.50', '2026-02-01'),
        pbe('e3', 'emergency', 'REIMBURSEMENT', '7.50', '2026-02-02'),
        pbe('e4', 'emergency', 'WITHDRAWAL', '200.00', '2026-01-20'),
        pbe('e5', 'emergency', 'TRANSFER_OUT', '50.00', '2026-01-25'),
        pbe('e6', 'emergency', 'TRANSFER_IN', '25.00', '2026-01-26'),
      ],
    });

    // Default bank: 1000 - 250 + 30 + 70 - 50 = 800 (future deposit ignored when asOf)
    expect(computePiggyBankBalance(state, 'default-investment-cash').toFixed(2)).toBe(
      '1799.00',
    );
    expect(
      computePiggyBankBalance(
        state,
        'default-investment-cash',
        asCivilDate('2026-01-31'),
      ).toFixed(2),
    ).toBe('800.00');
    expect(computePiggyBankBalance(state, 'inv-extra').toFixed(2)).toBe('200.00');
    expect(computePiggyBankBalance(state, 'emergency').toFixed(2)).toBe('295.00');
    expect(
      computePiggyBankBalance(state, 'emergency', asCivilDate('2026-01-21')).toFixed(
        2,
      ),
    ).toBe('300.00');
    expect(() => computePiggyBankBalance(state, 'missing')).toThrow(RangeError);
  });

  it('evaluates progress/status/overdraft and consolidated totals including pool unallocated yield', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({
          id: 'default-investment-cash',
          scope: 'INVESTMENT_CASH',
          category: 'INVESTMENT_RESERVE',
          priorityOrder: 1,
        }),
        makeBank({
          id: 'goal-done',
          name: 'Meta batida',
          targetAmount: asDecimalString('1000.00'),
          custodyPoolId: 'pool-1',
          priorityOrder: 2,
        }),
        makeBank({
          id: 'goal-progress',
          name: 'Em andamento',
          targetAmount: asDecimalString('3000.00'),
          custodyPoolId: 'pool-1',
          priorityOrder: 3,
        }),
        makeBank({
          id: 'overdraft',
          name: 'A repor',
          targetAmount: asDecimalString('800.00'),
          allowTemporaryOverdraft: true,
          priorityOrder: 4,
        }),
        makeBank({
          id: 'archived',
          name: 'Arquivado',
          archived: true,
          targetAmount: asDecimalString('500.00'),
          priorityOrder: 5,
        }),
        makeBank({
          id: 'no-target',
          name: 'Sem meta',
          priorityOrder: 6,
        }),
      ],
      cashLedger: [
        cash('c1', '2026-01-01', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '25.00'),
      ],
      piggyBankEntries: [
        pbe('e1', 'goal-done', 'DEPOSIT', '1200.00'),
        pbe('e2', 'goal-progress', 'DEPOSIT', '500.00'),
        pbe('e3', 'goal-progress', 'WITHDRAWAL', '100.00'),
        pbe('e4', 'overdraft', 'DEPOSIT', '100.00'),
        pbe('e5', 'overdraft', 'WITHDRAWAL', '250.00'),
        pbe('e6', 'archived', 'DEPOSIT', '999.00'),
      ],
      custodyPools: [
        makePool({
          id: 'pool-1',
          lastReportedRealBalance: asDecimalString('1660.00'),
          promoEndDate: asCivilDate('2026-02-01'),
          lastReconciledAt: asCivilDate('2026-01-15'),
        }),
        makePool({
          id: 'pool-old',
          status: 'DISBANDED',
          lastReportedRealBalance: asDecimalString('0'),
        }),
      ],
    });

    const evaluation = evaluatePiggyBanks(state, asCivilDate('2026-01-31'));
    const byId = new Map(
      evaluation.piggyBanks.map((item) => [item.piggyBank.id, item]),
    );

    expect(byId.get('goal-done')?.balance.toFixed(2)).toBe('1200.00');
    expect(byId.get('goal-done')?.progressPct.toFixed(2)).toBe('100.00');
    expect(byId.get('goal-done')?.status).toBe('META_BATIDA');
    expect(byId.get('goal-done')?.remainingAmount.toFixed(2)).toBe('0.00');

    expect(byId.get('goal-progress')?.balance.toFixed(2)).toBe('400.00');
    expect(byId.get('goal-progress')?.progressPct.toFixed(2)).toBe('13.33');
    expect(byId.get('goal-progress')?.status).toBe('EM_ANDAMENTO');

    expect(byId.get('overdraft')?.balance.toFixed(2)).toBe('-150.00');
    expect(byId.get('overdraft')?.status).toBe('A_REPOR');
    expect(byId.get('overdraft')?.overdraftAmountToReplenish.toFixed(2)).toBe(
      '150.00',
    );
    expect(byId.get('overdraft')?.progressPct.toFixed(2)).toBe('0.00');

    expect(byId.get('no-target')?.status).toBe('EM_ANDAMENTO');
    expect(byId.get('no-target')?.progressPct.toFixed(2)).toBe('0.00');

    // default investment cash: 100 - 25 = 75; active totals exclude archived.
    expect(evaluation.totalInvestmentCashBalance.toFixed(2)).toBe('75.00');
    expect(evaluation.totalPersonalBalance.toFixed(2)).toBe('1450.00');
    expect(evaluation.totalOverdraftToReplenish.toFixed(2)).toBe('150.00');

    const pool = evaluation.custodyPools.find((p) => p.pool.id === 'pool-1')!;
    expect(pool.virtualSum.toFixed(2)).toBe('1600.00');
    expect(pool.reportedRealBalance.toFixed(2)).toBe('1660.00');
    expect(pool.unallocatedYield.toFixed(2)).toBe('60.00');
    expect(pool.hasNegativeDivergence).toBe(false);
    expect(pool.requiresReconciliation).toBe(true);
    expect(pool.daysUntilPromoEnd).toBe(1);
    expect(pool.promoExpired).toBe(false);
    expect(pool.subBanks).toHaveLength(2);

    // Consolidated = 1450 personal + 75 investment + 60 unallocated yield
    expect(evaluation.totalUnallocatedPoolYield.toFixed(2)).toBe('60.00');
    expect(evaluation.globalConsolidatedBalance.toFixed(2)).toBe('1585.00');
    expect(evaluation.totalPersonalBalanceDecimalString).toBe('1450.00');
  });

  it('detects negative divergence and handles pools without reported balance, no promo, expired promo', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({
          id: 'sub',
          custodyPoolId: 'pool-neg',
          targetAmount: asDecimalString('0.01'),
        }),
      ],
      piggyBankEntries: [pbe('e1', 'sub', 'DEPOSIT', '100.00')],
      custodyPools: [
        makePool({
          id: 'pool-neg',
          lastReportedRealBalance: asDecimalString('90.00'),
          promoEndDate: asCivilDate('2026-01-01'),
        }),
        makePool({ id: 'pool-unreported' }),
      ],
    });

    const evaluation = evaluatePiggyBanks(state, asCivilDate('2026-02-01'));
    const negative = evaluation.custodyPools.find(
      (p) => p.pool.id === 'pool-neg',
    )!;
    expect(negative.hasNegativeDivergence).toBe(true);
    expect(negative.unallocatedYield.toFixed(2)).toBe('-10.00');
    expect(negative.requiresReconciliation).toBe(true);
    expect(negative.promoExpired).toBe(true);
    expect(negative.daysUntilPromoEnd).toBe(-31);

    const unreported = evaluation.custodyPools.find(
      (p) => p.pool.id === 'pool-unreported',
    )!;
    expect(unreported.hasReportedRealBalance).toBe(false);
    expect(unreported.virtualSum.toFixed(2)).toBe('0.00');
    expect(unreported.reportedRealBalance.toFixed(2)).toBe('0.00');
    expect(unreported.unallocatedYield.toFixed(2)).toBe('0.00');
    expect(unreported.requiresReconciliation).toBe(false);
    expect(unreported.daysUntilPromoEnd).toBeNull();

    expect(evaluation.totalUnallocatedPoolYield.toFixed(2)).toBe('-10.00');
    expect(evaluation.globalConsolidatedBalance.toFixed(2)).toBe('90.00');
  });

  it('validates entries: positive amount, date, allowedIncomeKinds, overdraft rules', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({
          id: 'restricted',
          allowedIncomeKinds: ['EXTRA_VARIABLE', 'YIELD'],
          targetAmount: asDecimalString('100.00'),
        }),
        makeBank({
          id: 'overdraft',
          allowTemporaryOverdraft: true,
        }),
        makeBank({ id: 'strict' }),
      ],
      piggyBankEntries: [
        pbe('e1', 'restricted', 'DEPOSIT', '50.00'),
        pbe('e2', 'overdraft', 'DEPOSIT', '20.00'),
        pbe('e3', 'strict', 'DEPOSIT', '30.00'),
      ],
    });

    // missing origin kind
    let result = validatePiggyBankEntry(state, {
      piggyBankId: 'restricted',
      type: 'DEPOSIT',
      amount: '10.00',
      date: asCivilDate('2026-02-01'),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('origem');

    // disallowed origin
    result = validatePiggyBankEntry(state, {
      piggyBankId: 'restricted',
      type: 'DEPOSIT',
      amount: '10.00',
      date: asCivilDate('2026-02-01'),
      originKind: 'FIXED_RECURRING',
    });
    expect(result.valid).toBe(false);

    // allowed
    result = validatePiggyBankEntry(state, {
      piggyBankId: 'restricted',
      type: 'DEPOSIT',
      amount: '10.00',
      date: asCivilDate('2026-02-01'),
      originKind: 'EXTRA_VARIABLE',
    });
    expect(result.valid).toBe(true);
    expect(result.projectedBalance?.toFixed(2)).toBe('60.00');

    // non-positive / invalid / unknown
    expect(
      validatePiggyBankEntry(state, {
        piggyBankId: 'strict',
        type: 'DEPOSIT',
        amount: '0',
      }).valid,
    ).toBe(false);
    expect(
      validatePiggyBankEntry(state, {
        piggyBankId: 'strict',
        type: 'DEPOSIT',
        amount: 'abc' as unknown as string,
      }).valid,
    ).toBe(false);
    expect(
      validatePiggyBankEntry(state, {
        piggyBankId: 'missing',
        type: 'DEPOSIT',
        amount: '10.00',
      }).errors.join(' '),
    ).toContain('não encontrado');
    expect(
      validatePiggyBankEntry(state, {
        piggyBankId: 'strict',
        type: 'DEPOSIT',
        amount: '10.00',
        date: asCivilDate('2026-02-30'),
      }).valid,
    ).toBe(false);

    // negative resulting balance not allowed on strict
    result = validatePiggyBankEntry(state, {
      piggyBankId: 'strict',
      type: 'WITHDRAWAL',
      amount: '40.00',
      date: asCivilDate('2026-02-01'),
    });
    expect(result.valid).toBe(false);
    expect(result.projectedBalance?.toFixed(2)).toBe('-10.00');

    // same withdrawal allowed with overdraft enabled
    result = validatePiggyBankEntry(state, {
      piggyBankId: 'overdraft',
      type: 'WITHDRAWAL',
      amount: '30.00',
      date: asCivilDate('2026-02-01'),
    });
    expect(result.valid).toBe(true);
    expect(result.projectedBalance?.toFixed(2)).toBe('-10.00');

    // transfer out also subject to negative guard
    expect(
      validatePiggyBankEntry(state, {
        piggyBankId: 'strict',
        type: 'TRANSFER_OUT',
        amount: '40.00',
      }).valid,
    ).toBe(false);
  });

  it('builds paired transfers across all scope combinations with shared linkedTransferId', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({ id: 'default-investment-cash', scope: 'INVESTMENT_CASH', category: 'INVESTMENT_RESERVE' }),
        makeBank({ id: 'inv-2', scope: 'INVESTMENT_CASH', category: 'INVESTMENT_RESERVE' }),
        makeBank({ id: 'p1', custodyPoolId: 'pool-x' }),
        makeBank({ id: 'p2' }),
      ],
      custodyPools: [makePool({ id: 'pool-x' })],
      cashLedger: [cash('c1', '2026-01-01', 'DEPOSIT', '1000.00')],
      piggyBankEntries: [
        pbe('e1', 'p1', 'DEPOSIT', '500.00'),
        pbe('e2', 'p2', 'DEPOSIT', '100.00'),
      ],
    });

    // personal -> personal
    const pp = buildTransferEntries({
      state,
      sourcePiggyBankId: 'p1',
      destinationPiggyBankId: 'p2',
      amount: '100.00',
      date: asCivilDate('2026-02-01'),
      note: 'teste',
    });
    expect(pp.piggyBankEntries.map((e) => e.type)).toEqual([
      'TRANSFER_OUT',
      'TRANSFER_IN',
    ]);
    expect(pp.piggyBankEntries.every((e) => e.linkedTransferId === pp.linkedTransferId)).toBe(
      true,
    );
    expect(pp.piggyBankEntries[0]?.custodyPoolId).toBe('pool-x');
    expect(pp.piggyBankEntries[0]?.note).toBe('teste');
    expect(pp.cashLedgerEntries).toHaveLength(0);

    // personal -> investment
    const pi = buildTransferEntries({
      state,
      sourcePiggyBankId: 'p1',
      destinationPiggyBankId: 'default-investment-cash',
      amount: '100.00',
      date: asCivilDate('2026-02-01'),
      linkedTransferId: 'custom-link',
    });
    expect(pi.linkedTransferId).toBe('custom-link');
    expect(pi.piggyBankEntries[0]).toMatchObject({
      id: 'custom-link-out',
      type: 'TRANSFER_OUT',
      linkedTransferId: 'custom-link',
    });
    expect(pi.cashLedgerEntries[0]).toMatchObject({
      id: 'custom-link-in',
      type: 'DEPOSIT',
      piggyBankId: 'default-investment-cash',
      linkedTransferId: 'custom-link',
    });

    // investment -> personal
    const ip = buildTransferEntries({
      state,
      sourcePiggyBankId: 'default-investment-cash',
      destinationPiggyBankId: 'p2',
      amount: '200.00',
      date: asCivilDate('2026-02-01'),
    });
    expect(ip.cashLedgerEntries[0]).toMatchObject({
      type: 'WITHDRAWAL',
      piggyBankId: 'default-investment-cash',
    });
    expect(ip.piggyBankEntries[0]).toMatchObject({
      type: 'TRANSFER_IN',
      piggyBankId: 'p2',
    });

    // investment -> investment
    const ii = buildTransferEntries({
      state,
      sourcePiggyBankId: 'default-investment-cash',
      destinationPiggyBankId: 'inv-2',
      amount: '50.00',
      date: asCivilDate('2026-02-01'),
    });
    expect(ii.cashLedgerEntries.map((e) => e.type)).toEqual([
      'WITHDRAWAL',
      'DEPOSIT',
    ]);
    expect(ii.piggyBankEntries).toHaveLength(0);
    expect(ii.cashLedgerEntries[1]?.piggyBankId).toBe('inv-2');
  });

  it('rejects invalid transfers (same bank, missing, archived, bad amount, bad date, insufficient funds)', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({ id: 'a' }),
        makeBank({ id: 'b' }),
        makeBank({ id: 'archived', archived: true }),
        makeBank({ id: 'overdraft', allowTemporaryOverdraft: true }),
      ],
      piggyBankEntries: [
        pbe('e1', 'a', 'DEPOSIT', '50.00'),
        pbe('e2', 'overdraft', 'DEPOSIT', '10.00'),
      ],
    });

    const base = {
      state,
      sourcePiggyBankId: 'a',
      destinationPiggyBankId: 'b',
      amount: '10.00',
      date: asCivilDate('2026-02-01'),
    };
    expect(() => buildTransferEntries({ ...base, destinationPiggyBankId: 'a' })).toThrow(
      /mesmo/,
    );
    expect(() => buildTransferEntries({ ...base, sourcePiggyBankId: 'x' })).toThrow(
      RangeError,
    );
    expect(() => buildTransferEntries({ ...base, destinationPiggyBankId: 'x' })).toThrow(
      RangeError,
    );
    expect(() =>
      buildTransferEntries({ ...base, destinationPiggyBankId: 'archived' }),
    ).toThrow(/arquivado/);
    expect(() => buildTransferEntries({ ...base, amount: '0' })).toThrow(RangeError);
    expect(() => buildTransferEntries({ ...base, amount: 'NaN' })).toThrow(RangeError);
    expect(() =>
      buildTransferEntries({ ...base, date: asCivilDate('2026-13-40') }),
    ).toThrow(/Data inválida/);
    expect(() => buildTransferEntries({ ...base, amount: '100.00' })).toThrow(
      /Saldo insuficiente/,
    );
    // Overdraft source allows crossing zero
    const overdraftTransfer = buildTransferEntries({
      ...base,
      sourcePiggyBankId: 'overdraft',
      amount: '25.00',
    });
    expect(overdraftTransfer.piggyBankEntries).toHaveLength(2);
  });

  it('property: cross-scope transfers conserve global consolidated balance and share linked id', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000 }),
        (cents) => {
          const amount = D(cents).div(100);
          const amountStr = amount.toFixed(2);
          const base = makeState({
            piggyBanks: [
              makeBank({ id: 'p', targetAmount: asDecimalString('5000.00') }),
              makeBank({ id: 'q', targetAmount: asDecimalString('5000.00') }),
              makeBank({
                id: 'default-investment-cash',
                scope: 'INVESTMENT_CASH',
                category: 'INVESTMENT_RESERVE',
              }),
            ],
            piggyBankEntries: [
              pbe('e1', 'p', 'DEPOSIT', '1000.00'),
              pbe('e2', 'q', 'DEPOSIT', '1000.00'),
            ],
            cashLedger: [cash('c1', '2026-01-01', 'DEPOSIT', '1000.00')],
          });
          const before = evaluatePiggyBanks(base, asCivilDate('2026-02-01'));

          // same scope personal -> personal
          const transfer = buildTransferEntries({
            state: base,
            sourcePiggyBankId: 'p',
            destinationPiggyBankId: 'q',
            amount: amountStr,
            date: asCivilDate('2026-02-01'),
          });
          const afterSame = evaluatePiggyBanks(
            { ...base, piggyBankEntries: [...base.piggyBankEntries, ...transfer.piggyBankEntries] },
            asCivilDate('2026-02-01'),
          );
          expect(afterSame.globalConsolidatedBalance.toFixed(2)).toBe(
            before.globalConsolidatedBalance.toFixed(2),
          );
          expect(afterSame.totalPersonalBalance.toFixed(2)).toBe(
            before.totalPersonalBalance.toFixed(2),
          );
          expect(transfer.piggyBankEntries).toHaveLength(2);
          expect(
            transfer.piggyBankEntries[0]?.linkedTransferId ===
              transfer.piggyBankEntries[1]?.linkedTransferId,
          ).toBe(true);

          // cross scope personal -> investment cash
          const cross = buildTransferEntries({
            state: base,
            sourcePiggyBankId: 'p',
            destinationPiggyBankId: 'default-investment-cash',
            amount: amountStr,
            date: asCivilDate('2026-02-01'),
          });
          const afterCross = evaluatePiggyBanks(
            {
              ...base,
              piggyBankEntries: [...base.piggyBankEntries, ...cross.piggyBankEntries],
              cashLedger: [...base.cashLedger, ...cross.cashLedgerEntries],
            },
            asCivilDate('2026-02-01'),
          );
          expect(afterCross.globalConsolidatedBalance.toFixed(2)).toBe(
            before.globalConsolidatedBalance.toFixed(2),
          );
          expect(
            D(afterCross.totalPersonalBalance).plus(amount).toFixed(2),
          ).toBe(D(before.totalPersonalBalance).toFixed(2));
          expect(
            D(afterCross.totalInvestmentCashBalance).minus(amount).toFixed(2),
          ).toBe(D(before.totalInvestmentCashBalance).toFixed(2));
        },
      ),
      { numRuns: 25 },
    );
  });

  it('custody pool reconciliation allocates yield, updates pool totals, and detects negative divergence', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({ id: 'pool-a', custodyPoolId: 'pool-1', targetAmount: asDecimalString('1000.00') }),
        makeBank({ id: 'pool-b', custodyPoolId: 'pool-1', targetAmount: asDecimalString('1000.00') }),
        makeBank({ id: 'other' }),
      ],
      piggyBankEntries: [
        pbe('e1', 'pool-a', 'DEPOSIT', '600.00'),
        pbe('e2', 'pool-b', 'DEPOSIT', '400.00'),
      ],
      custodyPools: [
        makePool({
          id: 'pool-1',
          lastReportedRealBalance: asDecimalString('1050.00'),
          allocatedYieldTotal: asDecimalString('10.00'),
        }),
      ],
    });

    const plan = buildPoolReconciliationPlan({
      state,
      custodyPoolId: 'pool-1',
      newReportedRealBalance: '1100.00',
      date: asCivilDate('2026-02-10'),
      allocations: [{ piggyBankId: 'pool-a', amount: '70.00' }],
      note: 'rendimento do mês',
      entryIdPrefix: 'rec-1',
    });

    expect(plan.virtualSum.toFixed(2)).toBe('1000.00');
    expect(plan.totalAllocatedYield.toFixed(2)).toBe('70.00');
    expect(plan.remainingUnallocatedYield.toFixed(2)).toBe('30.00');
    expect(plan.requiresReconciliation).toBe(true);
    expect(plan.entries[0]).toMatchObject({
      id: 'rec-1-1',
      piggyBankId: 'pool-a',
      type: 'YIELD_CREDIT',
      amount: '70.00',
      originKind: 'YIELD',
      custodyPoolId: 'pool-1',
      note: 'rendimento do mês',
    });
    expect(plan.nextCustodyPool).toMatchObject({
      lastReportedRealBalance: '1100.00',
      lastReconciledAt: '2026-02-10',
      allocatedYieldTotal: '80.00',
    });

    // Apply plan: balances and pool reconcile to the cent.
    const nextState: PortfolioState = {
      ...state,
      custodyPools: [plan.nextCustodyPool],
      piggyBankEntries: [...state.piggyBankEntries, ...plan.entries],
    };
    const after = evaluatePiggyBanks(nextState, asCivilDate('2026-02-10'));
    const pool = after.custodyPools[0]!;
    expect(pool.virtualSum.toFixed(2)).toBe('1070.00');
    expect(pool.unallocatedYield.toFixed(2)).toBe('30.00');
    expect(
      pool.virtualSum.plus(pool.unallocatedYield).toFixed(2),
    ).toBe(pool.reportedRealBalance.toFixed(2));
    expect(pool.reportedRealBalance.toFixed(2)).toBe('1100.00');

    // No allocations leaves full difference free.
    const noAlloc = buildPoolReconciliationPlan({
      state,
      custodyPoolId: 'pool-1',
      newReportedRealBalance: 1020.5,
      date: asCivilDate('2026-02-10'),
    });
    expect(noAlloc.entries).toHaveLength(0);
    expect(noAlloc.remainingUnallocatedYield.toFixed(2)).toBe('20.50');

    // Negative divergence
    const negative = buildPoolReconciliationPlan({
      state,
      custodyPoolId: 'pool-1',
      newReportedRealBalance: '950.00',
      date: asCivilDate('2026-02-10'),
    });
    expect(negative.hasNegativeDivergence).toBe(true);
    expect(negative.remainingUnallocatedYield.toFixed(2)).toBe('-50.00');

    // Errors
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'missing',
        newReportedRealBalance: '100',
        date: asCivilDate('2026-02-10'),
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'pool-1',
        newReportedRealBalance: '-1',
        date: asCivilDate('2026-02-10'),
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'pool-1',
        newReportedRealBalance: '1000',
        date: asCivilDate('2026-02-30'),
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'pool-1',
        newReportedRealBalance: 'bad',
        date: asCivilDate('2026-02-10'),
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'pool-1',
        newReportedRealBalance: '1100',
        date: asCivilDate('2026-02-10'),
        allocations: [{ piggyBankId: 'other', amount: '10' }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'pool-1',
        newReportedRealBalance: '1100',
        date: asCivilDate('2026-02-10'),
        allocations: [{ piggyBankId: 'pool-a', amount: '0' }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildPoolReconciliationPlan({
        state,
        custodyPoolId: 'pool-1',
        newReportedRealBalance: '1100',
        date: asCivilDate('2026-02-10'),
        allocations: [{ piggyBankId: 'pool-a', amount: '101' }],
      }),
    ).toThrow(/excedem/);
    const disbanded = makeState({
      custodyPools: [makePool({ id: 'done', status: 'DISBANDED' })],
    });
    expect(() =>
      buildPoolReconciliationPlan({
        state: disbanded,
        custodyPoolId: 'done',
        newReportedRealBalance: '10',
        date: asCivilDate('2026-02-10'),
      }),
    ).toThrow(/desmembrado/);
    expect(() =>
      buildPoolReconciliationPlan({
        state: makeState({ custodyPools: [] }),
        custodyPoolId: 'ghost',
        newReportedRealBalance: '10',
        date: asCivilDate('2026-02-10'),
      }),
    ).toThrow(RangeError);
  });

  it('builds disband plans from exact virtual balances and rejects invalid pools', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({ id: 'a', name: 'A', custodyPoolId: 'pool-1', targetAmount: asDecimalString('100.00') }),
        makeBank({ id: 'b', name: 'B', custodyPoolId: 'pool-1' }),
        makeBank({ id: 'archived', custodyPoolId: 'pool-1', archived: true }),
        makeBank({ id: 'free' }),
      ],
      piggyBankEntries: [
        pbe('e1', 'a', 'DEPOSIT', '60.00'),
        pbe('e2', 'b', 'DEPOSIT', '40.00'),
        pbe('e3', 'archived', 'DEPOSIT', '50.00'),
      ],
      custodyPools: [
        makePool({ id: 'pool-1', lastReportedRealBalance: asDecimalString('115.00') }),
        makePool({ id: 'done', status: 'DISBANDED' }),
      ],
    });

    const plan = buildDisbandPoolPlan(state, 'pool-1', asCivilDate('2026-02-01'));
    expect(plan.subBanks).toHaveLength(2);
    expect(plan.subBanks.map((s) => [s.piggyBankId, s.balanceDecimalString])).toEqual([
      ['a', '60.00'],
      ['b', '40.00'],
    ]);
    expect(plan.virtualSum.toFixed(2)).toBe('100.00');
    expect(plan.reportedRealBalance.toFixed(2)).toBe('115.00');
    expect(plan.unallocatedYield.toFixed(2)).toBe('15.00');
    expect(plan.totalToDistribute.toFixed(2)).toBe('115.00');
    expect(plan.requiresReconciliation).toBe(true);
    expect(plan.hasNegativeDivergence).toBe(false);

    const negativeState = makeState({
      piggyBanks: [makeBank({ id: 'a', custodyPoolId: 'pool-1' })],
      piggyBankEntries: [pbe('e1', 'a', 'DEPOSIT', '100.00')],
      custodyPools: [makePool({ id: 'pool-1', lastReportedRealBalance: asDecimalString('80.00') })],
    });
    const negativePlan = buildDisbandPoolPlan(negativeState, 'pool-1', asCivilDate('2026-02-01'));
    expect(negativePlan.hasNegativeDivergence).toBe(true);

    expect(() => buildDisbandPoolPlan(state, 'missing')).toThrow(RangeError);
    expect(() => buildDisbandPoolPlan(state, 'done')).toThrow(/desmembrado/);
  });

  it('builds chronological daily evolution series with archived/future filtering and empty fallback', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({ id: 'default-investment-cash', scope: 'INVESTMENT_CASH', category: 'INVESTMENT_RESERVE' }),
        makeBank({ id: 'p1', custodyPoolId: 'pool-1' }),
        makeBank({ id: 'p2' }),
        makeBank({ id: 'archived', archived: true }),
      ],
      cashLedger: [
        cash('c1', '2026-01-01', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '20.00'),
      ],
      piggyBankEntries: [
        pbe('e1', 'p1', 'DEPOSIT', '50.00', '2026-01-01'),
        pbe('e2', 'p1', 'YIELD_CREDIT', '5.00', '2026-01-03', { custodyPoolId: 'pool-1' }),
        pbe('e3', 'p1', 'WITHDRAWAL', '10.00', '2026-01-03'),
        pbe('e4', 'p2', 'TRANSFER_IN', '20.00', '2026-01-02'),
        pbe('e5', 'p2', 'REIMBURSEMENT', '5.00', '2026-01-03'),
        pbe('e6', 'p2', 'TRANSFER_OUT', '3.00', '2026-01-03'),
        pbe('e7', 'p2', 'DEPOSIT', '9.00', '2026-01-03'),
        pbe('e8', 'archived', 'DEPOSIT', '99.00', '2026-01-01'),
        pbe('e9', 'p2', 'DEPOSIT', '999.00', '2026-02-01'),
      ],
      custodyPools: [
        makePool({ id: 'pool-1', lastReportedRealBalance: asDecimalString('100.00') }),
      ],
    });

    const series = buildPiggyBankEvolutionSeries(state, asCivilDate('2026-01-03'));
    expect(series).toHaveLength(3);
    expect(series[0]).toMatchObject({
      date: '2026-01-01',
      personalBalanceDecimalString: '50.00',
      investmentCashBalanceDecimalString: '100.00',
      consolidatedBalanceDecimalString: '150.00',
    });
    // p1: 50 + 5 - 10 =45; p2: 20 + 9 + 5 - 3 =31 -> personal 76; investment 80; unallocated pool = 100 - 45 = 55
    expect(series[2]?.personalBalance.toFixed(2)).toBe('76.00');
    expect(series[2]?.investmentCashBalance.toFixed(2)).toBe('80.00');
    expect(series[2]?.poolUnallocatedYield.toFixed(2)).toBe('55.00');
    expect(series[2]?.consolidatedBalance.toFixed(2)).toBe('211.00');
    expect(series[2]?.byPiggyBank['archived']).toBeUndefined();

    // Empty state returns a single zero point at asOfDate
    const empty = buildPiggyBankEvolutionSeries(makeState(), asCivilDate('2026-01-05'));
    expect(empty).toHaveLength(1);
    expect(empty[0]?.consolidatedBalance.toFixed(2)).toBe('0.00');
    expect(empty[0]?.date).toBe('2026-01-05');
  });

  it('proves 0.00 interference in portfolio evaluation when adding R$10,000+ personal piggy banks', () => {
    const baseState = createDemoPortfolioState();
    const market = createDemoMarketContext();
    const asOf = asCivilDate('2026-12-19');

    const before = portfolioEvaluator.evaluate(baseState, market, asOf);

    const withPersonal: PortfolioState = {
      ...baseState,
      piggyBanks: [
        ...baseState.piggyBanks,
        makeBank({
          id: 'extra-goal-1',
          name: 'Objetivo Extra 1',
          targetAmount: asDecimalString('20000.00'),
        }),
        makeBank({
          id: 'extra-goal-2',
          name: 'Objetivo Extra 2',
          targetAmount: asDecimalString('15000.00'),
        }),
      ],
      piggyBankEntries: [
        ...baseState.piggyBankEntries,
        pbe('extra-1', 'extra-goal-1', 'DEPOSIT', '10000.00', '2026-12-01', {
          originKind: 'EXTRA_VARIABLE',
        }),
        pbe('extra-2', 'extra-goal-2', 'DEPOSIT', '5000.00', '2026-12-01', {
          originKind: 'EXTRA_VARIABLE',
        }),
      ],
    };

    const after = portfolioEvaluator.evaluate(withPersonal, market, asOf);
    expect(after.summary).toEqual(before.summary);
    expect(after.positions).toEqual(before.positions);
    expect(after.evolution).toEqual(before.evolution);
    expect(after.challenge).toEqual(before.challenge);

    const piggy = evaluatePiggyBanks(withPersonal, asOf);
    expect(piggy.totalPersonalBalance.gte(D('15850.00'))).toBe(true);
    // Portfolio equity untouched to the cent.
    expect(D(after.summary.totalEquity).minus(D(before.summary.totalEquity)).abs().toFixed(2)).toBe(
      '0.00',
    );
  });

  it('demo fixtures evaluate without overdraft and reconcile pool to the cent', () => {
    const demo = createDemoPortfolioState();
    const evaluation = evaluatePiggyBanks(demo, asCivilDate('2026-12-19'));
    expect(evaluation.piggyBanks.find((b) => b.piggyBank.id === 'pb-demo-emergency')?.balance.toFixed(2)).toBe('2045.00');
    expect(evaluation.piggyBanks.find((b) => b.piggyBank.id === 'pb-demo-objective')?.balance.toFixed(2)).toBe('1050.00');
    expect(evaluation.piggyBanks.find((b) => b.piggyBank.id === 'pb-demo-recurring')?.balance.toFixed(2)).toBe('250.00');
    expect(evaluation.piggyBanks.find((b) => b.piggyBank.id === 'pb-demo-recurring')?.status).toBe('EM_ANDAMENTO');
    const pool = evaluation.custodyPools[0]!;
    expect(pool.unallocatedYield.toFixed(2)).toBe('90.50');
    expect(pool.daysUntilPromoEnd).toBe(193);
    expect(D(pool.virtualSum).plus(D(pool.unallocatedYield)).toFixed(2)).toBe('3185.50');
    expect(ZERO.eq(0)).toBe(true);
  });

  it('v1.1c-hardening: pool isolation, archived/rounding/trajectory guards, nonce IDs <= 128, lastReconciledAt evolution & custom default cash ID', () => {
    const customDefaultCashId = 'custom-caixa-padrao';
    const longIdA = 'pb-' + 'a'.repeat(80);
    const longIdB = 'pb-' + 'b'.repeat(80);

    const state = makeState({
      piggyBanks: [
        makeBank({
          id: customDefaultCashId,
          scope: 'INVESTMENT_CASH',
          isDefaultInvestmentCash: true,
          category: 'INVESTMENT_RESERVE',
          custodyPoolId: 'pool-bad', // must be ignored in pool evaluation
        }),
        makeBank({ id: 'archived-pb', archived: true }),
        makeBank({
          id: 'strict-pb',
          allowedIncomeKinds: ['FIXED_RECURRING'],
          custodyPoolId: 'pool-ok',
        }),
        makeBank({ id: longIdA, custodyPoolId: 'pool-ok' }),
        makeBank({ id: longIdB, custodyPoolId: 'pool-ok' }),
      ],
      custodyPools: [
        makePool({ id: 'pool-bad', lastReportedRealBalance: asDecimalString('100.00') }),
        makePool({
          id: 'pool-ok',
          lastReportedRealBalance: asDecimalString('250.00'),
          lastReconciledAt: asCivilDate('2026-01-15'),
        }),
      ],
      cashLedger: [cash('c1', '2026-01-01', 'DEPOSIT', '150.00')],
      piggyBankEntries: [
        pbe('e1', 'strict-pb', 'DEPOSIT', '100.00', '2026-01-01'),
        pbe('e2', 'strict-pb', 'WITHDRAWAL', '80.00', '2026-01-20'),
        pbe('e3', longIdA, 'DEPOSIT', '100.00', '2026-01-01'),
      ],
    });

    // Uses custom default INVESTMENT_CASH id
    expect(computePiggyBankBalance(state, customDefaultCashId).toFixed(2)).toBe('150.00');

    // Excludes INVESTMENT_CASH from CustodyPool.subBanks
    const ev = evaluatePiggyBanks(state, asCivilDate('2026-01-31'));
    expect(ev.custodyPools.find((p) => p.pool.id === 'pool-bad')?.subBanks).toHaveLength(0);

    // Rejects archived, rounding to 0.00, INVESTMENT_CASH with custodyPoolId, and TRANSFER_IN disallowed
    expect(
      validatePiggyBankEntry(state, { piggyBankId: 'archived-pb', type: 'DEPOSIT', amount: '10.00' }).valid,
    ).toBe(false);
    expect(
      validatePiggyBankEntry(state, { piggyBankId: 'strict-pb', type: 'DEPOSIT', amount: '0.004', originKind: 'FIXED_RECURRING' }).valid,
    ).toBe(false);
    expect(
      validatePiggyBankEntry(state, { piggyBankId: customDefaultCashId, type: 'DEPOSIT', amount: '10.00', custodyPoolId: 'pool-bad' }).valid,
    ).toBe(false);
    expect(
      validatePiggyBankEntry(state, { piggyBankId: 'strict-pb', type: 'TRANSFER_IN', amount: '10.00' }).valid,
    ).toBe(false);

    // Chronological trajectory: withdrawing 50 on 2026-01-10 leaves 50, then 2026-01-20 withdrawal of 80 drives it to -30!
    expect(
      validatePiggyBankEntry(state, {
        piggyBankId: 'strict-pb',
        type: 'WITHDRAWAL',
        amount: '50.00',
        date: asCivilDate('2026-01-10'),
      }).valid,
    ).toBe(false);

    // Long IDs preserve suffixes, stay <= 128 chars, generate unique nonces, and set originKind: TRANSFER
    const t1 = buildTransferEntries({
      state,
      sourcePiggyBankId: longIdA,
      destinationPiggyBankId: longIdB,
      amount: '10.00',
      date: asCivilDate('2026-01-10'),
    });
    const t2 = buildTransferEntries({
      state,
      sourcePiggyBankId: longIdA,
      destinationPiggyBankId: longIdB,
      amount: '10.00',
      date: asCivilDate('2026-01-10'),
    });
    expect(t1.linkedTransferId).not.toBe(t2.linkedTransferId);
    expect(t1.piggyBankEntries[0]?.id.endsWith('-out')).toBe(true);
    expect(t1.piggyBankEntries[1]?.id.endsWith('-in')).toBe(true);
    expect(t1.piggyBankEntries[0]!.id.length).toBeLessThanOrEqual(128);
    expect(t1.piggyBankEntries[0]?.originKind).toBe('TRANSFER');
    expect(t1.piggyBankEntries[0]?.custodyPoolId).toBe('pool-ok');

    // Pool reconciliation preserves -1/-2 suffixes with long prefix and stays <= 128 chars
    const rec = buildPoolReconciliationPlan({
      state,
      custodyPoolId: 'pool-ok',
      newReportedRealBalance: '250.00',
      date: asCivilDate('2026-01-20'),
      entryIdPrefix: 'prefix-' + 'x'.repeat(125),
      allocations: [
        { piggyBankId: 'strict-pb', amount: '10.00' },
        { piggyBankId: longIdA, amount: '10.00' },
      ],
    });
    expect(rec.entries[0]?.id.endsWith('-1')).toBe(true);
    expect(rec.entries[1]?.id.endsWith('-2')).toBe(true);
    expect(rec.entries[0]!.id.length).toBeLessThanOrEqual(128);
    expect(rec.entries[1]!.id.length).toBeLessThanOrEqual(128);

    // Evolution series applies unallocatedYield ONLY on currentDate >= pool.lastReconciledAt
    const evo = buildPiggyBankEvolutionSeries(state, asCivilDate('2026-01-20'));
    const beforeRec = evo.find((p) => p.date === '2026-01-14')!;
    const onRec = evo.find((p) => p.date === '2026-01-15')!;
    expect(beforeRec.poolUnallocatedYield.toFixed(2)).toBe('0.00');
    expect(onRec.poolUnallocatedYield.toFixed(2)).toBe('130.00');
  });

  it('allows partial deposits and reimbursements on a negative piggy bank even when allowTemporaryOverdraft is false, while blocking further debits', () => {
    const state = makeState({
      piggyBanks: [
        makeBank({
          id: 'overdrawn-locked',
          allowTemporaryOverdraft: false,
        }),
      ],
      piggyBankEntries: [
        pbe('e1', 'overdrawn-locked', 'WITHDRAWAL', '100.00', '2026-01-01'),
      ],
    });

    const partialDeposit = validatePiggyBankEntry(state, {
      piggyBankId: 'overdrawn-locked',
      type: 'DEPOSIT',
      amount: '40.00',
      date: asCivilDate('2026-01-05'),
    });
    expect(partialDeposit.valid).toBe(true);
    expect(partialDeposit.projectedBalance?.toFixed(2)).toBe('-60.00');

    const partialReimbursement = validatePiggyBankEntry(state, {
      piggyBankId: 'overdrawn-locked',
      type: 'REIMBURSEMENT',
      amount: '25.00',
      date: asCivilDate('2026-01-06'),
    });
    expect(partialReimbursement.valid).toBe(true);
    expect(partialReimbursement.projectedBalance?.toFixed(2)).toBe('-75.00');

    const furtherDebit = validatePiggyBankEntry(state, {
      piggyBankId: 'overdrawn-locked',
      type: 'WITHDRAWAL',
      amount: '10.00',
      date: asCivilDate('2026-01-07'),
    });
    expect(furtherDebit.valid).toBe(false);
  });

  it('applyPoolReportedBalanceDelta clamps safely at 0.00 on large outflows/reversals', () => {
    expect(applyPoolReportedBalanceDelta(asDecimalString('1000.00'), '-50.00')).toBe('950.00');
    expect(applyPoolReportedBalanceDelta(asDecimalString('100.00'), '25.555')).toBe('125.56');
    expect(applyPoolReportedBalanceDelta(asDecimalString('100.00'), '-250.00')).toBe('0.00');
  });
});
