import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type PortfolioState,
} from '@/lib/domain/types';
import {
  computeDividendWithholding2026,
  computeJcpWithholding,
  computeMonthlyTaxSummaries,
  evaluateTaxLedger,
} from '@/lib/finance/tax';

describe('Brazilian IRPF 2026 Tax Engine (Official Spec Tests #25–#27 + Edge Cases)', () => {
  it('#25 stock swing <= R$ 20k is exempt WITHOUT consuming carry-forward loss; > R$ 20k taxes 15% after offsetting loss', () => {
    const summaries = evaluateTaxLedger(
      [
        // Month 1: R$ 15,000 <= R$ 20,000 -> exempt, R$ 1,000 loss MUST remain untouched
        {
          date: asCivilDate('2026-01-15'),
          assetClass: 'STOCK',
          isDayTrade: false,
          grossSales: '15000.00',
          netGain: '3000.00',
        },
        // Month 2: R$ 25,000 > R$ 20,000 -> taxable, offsets R$ 1,000 loss => base 3,000 * 15% = 450
        {
          date: asCivilDate('2026-02-20'),
          assetClass: 'STOCK',
          isDayTrade: false,
          grossSales: '25000.00',
          netGain: '4000.00',
        },
      ],
      {
        initialCarryForwardLosses: {
          COMMON_SWING: '1000.00',
        },
      },
    );

    expect(summaries).toHaveLength(2);

    const jan = summaries[0]!;
    expect(jan.month).toBe('2026-01');
    expect(jan.bucket).toBe('COMMON_SWING');
    expect(jan.isExempt).toBe(true);
    expect(jan.lossConsumed).toBe('0.00');
    expect(jan.carryForwardLossEnd).toBe('1000.00');
    expect(jan.taxDue).toBe('0.00');
    expect(jan.darfPayableNow).toBe('0.00');

    const feb = summaries[1]!;
    expect(feb.month).toBe('2026-02');
    expect(feb.isExempt).toBe(false);
    expect(feb.lossConsumed).toBe('1000.00');
    expect(feb.carryForwardLossEnd).toBe('0.00');
    expect(feb.taxableBase).toBe('3000.00');
    expect(feb.taxDue).toBe('450.00');
    expect(feb.darfPayableNow).toBe('450.00');
    expect(feb.darfCode).toBe('6015');
  });

  it('#26 no R$ 20k exemption for NASD11/FIIs; cross-offsets NASD11 x ITSA4 in Bucket 1 while isolating MXRF11 in Bucket 3', () => {
    const summaries = evaluateTaxLedger([
      // NASD11 ETF gain (under 20k, NOT exempt!)
      {
        date: asCivilDate('2026-03-10'),
        assetClass: 'ETF',
        isDayTrade: false,
        grossSales: '5000.00',
        netGain: '1000.00',
      },
      // ITSA4 Stock loss -> Bucket 1 cross-offsets NASD11 gain (+1000 - 600 = +400)
      {
        date: asCivilDate('2026-03-12'),
        assetClass: 'STOCK',
        isDayTrade: false,
        grossSales: '4000.00',
        netGain: '-600.00',
      },
      // MXRF11 FII loss -> Bucket 3 isolated, CANNOT offset Bucket 1!
      {
        date: asCivilDate('2026-03-15'),
        assetClass: 'FII',
        isDayTrade: false,
        grossSales: '3000.00',
        netGain: '-500.00',
      },
      // Month 2: MXRF11 FII gain (+800) offsets ONLY Bucket 3 loss (-500) -> base 300 * 20% = 60
      {
        date: asCivilDate('2026-04-10'),
        assetClass: 'FII',
        isDayTrade: false,
        grossSales: '4000.00',
        netGain: '800.00',
      },
    ]);

    const marCommon = summaries.find(
      (s) => s.month === '2026-03' && s.bucket === 'COMMON_SWING',
    )!;
    const marFii = summaries.find(
      (s) => s.month === '2026-03' && s.bucket === 'FII',
    )!;
    const aprFii = summaries.find(
      (s) => s.month === '2026-04' && s.bucket === 'FII',
    )!;

    expect(marCommon.isExempt).toBe(false);
    expect(marCommon.taxableBase).toBe('400.00');
    expect(marCommon.taxDue).toBe('60.00'); // 15% of 400

    expect(marFii.isExempt).toBe(false);
    expect(marFii.carryForwardLossEnd).toBe('500.00');
    expect(marFii.taxDue).toBe('0.00');

    expect(aprFii.lossConsumed).toBe('500.00');
    expect(aprFii.carryForwardLossEnd).toBe('0.00');
    expect(aprFii.taxableBase).toBe('300.00');
    expect(aprFii.taxDue).toBe('60.00'); // 20% of 300
  });

  it('#27 DARF 6015 minimum R$ 10.00 accumulates tax < R$ 10 into next month without penalty', () => {
    const summaries = evaluateTaxLedger([
      // Month 1: FII gain R$ 30 -> 20% tax = R$ 6.00 (< R$ 10 -> carries forward)
      {
        date: asCivilDate('2026-05-10'),
        assetClass: 'FII',
        isDayTrade: false,
        grossSales: '1000.00',
        netGain: '30.00',
      },
      // Month 2: FII gain R$ 35 -> 20% tax = R$ 7.00; 6.00 + 7.00 = 13.00 >= 10.00 -> payable now
      {
        date: asCivilDate('2026-06-10'),
        assetClass: 'FII',
        isDayTrade: false,
        grossSales: '1000.00',
        netGain: '35.00',
      },
    ]);

    expect(summaries).toHaveLength(2);
    expect(summaries[0]!.taxDue).toBe('6.00');
    expect(summaries[0]!.darfAccumulatedIn).toBe('0.00');
    expect(summaries[0]!.darfPayableNow).toBe('0.00');
    expect(summaries[0]!.darfCarryForwardOut).toBe('6.00');
    expect(summaries[0]!.darfCode).toBe('6015');

    expect(summaries[1]!.taxDue).toBe('7.00');
    expect(summaries[1]!.darfAccumulatedIn).toBe('6.00');
    expect(summaries[1]!.darfPayableNow).toBe('13.00');
    expect(summaries[1]!.darfCarryForwardOut).toBe('0.00');
  });

  it('extracts Day Trade, Swing Trade, and excess FII amortization end-to-end from PortfolioState + 2026 withholding helpers', () => {
    const stockId = asAssetId('asset-itsa4');
    const fiiId = asAssetId('asset-gare11');

    const state: PortfolioState = {
      portfolio: {
        id: 'tax-p1',
        name: 'Tax Portfolio',
        goalMode: 'percentage',
        toleranceBandPct: asDecimalString('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-23T00:00:00Z',
      },
      assets: [
        {
          id: stockId,
          ticker: asTickerSymbol('ITSA4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
        },
        {
          id: fiiId,
          ticker: asTickerSymbol('GARE11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_BRICK',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        // Day Trade on ITSA4: buy 100 @ 10, sell 100 @ 12 same day -> gain 200 (20% = 40)
        {
          id: 'dt-buy',
          assetId: stockId,
          date: asCivilDate('2026-07-10'),
          side: 'BUY',
          qty: asDecimalString('100'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'dt-sell',
          assetId: stockId,
          date: asCivilDate('2026-07-10'),
          side: 'SELL',
          qty: asDecimalString('100'),
          unitPrice: asDecimalString('12.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // FII buy 10 @ 10 -> excess amortization 150 -> gain 50 (20% = 10)
        {
          id: 'fii-buy',
          assetId: fiiId,
          date: asCivilDate('2026-07-01'),
          side: 'BUY',
          qty: asDecimalString('10'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [
        {
          id: 'fii-amort',
          assetId: fiiId,
          date: asCivilDate('2026-07-20'),
          type: 'AMORTIZATION',
          factor: asDecimalString('1'),
          cashAmount: asDecimalString('150.00'),
        },
      ],
      dividends: [],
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

    const summaries = computeMonthlyTaxSummaries(state);
    const dt = summaries.find((s) => s.bucket === 'DAY_TRADE')!;
    const fii = summaries.find((s) => s.bucket === 'FII')!;

    expect(dt.taxableBase).toBe('200.00');
    expect(dt.taxDue).toBe('40.00');
    expect(dt.darfPayableNow).toBe('40.00');

    expect(fii.taxableBase).toBe('50.00');
    expect(fii.taxDue).toBe('10.00');
    expect(fii.darfPayableNow).toBe('10.00');

    // JCP withholding LC 224/2025
    expect(computeJcpWithholding('100.00', asCivilDate('2025-12-31'))).toEqual({
      taxRate: '0.15',
      withholdingTax: '15.00',
      netAmount: '85.00',
    });
    expect(computeJcpWithholding('100.00', asCivilDate('2026-01-01'))).toEqual({
      taxRate: '0.175',
      withholdingTax: '17.50',
      netAmount: '82.50',
    });

    // Dividend withholding Lei 15.270/2025
    expect(computeDividendWithholding2026('50000.00')).toEqual({
      isExempt: true,
      withholdingTax: '0.00',
      netAmount: '50000.00',
    });
    expect(computeDividendWithholding2026('60000.00')).toEqual({
      isExempt: false,
      withholdingTax: '6000.00',
      netAmount: '54000.00',
    });
  });

  it('covers empty ledger, mixed exempt-stock + taxable-ETF month, mixed Day Trade + swing, and corporate actions during tax replay', () => {
    expect(evaluateTaxLedger([])).toEqual([]);

    // Same month: stock swing <= 20k with gain (exempt) + ETF gain (taxable, offsets prior COMMON_SWING loss)
    const mixedGain = evaluateTaxLedger(
      [
        {
          date: asCivilDate('2026-08-05'),
          assetClass: 'STOCK',
          isDayTrade: false,
          grossSales: '10000.00',
          netGain: '2000.00',
        },
        {
          date: asCivilDate('2026-08-10'),
          assetClass: 'ETF',
          isDayTrade: false,
          grossSales: '5000.00',
          netGain: '500.00',
        },
        // Next month: exempt stock gain + ETF loss (adds to COMMON_SWING loss pool)
        {
          date: asCivilDate('2026-09-05'),
          assetClass: 'STOCK',
          isDayTrade: false,
          grossSales: '8000.00',
          netGain: '1500.00',
        },
        {
          date: asCivilDate('2026-09-10'),
          assetClass: 'ETF',
          isDayTrade: false,
          grossSales: '3000.00',
          netGain: '-400.00',
        },
        // Day trade loss then Day trade gain
        {
          date: asCivilDate('2026-08-15'),
          assetClass: 'STOCK',
          isDayTrade: true,
          grossSales: '1000.00',
          netGain: '-100.00',
        },
        {
          date: asCivilDate('2026-09-15'),
          assetClass: 'STOCK',
          isDayTrade: true,
          grossSales: '2000.00',
          netGain: '300.00',
        },
      ],
      {
        asOfDate: asCivilDate('2026-10-01'),
        initialCarryForwardLosses: { COMMON_SWING: '200.00' },
      },
    );

    const augCommon = mixedGain.find(
      (s) => s.month === '2026-08' && s.bucket === 'COMMON_SWING',
    )!;
    expect(augCommon.isExempt).toBe(false);
    expect(augCommon.lossConsumed).toBe('200.00');
    expect(augCommon.taxableBase).toBe('300.00'); // Only ETF 500 - 200 loss; stock 2000 exempt!
    expect(augCommon.taxDue).toBe('45.00');

    const sepCommon = mixedGain.find(
      (s) => s.month === '2026-09' && s.bucket === 'COMMON_SWING',
    )!;
    expect(sepCommon.carryForwardLossEnd).toBe('400.00');
    expect(sepCommon.taxDue).toBe('0.00');

    const sepDt = mixedGain.find(
      (s) => s.month === '2026-09' && s.bucket === 'DAY_TRADE',
    )!;
    expect(sepDt.lossConsumed).toBe('100.00');
    expect(sepDt.taxableBase).toBe('200.00');
    expect(sepDt.taxDue).toBe('40.00');

    // End-to-end PortfolioState replay with SPLIT, REVERSE_SPLIT, BONUS, TICKER_CHANGE, normal AMORT, and mixed Day Trade + swing sell/buy
    const assetA = asAssetId('a-stock');
    const assetFii = asAssetId('a-fii');
    const fullState: PortfolioState = {
      portfolio: {
        id: 'tax-replay',
        name: 'Tax Replay',
        goalMode: 'percentage',
        toleranceBandPct: asDecimalString('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-23T00:00:00Z',
      },
      assets: [
        {
          id: assetA,
          ticker: asTickerSymbol('CPLE6'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
        },
        {
          id: assetFii,
          ticker: asTickerSymbol('MXRF11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('50'),
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        // Buy 100 @ 10 = 1000
        {
          id: 'o1',
          assetId: assetA,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: asDecimalString('100'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // Same day mixed Day Trade (buy 20 @ 10, sell 50 @ 12 -> 20 DT + 30 swing)
        {
          id: 'o2',
          assetId: assetA,
          date: asCivilDate('2026-05-10'),
          side: 'BUY',
          qty: asDecimalString('20'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o3',
          assetId: assetA,
          date: asCivilDate('2026-05-10'),
          side: 'SELL',
          qty: asDecimalString('50'),
          unitPrice: asDecimalString('12.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // Same day mixed Day Trade with excess buy (buy 30 @ 11, sell 10 @ 12 -> 10 DT + 20 swing buy)
        {
          id: 'o4',
          assetId: assetA,
          date: asCivilDate('2026-06-10'),
          side: 'BUY',
          qty: asDecimalString('30'),
          unitPrice: asDecimalString('11.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o5',
          assetId: assetA,
          date: asCivilDate('2026-06-10'),
          side: 'SELL',
          qty: asDecimalString('10'),
          unitPrice: asDecimalString('12.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // Regular FII buy -> normal amort -> full sell
        {
          id: 'f1',
          assetId: assetFii,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: asDecimalString('100'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'f2',
          assetId: assetFii,
          date: asCivilDate('2026-07-10'),
          side: 'SELL',
          qty: asDecimalString('100'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [
        {
          id: 'ca1',
          assetId: assetA,
          date: asCivilDate('2026-02-01'),
          type: 'SPLIT',
          factor: asDecimalString('2'),
        },
        {
          id: 'ca2',
          assetId: assetA,
          date: asCivilDate('2026-02-15'),
          type: 'REVERSE_SPLIT',
          factor: asDecimalString('0.5'),
        },
        {
          id: 'ca3',
          assetId: assetA,
          date: asCivilDate('2026-03-01'),
          type: 'BONUS',
          factor: asDecimalString('0.1'),
          attributedUnitCost: asDecimalString('10.00'),
        },
        {
          id: 'ca4',
          assetId: assetA,
          date: asCivilDate('2026-04-01'),
          type: 'TICKER_CHANGE',
          factor: asDecimalString('2'),
          newTicker: asTickerSymbol('CPLE3'),
        },
        {
          id: 'ca5',
          assetId: assetFii,
          date: asCivilDate('2026-03-10'),
          type: 'AMORTIZATION',
          factor: asDecimalString('1'),
          unitCashAmount: asDecimalString('1.00'),
        },
      ],
      dividends: [],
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

    const replaySummaries = computeMonthlyTaxSummaries(fullState, {
      asOfDate: asCivilDate('2026-12-31'),
    });
    // FII bought at 1000, amortized 100 -> cost 900, sold for 1000 -> gain 100 -> 20% = 20.00
    const julFii = replaySummaries.find(
      (s) => s.month === '2026-07' && s.bucket === 'FII',
    )!;
    expect(julFii.taxableBase).toBe('100.00');
    expect(julFii.taxDue).toBe('20.00');
    expect(
      replaySummaries.some(
        (s) => s.month === '2026-05' && s.bucket === 'DAY_TRADE',
      ),
    ).toBe(true);
    expect(
      replaySummaries.some(
        (s) => s.month === '2026-06' && s.bucket === 'DAY_TRADE',
      ),
    ).toBe(true);

    // Stock-only loss month accumulates in COMMON_SWING even under R$ 20k
    const lossOnly = evaluateTaxLedger([
      {
        date: asCivilDate('2026-10-10'),
        assetClass: 'STOCK',
        isDayTrade: false,
        grossSales: '5000.00',
        netGain: '-750.00',
      },
    ]);
    expect(lossOnly[0]!.carryForwardLossEnd).toBe('750.00');
    expect(lossOnly[0]!.taxDue).toBe('0.00');

    // Idle asset + partial swing sell + two corporate actions on same day
    const idleId = asAssetId('a-idle');
    const partialId = asAssetId('a-partial');
    const partialState: PortfolioState = {
      ...fullState,
      assets: [
        {
          id: idleId,
          ticker: asTickerSymbol('IDLE4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'watchlist',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('0'),
        },
        {
          id: partialId,
          ticker: asTickerSymbol('PART4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: asDecimalString('100'),
        },
      ],
      orders: [
        {
          id: 'p-buy',
          assetId: partialId,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: asDecimalString('100'),
          unitPrice: asDecimalString('10.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'p-sell-partial',
          assetId: partialId,
          date: asCivilDate('2026-02-10'),
          side: 'SELL',
          qty: asDecimalString('40'),
          unitPrice: asDecimalString('15.00'),
          fees: asDecimalString('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [
        {
          id: 'same-day-amort',
          assetId: partialId,
          date: asCivilDate('2026-01-15'),
          type: 'AMORTIZATION',
          factor: asDecimalString('1'),
          cashAmount: asDecimalString('10.00'),
          sequence: 2,
        },
        {
          id: 'same-day-split',
          assetId: partialId,
          date: asCivilDate('2026-01-15'),
          type: 'SPLIT',
          factor: asDecimalString('2'),
          sequence: 1,
        },
      ],
    };
    const partialSummaries = computeMonthlyTaxSummaries(partialState);
    expect(partialSummaries).toHaveLength(1);
    expect(partialSummaries[0]!.isExempt).toBe(true);
  });

  it('v1.1c-hardening: consolidates R$ 10.00 DARF 6015 floor across 3 buckets while isolating lossPool', () => {
    // Same month: COMMON_SWING tax 6.00 + FII tax 5.00 = 11.00 >= 10.00 -> BOTH payable now!
    const payableTogether = evaluateTaxLedger([
      {
        date: asCivilDate('2026-08-10'),
        assetClass: 'ETF',
        isDayTrade: false,
        grossSales: '1000.00',
        netGain: '40.00', // 15% = 6.00
      },
      {
        date: asCivilDate('2026-08-15'),
        assetClass: 'FII',
        isDayTrade: false,
        grossSales: '1000.00',
        netGain: '25.00', // 20% = 5.00
      },
    ]);
    const augCommon = payableTogether.find((s) => s.bucket === 'COMMON_SWING')!;
    const augFii = payableTogether.find((s) => s.bucket === 'FII')!;
    expect(augCommon.taxDue).toBe('6.00');
    expect(augCommon.darfPayableNow).toBe('6.00');
    expect(augCommon.darfCarryForwardOut).toBe('0.00');
    expect(augFii.taxDue).toBe('5.00');
    expect(augFii.darfPayableNow).toBe('5.00');
    expect(augFii.darfCarryForwardOut).toBe('0.00');

    // Sum < 10.00 carries forward per bucket, then settles together (including inactive bucket carry-forward)
    const deferredThenSettled = evaluateTaxLedger([
      {
        date: asCivilDate('2026-09-10'),
        assetClass: 'ETF',
        isDayTrade: false,
        grossSales: '1000.00',
        netGain: '20.00', // 15% = 3.00
      },
      {
        date: asCivilDate('2026-09-15'),
        assetClass: 'FII',
        isDayTrade: false,
        grossSales: '1000.00',
        netGain: '20.00', // 20% = 4.00 (total 7.00 < 10.00)
      },
      {
        date: asCivilDate('2026-10-15'),
        assetClass: 'STOCK',
        isDayTrade: true,
        grossSales: '1000.00',
        netGain: '20.00', // 20% = 4.00 (total across 3 buckets: 3+4+4 = 11.00 >= 10.00)
      },
    ]);
    const sepCommon = deferredThenSettled.find((s) => s.month === '2026-09' && s.bucket === 'COMMON_SWING')!;
    const sepFii = deferredThenSettled.find((s) => s.month === '2026-09' && s.bucket === 'FII')!;
    expect(sepCommon.darfPayableNow).toBe('0.00');
    expect(sepCommon.darfCarryForwardOut).toBe('3.00');
    expect(sepFii.darfPayableNow).toBe('0.00');
    expect(sepFii.darfCarryForwardOut).toBe('4.00');

    const octTotal = deferredThenSettled
      .filter((s) => s.month === '2026-10')
      .reduce((acc, s) => acc + Number(s.darfPayableNow), 0);
    expect(octTotal).toBe(11);
  });
});
