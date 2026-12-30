import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { ActionPatchSchema, type ActionPatch } from '@/lib/ai/patch-schema';
import {
  applyPatch,
  applyPatchToRepository,
  isRealCivilDate,
  simulatePatch,
} from '@/lib/ai/patch-engine';
import type { CivilDate, DecimalString, PortfolioState } from '@/lib/domain/types';
import type { PortfolioEvaluation, PortfolioEvaluator } from '@/lib/finance/contracts';
import { createDemoMarketContext, createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import { deleteDatabases } from '@/lib/storage/db';
import { PortfolioRepository } from '@/lib/storage/repository';

const zero = '0' as DecimalString;

function cashOf(state: PortfolioState): DecimalString {
  const balance = state.cashLedger.reduce((total, entry) => {
    const amount = new Decimal(entry.amount);
    return entry.type === 'BUY_DEBIT' || entry.type === 'WITHDRAWAL'
      ? total.minus(amount)
      : total.plus(amount);
  }, new Decimal(0));
  return balance.toFixed(2) as DecimalString;
}

function createStubEvaluator(): PortfolioEvaluator {
  return {
    evaluate(state: PortfolioState): PortfolioEvaluation {
      const cash = cashOf(state);
      const completed = state.challenge.cells.filter(
        (cell) => cell.status === 'COMPLETED',
      ).length;
      return {
        asOfDate: '2026-12-23' as CivilDate,
        summary: {
          totalMarketValue: zero,
          cashBalance: cash,
          totalEquity: cash,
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
          enabled: state.challenge.enabled,
          completedCount: completed,
          totalCount: state.challenge.cells.length,
          completedNominalTotal: zero,
          completedActualTotal: zero,
          remainingNominalTotal: zero,
          progressPct: zero,
          minOpenCellValue: null,
          invariantSatisfied: true,
        },
        customGoals: [],
      };
    },
    simulateContribution() {
      throw new Error('simulateContribution is not used in these tests');
    },
  };
}

function buildPatch(operations: unknown[]): ActionPatch {
  return ActionPatchSchema.parse({
    schemaVersion: 1,
    kind: 'aportelab.patch',
    patchId: '2026-12-23T21-30-00Z-test',
    createdAt: '2026-12-23T21:30:00Z',
    authorAgent: 'TestAgent/Stub',
    summary: 'Test patch',
    operations,
  });
}

const evaluator = createStubEvaluator();

describe('Action Patch engine', () => {
  beforeEach(async () => {
    await deleteDatabases();
  });

  afterEach(async () => {
    await deleteDatabases();
  });

  it('validates real calendar dates', () => {
    expect(isRealCivilDate('2026-12-23')).toBe(true);
    expect(isRealCivilDate('2024-02-29')).toBe(true);
    expect(isRealCivilDate('2026-02-31')).toBe(false);
    expect(isRealCivilDate('2026-04-31')).toBe(false);
    expect(isRealCivilDate('2025-02-29')).toBe(false);
    expect(isRealCivilDate('2026-13-01')).toBe(false);
  });

  it('rejects impossible calendar dates across operations', () => {
    const state = createDemoPortfolioState();
    for (const date of ['2026-02-31', '2026-04-31', '2025-02-29']) {
      const patch = {
        schemaVersion: 1,
        kind: 'aportelab.patch',
        patchId: '2026-12-23T21-30-00Z-invalid-date',
        createdAt: '2026-12-23T21:30:00Z',
        authorAgent: 'TestAgent/Stub',
        summary: 'Invalid date test',
        operations: [
          {
            op: 'ADD_ORDER',
            ticker: 'BANK4',
            date,
            side: 'BUY',
            qty: '1',
            unitPrice: '8.42',
            fees: '0.02',
            isEstimatedPrice: false,
            fundedBy: 'NEW_CASH',
          },
        ],
      } as unknown as ActionPatch;
      const report = simulatePatch(state, patch, evaluator);
      expect(report.isValid).toBe(false);
      expect(report.warnings.join(' ')).toContain('Gregorian Civil Date');
    }
  });

  it('is a pure dry-run that never mutates the input state', () => {
    const state = createDemoPortfolioState();
    const snapshot = JSON.stringify(state);
    const patch = buildPatch([
      {
        op: 'ADD_CASH_ENTRY',
        date: '2026-12-22',
        type: 'DEPOSIT',
        amount: '100.00',
      },
    ]);
    const report = simulatePatch(state, patch, evaluator);
    expect(report.isValid).toBe(true);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(report.metrics.cashBalanceBefore).not.toBe(report.metrics.cashBalanceAfter);
  });

  it('applies all 13 operations and records the patch in appliedPatches', () => {
    const state = createDemoPortfolioState();
    const patch = buildPatch([
      {
        op: 'UPSERT_ASSET',
        ticker: 'FIIP11',
        assetClass: 'FII',
        status: 'portfolio',
        valuationProfile: 'FII_PAPER',
        valuationRule: { type: 'PVP_CAP', pvpCap: '0.98' },
        targetWeightPct: '20',
      },
      {
        op: 'SET_ASSET_STATUS',
        ticker: 'TECH11',
        status: 'portfolio',
      },
      {
        op: 'ADD_CONTRIBUTION_SESSION',
        date: '2026-12-22',
        newCashInjected: '30.00',
        orders: [
          {
            ticker: 'BANK4',
            side: 'BUY',
            qty: '1',
            unitPrice: '8.42',
            fees: '0.02',
            isEstimatedPrice: false,
            fundedBy: 'NEW_CASH',
          },
        ],
        challengeCellIds: [25],
      },
      {
        op: 'ADD_ORDER',
        ticker: 'GROW3',
        date: '2026-12-22',
        side: 'BUY',
        qty: '1',
        unitPrice: '9.90',
        fees: '0.10',
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
      },
      {
        op: 'UPDATE_ORDER',
        orderId: 'order-1',
        unitPrice: '10.25',
      },
      {
        op: 'DELETE_ORDER',
        orderId: 'order-6',
      },
      {
        op: 'ADD_DIVIDEND',
        ticker: 'BANK4',
        payDate: '2026-12-22',
        type: 'DIVIDEND',
        grossAmount: '5.00',
        withholdingTax: '0',
        netAmount: '5.00',
        taxRate: '0',
      },
      {
        op: 'ADD_CASH_ENTRY',
        date: '2026-12-22',
        type: 'DEPOSIT',
        amount: '100.00',
      },
      {
        op: 'ADD_CORPORATE_ACTION',
        ticker: 'BANK4',
        date: '2026-12-22',
        type: 'BONUS',
        factor: '0.1',
      },
      {
        op: 'UPDATE_PORTFOLIO_GOALS',
        toleranceBandPct: '4',
      },
      {
        op: 'CONFIGURE_CHALLENGE',
        enabled: true,
        preset: '60_aportes',
        cycleNumber: 2,
      },
      {
        op: 'TOGGLE_CHALLENGE_CELL',
        cellId: 30,
        status: 'COMPLETED',
        allowManualOverride: true,
      },
      {
        op: 'SET_MANUAL_OVERRIDES',
        ticker: 'BANK4',
        overrides: { lpa: '1.20', vpa: '9.80' },
      },
      {
        op: 'UPSERT_CUSTOM_GOAL',
        id: 'goal-test-1',
        title: 'Meta teste',
        type: 'TOTAL_EQUITY',
        targetAmount: '50000.00',
        targetDate: '2029-12-31',
      },
      {
        op: 'DELETE_CUSTOM_GOAL',
        goalId: 'goal-test-1',
      },
    ]);

    const report = simulatePatch(state, patch, evaluator);
    if (!report.isValid) {
      throw new Error(JSON.stringify(report.operations, null, 2));
    }
    expect(report.validCount).toBe(15);
    expect(report.rejectedCount).toBe(0);
    expect(new Set(report.operations.map((operation) => operation.op)).size).toBe(15);
    expect(report.metrics.completedChallengeCellsBefore).toBe(24);
    expect(report.metrics.completedChallengeCellsAfter).toBe(26);

    const result = applyPatch(state, patch, evaluator, {
      now: new Date('2026-12-23T22:00:00Z'),
    });
    expect(result.nextState.appliedPatches).toHaveLength(1);
    expect(result.nextState.appliedPatches[0]).toMatchObject({
      patchId: '2026-12-23T21-30-00Z-test',
      authorAgent: 'TestAgent/Stub',
      operationCount: 15,
    });
    expect(result.previousState).toEqual(state);
    expect(result.nextState.portfolio.toleranceBandPct).toBe('4');
  });

  it('rejects targetWeightPct greater than 100 and warns when weights do not sum to 100', () => {
    const state = createDemoPortfolioState();
    const overLimit = buildPatch([
      {
        op: 'UPSERT_ASSET',
        ticker: 'FIIP11',
        assetClass: 'FII',
        status: 'portfolio',
        valuationProfile: 'FII_PAPER',
        valuationRule: { type: 'PVP_CAP', pvpCap: '0.98' },
        targetWeightPct: '150',
      },
    ]);
    const rejected = simulatePatch(state, overLimit, evaluator);
    expect(rejected.isValid).toBe(false);
    expect(rejected.operations[0]?.status).toBe('REJECTED');
    expect(rejected.operations[0]?.error).toContain('between 0 and 100');

    const skewed = buildPatch([
      {
        op: 'UPSERT_ASSET',
        ticker: 'FIIP11',
        assetClass: 'FII',
        status: 'portfolio',
        valuationProfile: 'FII_PAPER',
        valuationRule: { type: 'PVP_CAP', pvpCap: '0.98' },
        targetWeightPct: '35',
      },
    ]);
    const warned = simulatePatch(state, skewed, evaluator);
    expect(warned.isValid).toBe(true);
    expect(warned.warnings.join(' ')).toContain('100%');
  });

  it('rejects challenge floor rule violations and negative Caixinha balances', () => {
    const state = createDemoPortfolioState();

    const floorPatch = buildPatch([
      {
        op: 'ADD_CONTRIBUTION_SESSION',
        date: '2026-12-22',
        newCashInjected: '10.00',
        orders: [],
        challengeCellIds: [55, 56],
      },
    ]);
    const floorReport = simulatePatch(state, floorPatch, evaluator);
    expect(floorReport.isValid).toBe(false);
    expect(floorReport.operations[0]?.error).toContain('floor rule');

    const negativeCash = buildPatch([
      {
        op: 'ADD_CASH_ENTRY',
        date: '2026-12-22',
        type: 'WITHDRAWAL',
        amount: '999999.00',
      },
    ]);
    const cashReport = simulatePatch(state, negativeCash, evaluator);
    expect(cashReport.isValid).toBe(false);
    expect(cashReport.operations[0]?.error).toContain('negative');
  });

  it('rejects selling more than the current position', () => {
    const state = createDemoPortfolioState();
    const patch = buildPatch([
      {
        op: 'ADD_ORDER',
        ticker: 'FIIP11',
        date: '2026-12-22',
        side: 'SELL',
        qty: '999',
        unitPrice: '10.55',
        fees: '0.10',
        isEstimatedPrice: false,
        fundedBy: 'CASH_BALANCE',
      },
    ]);
    const report = simulatePatch(state, patch, evaluator);
    expect(report.isValid).toBe(false);
    expect(report.operations[0]?.error).toContain('current position');
  });

  it('blocks moving a held asset to the watchlist unless forceIfHasPosition is set', () => {
    const state = createDemoPortfolioState();
    const blocked = buildPatch([
      {
        op: 'SET_ASSET_STATUS',
        ticker: 'BANK4',
        status: 'watchlist',
      },
    ]);
    const blockedReport = simulatePatch(state, blocked, evaluator);
    expect(blockedReport.isValid).toBe(false);
    expect(blockedReport.operations[0]?.error).toContain('forceIfHasPosition');

    const forced = buildPatch([
      {
        op: 'SET_ASSET_STATUS',
        ticker: 'BANK4',
        status: 'watchlist',
        forceIfHasPosition: true,
      },
    ]);
    const forcedReport = simulatePatch(state, forced, evaluator);
    expect(forcedReport.isValid).toBe(true);
    expect(forcedReport.warnings.join(' ')).toContain('open position');
  });

  it('supports partial application via selectedIndexes', () => {
    const state = createDemoPortfolioState();
    const patch = buildPatch([
      { op: 'UPDATE_PORTFOLIO_GOALS', toleranceBandPct: '4' },
      {
        op: 'ADD_CASH_ENTRY',
        date: '2026-12-22',
        type: 'DEPOSIT',
        amount: '100.00',
      },
    ]);

    const partial = simulatePatch(state, patch, evaluator, undefined, [0]);
    expect(partial.operations).toHaveLength(1);
    expect(partial.operations[0]?.index).toBe(0);
    expect(partial.isValid).toBe(true);
    expect(partial.warnings.join(' ')).toContain('skipped');

    const result = applyPatch(state, patch, evaluator, { selectedIndexes: [0] });
    expect(result.nextState.portfolio.toleranceBandPct).toBe('4');
    expect(result.nextState.cashLedger).toHaveLength(state.cashLedger.length);
    expect(result.nextState.appliedPatches[0]?.appliedOperationIndexes).toEqual([0]);
  });

  it('persists through the repository with ACID Undo support', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const state = createDemoPortfolioState();
    await repo.save(state, { recordUndo: false });

    const patch = buildPatch([
      {
        op: 'ADD_CASH_ENTRY',
        date: '2026-12-22',
        type: 'DEPOSIT',
        amount: '50.00',
      },
    ]);

    const result = await applyPatchToRepository(repo, state, patch, evaluator);
    expect(result.persisted).toBe(true);
    expect(result.nextState.appliedPatches).toHaveLength(1);

    const loaded = await repo.load();
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.state.appliedPatches).toHaveLength(1);
      expect(loaded.state.cashLedger.length).toBe(state.cashLedger.length + 1);
    }

    const restored = await repo.undo();
    expect(restored?.appliedPatches).toHaveLength(0);
    expect(restored?.cashLedger.length).toBe(state.cashLedger.length);
    repo.dispose();
  });

  it('does not apply or persist a rejected patch', async () => {
    const state = createDemoPortfolioState();
    const patch = {
      schemaVersion: 1,
      kind: 'aportelab.patch',
      patchId: '2026-12-23T21-30-00Z-rejected',
      createdAt: '2026-12-23T21:30:00Z',
      authorAgent: 'TestAgent/Stub',
      summary: 'Rejected test',
      operations: [
        {
          op: 'ADD_CASH_ENTRY',
          date: '2026-02-31',
          type: 'DEPOSIT',
          amount: '10.00',
        },
      ],
    } as unknown as ActionPatch;
    const result = applyPatch(state, patch, evaluator);
    expect(result.report.isValid).toBe(false);
    expect(result.nextState).toEqual(state);
    expect(result.nextState.appliedPatches).toHaveLength(0);

    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    await repo.save(state, { recordUndo: false });
    const persisted = await applyPatchToRepository(repo, state, patch, evaluator);
    expect(persisted.persisted).toBe(false);
    repo.dispose();
  });

  it('integrates with the real decimal PortfolioEvaluator by default', () => {
    const state = createDemoPortfolioState();
    const market = createDemoMarketContext();
    const patch = buildPatch([
      {
        op: 'ADD_CONTRIBUTION_SESSION',
        date: '2026-12-23',
        newCashInjected: '26.00',
        sourceLabel: 'Freela',
        orders: [
          {
            ticker: 'BANK4',
            side: 'BUY',
            qty: '2',
            unitPrice: '12.80',
            fees: '0.02',
            isEstimatedPrice: false,
            fundedBy: 'NEW_CASH',
          },
        ],
        challengeCellIds: [26],
      },
    ]);

    const report = simulatePatch(state, patch, undefined, market);
    expect(report.isValid).toBe(true);
    expect(report.validCount).toBe(1);
    expect(report.rejectedCount).toBe(0);

    // Cash balance increases by 26.00 - (2 * 12.80 + 0.02) = +0.38
    const cashDelta = new Decimal(report.metrics.cashBalanceAfter).minus(
      report.metrics.cashBalanceBefore,
    );
    expect(cashDelta.toFixed(2)).toBe('0.38');

    // Net external cash flow increases by exactly +26.00
    const netFlowDelta = new Decimal(report.metrics.netExternalCashFlowAfter).minus(
      report.metrics.netExternalCashFlowBefore,
    );
    expect(netFlowDelta.toFixed(2)).toBe('26.00');

    // Challenge completed cell count increments by 1
    expect(report.metrics.completedChallengeCellsAfter).toBe(
      report.metrics.completedChallengeCellsBefore + 1,
    );

    const applied = applyPatch(state, patch, undefined, { market });
    expect(applied.report.isValid).toBe(true);
    expect(applied.nextState.appliedPatches).toHaveLength(1);
  });

  it('supports v3 piggy bank & custody pool ops including ACID cross-scope transfer', () => {
    const state = createDemoPortfolioState();
    const patch = buildPatch([
      {
        op: 'UPSERT_CUSTODY_POOL',
        id: 'pool-test-cdi',
        name: 'Pool Teste 125% CDI',
        yieldRateCdiPct: '125',
        promoEndDate: '2027-08-31',
      },
      {
        op: 'UPSERT_PIGGY_BANK',
        id: 'pb-test-goal',
        name: 'Objetivo Teste',
        scope: 'PERSONAL_GOAL',
        category: 'PERSONAL_OBJECTIVE',
        custodyPoolId: 'pool-test-cdi',
        targetAmount: '1000.00',
        allowTemporaryOverdraft: false,
      },
      {
        op: 'ADD_PIGGY_BANK_ENTRY',
        piggyBankId: 'pb-test-goal',
        date: '2026-12-20',
        type: 'DEPOSIT',
        amount: '500.00',
        originKind: 'EXTRA_VARIABLE',
      },
      {
        op: 'RECONCILE_CUSTODY_POOL',
        custodyPoolId: 'pool-test-cdi',
        date: '2026-12-21',
        reportedRealBalance: '525.00',
        allocateToPiggyBankId: 'pb-test-goal',
        allocateAmount: '25.00',
      },
      {
        op: 'TRANSFER_PIGGY_BANK',
        fromPiggyBankId: 'pb-test-goal',
        toPiggyBankId: 'default-investment-cash',
        date: '2026-12-22',
        amount: '100.00',
        note: 'Transferência para aporte',
      },
    ]);

    const applied = applyPatch(state, patch, evaluator);
    expect(applied.report.isValid).toBe(true);
    expect(applied.report.validCount).toBe(5);
    expect(applied.nextState.custodyPools.some((p) => p.id === 'pool-test-cdi')).toBe(true);

    const lastCash = applied.nextState.cashLedger[applied.nextState.cashLedger.length - 1];
    const lastPbe = applied.nextState.piggyBankEntries[applied.nextState.piggyBankEntries.length - 1];
    expect(lastCash?.type).toBe('DEPOSIT');
    expect(lastCash?.amount).toBe('100.00');
    expect(lastPbe?.type).toBe('TRANSFER_OUT');
    expect(lastPbe?.amount).toBe('100.00');
    expect(lastCash?.linkedTransferId).toBeDefined();
    expect(lastCash?.linkedTransferId).toBe(lastPbe?.linkedTransferId);
    // Pool reportedRealBalance adjusted consistently (-100.00 on transfer out of pool)
    const poolAfter = applied.nextState.custodyPools.find((p) => p.id === 'pool-test-cdi');
    expect(poolAfter?.lastReportedRealBalance).toBe('425.00');
    expect(lastPbe?.custodyPoolId).toBe('pool-test-cdi');
    expect(lastPbe?.originKind).toBe('TRANSFER');
  });

  it('v1.1c-hardening: safe IDs, pool accounting consistency, archived/balance/trajectory guards & split-aware position checks', () => {
    const state = createDemoPortfolioState();

    // Schema rejects unsafe IDs on UPSERT_PIGGY_BANK and UPSERT_CUSTODY_POOL
    expect(
      ActionPatchSchema.safeParse({
        schemaVersion: 3,
        kind: 'aportelab.patch',
        patchId: 'bad-id-1',
        createdAt: '2026-12-23T21:30:00Z',
        authorAgent: 'Test',
        summary: 'Bad ID',
        operations: [
          {
            op: 'UPSERT_PIGGY_BANK',
            id: '../bad/id',
            name: 'X',
            scope: 'PERSONAL_GOAL',
            category: 'PERSONAL_OBJECTIVE',
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      ActionPatchSchema.safeParse({
        schemaVersion: 3,
        kind: 'aportelab.patch',
        patchId: 'bad-id-2',
        createdAt: '2026-12-23T21:30:00Z',
        authorAgent: 'Test',
        summary: 'Bad ID',
        operations: [
          {
            op: 'UPSERT_CUSTODY_POOL',
            id: 'pool with spaces',
            name: 'X',
          },
        ],
      }).success,
    ).toBe(false);

    // Rejects custodyPoolId on INVESTMENT_CASH
    const badPoolCash = simulatePatch(
      state,
      buildPatch([
        {
          op: 'UPSERT_CUSTODY_POOL',
          id: 'pool-a',
          name: 'Pool A',
          lastReportedRealBalance: '0.00',
        },
        {
          op: 'UPSERT_PIGGY_BANK',
          id: 'inv-bad',
          name: 'Inv Bad',
          scope: 'INVESTMENT_CASH',
          category: 'INVESTMENT_RESERVE',
          custodyPoolId: 'pool-a',
        },
      ]),
      evaluator,
    );
    expect(badPoolCash.isValid).toBe(false);
    expect(badPoolCash.operations[1]?.error).toContain('INVESTMENT_CASH');

    // Rejects archiving a piggy bank with balance != 0
    const archiveNonZero = simulatePatch(
      state,
      buildPatch([
        {
          op: 'UPSERT_PIGGY_BANK',
          id: 'pb-demo-emergency',
          name: 'Emergência',
          scope: 'PERSONAL_GOAL',
          category: 'EMERGENCY_BUFFER',
          archived: true,
        },
      ]),
      evaluator,
    );
    expect(archiveNonZero.isValid).toBe(false);
    expect(archiveNonZero.operations[0]?.error).toContain('non-zero');

    // CustodyPool balance consistency across external deposit, internal pool transfer & yield credit
    const poolSetup = applyPatch(
      state,
      buildPatch([
        { op: 'UPSERT_CUSTODY_POOL', id: 'pool-x', name: 'Pool X', lastReportedRealBalance: '0.00' },
        { op: 'UPSERT_PIGGY_BANK', id: 'sub-1', name: 'Sub 1', scope: 'PERSONAL_GOAL', category: 'EMERGENCY_BUFFER', custodyPoolId: 'pool-x', allowedIncomeKinds: ['EXTRA_VARIABLE', 'TRANSFER'] },
        { op: 'UPSERT_PIGGY_BANK', id: 'sub-2', name: 'Sub 2', scope: 'PERSONAL_GOAL', category: 'PERSONAL_OBJECTIVE', custodyPoolId: 'pool-x', allowedIncomeKinds: ['TRANSFER'] },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'sub-1', date: '2026-12-20', type: 'DEPOSIT', amount: '300.00', originKind: 'EXTRA_VARIABLE' },
        { op: 'TRANSFER_PIGGY_BANK', fromPiggyBankId: 'sub-1', toPiggyBankId: 'sub-2', date: '2026-12-21', amount: '120.00' },
        { op: 'RECONCILE_CUSTODY_POOL', custodyPoolId: 'pool-x', date: '2026-12-22', reportedRealBalance: '315.00', allocateToPiggyBankId: 'sub-1', allocateAmount: '15.00' },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'sub-1', date: '2026-12-23', type: 'WITHDRAWAL', amount: '50.00' },
      ]),
      evaluator,
    );
    expect(poolSetup.report.isValid).toBe(true);
    const poolX = poolSetup.nextState.custodyPools.find((p) => p.id === 'pool-x');
    expect(poolX?.lastReportedRealBalance).toBe('265.00'); // 300 (same-pool transfer=0) + 15 yield - 50 withdrawal

    // Rejects omitted originKind when allowedIncomeKinds is set, invalid pool, rounding to 0.00
    const entryGuards = simulatePatch(
      poolSetup.nextState,
      buildPatch([
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'sub-1', date: '2026-12-23', type: 'DEPOSIT', amount: '10.00' },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'sub-1', date: '2026-12-23', type: 'DEPOSIT', amount: '10.00', originKind: 'EXTRA_VARIABLE', custodyPoolId: 'ghost-pool' },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'sub-1', date: '2026-12-23', type: 'DEPOSIT', amount: '0.004', originKind: 'EXTRA_VARIABLE' },
      ]),
      evaluator,
    );
    expect(entryGuards.rejectedCount).toBe(3);

    // Rejects ADD_CASH_ENTRY withdrawal exceeding target INVESTMENT_CASH balance even when global cash is higher
    const secondCash = applyPatch(
      state,
      buildPatch([
        { op: 'UPSERT_PIGGY_BANK', id: 'cash-2', name: 'Caixa 2', scope: 'INVESTMENT_CASH', category: 'INVESTMENT_RESERVE' },
        { op: 'ADD_CASH_ENTRY', date: '2026-12-20', type: 'DEPOSIT', amount: '20.00', piggyBankId: 'cash-2' },
        { op: 'ADD_CASH_ENTRY', date: '2026-12-21', type: 'WITHDRAWAL', amount: '50.00', piggyBankId: 'cash-2' },
      ]),
      evaluator,
    );
    expect(secondCash.report.isValid).toBe(false);
    expect(secondCash.report.operations[2]?.error).toContain('Caixa 2');

    // Rejects RECONCILE_CUSTODY_POOL targeting an archived sub-bank
    const archivedMemberState: PortfolioState = {
      ...poolSetup.nextState,
      piggyBanks: [
        ...poolSetup.nextState.piggyBanks,
        {
          id: 'sub-arch',
          name: 'Archived Sub',
          scope: 'PERSONAL_GOAL',
          category: 'PERSONAL_OBJECTIVE',
          custodyPoolId: 'pool-x',
          allowTemporaryOverdraft: false,
          archived: true,
        },
      ],
    };
    const reconcileArchived = simulatePatch(
      archivedMemberState,
      buildPatch([
        {
          op: 'RECONCILE_CUSTODY_POOL',
          custodyPoolId: 'pool-x',
          date: '2026-12-24',
          reportedRealBalance: '300.00',
          allocateToPiggyBankId: 'sub-arch',
          allocateAmount: '10.00',
        },
      ]),
      evaluator,
    );
    expect(reconcileArchived.isValid).toBe(false);

    // Split-aware positionQty: buy 10, SPLIT 2x -> sell 15 succeeds!
    const splitSell = simulatePatch(
      state,
      buildPatch([
        { op: 'UPSERT_ASSET', ticker: 'SPLT3', assetClass: 'STOCK', status: 'portfolio', valuationProfile: 'STOCK_DIVIDEND', valuationRule: { type: 'DCA_ONLY' }, targetWeightPct: '0' },
        { op: 'ADD_ORDER', ticker: 'SPLT3', date: '2026-12-10', side: 'BUY', qty: '10', unitPrice: '20.00', fees: '0', isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
        { op: 'ADD_CORPORATE_ACTION', ticker: 'SPLT3', date: '2026-12-15', type: 'SPLIT', factor: '2' },
        { op: 'ADD_ORDER', ticker: 'SPLT3', date: '2026-12-20', side: 'SELL', qty: '15', unitPrice: '11.00', fees: '0', isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
      ]),
      evaluator,
    );
    expect(splitSell.isValid).toBe(true);
    expect(splitSell.validCount).toBe(4);
  });

  it('v1.1c-hardening edge cases: custodyPoolId mismatch guard, partial repayment on negative bank & rounded ADD_CASH_ENTRY amount', () => {
    const state = createDemoPortfolioState();

    // 1. Rejects ADD_PIGGY_BANK_ENTRY when operation.custodyPoolId !== pb.custodyPoolId
    const poolBase = applyPatch(
      state,
      buildPatch([
        { op: 'UPSERT_CUSTODY_POOL', id: 'pool-1', name: 'Pool 1', lastReportedRealBalance: '100.00' },
        { op: 'UPSERT_CUSTODY_POOL', id: 'pool-2', name: 'Pool 2', lastReportedRealBalance: '200.00' },
        { op: 'UPSERT_PIGGY_BANK', id: 'pb-in-1', name: 'In Pool 1', scope: 'PERSONAL_GOAL', category: 'EMERGENCY_BUFFER', custodyPoolId: 'pool-1' },
        { op: 'UPSERT_PIGGY_BANK', id: 'pb-free', name: 'Free Bank', scope: 'PERSONAL_GOAL', category: 'PERSONAL_OBJECTIVE' },
      ]),
      evaluator,
    );
    expect(poolBase.report.isValid).toBe(true);

    const mismatchedPool = simulatePatch(
      poolBase.nextState,
      buildPatch([
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'pb-in-1', date: '2026-12-20', type: 'DEPOSIT', amount: '50.00', custodyPoolId: 'pool-2' },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'pb-free', date: '2026-12-20', type: 'DEPOSIT', amount: '50.00', custodyPoolId: 'pool-1' },
      ]),
      evaluator,
    );
    expect(mismatchedPool.isValid).toBe(false);
    expect(mismatchedPool.rejectedCount).toBe(2);
    expect(mismatchedPool.operations[0]?.error).toContain('does not match');
    expect(mismatchedPool.operations[1]?.error).toContain('does not match');

    // 2. Allows partial deposit/reimbursement on negative piggy bank even after allowTemporaryOverdraft is turned off, while blocking further debits
    const overdrawnSetup = applyPatch(
      state,
      buildPatch([
        { op: 'UPSERT_PIGGY_BANK', id: 'pb-debt', name: 'Debt Bank', scope: 'PERSONAL_GOAL', category: 'DEBT_OBLIGATION', allowTemporaryOverdraft: true },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'pb-debt', date: '2026-12-20', type: 'WITHDRAWAL', amount: '100.00' },
        { op: 'UPSERT_PIGGY_BANK', id: 'pb-debt', name: 'Debt Bank', scope: 'PERSONAL_GOAL', category: 'DEBT_OBLIGATION', allowTemporaryOverdraft: false },
      ]),
      evaluator,
    );
    expect(overdrawnSetup.report.isValid).toBe(true);

    const partialRepay = applyPatch(
      overdrawnSetup.nextState,
      buildPatch([
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'pb-debt', date: '2026-12-21', type: 'REIMBURSEMENT', amount: '40.00' },
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'pb-debt', date: '2026-12-22', type: 'DEPOSIT', amount: '20.00' },
      ]),
      evaluator,
    );
    expect(partialRepay.report.isValid).toBe(true);
    expect(partialRepay.report.validCount).toBe(2);

    const blockedDebit = simulatePatch(
      partialRepay.nextState,
      buildPatch([
        { op: 'ADD_PIGGY_BANK_ENTRY', piggyBankId: 'pb-debt', date: '2026-12-23', type: 'WITHDRAWAL', amount: '10.00' },
      ]),
      evaluator,
    );
    expect(blockedDebit.isValid).toBe(false);
    expect(blockedDebit.operations[0]?.error).toContain('allowTemporaryOverdraft is false');

    // 3. ADD_CASH_ENTRY persists amount rounded to 2 decimal places
    const roundedCash = applyPatch(
      state,
      buildPatch([
        { op: 'ADD_CASH_ENTRY', date: '2026-12-21', type: 'DEPOSIT', amount: '100.456' },
      ]),
      evaluator,
    );
    expect(roundedCash.report.isValid).toBe(true);
    const addedCash = roundedCash.nextState.cashLedger[roundedCash.nextState.cashLedger.length - 1];
    expect(addedCash?.amount).toBe('100.46');
  });

  it('M5: rejeita ADD_ORDER e ADD_DIVIDEND em USD sem fxRateToBrl ou com fxRateToBrl <= 0', () => {
    const state = createDemoPortfolioState();
    // USADEMO e INTERNATIONAL + currency USD no estado de demostracao.

    const usdOrderBase = {
      op: 'ADD_ORDER' as const,
      ticker: 'USADEMO',
      date: '2026-12-22',
      side: 'BUY' as const,
      qty: '1',
      unitPrice: '100',
      fees: '0',
      isEstimatedPrice: false,
      fundedBy: 'NEW_CASH' as const,
      currency: 'USD' as const,
    };

    // sem fxRateToBrl -> rejeitado
    const noFxOrder = simulatePatch(
      state,
      buildPatch([usdOrderBase]),
      evaluator,
    );
    expect(noFxOrder.isValid).toBe(false);
    expect(noFxOrder.operations[0]?.status).toBe('REJECTED');
    expect(noFxOrder.operations[0]?.error).toContain('fxRateToBrl > 0');

    // fxRateToBrl = 0 -> rejeitado
    const zeroFxOrder = simulatePatch(
      state,
      buildPatch([{ ...usdOrderBase, fxRateToBrl: '0' }]),
      evaluator,
    );
    expect(zeroFxOrder.isValid).toBe(false);
    expect(zeroFxOrder.operations[0]?.status).toBe('REJECTED');
    expect(zeroFxOrder.operations[0]?.error).toContain('fxRateToBrl > 0');

    // fxRateToBrl valido -> aceito
    const validOrder = simulatePatch(
      state,
      buildPatch([{ ...usdOrderBase, fxRateToBrl: '5.50' }]),
      evaluator,
    );
    expect(validOrder.isValid).toBe(true);
    expect(validOrder.validCount).toBe(1);

    const usdDivBase = {
      op: 'ADD_DIVIDEND' as const,
      ticker: 'USADEMO',
      payDate: '2026-12-22',
      type: 'DIVIDEND' as const,
      grossAmount: '10',
      withholdingTax: '0',
      netAmount: '10',
      taxRate: '0',
      currency: 'USD' as const,
    };

    // sem fxRateToBrl -> rejeitado
    const noFxDiv = simulatePatch(
      state,
      buildPatch([usdDivBase]),
      evaluator,
    );
    expect(noFxDiv.isValid).toBe(false);
    expect(noFxDiv.operations[0]?.status).toBe('REJECTED');
    expect(noFxDiv.operations[0]?.error).toContain('fxRateToBrl > 0');

    // fxRateToBrl = 0 -> rejeitado
    const zeroFxDiv = simulatePatch(
      state,
      buildPatch([{ ...usdDivBase, fxRateToBrl: '0' }]),
      evaluator,
    );
    expect(zeroFxDiv.isValid).toBe(false);
    expect(zeroFxDiv.operations[0]?.status).toBe('REJECTED');

    // fxRateToBrl valido -> aceito
    const validDiv = simulatePatch(
      state,
      buildPatch([{ ...usdDivBase, fxRateToBrl: '5.50' }]),
      evaluator,
    );
    expect(validDiv.isValid).toBe(true);
    expect(validDiv.validCount).toBe(1);
  });

  it('F1: ADD_ORDER/ADD_DIVIDEND persistem currency/fxRateToBrl e creditam dividendo USD convertido em BRL', () => {
    const state = createDemoPortfolioState();

    // 1. ADD_ORDER em USD preserva currency/fxRateToBrl na Order persistida.
    const usdOrder = applyPatch(
      state,
      buildPatch([
        { op: 'ADD_ORDER', ticker: 'USADEMO', date: '2026-12-22', side: 'BUY', qty: '2', unitPrice: '100', fees: '0.50', isEstimatedPrice: false, fundedBy: 'NEW_CASH', currency: 'USD', fxRateToBrl: '5.50' },
      ]),
      evaluator,
    );
    expect(usdOrder.report.isValid).toBe(true);
    const persistedUsdOrder = usdOrder.nextState.orders[usdOrder.nextState.orders.length - 1];
    expect(persistedUsdOrder?.currency).toBe('USD');
    expect(persistedUsdOrder?.fxRateToBrl).toBe('5.50');

    // 2. ADD_ORDER em BRL sem currency/fxRateToBrl na operacao -> campos ficam indefinidos.
    const brlOrder = applyPatch(
      state,
      buildPatch([
        { op: 'ADD_ORDER', ticker: 'BANK4', date: '2026-12-22', side: 'BUY', qty: '10', unitPrice: '30', fees: '0', isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
      ]),
      evaluator,
    );
    expect(brlOrder.report.isValid).toBe(true);
    const persistedBrlOrder = brlOrder.nextState.orders[brlOrder.nextState.orders.length - 1];
    expect(persistedBrlOrder?.currency).toBeUndefined();
    expect(persistedBrlOrder?.fxRateToBrl).toBeUndefined();

    // 3. ADD_DIVIDEND em USD preserva currency/fxRateToBrl e credita DIVIDEND_CREDIT
    //    convertido: net 7.00 USD × 5.40 = R$ 37.80 (paridade com position.ts).
    const usdDiv = applyPatch(
      state,
      buildPatch([
        { op: 'ADD_DIVIDEND', ticker: 'USADEMO', payDate: '2026-12-22', type: 'DIVIDEND', grossAmount: '10', withholdingTax: '3', netAmount: '7', taxRate: '0.30', currency: 'USD', fxRateToBrl: '5.40' },
      ]),
      evaluator,
    );
    expect(usdDiv.report.isValid).toBe(true);
    const persistedDividend = usdDiv.nextState.dividends[usdDiv.nextState.dividends.length - 1];
    expect(persistedDividend?.currency).toBe('USD');
    expect(persistedDividend?.fxRateToBrl).toBe('5.40');
    const usdCredit = usdDiv.nextState.cashLedger.find(
      (entry) => entry.dividendId === persistedDividend?.id,
    );
    expect(usdCredit?.amount).toBe('37.80');

    // 4. ADD_DIVIDEND em BRL -> credit permanece 12.00 sem conversao nem currency/fx.
    const brlDiv = applyPatch(
      state,
      buildPatch([
        { op: 'ADD_DIVIDEND', ticker: 'FIIP11', payDate: '2026-12-22', type: 'FII_YIELD', grossAmount: '12', withholdingTax: '0', netAmount: '12', taxRate: '0' },
      ]),
      evaluator,
    );
    expect(brlDiv.report.isValid).toBe(true);
    const persistedBrlDividend = brlDiv.nextState.dividends[brlDiv.nextState.dividends.length - 1];
    expect(persistedBrlDividend?.currency).toBeUndefined();
    expect(persistedBrlDividend?.fxRateToBrl).toBeUndefined();
    const brlCredit = brlDiv.nextState.cashLedger.find(
      (entry) => entry.dividendId === persistedBrlDividend?.id,
    );
    expect(brlCredit?.amount).toBe('12.00');
  });
});
