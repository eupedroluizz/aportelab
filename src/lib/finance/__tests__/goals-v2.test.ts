import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type AssetConfig,
  type CustomGoal,
  type DividendEvent,
  type PortfolioState,
} from '@/lib/domain/types';
import type { MarketContext, MarketQuote } from '@/lib/market/contracts';
import {
  computeGoalDeadlineMetrics,
  evaluatePortfolio,
  portfolioEvaluator,
  D,
} from '@/lib/finance';

const AS_OF = asCivilDate('2026-06-01');

function makeQuote(ticker: string, price: string): MarketQuote {
  return {
    ticker: asTickerSymbol(ticker),
    currency: 'BRL',
    price: asDecimalString(price),
    freshness: {
      source: 'DEMO_FIXTURE',
      fetchedAt: '2026-06-01T12:00:00Z',
      isStale: false,
    },
  };
}

function makeAsset(
  overrides: Omit<Partial<AssetConfig>, 'ticker'> & { ticker: string },
): AssetConfig {
  const { ticker, ...rest } = overrides;
  return {
    ...rest,
    id: rest.id ?? asAssetId(`asset-${ticker.toLowerCase()}`),
    ticker: asTickerSymbol(ticker),
    tickerHistory: rest.tickerHistory ?? [],
    assetClass: rest.assetClass ?? 'STOCK',
    status: rest.status ?? 'portfolio',
    valuationProfile: rest.valuationProfile ?? 'STOCK_DIVIDEND',
    valuationRule: rest.valuationRule ?? {
      type: 'BAZIN',
      targetDyPct: asDecimalString('6'),
    },
    targetWeightPct: rest.targetWeightPct ?? asDecimalString('100'),
  };
}

interface AssetOrderSpec {
  asset: AssetConfig;
  qty: string;
  unitPrice: string;
}

