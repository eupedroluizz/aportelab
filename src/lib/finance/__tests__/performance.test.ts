import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type PortfolioState,
} from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import {
  D,
  ZERO,
  daysBetweenCivilDates,
  roundMoney,
  portfolioEvaluator,
  accumulateIpcaSeries,
  carryForwardCivilDateSeries,
  computeCashBalance,
  computeCdiBase100,
  computeGoalDeficit,
  computeMonthlyEvolution,
  computeNetExternalCashFlow,
  computeRealReturnFisher,
  computeTWR,
  computeXIRR,
  computeYieldOnCostPct,
} from '@/lib/finance';

describe('Performance, Benchmarks & Civil Date Engine (Official Spec Tests #14–#19)', () => {
  it('#14 TWR is immune to large proportional inflows (R$ 10 -> +R$ 50 on day 2 with +2% market = +2.00%)', () => {
    const result = computeTWR([
      {
        date: asCivilDate('2026-01-01'),
        endValue: '10.00',
        externalCashFlow: '10.00',
      },
      {
        date: asCivilDate('2026-01-02'),
        endValue: '61.20', // (10 + 50) * 1.02
        externalCashFlow: '50.00',
      },
    ]);

    expect(result.totalReturn.times(100).toFixed(2)).toBe('2.00');
    expect(result.finalQuota.toFixed(2)).toBe('102.00');
  });

  it('#15 TWR freezes quota with zero NaN when portfolio goes to zero for days and later re-enters', () => {
    const result = computeTWR([
      {
        date: asCivilDate('2026-01-01'),
        endValue: '100.00',
        externalCashFlow: '100.00',
      },
      {
        date: asCivilDate('2026-01-02'),
        endValue: '110.00', // +10%
        externalCashFlow: '0',
      },
      {
        date: asCivilDate('2026-01-03'),
        endValue: '0.00', // full withdrawal
        externalCashFlow: '-110.00',
      },
      {
        date: asCivilDate('2026-01-04'),
        endValue: '0.00', // zero balance day
        externalCashFlow: '0',
      },
      {
        date: asCivilDate('2026-01-05'),
        endValue: '55.00', // re-entry +50 with +10% gain
        externalCashFlow: '50.00',
      },
    ]);

    expect(result.finalQuota.isFinite()).toBe(true);
    // 100 * 1.10 * 1.00 * 1.00 * 1.10 = 121.00 (+21.00%)
    expect(result.finalQuota.toFixed(2)).toBe('121.00');
    expect(result.totalReturn.times(100).toFixed(2)).toBe('21.00');
    expect(result.series[2]!.dailyReturn.equals(ZERO)).toBe(true);
    expect(result.series[3]!.dailyReturn.equals(ZERO)).toBe(true);
  });

  it('#16 XIRR (Brent): hides annualized rate < 30 days, converges within 1e-6 on annual flows, handles alternating signs without NaN', () => {
    // Horizon < 30 days -> annualizedRate = null, returns simpleReturn
    const shortHorizon = computeXIRR([
      { date: asCivilDate('2026-01-01'), amount: '-100.00' },
      { date: asCivilDate('2026-01-15'), amount: '105.00' },
    ]);
    expect(shortHorizon.annualizedRate).toBeNull();
    expect(shortHorizon.reason).toBe('HORIZON_UNDER_30_DAYS');
    expect(shortHorizon.horizonDays).toBe(14);
    expect(shortHorizon.simpleReturn?.toFixed(2)).toBe('0.05');

    // Exact 1-year +10% flow -> converges within 1e-6
    const annual = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '-1000.00' },
      { date: asCivilDate('2026-01-01'), amount: '1100.00' },
    ]);
    expect(annual.reason).toBe('OK');
    expect(annual.annualizedRate).not.toBeNull();
    expect(annual.annualizedRate!.minus(D('0.10')).abs().lt(D('1e-6'))).toBe(
      true,
    );

    // Alternating inflows & outflows (multiple deposits, partial withdrawal, final value)
    const alternating = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '-1000.00' },
      { date: asCivilDate('2025-04-01'), amount: '300.00' },
      { date: asCivilDate('2025-07-01'), amount: '-500.00' },
      { date: asCivilDate('2026-01-01'), amount: '1400.00' },
    ]);
    expect(alternating.reason).toBe('OK');
    expect(alternating.annualizedRate).not.toBeNull();
    expect(alternating.annualizedRate!.isFinite()).toBe(true);

    // Invalid all-positive cash flows -> INVALID_CASH_FLOWS
    const invalid = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '100' },
      { date: asCivilDate('2026-01-01'), amount: '200' },
    ]);
    expect(invalid.reason).toBe('INVALID_CASH_FLOWS');
    expect(invalid.annualizedRate).toBeNull();
  });

  it('#17 IPCA Fisher real return ((1.15/1.05)-1 = 9.5238%), frozen current month flag, and CDI Base 100 compounding', () => {
    const realReturn = computeRealReturnFisher('0.15', '0.05');
    expect(realReturn.times(100).toFixed(4)).toBe('9.5238');

    // IPCA series published through 2026-11, queried on 2026-12-23 -> frozen flag true
    const ipca = accumulateIpcaSeries(
      [
        { date: asCivilDate('2026-10-01'), value: asDecimalString('0.50') },
        { date: asCivilDate('2026-11-01'), value: asDecimalString('0.40') },
      ],
      asCivilDate('2026-12-23'),
    );
    expect(ipca.isCurrentMonthFrozen).toBe(true);
    expect(ipca.officialUntilLabel).toBe('11/2026');
    // (1.005 * 1.004) - 1 = 0.00902 (0.902%)
    expect(ipca.accumulatedRate.toFixed(5)).toBe('0.00902');

    // CDI Base 100 starting after 2026-01-01 (ignores 2026-01-01 rate, compounds 01-02 and 01-03)
    const cdiSeries = computeCdiBase100(
      [
        { date: asCivilDate('2026-01-01'), value: asDecimalString('0.05') },
        { date: asCivilDate('2026-01-02'), value: asDecimalString('0.05') },
        { date: asCivilDate('2026-01-03'), value: asDecimalString('0.05') },
      ],
      asCivilDate('2026-01-01'),
    );
    expect(cdiSeries).toHaveLength(3);
    expect(cdiSeries[0]!.base100.toFixed(2)).toBe('100.00');
    // 100 * 1.0005 * 1.0005 = 100.100025
    expect(cdiSeries[2]!.base100.toFixed(6)).toBe('100.100025');
  });

  it('#18 zero double-counting of reinvested dividends (R$ 100 deposit + R$ 10 reinvested dividend => total return +R$ 10, never +R$ 20)', () => {
    const assetId = asAssetId('asset-itsa4');
    const state: PortfolioState = {
      portfolio: {
        id: 'p1',
        name: 'Test Portfolio',
        goalMode: 'percentage',
        toleranceBandPct: asDecimalString('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      },
      assets: [
        {
          id: assetId,
          ticker: asTickerSymbol('ITSA4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'BAZIN', targetDyPct: asDecimalString('6') },
          targetWeightPct: asDecimalString('100'),
        },
      ],
      cashLedger: [
        {
          id: 'c1',
          date: asCivilDate('2026-01-05'),
          type: 'DEPOSIT',
          amount: asDecimalString('100.00'),
        },
        {
          id: 'c2',
          date: asCivilDate('2026-01-05'),
          type: 'BUY_DEBIT',
          amount: asDecimalString('100.00'),
        },
        {
          id: 'c3',
          date: asCivilDate('2026-03-05'),
          type: 'DIVIDEND_CREDIT',
          amount: asDecimalString('10.00'),
        },
        {
          id: 'c4',
          date: asCivilDate('2026-03-06'),
          type: 'BUY_DEBIT',
          amount: asDecimalString('10.00'),
        },
      ],
      contributionSessions: [],
      orders: [
        {
          id: 'o1',
          assetId,
          date: asCivilDate('2026-01-05'),
          side: 'BUY',
          qty: asDecimalString('10'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o2',
          assetId,
          date: asCivilDate('2026-03-06'),
          side: 'BUY',
          qty: asDecimalString('1'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'CASH_BALANCE',
        },
      ],
      corporateActions: [],
      dividends: [
        {
          id: 'd1',
          assetId,
          payDate: asCivilDate('2026-03-05'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('10.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('10.00'),
          taxRate: asDecimalString('0'),
        },
      ],
      challenge: {
        enabled: false,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: true,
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
    };

    const market: MarketContext = {
      asOfDate: asCivilDate('2026-06-01'),
      quotes: {
        ITSA4: {
          ticker: asTickerSymbol('ITSA4'),
          currency: 'BRL',
          price: asDecimalString('10.00'),
          freshness: {
            source: 'DEMO_FIXTURE',
            fetchedAt: '2026-06-01T12:00:00Z',
            isStale: false,
          },
        },
      },
    };

    const evaluation = portfolioEvaluator.evaluate(state, market);

    // 11 shares * R$ 10.00 = R$ 110.00, cash = R$ 0.00 -> totalEquity = 110.00
    // netExternalCashFlow = 100.00 -> totalReturn = +10.00 (10.00%), NEVER +20.00!
    expect(evaluation.summary.totalEquity).toBe('110.00');
    expect(evaluation.summary.cashBalance).toBe('0.00');
    expect(evaluation.summary.netExternalCashFlow).toBe('100.00');
    expect(evaluation.summary.totalReturnAmount).toBe('10.00');
    expect(evaluation.summary.totalReturnPct).toBe('10.00');
    expect(evaluation.evolution).toHaveLength(2);
    expect(evaluation.evolution[1]!.netExternalContributedCumulative).toBe('100.00');
    expect(evaluation.evolution[1]!.cumulativeNetDividends).toBe('10.00');
  });

  it('#19 Civil Dates are immune to UTC-3 shifts and LOCF carries forward across weekends/holidays', () => {
    // Pure calendar days across DST / year boundary without JS Date timezone drift
    expect(daysBetweenCivilDates('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetweenCivilDates('2026-01-01', '2026-12-31')).toBe(364);

    // Friday 2026-05-01 (holiday) -> Monday 2026-05-04 carry-forward
    const locf = carryForwardCivilDateSeries(
      [
        { date: asCivilDate('2026-04-30'), value: D('10.50') },
        { date: asCivilDate('2026-05-04'), value: D('10.80') },
      ],
      asCivilDate('2026-04-30'),
      asCivilDate('2026-05-04'),
    );

    expect(locf).toHaveLength(5);
    expect(locf[0]).toEqual({
      date: '2026-04-30',
      value: D('10.50'),
      isCarriedForward: false,
    });
    expect(locf[1]).toEqual({
      date: '2026-05-01',
      value: D('10.50'),
      isCarriedForward: true,
    });
    expect(locf[2]).toEqual({
      date: '2026-05-02',
      value: D('10.50'),
      isCarriedForward: true,
    });
    expect(locf[3]).toEqual({
      date: '2026-05-03',
      value: D('10.50'),
      isCarriedForward: true,
    });
    expect(locf[4]).toEqual({
      date: '2026-05-04',
      value: D('10.80'),
      isCarriedForward: false,
    });
  });

  it('computes YoC and fixed_cycle vs percentage goal deficits accurately', () => {
    expect(
      roundMoney(
        computeYieldOnCostPct(D('1.20'), D('10.00'), 'STOCK_DIVIDEND')!,
      ),
    ).toBe('12.00');
    expect(
      computeYieldOnCostPct(D('1.20'), D('0'), 'STOCK_DIVIDEND'),
    ).toBeNull();
    expect(
      computeYieldOnCostPct(D('1.20'), D('10.00'), 'ETF_ACCUMULATION'),
    ).toBeNull();

    const fixedGoal = computeGoalDeficit({
      goalMode: 'fixed_cycle',
      targetWeightPct: D('25'),
      cycleTargetAmount: D('1000'),
      totalEquity: D('500'),
      marketValue: D('120'),
      contributedAmount: D('100'),
    });
    expect(fixedGoal.goalTargetAmount.toFixed(2)).toBe('250.00');
    expect(fixedGoal.remainingToGoalAmount.toFixed(2)).toBe('150.00');
    expect(fixedGoal.goalProgressPct.toFixed(2)).toBe('40.00');

    const pctGoal = computeGoalDeficit({
      goalMode: 'percentage',
      targetWeightPct: D('30'),
      totalEquity: D('1000'),
      marketValue: D('200'),
      contributedAmount: D('180'),
    });
    expect(pctGoal.goalTargetAmount.toFixed(2)).toBe('300.00');
    expect(pctGoal.remainingToGoalAmount.toFixed(2)).toBe('100.00');

    // Explicit targetFixedAmount and missing cycleTargetAmount
    const explicitFixed = computeGoalDeficit({
      goalMode: 'fixed_cycle',
      targetWeightPct: D('25'),
      targetFixedAmount: D('400'),
      totalEquity: D('500'),
      marketValue: D('120'),
      contributedAmount: D('200'),
    });
    expect(explicitFixed.goalTargetAmount.toFixed(2)).toBe('400.00');
    expect(explicitFixed.remainingToGoalAmount.toFixed(2)).toBe('200.00');

    const emptyFixed = computeGoalDeficit({
      goalMode: 'fixed_cycle',
      targetWeightPct: D('25'),
      totalEquity: D('0'),
      marketValue: D('0'),
      contributedAmount: D('0'),
    });
    expect(emptyFixed.goalTargetAmount.toFixed(2)).toBe('0.00');
    expect(emptyFixed.goalProgressPct.toFixed(2)).toBe('0.00');
  });

  it('covers cashLedger withdrawals/sells, order-fallback cashflow/evolution, TWR/XIRR/IPCA/CDI/LOCF edge cases, and evaluator watchlist & challenge', () => {
    // Cash ledger with SELL_CREDIT and WITHDRAWAL
    const cashBal = computeCashBalance(
      [
        {
          id: 'l1',
          date: asCivilDate('2026-01-01'),
          type: 'DEPOSIT',
          amount: asDecimalString('200.00'),
        },
        {
          id: 'l2',
          date: asCivilDate('2026-01-02'),
          type: 'SELL_CREDIT',
          amount: asDecimalString('50.00'),
        },
        {
          id: 'l3',
          date: asCivilDate('2026-01-03'),
          type: 'WITHDRAWAL',
          amount: asDecimalString('30.00'),
        },
        {
          id: 'l4',
          date: asCivilDate('2026-02-01'),
          type: 'DEPOSIT',
          amount: asDecimalString('100.00'),
        },
      ],
      asCivilDate('2026-01-31'),
    );
    expect(cashBal.toFixed(2)).toBe('220.00');

    expect(
      computeNetExternalCashFlow(
        [
          {
            id: 'l1',
            date: asCivilDate('2026-01-01'),
            type: 'DEPOSIT',
            amount: asDecimalString('200.00'),
          },
          {
            id: 'l2',
            date: asCivilDate('2026-01-03'),
            type: 'WITHDRAWAL',
            amount: asDecimalString('30.00'),
          },
        ],
        [],
        asCivilDate('2026-01-31'),
      ).toFixed(2),
    ).toBe('170.00');

    // Empty cashLedger falls back to orders
    const ordersFallback = [
      {
        id: 'o1',
        assetId: asAssetId('a1'),
        date: asCivilDate('2026-01-05'),
        side: 'BUY' as const,
        qty: asDecimalString('10'),
        unitPrice: asDecimalString('10.00'),
        fees: asDecimalString('1.00'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH' as const,
      },
      {
        id: 'o2',
        assetId: asAssetId('a1'),
        date: asCivilDate('2026-02-05'),
        side: 'SELL' as const,
        qty: asDecimalString('2'),
        unitPrice: asDecimalString('15.00'),
        fees: asDecimalString('0.50'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH' as const,
      },
    ];
    expect(
      computeNetExternalCashFlow([], ordersFallback, asCivilDate('2026-03-01')).toFixed(2),
    ).toBe('71.50');
    const evoFallback = computeMonthlyEvolution({
      cashLedger: [],
      orders: ordersFallback,
      dividends: [],
      asOfDate: asCivilDate('2026-03-01'),
    });
    expect(evoFallback).toHaveLength(2);
    expect(evoFallback[1]!.netExternalContributedCumulative).toBe('71.50');

    // TWR empty & no-cashflow day 0
    expect(computeTWR([]).finalQuota.toFixed(2)).toBe('100.00');
    const twrInit = computeTWR([
      { date: asCivilDate('2026-01-01'), endValue: '100' },
      { date: asCivilDate('2026-01-02'), endValue: '105' },
    ]);
    expect(twrInit.totalReturn.times(100).toFixed(2)).toBe('5.00');

    // XIRR edge cases: <2 flows, 0% exact grid hit, negative return, no convergence
    expect(computeXIRR([{ date: asCivilDate('2026-01-01'), amount: '-100' }]).reason).toBe(
      'INVALID_CASH_FLOWS',
    );
    const zeroXirr = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '-100' },
      { date: asCivilDate('2026-01-01'), amount: '100' },
    ]);
    expect(zeroXirr.reason).toBe('OK');
    expect(zeroXirr.annualizedRate?.toFixed(4)).toBe('0.0000');

    const negXirr = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '-1000' },
      { date: asCivilDate('2026-01-01'), amount: '800' },
    ]);
    expect(negXirr.reason).toBe('OK');
    expect(negXirr.annualizedRate!.minus(D('-0.20')).abs().lt(D('1e-6'))).toBe(true);

    // Extreme growth > 10000%/yr -> NO_CONVERGENCE outside [-0.9999, 100]
    const extremeXirr = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '-1' },
      { date: asCivilDate('2026-01-01'), amount: '10000' },
    ]);
    expect(extremeXirr.reason).toBe('NO_CONVERGENCE');

    // Fisher invalid IPCA <= -1
    expect(() => computeRealReturnFisher('0.10', '-1')).toThrow(RangeError);

    // IPCA empty series and non-frozen month
    expect(accumulateIpcaSeries([], asCivilDate('2026-12-01')).isCurrentMonthFrozen).toBe(true);
    expect(
      accumulateIpcaSeries(
        [{ date: asCivilDate('2026-12-01'), value: asDecimalString('0.50') }],
        asCivilDate('2026-12-23'),
      ).isCurrentMonthFrozen,
    ).toBe(false);

    // CDI without startAfterDate
    const cdiNoStart = computeCdiBase100([
      { date: asCivilDate('2026-01-02'), value: asDecimalString('0.05') },
    ]);
    expect(cdiNoStart).toHaveLength(1);
    expect(cdiNoStart[0]!.base100.toFixed(4)).toBe('100.0500');

    // LOCF edge cases: inverted range & observation before startDate
    expect(
      carryForwardCivilDateSeries(
        [],
        asCivilDate('2026-05-05'),
        asCivilDate('2026-05-01'),
      ),
    ).toHaveLength(0);
    const locfPrior = carryForwardCivilDateSeries(
      [{ date: asCivilDate('2026-04-28'), value: D('9.00') }],
      asCivilDate('2026-05-01'),
      asCivilDate('2026-05-02'),
    );
    expect(locfPrior).toHaveLength(2);
    expect(locfPrior[0]!.isCarriedForward).toBe(true);

    // Evaluator with watchlist, fixed_cycle, challenge sessions, and missing market quotes
    const evalFull = portfolioEvaluator.evaluate({
      portfolio: {
        id: 'p-full',
        name: 'Full Eval',
        goalMode: 'fixed_cycle',
        cycleTargetAmount: asDecimalString('1000.00'),
        toleranceBandPct: asDecimalString('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-23T00:00:00Z',
      },
      assets: [
        {
          id: asAssetId('a-port'),
          ticker: asTickerSymbol('ITSA4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
          targetFixedAmount: asDecimalString('500.00'),
        },
        {
          id: asAssetId('a-watch'),
          ticker: asTickerSymbol('SAPR4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'watchlist',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
        },
      ],
      cashLedger: [],
      contributionSessions: [
        {
          id: 's1',
          date: asCivilDate('2026-01-10'),
          newCashInjected: asDecimalString('20.00'),
          cashDelta: asDecimalString('0.00'),
          orderIds: [],
          challengeCellIds: [1, 2],
        },
      ],
      orders: [
        {
          id: 'o-port',
          assetId: asAssetId('a-port'),
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: asDecimalString('10'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [],
      dividends: [],
      challenge: {
        enabled: true,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: [
          {
            id: 1,
            nominalValue: asDecimalString('1.00'),
            status: 'COMPLETED',
            actualAmount: asDecimalString('1.50'),
          },
          {
            id: 2,
            nominalValue: asDecimalString('2.00'),
            status: 'COMPLETED',
          },
          {
            id: 3,
            nominalValue: asDecimalString('3.00'),
            status: 'OPEN',
          },
        ],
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
    });

    expect(evalFull.positions).toHaveLength(1);
    expect(evalFull.watchlist).toHaveLength(1);
    expect(evalFull.summary.targetWeightWarning).toBe(true);
    expect(evalFull.challenge.completedCount).toBe(2);
    expect(evalFull.challenge.completedNominalTotal).toBe('3.00');
    expect(evalFull.challenge.completedActualTotal).toBe('3.50');
    expect(evalFull.challenge.minOpenCellValue).toBe('3.00');
    expect(evalFull.challenge.invariantSatisfied).toBe(true);
  });

  it('v1.1c-hardening: TWR end-of-day withdrawal, subperiod initialValue, DIVIDEND_CREDIT fallback, XIRR zero filter & CDI dedup', () => {
    // End-of-day withdrawal after +10% gain preserves +10% return without collapsing to 0
    const gainThenFullOut = computeTWR([
      { date: asCivilDate('2026-01-01'), endValue: '100.00', externalCashFlow: '100.00' },
      { date: asCivilDate('2026-01-02'), endValue: '0.00', externalCashFlow: '-110.00' },
    ]);
    expect(gainThenFullOut.totalReturn.times(100).toFixed(2)).toBe('10.00');
    expect(gainThenFullOut.finalQuota.toFixed(2)).toBe('110.00');

    // Loss + full withdrawal preserves -10% (quota 90.00, never 0.00)
    const lossThenFullOut = computeTWR([
      { date: asCivilDate('2026-01-01'), endValue: '100.00', externalCashFlow: '100.00' },
      { date: asCivilDate('2026-01-02'), endValue: '0.00', externalCashFlow: '-90.00' },
    ]);
    expect(lossThenFullOut.totalReturn.times(100).toFixed(2)).toBe('-10.00');
    expect(lossThenFullOut.finalQuota.toFixed(2)).toBe('90.00');

    // Subperiod with initialValue seeds prevEndValue before first point
    const subperiod = computeTWR(
      [{ date: asCivilDate('2026-02-01'), endValue: '105.00', externalCashFlow: '0' }],
      '100.00',
    );
    expect(subperiod.totalReturn.times(100).toFixed(2)).toBe('5.00');

    // DIVIDEND_CREDIT-only cashLedger MUST NOT suppress orders fallback
    const dividendOnlyLedger = [
      {
        id: 'd1',
        date: asCivilDate('2026-02-01'),
        type: 'DIVIDEND_CREDIT' as const,
        amount: asDecimalString('5.00'),
      },
    ];
    const orders = [
      {
        id: 'o1',
        assetId: asAssetId('a1'),
        date: asCivilDate('2026-01-05'),
        side: 'BUY' as const,
        qty: asDecimalString('10'),
        unitPrice: asDecimalString('10.00'),
        fees: asDecimalString('0.00'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH' as const,
      },
    ];
    expect(computeNetExternalCashFlow(dividendOnlyLedger, orders).toFixed(2)).toBe('100.00');
    const evo = computeMonthlyEvolution({
      cashLedger: dividendOnlyLedger,
      orders,
      dividends: [],
    });
    expect(evo[0]?.netExternalContributedCumulative).toBe('100.00');

    // XIRR ignores zero-amount flows so they cannot inflate horizonDays
    const xirrZeroFiltered = computeXIRR([
      { date: asCivilDate('2025-01-01'), amount: '0.00' },
      { date: asCivilDate('2026-01-01'), amount: '-100.00' },
      { date: asCivilDate('2026-01-10'), amount: '105.00' },
    ]);
    expect(xirrZeroFiltered.horizonDays).toBe(9);
    expect(xirrZeroFiltered.reason).toBe('HORIZON_UNDER_30_DAYS');

    // CDI Base 100 deduplicates repeated dates
    const cdiDedup = computeCdiBase100([
      { date: asCivilDate('2026-01-02'), value: asDecimalString('0.10') },
      { date: asCivilDate('2026-01-02'), value: asDecimalString('0.05') },
      { date: asCivilDate('2026-01-03'), value: asDecimalString('0.05') },
    ]);
    expect(cdiDedup).toHaveLength(2);
    expect(cdiDedup[1]!.base100.toFixed(6)).toBe('100.100025');
  });

  it('v1.1c-hardening: challenge invariant excludes internal INVESTMENT_CASH <-> INVESTMENT_CASH transfers', () => {
    const evalState = portfolioEvaluator.evaluate({
      portfolio: {
        id: 'p-int-trf',
        name: 'Internal Transfer Test',
        goalMode: 'percentage',
        toleranceBandPct: asDecimalString('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-23T00:00:00Z',
      },
      assets: [],
      cashLedger: [
        {
          id: 'real-dep',
          date: asCivilDate('2026-01-01'),
          type: 'DEPOSIT',
          amount: asDecimalString('10.00'),
          piggyBankId: 'cash-a',
        },
        {
          id: 'xfer-out',
          date: asCivilDate('2026-01-02'),
          type: 'WITHDRAWAL',
          amount: asDecimalString('10.00'),
          piggyBankId: 'cash-a',
          linkedTransferId: 'int-1',
        },
        {
          id: 'xfer-in',
          date: asCivilDate('2026-01-02'),
          type: 'DEPOSIT',
          amount: asDecimalString('10.00'),
          piggyBankId: 'cash-b',
          linkedTransferId: 'int-1',
        },
      ],
      contributionSessions: [],
      orders: [],
      corporateActions: [],
      dividends: [],
      challenge: {
        enabled: true,
        preset: 'custom',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: [
          {
            id: 1,
            nominalValue: asDecimalString('15.00'), // > real R$ 10.00 deposit (only satisfied if internal pair were double-counted!)
            status: 'COMPLETED',
          },
        ],
      },
      customGoals: [],
      piggyBanks: [
        {
          id: 'cash-a',
          name: 'Cash A',
          scope: 'INVESTMENT_CASH',
          category: 'INVESTMENT_RESERVE',
          isDefaultInvestmentCash: true,
          allowTemporaryOverdraft: false,
          archived: false,
        },
        {
          id: 'cash-b',
          name: 'Cash B',
          scope: 'INVESTMENT_CASH',
          category: 'INVESTMENT_RESERVE',
          allowTemporaryOverdraft: false,
          archived: false,
        },
      ],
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
    });

    expect(evalState.challenge.invariantSatisfied).toBe(false);
  });
});
