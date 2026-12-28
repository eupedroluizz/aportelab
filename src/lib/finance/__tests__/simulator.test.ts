import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type AssetConfig,
  type ChallengeCell,
  type PortfolioState,
} from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import { D } from '@/lib/finance/decimal';
import { portfolioEvaluator } from '@/lib/finance/evaluator';

function make60Cells(completedIds: number[] = []): ChallengeCell[] {
  const doneSet = new Set(completedIds);
  return Array.from({ length: 60 }, (_, idx) => {
    const id = idx + 1;
    return {
      id,
      nominalValue: asDecimalString(`${id}.00`),
      status: doneSet.has(id) ? 'COMPLETED' : 'OPEN',
    };
  });
}

function makeBaseState(overrides: Partial<PortfolioState> = {}): PortfolioState {
  const wege: AssetConfig = {
    id: asAssetId('asset-wege3'),
    ticker: asTickerSymbol('WEGE3'),
    tickerHistory: [],
    assetClass: 'STOCK',
    status: 'portfolio',
    valuationProfile: 'STOCK_GROWTH',
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: asDecimalString('40'),
    priorityOrder: 1,
    phaseGroup: 1,
  };
  const itsa: AssetConfig = {
    id: asAssetId('asset-itsa4'),
    ticker: asTickerSymbol('ITSA4'),
    tickerHistory: [],
    assetClass: 'STOCK',
    status: 'portfolio',
    valuationProfile: 'STOCK_DIVIDEND',
    valuationRule: {
      type: 'MANUAL_CEILING',
      manualCeiling: asDecimalString('12.00'),
    },
    targetWeightPct: asDecimalString('30'),
    priorityOrder: 2,
    phaseGroup: 1,
  };
  const mxrf: AssetConfig = {
    id: asAssetId('asset-mxrf11'),
    ticker: asTickerSymbol('MXRF11'),
    tickerHistory: [],
    assetClass: 'FII',
    status: 'portfolio',
    valuationProfile: 'FII_PAPER',
    valuationRule: {
      type: 'PVP_CAP',
      pvpCap: asDecimalString('1.02'),
    },
    targetWeightPct: asDecimalString('30'),
    priorityOrder: 3,
    phaseGroup: 2,
  };

  return {
    portfolio: {
      id: 'sim-p1',
      name: 'Simulator Test',
      goalMode: 'fixed_cycle',
      cycleTargetAmount: asDecimalString('1830.00'),
      toleranceBandPct: asDecimalString('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-23T00:00:00Z',
    },
    assets: [wege, itsa, mxrf],
    cashLedger: [],
    contributionSessions: [],
    orders: [],
    corporateActions: [],
    dividends: [],
    challenge: {
      enabled: true,
      preset: '60_aportes',
      cycleNumber: 1,
      enforceFloorRule: true,
      cells: make60Cells(),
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

function makeBaseMarket(overrides: Partial<MarketContext> = {}): MarketContext {
  return {
    asOfDate: asCivilDate('2026-12-23'),
    quotes: {
      WEGE3: {
        ticker: asTickerSymbol('WEGE3'),
        currency: 'BRL',
        price: asDecimalString('46.90'),
        freshness: {
          source: 'DEMO_FIXTURE',
          fetchedAt: '2026-12-23T12:00:00Z',
          isStale: false,
        },
      },
      ITSA4: {
        ticker: asTickerSymbol('ITSA4'),
        currency: 'BRL',
        price: asDecimalString('10.00'),
        freshness: {
          source: 'DEMO_FIXTURE',
          fetchedAt: '2026-12-23T12:00:00Z',
          isStale: false,
        },
      },
      MXRF11: {
        ticker: asTickerSymbol('MXRF11'),
        currency: 'BRL',
        price: asDecimalString('9.80'),
        freshness: {
          source: 'DEMO_FIXTURE',
          fetchedAt: '2026-12-23T12:00:00Z',
          isStale: false,
        },
      },
    },
    fiiCvm: {
      MXRF11: {
        ticker: asTickerSymbol('MXRF11'),
        cnpj: '97.521.225/0001-25',
        name: 'FII Papel',
        vpPerShare: asDecimalString('10.00'),
        dataBaseVP: asCivilDate('2026-11-30'),
        freshness: {
          source: 'ETL_SNAPSHOT',
          fetchedAt: '2026-12-01T00:00:00Z',
          isStale: false,
        },
      },
    },
    ...overrides,
  };
}

describe('Rebalancing & Contribution Simulator (Official Spec Tests #20–#24 + Properties)', () => {
  it('#20 budget < priority asset (R$ 15 vs WEGE3 R$ 46.90) never outputs qty=0, respects budget, and offers ACCUMULATE_FOR_PRIORITY', () => {
    const state = makeBaseState();
    const market = makeBaseMarket();

    const plan = portfolioEvaluator.simulateContribution(
      state,
      {
        newCashAmount: asDecimalString('15.00'),
        useCashBalance: false,
        feeBufferPct: asDecimalString('0.0005'),
      },
      market,
    );

    expect(plan.flags).toContain('BUDGET_BELOW_PRIORITY_ASSET');
    expect(plan.allocations.every((a) => a.qty >= 1)).toBe(true);
    expect(plan.allocations.some((a) => a.ticker === 'WEGE3')).toBe(false);
    expect(plan.allocations.some((a) => a.ticker === 'ITSA4')).toBe(true);
    expect(
      D(plan.totalAllocatedCost)
        .plus(D(plan.totalEstimatedFees))
        .lte(D(plan.effectiveBudget)),
    ).toBe(true);

    const accumulateAlt = plan.alternatives.find(
      (a) => a.kind === 'ACCUMULATE_FOR_PRIORITY',
    );
    expect(accumulateAlt).toBeDefined();
    expect(accumulateAlt?.targetTicker).toBe('WEGE3');
    expect(D(accumulateAlt!.missingAmount!).gt(D('31.00'))).toBe(true);
  });

  it('#21 budget < cheapest asset (R$ 5.00 / Cell 05) sends 100% to Caixinha and suggests marking Cell 05', () => {
    const state = makeBaseState();
    const market = makeBaseMarket();

    const plan = portfolioEvaluator.simulateContribution(
      state,
      {
        newCashAmount: asDecimalString('5.00'),
        useCashBalance: false,
      },
      market,
    );

    expect(plan.allocations).toHaveLength(0);
    expect(plan.leftoverToCash).toBe('5.00');
    expect(plan.flags).toContain('BUDGET_BELOW_MIN_ASSET');
    expect(plan.flags).toContain('CHALLENGE_CELL_ELIGIBLE');
    expect(plan.challengeCellToMark).toBe(5);
    expect(plan.challengeCellNominalValue).toBe('5.00');
  });

  it('#22 anti-duplication invariant: R$ 21 in Caixinha + R$ 15 new cash -> buys up to R$ 36, but challengeCellToMark <= 15 (NEVER Cell 36)', () => {
    // Cells 1..6 already completed (sum = R$ 21 in Caixinha)
    const state = makeBaseState({
      cashLedger: [
        {
          id: 'dep-21',
          date: asCivilDate('2026-12-01'),
          type: 'DEPOSIT',
          amount: asDecimalString('21.00'),
        },
      ],
      challenge: {
        enabled: true,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: make60Cells([1, 2, 3, 4, 5, 6]),
      },
    });
    const market = makeBaseMarket();

    const plan = portfolioEvaluator.simulateContribution(
      state,
      {
        newCashAmount: asDecimalString('15.00'),
        useCashBalance: true,
      },
      market,
    );

    expect(plan.effectiveBudget).toBe('36.00');
    expect(plan.cashBalanceUsed).toBe('21.00');
    // Can spend up to R$ 36 (e.g. 3x ITSA4 = R$ 30)
    expect(D(plan.totalAllocatedCost).gt(D('15.00'))).toBe(true);
    // Challenge cell MUST be <= R$ 15.00 (Cell 15), NEVER Cell 36!
    expect(plan.challengeCellToMark).toBe(15);
    expect(D(plan.challengeCellNominalValue!).lte(D('15.00'))).toBe(true);
  });

  it('#23 new cash below smallest open cell (R$ 20 with only Cells 45–60 open) -> challengeCellToMark = null + BELOW_MIN_OPEN_CELL', () => {
    const completed1to44 = Array.from({ length: 44 }, (_, i) => i + 1);
    const state = makeBaseState({
      challenge: {
        enabled: true,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: make60Cells(completed1to44),
      },
    });
    const market = makeBaseMarket();

    const plan = portfolioEvaluator.simulateContribution(
      state,
      {
        newCashAmount: asDecimalString('20.00'),
        useCashBalance: false,
      },
      market,
    );

    expect(plan.challengeCellToMark).toBeNull();
    expect(plan.challengeCellNominalValue).toBeNull();
    expect(plan.flags).toContain('BELOW_MIN_OPEN_CELL');
  });

  it('#24 asset above user limit (MXRF11 P/VP 1.07 > 1.02) is marked PAUSED_BY_USER_LIMIT and budget is redirected', () => {
    const state = makeBaseState({
      assets: [
        {
          id: asAssetId('asset-mxrf11'),
          ticker: asTickerSymbol('MXRF11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: {
            type: 'PVP_CAP',
            pvpCap: asDecimalString('1.02'),
          },
          targetWeightPct: asDecimalString('50'),
          priorityOrder: 1,
          phaseGroup: 1,
        },
        {
          id: asAssetId('asset-itsa4'),
          ticker: asTickerSymbol('ITSA4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: {
            type: 'MANUAL_CEILING',
            manualCeiling: asDecimalString('12.00'),
          },
          targetWeightPct: asDecimalString('50'),
          priorityOrder: 2,
          phaseGroup: 1,
        },
      ],
    });

    const market = makeBaseMarket();
    // MXRF11 price 10.70 / VP 10.00 => P/VP = 1.07 > 1.02
    market.quotes.MXRF11 = {
      ...market.quotes.MXRF11!,
      price: asDecimalString('10.70'),
    };

    const plan = portfolioEvaluator.simulateContribution(
      state,
      {
        newCashAmount: asDecimalString('25.00'),
        useCashBalance: false,
        respectUserLimits: true,
      },
      market,
    );

    const skippedMxrf = plan.skippedAssets.find((s) => s.ticker === 'MXRF11');
    expect(skippedMxrf?.reason).toBe('PAUSED_BY_USER_LIMIT');
    expect(plan.allocations.some((a) => a.ticker === 'MXRF11')).toBe(false);
    expect(plan.allocations.some((a) => a.ticker === 'ITSA4')).toBe(true);
  });

  it('suggests CONVERT_CAIXINHA when cash balance combined with new cash affords cheapest asset', () => {
    const state = makeBaseState({
      cashLedger: [
        {
          id: 'dep-8',
          date: asCivilDate('2026-12-01'),
          type: 'DEPOSIT',
          amount: asDecimalString('8.00'),
        },
      ],
    });
    const market = makeBaseMarket();

    const plan = portfolioEvaluator.simulateContribution(
      state,
      {
        newCashAmount: asDecimalString('5.00'),
        useCashBalance: false,
      },
      market,
    );

    expect(plan.flags).toContain('BUDGET_BELOW_MIN_ASSET');
    expect(plan.alternatives.some((a) => a.kind === 'CONVERT_CAIXINHA')).toBe(
      true,
    );
  });

  it('covers NO_MARKET_PRICE, GOAL_COMPLETED, ALL_ASSETS_PAUSED_BY_LIMIT, percentage mode, and disabled/completed challenge', () => {
    // 1. All assets paused by user limit
    const pausedState = makeBaseState({
      assets: [
        {
          id: asAssetId('asset-mxrf11'),
          ticker: asTickerSymbol('MXRF11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'PVP_CAP', pvpCap: asDecimalString('0.90') },
          targetWeightPct: asDecimalString('100'),
        },
      ],
      challenge: {
        enabled: false,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: false,
        cells: [],
      },
    });
    const pausedPlan = portfolioEvaluator.simulateContribution(
      pausedState,
      { newCashAmount: asDecimalString('50.00'), useCashBalance: false },
      makeBaseMarket(),
    );
    expect(pausedPlan.flags).toContain('ALL_ASSETS_PAUSED_BY_LIMIT');
    expect(pausedPlan.challengeCellToMark).toBeNull();

    // 2. NO_MARKET_PRICE, GOAL_COMPLETED, percentage mode, enforceFloorRule=false, feeBuffer=0
    const mixedState = makeBaseState({
      portfolio: {
        id: 'sim-pct',
        name: 'Pct Sim',
        goalMode: 'percentage',
        toleranceBandPct: asDecimalString('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-23T00:00:00Z',
      },
      assets: [
        {
          id: asAssetId('a-noprice'),
          ticker: asTickerSymbol('NOPR4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('20'),
        },
        {
          id: asAssetId('a-done'),
          ticker: asTickerSymbol('ITSA4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
        },
        {
          id: asAssetId('a-mxrf'),
          ticker: asTickerSymbol('MXRF11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('80'),
        },
      ],
      challenge: {
        enabled: true,
        preset: 'custom',
        cycleNumber: 1,
        enforceFloorRule: false,
        cells: [
          {
            id: 1,
            nominalValue: asDecimalString('10.00'),
            status: 'COMPLETED',
          },
          {
            id: 2,
            nominalValue: asDecimalString('50.00'),
            status: 'OPEN',
          },
          {
            id: 3,
            nominalValue: asDecimalString('50.00'),
            status: 'OPEN',
          },
        ],
      },
    });
    const mixedPlan = portfolioEvaluator.simulateContribution(
      mixedState,
      {
        newCashAmount: asDecimalString('30.00'),
        useCashBalance: false,
        feeBufferPct: asDecimalString('0'),
        respectPhases: false,
        respectUserLimits: false,
      },
      makeBaseMarket(),
    );
    expect(
      mixedPlan.skippedAssets.some((s) => s.reason === 'NO_MARKET_PRICE'),
    ).toBe(true);
    expect(
      mixedPlan.skippedAssets.some((s) => s.reason === 'GOAL_COMPLETED'),
    ).toBe(true);
    expect(mixedPlan.allocations.some((a) => a.ticker === 'MXRF11')).toBe(true);
    // Tie-break on equal nominalValue picks lowest id (2)
    expect(mixedPlan.challengeCellToMark).toBe(2);

    // 3. All challenge cells completed + equal-deficit ticker tie-break + 12m dividends present
    const tieState = makeBaseState({
      assets: [
        {
          id: asAssetId('a-b'),
          ticker: asTickerSymbol('MXRF11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
          targetFixedAmount: asDecimalString('100.00'),
        },
        {
          id: asAssetId('a-a'),
          ticker: asTickerSymbol('ITSA4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
          targetFixedAmount: asDecimalString('100.00'),
        },
      ],
      orders: [
        {
          id: 'o-div-base',
          assetId: asAssetId('a-a'),
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: asDecimalString('1'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o-div-base-b',
          assetId: asAssetId('a-b'),
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: asDecimalString('1'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      dividends: [
        {
          id: 'div-itsa',
          assetId: asAssetId('a-a'),
          payDate: asCivilDate('2026-06-15'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('1.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('1.00'),
          taxRate: asDecimalString('0'),
        },
      ],
      challenge: {
        enabled: true,
        preset: 'custom',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: [
          { id: 1, nominalValue: asDecimalString('10.00'), status: 'COMPLETED' },
        ],
      },
    });
    const tiePlan = portfolioEvaluator.simulateContribution(
      tieState,
      { newCashAmount: asDecimalString('12.00'), useCashBalance: false },
      makeBaseMarket(),
    );
    // Equal phase/priority/deficit -> alphabetical tie-break selects ITSA4 before MXRF11
    expect(tiePlan.allocations[0]?.ticker).toBe('ITSA4');
    expect(tiePlan.challengeCellToMark).toBeNull();
  });

  it('[Property-Based] simulator NEVER exceeds budget, NEVER outputs qty <= 0, and challenge cell ALWAYS <= newCashAmount', () => {
    const baseMarket = makeBaseMarket();

    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50000 }), // newCash in cents
        fc.integer({ min: 0, max: 50000 }), // cashBalance in cents
        fc.boolean(), // useCashBalance
        fc.integer({ min: 0, max: 50 }), // feeBuffer in bps (0..0.5%)
        (newCashCents, cashBalCents, useCashBalance, feeBps) => {
          const newCashStr = D(newCashCents).div(100).toFixed(2);
          const cashBalStr = D(cashBalCents).div(100).toFixed(2);
          const feePctStr = D(feeBps).div(10000).toFixed();

          const state = makeBaseState({
            cashLedger:
              cashBalCents > 0
                ? [
                    {
                      id: 'pb-dep',
                      date: asCivilDate('2026-12-01'),
                      type: 'DEPOSIT',
                      amount: asDecimalString(cashBalStr),
                    },
                  ]
                : [],
          });

          const plan = portfolioEvaluator.simulateContribution(
            state,
            {
              newCashAmount: asDecimalString(newCashStr),
              useCashBalance,
              feeBufferPct: asDecimalString(feePctStr),
            },
            baseMarket,
          );

          // Invariant 1: Zero empty recommendations (strictly integer >= 1)
          for (const alloc of plan.allocations) {
            expect(Number.isInteger(alloc.qty)).toBe(true);
            expect(alloc.qty).toBeGreaterThanOrEqual(1);
          }

          // Invariant 2: Strict budget cap
          const totalSpent = D(plan.totalAllocatedCost).plus(
            D(plan.totalEstimatedFees),
          );
          expect(totalSpent.lte(D(plan.effectiveBudget))).toBe(true);
          expect(D(plan.leftoverToCash).gte(D(0))).toBe(true);
          expect(
            totalSpent.plus(D(plan.leftoverToCash)).equals(D(plan.effectiveBudget)),
          ).toBe(true);

          // Invariant 3: Challenge cell anti-duplication (nominalValue <= newCashAmount)
          if (plan.challengeCellToMark !== null) {
            expect(plan.challengeCellNominalValue).not.toBeNull();
            expect(
              D(plan.challengeCellNominalValue!).lte(D(newCashStr)),
            ).toBe(true);
          }
        },
      ),
      { numRuns: 75 },
    );
  });

  it('v1.1c-hardening: supports goalBasis VALUE/SHARES/NONE, targetShares & pt-BR R$ formatting', () => {
    const state = makeBaseState({
      assets: [
        {
          id: asAssetId('a-val'),
          ticker: asTickerSymbol('VALU4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
          goalBasis: 'VALUE',
          targetFixedAmount: asDecimalString('1500.00'),
          priorityOrder: 1,
        },
        {
          id: asAssetId('a-shr'),
          ticker: asTickerSymbol('SHAR4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
          goalBasis: 'SHARES',
          targetShares: asDecimalString('3'),
          priorityOrder: 2,
        },
        {
          id: asAssetId('a-non'),
          ticker: asTickerSymbol('NONE4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
          goalBasis: 'NONE',
          priorityOrder: 3,
        },
      ],
      orders: [],
      cashLedger: [],
    });

    const market: MarketContext = {
      asOfDate: asCivilDate('2026-12-23'),
      quotes: {
        VALU4: {
          ticker: asTickerSymbol('VALU4'),
          currency: 'BRL',
          price: asDecimalString('100.00'),
          freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-23T12:00:00Z', isStale: false },
        },
        SHAR4: {
          ticker: asTickerSymbol('SHAR4'),
          currency: 'BRL',
          price: asDecimalString('50.00'),
          freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-23T12:00:00Z', isStale: false },
        },
        NONE4: {
          ticker: asTickerSymbol('NONE4'),
          currency: 'BRL',
          price: asDecimalString('20.00'),
          freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-23T12:00:00Z', isStale: false },
        },
      },
    };

    const plan = portfolioEvaluator.simulateContribution(
      state,
      { newCashAmount: asDecimalString('2000.00'), useCashBalance: false, feeBufferPct: asDecimalString('0') },
      market,
    );

    const valAlloc = plan.allocations.find((a) => a.ticker === 'VALU4')!;
    const shrAlloc = plan.allocations.find((a) => a.ticker === 'SHAR4')!;
    expect(valAlloc.qty).toBe(15);
    expect(valAlloc.reason).toContain('R$ 1.500,00');
    expect(shrAlloc.qty).toBe(3);
    expect(plan.allocations.find((a) => a.ticker === 'NONE4')).toBeUndefined();
    expect(
      plan.skippedAssets.find((s) => s.ticker === 'NONE4')?.reason,
    ).toBe('GOAL_COMPLETED');
  });
});