function makeState(options: {
  assets: AssetConfig[];
  orders?: AssetOrderSpec[];
  dividends?: DividendEvent[];
  goalMode?: 'percentage' | 'fixed_cycle';
  cycleTargetAmount?: string;
  customGoals?: CustomGoal[];
  extraDeposit?: string;
}): PortfolioState {
  const {
    assets,
    orders = [],
    dividends = [],
    goalMode = 'percentage',
    cycleTargetAmount,
    customGoals = [],
    extraDeposit = '0',
  } = options;

  const stateOrders = orders.map((order, index) => ({
    id: `order-${index}`,
    assetId: order.asset.id,
    date: asCivilDate('2026-01-05'),
    side: 'BUY' as const,
    qty: asDecimalString(order.qty),
    unitPrice: asDecimalString(order.unitPrice),
    fees: asDecimalString('0'),
    isEstimatedPrice: false,
    fundedBy: 'NEW_CASH' as const,
  }));

  const totalInvested = orders.reduce(
    (acc, order) => acc.plus(D(order.qty).times(D(order.unitPrice))),
    D(0),
  );
  const totalDeposit = totalInvested.plus(D(extraDeposit));

  const cashLedger = [
    ...(totalDeposit.gt(0)
      ? [
          {
            id: 'deposit-1',
            date: asCivilDate('2026-01-05'),
            type: 'DEPOSIT' as const,
            amount: asDecimalString(totalDeposit.toFixed(2)),
          },
        ]
      : []),
    ...orders.map((order, index) => ({
      id: `buy-${index}`,
      date: asCivilDate('2026-01-05'),
      type: 'BUY_DEBIT' as const,
      amount: asDecimalString(D(order.qty).times(D(order.unitPrice)).toFixed(2)),
    })),
  ];

  return {
    portfolio: {
      id: 'p-test',
      name: 'Test Portfolio',
      goalMode,
      ...(cycleTargetAmount !== undefined
        ? { cycleTargetAmount: asDecimalString(cycleTargetAmount) }
        : {}),
      toleranceBandPct: asDecimalString('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    },
    assets,
    cashLedger,
    contributionSessions: [],
    orders: stateOrders,
    corporateActions: [],
    dividends,
    challenge: {
      enabled: false,
      preset: '60_aportes',
      cycleNumber: 1,
      enforceFloorRule: true,
      cells: [],
    },
    customGoals,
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
  };
}

function makeMarket(quotes: Record<string, string>): MarketContext {
  return {
    asOfDate: AS_OF,
    quotes: Object.fromEntries(
      Object.entries(quotes).map(([ticker, price]) => [
        ticker,
        makeQuote(ticker, price),
      ]),
    ),
  };
}

function makeDividend(
  assetId: AssetConfig['id'],
  id: string,
  netAmount: string,
  payDate: string,
): DividendEvent {
  return {
    id,
    assetId,
    payDate: asCivilDate(payDate),
    type: 'DIVIDEND',
    grossAmount: asDecimalString(netAmount),
    withholdingTax: asDecimalString('0'),
    netAmount: asDecimalString(netAmount),
    taxRate: asDecimalString('0'),
  };
}

describe('goals v2 — asset goalBasis modes', () => {
  it('WEIGHT preserves legacy percentage deficit behavior', () => {
    const asset = makeAsset({ ticker: 'WEI3', targetWeightPct: asDecimalString('100') });
    // Deposit 100, buy 5 @ 10 = 50 market value + 50 cash => totalEquity 100.
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '5', unitPrice: '10.00' }],
      extraDeposit: '50.00',
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ WEI3: '10.00' }), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.goalBasis).toBe('WEIGHT');
    expect(position.goalTargetAmount).toBe('100.00');
    expect(position.remainingToGoalAmount).toBe('50.00');
    expect(position.goalProgressPct).toBe('50.00');
    expect(evaluation.summary.overallGoalProgressPct).toBe('50.00');
    expect(position.goalDeadline.paceStatus).toBe('NO_DEADLINE');
  });

  it('VALUE uses targetFixedAmount in R$ independently of goalMode', () => {
    const asset = makeAsset({
      ticker: 'VAL3',
      goalBasis: 'VALUE',
      targetFixedAmount: asDecimalString('200.00'),
    });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '10', unitPrice: '10.00' }],
      goalMode: 'fixed_cycle',
      cycleTargetAmount: '5000.00',
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ VAL3: '10.00' }), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.goalBasis).toBe('VALUE');
    expect(position.goalTargetAmount).toBe('200.00');
    expect(position.remainingToGoalAmount).toBe('100.00');
    expect(position.goalProgressPct).toBe('50.00');
    expect(position.estimatedTargetShares).toBe('20');
    expect(position.estimatedRemainingShares).toBe('10');
    expect(position.remainingSharesToGoal).toBe('10');
  });

  it('VALUE without configured target produces zero goal and no NaN', () => {
    const asset = makeAsset({ ticker: 'VAL0', goalBasis: 'VALUE' });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '10', unitPrice: '10.00' }],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ VAL0: '10.00' }), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.goalTargetAmount).toBe('0.00');
    expect(position.remainingToGoalAmount).toBe('0.00');
    expect(position.goalProgressPct).toBe('0.00');
    expect(evaluation.summary.overallGoalProgressPct).toBe('0.00');
  });

  it('SHARES uses targetShares, computes value via currentPrice and caps progress at 100%', () => {
    const asset = makeAsset({
      ticker: 'SHA3',
      goalBasis: 'SHARES',
      targetShares: asDecimalString('20'),
    });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '10', unitPrice: '10.00' }],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ SHA3: '12.50' }), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.goalBasis).toBe('SHARES');
    expect(position.targetShares).toBe('20');
    expect(position.remainingSharesToGoal).toBe('10');
    expect(position.goalTargetAmount).toBe('250.00');
    expect(position.remainingToGoalAmount).toBe('125.00');
    expect(position.goalProgressPct).toBe('50.00');
    expect(position.estimatedTargetShares).toBe('20');
    expect(position.estimatedRemainingShares).toBe('10');
  });

  it('SHARES exceeding the target clamps remaining shares/amount to zero and progress to 100%', () => {
    const asset = makeAsset({
      ticker: 'SHA4',
      goalBasis: 'SHARES',
      targetShares: asDecimalString('20'),
    });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '25', unitPrice: '8.00' }],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ SHA4: '10.00' }), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.remainingSharesToGoal).toBe('0');
    expect(position.remainingToGoalAmount).toBe('0.00');
    expect(position.goalProgressPct).toBe('100.00');
  });

  it('SHARES without a quote keeps share metrics and zero monetary amounts', () => {
    const asset = makeAsset({
      ticker: 'SHA5',
      goalBasis: 'SHARES',
      targetShares: asDecimalString('20'),
    });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '5', unitPrice: '10.00' }],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({}), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.currentPrice).toBeNull();
    expect(position.targetShares).toBe('20');
    expect(position.remainingSharesToGoal).toBe('15');
    expect(position.goalTargetAmount).toBe('0.00');
    expect(position.remainingToGoalAmount).toBe('0.00');
    expect(position.goalProgressPct).toBe('25.00');
    expect(position.estimatedTargetShares).toBeNull();
    expect(position.estimatedRemainingShares).toBeNull();
    expect(Number.isFinite(Number(position.goalProgressPct))).toBe(true);
  });

  it('SHARES with qty 0 and missing targetShares stays finite', () => {
    const zeroQty = makeAsset({
      ticker: 'SHA6',
      goalBasis: 'SHARES',
      targetShares: asDecimalString('10'),
    });
    const noTarget = makeAsset({
      ticker: 'SHA7',
      goalBasis: 'SHARES',
    });
    const state = makeState({
      assets: [zeroQty, noTarget],
    });
    const evaluation = evaluatePortfolio(
      state,
      makeMarket({ SHA6: '10.00', SHA7: '5.00' }),
      AS_OF,
    );
    const [posZero, posNoTarget] = evaluation.positions;

    expect(posZero!.remainingSharesToGoal).toBe('10');
    expect(posZero!.goalProgressPct).toBe('0.00');
    expect(posNoTarget!.targetShares).toBeNull();
    expect(posNoTarget!.remainingSharesToGoal).toBeNull();
    expect(posNoTarget!.goalTargetAmount).toBe('0.00');
    expect(posNoTarget!.goalProgressPct).toBe('0.00');
  });

  it('NONE zeroes goal fields and is excluded from overall goal progress', () => {
    const tracked = makeAsset({
      ticker: 'TRK3',
      goalBasis: 'VALUE',
      targetFixedAmount: asDecimalString('200.00'),
    });
    const ignored = makeAsset({
      ticker: 'IGN3',
      goalBasis: 'NONE',
      targetFixedAmount: asDecimalString('999.00'),
      targetShares: asDecimalString('50'),
    });
    const state = makeState({
      assets: [tracked, ignored],
      orders: [
        { asset: tracked, qty: '10', unitPrice: '10.00' },
        { asset: ignored, qty: '10', unitPrice: '10.00' },
      ],
    });
    // Override target weight sums to avoid warning noise; goals are what matter.
    tracked.targetWeightPct = asDecimalString('50');
    ignored.targetWeightPct = asDecimalString('50');

    const evaluation = evaluatePortfolio(
      state,
      makeMarket({ TRK3: '10.00', IGN3: '10.00' }),
      AS_OF,
    );
    const ignoredPos = evaluation.positions.find((p) => p.ticker === 'IGN3')!;

    expect(ignoredPos.goalBasis).toBe('NONE');
    expect(ignoredPos.goalTargetAmount).toBe('0.00');
    expect(ignoredPos.remainingToGoalAmount).toBe('0.00');
    expect(ignoredPos.goalProgressPct).toBe('0.00');
    expect(ignoredPos.remainingSharesToGoal).toBeNull();
    expect(ignoredPos.goalDeadline.paceStatus).toBe('NO_DEADLINE');
    // Only TRK3 contributes: target 200, achieved 100 => 50%.
    expect(evaluation.summary.overallGoalProgressPct).toBe('50.00');
  });
});

describe('goals v2 — deadline metrics and targetDate', () => {
  it('computeGoalDeadlineMetrics returns NO_DEADLINE without targetDate', () => {
    const deadline = computeGoalDeadlineMetrics({
      targetAmount: D('1000'),
      currentAmount: D('200'),
      asOfDate: AS_OF,
    });
    expect(deadline).toEqual({
      targetDate: null,
      daysRemaining: null,
      monthsRemaining: null,
      requiredMonthlyContribution: null,
      paceStatus: 'NO_DEADLINE',
    });
  });

  it('returns COMPLETED when the target is already reached even with a past date', () => {
    const deadline = computeGoalDeadlineMetrics({
      targetAmount: D('100'),
      currentAmount: D('100'),
      targetDate: asCivilDate('2026-05-01'),
      asOfDate: AS_OF,
    });
    expect(deadline.paceStatus).toBe('COMPLETED');
    expect(deadline.requiredMonthlyContribution).toBe('0.00');
    expect(deadline.daysRemaining).toBe(-31);
    expect(deadline.monthsRemaining).toBe('0');
  });

  it('returns ON_TRACK with days/months remaining and monthly contribution', () => {
    const deadline = computeGoalDeadlineMetrics({
      targetAmount: D('1000'),
      currentAmount: D('100'),
      targetDate: asCivilDate('2027-06-01'),
      asOfDate: AS_OF,
    });
    expect(deadline.paceStatus).toBe('ON_TRACK');
    expect(deadline.daysRemaining).toBe(365);
    expect(deadline.monthsRemaining).toBe('12.17');
    // 900 / (365/30) = 73.9726... => 73.97
    expect(deadline.requiredMonthlyContribution).toBe('73.97');
  });

  it('returns BEHIND when less than 30 days remain and amount is still missing', () => {
    const deadline = computeGoalDeadlineMetrics({
      targetAmount: D('1000'),
      currentAmount: D('100'),
      targetDate: asCivilDate('2026-06-15'),
      asOfDate: AS_OF,
    });
    expect(deadline.paceStatus).toBe('BEHIND');
    expect(deadline.daysRemaining).toBe(14);
    // 900 / (14/30) = 1928.5714... => 1928.57
    expect(deadline.requiredMonthlyContribution).toBe('1928.57');
  });

  it('returns PAST_DUE without Infinity/NaN when the deadline has passed', () => {
    const deadline = computeGoalDeadlineMetrics({
      targetAmount: D('1000'),
      currentAmount: D('100'),
      targetDate: asCivilDate('2026-05-01'),
      asOfDate: AS_OF,
    });
    expect(deadline.paceStatus).toBe('PAST_DUE');
    expect(deadline.daysRemaining).toBe(-31);
    expect(deadline.monthsRemaining).toBe('0');
    expect(deadline.requiredMonthlyContribution).toBe('900.00');
    expect(deadline.requiredMonthlyContribution).not.toContain('Infinity');
    expect(deadline.requiredMonthlyContribution).not.toContain('NaN');
  });

  it('evaluator populates position.goalDeadline for configured assets', () => {
    const onTrack = makeAsset({
      ticker: 'TRK4',
      goalBasis: 'SHARES',
      targetShares: asDecimalString('20'),
      targetDate: asCivilDate('2027-06-01'),
    });
    const state = makeState({
      assets: [onTrack],
      orders: [{ asset: onTrack, qty: '10', unitPrice: '10.00' }],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ TRK4: '10.00' }), AS_OF);
    const position = evaluation.positions[0]!;

    expect(position.goalDeadline.targetDate).toBe('2027-06-01');
    expect(position.goalDeadline.daysRemaining).toBe(365);
    expect(position.goalDeadline.paceStatus).toBe('ON_TRACK');
    // Missing 10 shares * R$ 10 = R$ 100 over 12.17 months => 8.22/month.
    expect(position.goalDeadline.requiredMonthlyContribution).toBe('8.22');
  });
});

describe('goals v2 — passive income run-rate and custom goals', () => {
  it('computes monthlyPassiveIncomeRunRate from netDividends12m / 12', () => {
    const stock = makeAsset({ ticker: 'DIV3', targetWeightPct: asDecimalString('50') });
    const fii = makeAsset({
      ticker: 'FIIX11',
      assetClass: 'FII',
      valuationProfile: 'FII_PAPER',
      valuationRule: { type: 'PVP_CAP', pvpCap: asDecimalString('1.00') },
      targetWeightPct: asDecimalString('50'),
    });
    const state = makeState({
      assets: [stock, fii],
      orders: [
        { asset: stock, qty: '100', unitPrice: '10.00' },
        { asset: fii, qty: '100', unitPrice: '10.00' },
      ],
      dividends: [
        makeDividend(stock.id, 'd1', '60.00', '2026-03-01'),
        makeDividend(stock.id, 'd2', '60.00', '2025-09-01'),
        makeDividend(fii.id, 'd3', '120.00', '2026-02-01'),
        // Outside the 12-month window — must be ignored.
        makeDividend(stock.id, 'd-old', '999.00', '2024-01-01'),
        // Future dividend — must be ignored.
        makeDividend(stock.id, 'd-future', '500.00', '2026-12-01'),
      ],
    });
    const evaluation = evaluatePortfolio(
      state,
      makeMarket({ DIV3: '10.00', FIIX11: '10.00' }),
      AS_OF,
    );

    // (60 + 60 + 120) / 12 = 20.00
    expect(evaluation.summary.monthlyPassiveIncomeRunRate).toBe('20.00');
  });

  it('returns zero run-rate when there are no dividends', () => {
    const asset = makeAsset({ ticker: 'NOD3' });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '10', unitPrice: '10.00' }],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ NOD3: '10.00' }), AS_OF);
    expect(evaluation.summary.monthlyPassiveIncomeRunRate).toBe('0.00');
  });

  it('evaluates TOTAL_EQUITY, CLASS_EQUITY and MONTHLY_PASSIVE_INCOME custom goals', () => {
    const stock = makeAsset({
      ticker: 'STK3',
      assetClass: 'STOCK',
      targetWeightPct: asDecimalString('50'),
    });
    const fii = makeAsset({
      ticker: 'FIIY11',
      assetClass: 'FII',
      valuationProfile: 'FII_PAPER',
      valuationRule: { type: 'PVP_CAP', pvpCap: asDecimalString('1.00') },
      targetWeightPct: asDecimalString('50'),
    });
    const customGoals: CustomGoal[] = [
      {
        id: 'goal-total',
        title: 'Patrimônio total',
        type: 'TOTAL_EQUITY',
        targetAmount: asDecimalString('600.00'),
        targetDate: asCivilDate('2027-06-01'),
        note: 'Meta livre',
      },
      {
        id: 'goal-fii',
        title: 'Patrimônio FIIs',
        type: 'CLASS_EQUITY',
        assetClass: 'FII',
        targetAmount: asDecimalString('400.00'),
      },
      {
        id: 'goal-income',
        title: 'Renda passiva mensal',
        type: 'MONTHLY_PASSIVE_INCOME',
        targetAmount: asDecimalString('10.00'),
        targetDate: asCivilDate('2026-05-01'),
      },
      {
        id: 'goal-missing-class',
        title: 'Classe sem posição',
        type: 'CLASS_EQUITY',
        assetClass: 'CRYPTO',
        targetAmount: asDecimalString('100.00'),
      },
    ];
    const state = makeState({
      assets: [stock, fii],
      orders: [
        { asset: stock, qty: '10', unitPrice: '10.00' },
        { asset: fii, qty: '20', unitPrice: '10.00' },
      ],
      dividends: [makeDividend(fii.id, 'd1', '120.00', '2026-03-01')],
      customGoals,
    });
    const evaluation = evaluatePortfolio(
      state,
      makeMarket({ STK3: '10.00', FIIY11: '10.00' }),
      AS_OF,
    );

    // totalEquity = 100 + 200 = 300; run-rate = 120 / 12 = 10.
    expect(evaluation.customGoals).toHaveLength(4);
    const total = evaluation.customGoals[0]!;
    expect(total).toMatchObject({
      id: 'goal-total',
      title: 'Patrimônio total',
      type: 'TOTAL_EQUITY',
      targetAmount: '600.00',
      currentAmount: '300.00',
      remainingAmount: '300.00',
      progressPct: '50.00',
      note: 'Meta livre',
    });
    expect(total.deadline.targetDate).toBe('2027-06-01');
    expect(total.deadline.paceStatus).toBe('ON_TRACK');
    expect('assetClass' in total).toBe(false);

    const fiiGoal = evaluation.customGoals[1]!;
    expect(fiiGoal.assetClass).toBe('FII');
    expect(fiiGoal.currentAmount).toBe('200.00');
    expect(fiiGoal.remainingAmount).toBe('200.00');
    expect(fiiGoal.progressPct).toBe('50.00');
    expect(fiiGoal.deadline.paceStatus).toBe('NO_DEADLINE');

    const incomeGoal = evaluation.customGoals[2]!;
    expect(incomeGoal.currentAmount).toBe('10.00');
    expect(incomeGoal.remainingAmount).toBe('0.00');
    expect(incomeGoal.progressPct).toBe('100.00');
    // Past target date but already achieved => COMPLETED.
    expect(incomeGoal.deadline.paceStatus).toBe('COMPLETED');

    const missingClassGoal = evaluation.customGoals[3]!;
    expect(missingClassGoal.currentAmount).toBe('0.00');
    expect(missingClassGoal.remainingAmount).toBe('100.00');
    expect(missingClassGoal.progressPct).toBe('0.00');
  });

  it('CLASS_EQUITY without assetClass evaluates to zero current amount', () => {
    const asset = makeAsset({ ticker: 'NOA3' });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '10', unitPrice: '10.00' }],
      customGoals: [
        {
          id: 'goal-no-class',
          title: 'Sem classe',
          type: 'CLASS_EQUITY',
          targetAmount: asDecimalString('100.00'),
        },
      ],
    });
    const evaluation = evaluatePortfolio(state, makeMarket({ NOA3: '10.00' }), AS_OF);
    expect(evaluation.customGoals[0]!.currentAmount).toBe('0.00');
    expect(evaluation.customGoals[0]!.progressPct).toBe('0.00');
  });

  it('exposes custom goals through portfolioEvaluator.evaluate parity', () => {
    const asset = makeAsset({
      ticker: 'PAR3',
      goalBasis: 'VALUE',
      targetFixedAmount: asDecimalString('100.00'),
      targetDate: asCivilDate('2026-06-15'),
    });
    const state = makeState({
      assets: [asset],
      orders: [{ asset, qty: '5', unitPrice: '10.00' }],
      customGoals: [
        {
          id: 'goal-zero',
          title: 'Meta zerada',
          type: 'TOTAL_EQUITY',
          targetAmount: asDecimalString('0.01'),
        },
      ],
    });
    const direct = evaluatePortfolio(state, makeMarket({ PAR3: '10.00' }), AS_OF);
    const viaInterface = portfolioEvaluator.evaluate(
      state,
      makeMarket({ PAR3: '10.00' }),
      AS_OF,
    );
    expect(viaInterface.summary.monthlyPassiveIncomeRunRate).toBe(
      direct.summary.monthlyPassiveIncomeRunRate,
    );
    expect(viaInterface.customGoals).toEqual(direct.customGoals);
    expect(viaInterface.positions[0]!.goalDeadline.paceStatus).toBe('BEHIND');
    expect(viaInterface.customGoals[0]!.progressPct).toBe('100.00');
  });
});
