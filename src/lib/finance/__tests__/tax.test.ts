import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type DecimalString,
  type PortfolioState,
} from '@/lib/domain/types';
import {
  computeBensEDireitos,
  computeDividendWithholding2026,
  computeJcpWithholding,
  computeMonthlyTaxSummaries,
  evaluateDividendTaxAlerts,
  evaluateFullTaxReport,
  evaluateTaxLedger,
} from '@/lib/finance/tax';

const d = (value: string): DecimalString => value as DecimalString;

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

describe('Segregação estrita dos 4 domínios tributários (v1.2a)', () => {
  it('FIXED_INCOME e FUND vão para WITHHELD_SOURCE, nunca contaminam DARF 6015', () => {
    const summaries = evaluateTaxLedger([
      {
        date: asCivilDate('2026-02-10'),
        assetClass: 'FIXED_INCOME',
        isDayTrade: false,
        grossSales: '10000.00',
        netGain: '500.00',
      },
      {
        date: asCivilDate('2026-02-15'),
        assetClass: 'FUND',
        isDayTrade: false,
        grossSales: '20000.00',
        netGain: '800.00',
      },
    ]);
    const wh = summaries.filter((s) => s.bucket === 'WITHHELD_SOURCE');
    expect(wh).toHaveLength(1);
    for (const s of wh) {
      expect(s.darfCode).toBeNull();
      expect(s.taxDue).toBe('0.00');
      expect(s.darfPayableNow).toBe('0.00');
      expect(s.grossSales).toBe(d('30000.00')); // 10000 + 20000
      expect(s.netGainBeforeLossOffset).toBe(d('1300.00')); // 500 + 800
    }
    // Nenhum bucket de DARF 6015 deve existir.
    expect(
      summaries.some((s) => s.bucket === 'COMMON_SWING' || s.bucket === 'DAY_TRADE' || s.bucket === 'FII'),
    ).toBe(false);
  });

  it('CRYPTO_BR (Brasil): isenção <= R$ 35.000/mês, 15% acima, DARF 4600, isolado de B3', () => {
    // Abaixo do limite: isento.
    const below = evaluateTaxLedger([
      {
        date: asCivilDate('2026-03-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '30000.00',
        netGain: '4000.00',
        custodyJurisdiction: 'BR_EXCHANGE',
      },
    ]);
    const crBelow = below.find((s) => s.bucket === 'CRYPTO_BR')!;
    expect(crBelow.darfCode).toBe('4600');
    expect(crBelow.isExempt).toBe(true);
    expect(crBelow.taxDue).toBe('0.00');

    // Acima do limite: 15% sobre o ganho.
    const above = evaluateTaxLedger([
      {
        date: asCivilDate('2026-03-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '40000.00',
        netGain: '4000.00',
        custodyJurisdiction: 'BR_EXCHANGE',
      },
    ]);
    const crAbove = above.find((s) => s.bucket === 'CRYPTO_BR')!;
    expect(crAbove.darfCode).toBe('4600');
    expect(crAbove.isExempt).toBe(false);
    expect(crAbove.taxDue).toBe(d('600.00')); // 15% de 4000

    // Prejuízo de cripto NÃO compensa com Ações (mesmo mês, bucket separado).
    const mixed = evaluateTaxLedger([
      {
        date: asCivilDate('2026-04-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '10000.00',
        netGain: '-2000.00',
        custodyJurisdiction: 'BR_EXCHANGE',
      },
      {
        date: asCivilDate('2026-04-12'),
        assetClass: 'STOCK',
        isDayTrade: false,
        grossSales: '5000.00',
        netGain: '3000.00',
      },
    ]);
    const cr = mixed.find((s) => s.bucket === 'CRYPTO_BR')!;
    const cs = mixed.find((s) => s.bucket === 'COMMON_SWING')!;
    expect(cr.carryForwardLossEnd).toBe(d('2000.00')); // prejuízo fica no CRYPTO_BR
    expect(cs.lossConsumed).toBe(d('0.00')); // ações não consomem prejuízo de cripto
  });

  it('OFFSHORE_ANNUAL: INTERNATIONAL e CRYPTO com FOREIGN_EXCHANGE, 15% anual, darfCode null', () => {
    const summaries = evaluateTaxLedger([
      {
        date: asCivilDate('2026-05-10'),
        assetClass: 'INTERNATIONAL',
        isDayTrade: false,
        grossSales: '50000.00',
        netGain: '10000.00',
        custodyJurisdiction: 'FOREIGN_EXCHANGE',
      },
      {
        date: asCivilDate('2027-08-20'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '60000.00',
        netGain: '12000.00',
        custodyJurisdiction: 'FOREIGN_EXCHANGE',
      },
    ]);
    const off = summaries.filter((s) => s.bucket === 'OFFSHORE_ANNUAL');
    expect(off).toHaveLength(2);
    for (const s of off) {
      expect(s.darfCode).toBeNull(); // recolhido na DAA
    }
    // Verifica valores individuais por ano.
    const off2026 = off.find((s) => s.month === '2026')!;
    expect(off2026.netGainBeforeLossOffset).toBe(d('10000.00'));
    expect(off2026.taxDue).toBe(d('1500.00')); // 15% de 10000
    const off2027 = off.find((s) => s.month === '2027')!;
    expect(off2027.netGainBeforeLossOffset).toBe(d('12000.00'));
    expect(off2027.taxDue).toBe(d('1800.00')); // 15% de 12000
  });

  it('CRYPTO com SELF_CUSTODY vai para CRYPTO_BR (não é FOREIGN_EXCHANGE)', () => {
    const summaries = evaluateTaxLedger([
      {
        date: asCivilDate('2026-06-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '35000.00',
        netGain: '1000.00',
        custodyJurisdiction: 'SELF_CUSTODY',
      },
    ]);
    const cr = summaries.find((s) => s.bucket === 'CRYPTO_BR')!;
    expect(cr.darfCode).toBe('4600');
    expect(cr.isExempt).toBe(true); // exatamente 35000 -> isento
  });
});

describe('computeBensEDireitos (v1.2a)', () => {
  it('posição em 31/12/YYYY, exclui qty <= 0, CNPJ de fundo, fxRateToBrl em USD', () => {
    const stockId = asAssetId('a-stock');
    const fundId = asAssetId('a-fund');
    const usdId = asAssetId('a-usd');
    const zeroId = asAssetId('a-zero');

    const state: PortfolioState = {
      portfolio: {
        id: 'be-1',
        name: 'BE',
        goalMode: 'percentage',
        toleranceBandPct: d('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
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
          targetWeightPct: d('50'),
          currency: 'BRL',
        },
        {
          id: fundId,
          ticker: asTickerSymbol('FUND11'),
          tickerHistory: [],
          assetClass: 'FUND',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('50'),
          currency: 'BRL',
          fundSpec: { cnpj: '00.000.000/0001-99', fundTaxRegime: 'LONG_TERM', hasComeCotas: false },
        },
        {
          id: usdId,
          ticker: asTickerSymbol('MEX34'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_GROWTH',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('0'),
          currency: 'USD',
        },
        {
          id: zeroId,
          ticker: asTickerSymbol('ZERO4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('0'),
          currency: 'BRL',
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        // ITSA4: compra 100 @ 10 em 2026-01, vende 40 em 2026-06 -> qty 60
        {
          id: 'o1',
          assetId: stockId,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: d('100'),
          unitPrice: d('10.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o2',
          assetId: stockId,
          date: asCivilDate('2026-06-01'),
          side: 'SELL',
          qty: d('40'),
          unitPrice: d('12.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // FUND11: compra 50 @ 100 com CNPJ
        {
          id: 'o3',
          assetId: fundId,
          date: asCivilDate('2026-02-01'),
          side: 'BUY',
          qty: d('50'),
          unitPrice: d('100.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // MEX34 (USD): compra 10 @ 20 com fxRate 5.00 -> custo 1000 BRL
        {
          id: 'o4',
          assetId: usdId,
          date: asCivilDate('2026-03-01'),
          side: 'BUY',
          qty: d('10'),
          unitPrice: d('20.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
          currency: 'USD',
          fxRateToBrl: d('5.00'),
        },
        // ZERO4: compra e vende tudo -> qty 0, deve ser excluída
        {
          id: 'o5',
          assetId: zeroId,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: d('10'),
          unitPrice: d('5.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o6',
          assetId: zeroId,
          date: asCivilDate('2026-02-01'),
          side: 'SELL',
          qty: d('10'),
          unitPrice: d('6.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [],
      dividends: [],
      challenge: { enabled: false, preset: '60_aportes', cycleNumber: 1, enforceFloorRule: true, cells: [] },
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

    const items = computeBensEDireitos(state, 2026);
    const byTicker = new Map(items.map((i) => [i.ticker, i]));

    expect(byTicker.has(asTickerSymbol('ZERO4'))).toBe(false); // qty zerada excluída

    const itsa4 = byTicker.get(asTickerSymbol('ITSA4'))!;
    expect(itsa4.qty).toBe(d('60.00'));
    expect(itsa4.averagePrice).toBe(d('10.00'));
    expect(itsa4.fiscalCostBasisBrl).toBe(d('600.00')); // 60 * 10
    expect(itsa4.assetClass).toBe('STOCK');
    expect(itsa4.currency).toBe('BRL');
    expect(itsa4.discriminationText).toContain('ITSA4');
    expect(itsa4.discriminationText).toContain('2026-12-31');

    const fund11 = byTicker.get(asTickerSymbol('FUND11'))!;
    expect(fund11.qty).toBe(d('50.00'));
    expect(fund11.cnpj).toBe('00.000.000/0001-99');
    expect(fund11.assetClass).toBe('FUND');
    expect(fund11.fiscalCostBasisBrl).toBe(d('5000.00'));

    const mex34 = byTicker.get(asTickerSymbol('MEX34'))!;
    expect(mex34.qty).toBe(d('10.00'));
    expect(mex34.currency).toBe('USD');
    expect(mex34.fiscalCostBasisBrl).toBe(d('1000.00')); // 10 * 20 * 5.00
    expect(mex34.averagePrice).toBe(d('100.00')); // 1000/10
  });

  it('M1: CRYPTO com quantidade em satoshis preserva ate 8 casas em qty e discriminationText', () => {
    const cryptoId = asAssetId('a-crypto');
    const state: PortfolioState = {
      portfolio: {
        id: 'be-m1',
        name: 'BE M1',
        goalMode: 'percentage',
        toleranceBandPct: d('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      },
      assets: [
        {
          id: cryptoId,
          ticker: asTickerSymbol('SHIB'),
          tickerHistory: [],
          assetClass: 'CRYPTO',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
          currency: 'BRL',
        },
        {
          id: asAssetId('a-doge'),
          ticker: asTickerSymbol('DOGE'),
          tickerHistory: [],
          assetClass: 'CRYPTO',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
          currency: 'BRL',
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        // SHIB: 0.0025 (2500 satoshis) - nao deve truncar para '0.00'
        {
          id: 'o1',
          assetId: cryptoId,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: d('0.0025'),
          unitPrice: d('0.000025'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        // DOGE: 0.00001234 - sinais de 5-8 casas devem ser preservados
        {
          id: 'o2',
          assetId: asAssetId('a-doge'),
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: d('0.00001234'),
          unitPrice: d('0.10'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [],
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

    const items = computeBensEDireitos(state, 2026);
    const byTicker = new Map(items.map((i) => [i.ticker, i]));

    const shib = byTicker.get(asTickerSymbol('SHIB'))!;
    expect(shib.assetClass).toBe('CRYPTO');
    // 0.0025 preservado com ate 8 casas (nao '0.00' nem truncado a 4).
    expect(shib.qty).toBe(d('0.00250000'));
    expect(shib.discriminationText).toContain('Quantidade: 0.00250000');

    const doge = byTicker.get(asTickerSymbol('DOGE'))!;
    expect(doge.qty).toBe(d('0.00001234'));
    expect(doge.discriminationText).toContain('Quantidade: 0.00001234');
  });
});

describe('evaluateDividendTaxAlerts (v1.2a)', () => {
  const dividendState = (dividends: PortfolioState['dividends']): PortfolioState => ({
    portfolio: {
      id: 'da-1',
      name: 'DA',
      goalMode: 'percentage',
      toleranceBandPct: d('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    },
    assets: [
      {
        id: asAssetId('a-bank'),
        ticker: asTickerSymbol('BANK4'),
        tickerHistory: [],
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'STOCK_DIVIDEND',
        valuationRule: { type: 'DCA_ONLY' },
        targetWeightPct: d('50'),
        currency: 'BRL',
      },
    ],
    cashLedger: [],
    contributionSessions: [],
    orders: [],
    corporateActions: [],
    dividends,
    challenge: { enabled: false, preset: '60_aportes', cycleNumber: 1, enforceFloorRule: true, cells: [] },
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

  it('JCP 2026 aplica alíquota 17.5% e emite JCP_WITHHOLDING_2026', () => {
    const state = dividendState([
      {
        id: 'd1',
        assetId: asAssetId('a-bank'),
        exDate: asCivilDate('2026-01-05'),
        payDate: asCivilDate('2026-01-20'),
        type: 'JCP',
        grossAmount: d('100.00'),
        withholdingTax: d('17.50'),
        netAmount: d('82.50'),
        taxRate: d('0.175'),
      },
    ]);
    const summary = evaluateDividendTaxAlerts(state, 2026);
    expect(summary.jcpGrossTotal).toBe(d('100.00'));
    expect(summary.jcpWithholdingTotal).toBe(d('17.50'));
    expect(summary.jcpNetTotal).toBe(d('82.50'));
    expect(summary.alerts.some((a) => a.kind === 'JCP_WITHHOLDING_2026')).toBe(true);
    expect(summary.alerts.find((a) => a.kind === 'JCP_WITHHOLDING_2026')!.taxRate).toBe(d('0.175'));
  });

  it('JCP 2025 aplica alíquota 15%', () => {
    const state = dividendState([
      {
        id: 'd1',
        assetId: asAssetId('a-bank'),
        exDate: asCivilDate('2025-01-05'),
        payDate: asCivilDate('2025-01-20'),
        type: 'JCP',
        grossAmount: d('100.00'),
        withholdingTax: d('15.00'),
        netAmount: d('85.00'),
        taxRate: d('0.15'),
      },
    ]);
    const summary = evaluateDividendTaxAlerts(state, 2025);
    expect(summary.jcpWithholdingTotal).toBe(d('15.00'));
    expect(
      summary.alerts.some((a) => a.kind === 'JCP_WITHHOLDING_2026'),
    ).toBe(false);
  });

  it('alerta DIVIDEND_50K_THRESHOLD quando dividendos da mesma empresa no mesmo mês ultrapassam R$ 50.000', () => {
    const state = dividendState([
      {
        id: 'd1',
        assetId: asAssetId('a-bank'),
        exDate: asCivilDate('2026-03-01'),
        payDate: asCivilDate('2026-03-10'),
        type: 'DIVIDEND',
        grossAmount: d('60000.00'),
        withholdingTax: d('0'),
        netAmount: d('60000.00'),
        taxRate: d('0'),
      },
    ]);
    const summary = evaluateDividendTaxAlerts(state, 2026);
    const alert = summary.alerts.find((a) => a.kind === 'DIVIDEND_50K_THRESHOLD')!;
    expect(alert).toBeDefined();
    expect(alert.thresholdExceeded).toBe(true);
    expect(alert.grossAmount).toBe(d('60000.00'));
    expect(alert.withholdingTax).toBe(d('6000.00')); // 10% sobre o total
    expect(summary.exemptDividendsTotal).toBe(d('0.00')); // excedeu, não entra como isento
  });

  it('dividendos abaixo de R$ 50.000/mês são isentos', () => {
    const state = dividendState([
      {
        id: 'd1',
        assetId: asAssetId('a-bank'),
        exDate: asCivilDate('2026-03-01'),
        payDate: asCivilDate('2026-03-10'),
        type: 'DIVIDEND',
        grossAmount: d('30000.00'),
        withholdingTax: d('0'),
        netAmount: d('30000.00'),
        taxRate: d('0'),
      },
    ]);
    const summary = evaluateDividendTaxAlerts(state, 2026);
    expect(summary.exemptDividendsTotal).toBe(d('30000.00'));
    expect(
      summary.alerts.some((a) => a.kind === 'DIVIDEND_50K_THRESHOLD'),
    ).toBe(false);
  });

  it('A1: dividendo USD (USADEMO/INTERNATIONAL) converte para BRL, soma foreignDividendsGrossBrl e fica fora da isencao de 50k', () => {
    const usdemoId = asAssetId('a-usademo');
    const base = dividendState([]);
    const state: PortfolioState = {
      ...base,
      assets: [
        ...base.assets,
        {
          id: usdemoId,
          ticker: asTickerSymbol('USADEMO'),
          tickerHistory: [],
          assetClass: 'INTERNATIONAL',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
          currency: 'USD',
        },
      ],
      dividends: [
        {
          id: 'd1',
          assetId: usdemoId,
          exDate: asCivilDate('2026-03-01'),
          payDate: asCivilDate('2026-03-10'),
          type: 'DIVIDEND',
          grossAmount: d('10.00'),
          withholdingTax: d('1.50'),
          foreignWithholdingTax: d('1.50'),
          netAmount: d('8.50'),
          taxRate: d('0.15'),
          currency: 'USD',
          fxRateToBrl: d('5.00'),
        },
        // Dividendo de empresa brasileira abaixo de R$ 50k ainda conta como isento.
        {
          id: 'd2',
          assetId: asAssetId('a-bank'),
          exDate: asCivilDate('2026-03-05'),
          payDate: asCivilDate('2026-03-10'),
          type: 'DIVIDEND',
          grossAmount: d('30000.00'),
          withholdingTax: d('0'),
          netAmount: d('30000.00'),
          taxRate: d('0'),
        },
      ],
    };
    const summary = evaluateDividendTaxAlerts(state, 2026);
    // US$ 10,00 * fx 5,00 = R$ 50,00 apurados separadamente (exterior).
    expect(summary.foreignDividendsGrossBrl).toBe(d('50.00'));
    // Retencao estrangeira tambem convertida: 1,50 * 5,00 = 7,50.
    expect(summary.foreignWithholdingTotal).toBe(d('7.50'));
    // Dividendo do exterior NAO entra na isencao mensal de empresas BR.
    expect(summary.exemptDividendsTotal).toBe(d('30000.00'));
    // Nenhum gatilho de 50k para o ativo do exterior.
    expect(
      summary.alerts.some((a) => a.kind === 'DIVIDEND_50K_THRESHOLD'),
    ).toBe(false);
    expect(summary.alerts.some((a) => a.ticker === 'USADEMO')).toBe(false);
  });
});

describe('evaluateFullTaxReport (v1.2a)', () => {
  it('consolida b3Monthly, 4 domínios, bensEDireitos e dividendsSummary', () => {
    const stockId = asAssetId('a-stock');
    const state: PortfolioState = {
      portfolio: {
        id: 'ft-1',
        name: 'FT',
        goalMode: 'percentage',
        toleranceBandPct: d('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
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
          targetWeightPct: d('100'),
          currency: 'BRL',
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        {
          id: 'o1',
          assetId: stockId,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: d('100'),
          unitPrice: d('10.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o2',
          assetId: stockId,
          date: asCivilDate('2026-02-10'),
          side: 'SELL',
          qty: d('50'),
          unitPrice: d('12.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [],
      dividends: [],
      challenge: { enabled: false, preset: '60_aportes', cycleNumber: 1, enforceFloorRule: true, cells: [] },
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

    const report = evaluateFullTaxReport(state, 2026, asCivilDate('2026-12-31'));
    expect(report.taxYear).toBe(2026);
    expect(report.asOfDate).toBe('2026-12-31');
    // Domínios: 4 sempre presentes.
    const domainsById = new Map(report.domains.map((d) => [d.domain, d]));
    expect(domainsById.has('B3_DARF_6015')).toBe(true);
    expect(domainsById.has('CRYPTO_BR_4600')).toBe(true);
    expect(domainsById.has('OFFSHORE_ANNUAL_15')).toBe(true);
    expect(domainsById.has('WITHHELD_SOURCE')).toBe(true);
    // B3_DARF_6015 permite=NULL, CRYPTO_BR_4600 = '4600', outros null.
    expect(domainsById.get('CRYPTO_BR_4600')!.darfCode).toBe('4600');
    expect(domainsById.get('OFFSHORE_ANNUAL_15')!.darfCode).toBeNull();
    expect(domainsById.get('WITHHELD_SOURCE')!.darfCode).toBeNull();
    // bensEDireitos contém ITSA4 com qty 50 (100 comprado - 50 vendido).
    expect(report.bensEDireitos.some((b) => b.ticker === 'ITSA4' && b.qty === d('50.00'))).toBe(true);
    // dividendsSummary vazio sem dividendos.
    expect(report.dividendsSummary.taxYear).toBe(2026);
  });

  it('computeBensEDireitos applies SPLIT, BONUS, AMORTIZATION, COME_COTAS and sorts out-of-order orders', () => {
    const stockId = asAssetId('ca-stock');
    const fiiId = asAssetId('ca-fii');
    const fundId = asAssetId('ca-fund');

    const state: PortfolioState = {
      portfolio: {
        id: 'ca-p1',
        name: 'CA Test',
        goalMode: 'percentage',
        toleranceBandPct: d('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-31T00:00:00Z',
      },
      assets: [
        {
          id: stockId,
          ticker: asTickerSymbol('BANK4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('40'),
        },
        {
          id: fiiId,
          ticker: asTickerSymbol('FIIP11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('30'),
        },
        {
          id: fundId,
          ticker: asTickerSymbol('FND1'),
          tickerHistory: [],
          assetClass: 'FUND',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('30'),
          fundSpec: {
            cnpj: '12.345.678/0001-99',
            fundTaxRegime: 'LONG_TERM',
            hasComeCotas: true,
          },
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      // Deliberately out-of-order dates to verify sorting
      orders: [
        {
          id: 'o-sell',
          assetId: stockId,
          date: asCivilDate('2026-06-15'),
          side: 'SELL',
          qty: d('20'),
          unitPrice: d('10.00'),
          fees: d('0'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o-buy',
          assetId: stockId,
          date: asCivilDate('2026-01-10'),
          side: 'BUY',
          qty: d('100'),
          unitPrice: d('10.00'),
          fees: d('0'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o-fii',
          assetId: fiiId,
          date: asCivilDate('2026-02-10'),
          side: 'BUY',
          qty: d('10'),
          unitPrice: d('100.00'),
          fees: d('0'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          id: 'o-fund',
          assetId: fundId,
          date: asCivilDate('2026-03-10'),
          side: 'BUY',
          qty: d('100'),
          unitPrice: d('10.00'),
          fees: d('0'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
      ],
      corporateActions: [
        {
          id: 'ca-split',
          assetId: stockId,
          date: asCivilDate('2026-03-01'),
          type: 'SPLIT',
          factor: d('2'), // 100 -> 200 shares, cost still 1000
        },
        {
          id: 'ca-bonus',
          assetId: stockId,
          date: asCivilDate('2026-04-01'),
          type: 'BONUS',
          factor: d('0.1'), // +20 shares -> 220 shares, attributed cost 20*5 = 100 -> cost 1100
          attributedUnitCost: d('5.00'),
        },
        {
          id: 'ca-amort-cash',
          assetId: fiiId,
          date: asCivilDate('2026-05-01'),
          type: 'AMORTIZATION',
          factor: d('1'),
          cashAmount: d('100.00'), // cost 1000 -> 900
        },
        {
          id: 'ca-amort-unit',
          assetId: fiiId,
          date: asCivilDate('2026-06-01'),
          type: 'AMORTIZATION',
          factor: d('1'),
          unitCashAmount: d('10.00'), // 10*10 = 100 -> cost 900 -> 800
        },
        {
          id: 'ca-comecotas',
          assetId: fundId,
          date: asCivilDate('2026-05-31'),
          type: 'COME_COTAS',
          factor: d('0.98'), // 100 -> 98 quotas
        },
      ],
      dividends: [],
      challenge: { enabled: false, preset: '60_aportes', cycleNumber: 1, enforceFloorRule: true, cells: [] },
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

    const items = computeBensEDireitos(state, 2026);
    const byTicker = new Map(items.map((i) => [i.ticker, i]));

    // BANK4: 220 shares (cost 1100, avg 5) - 20 sold = 200 shares, cost 1000.00
    expect(byTicker.get(asTickerSymbol('BANK4'))?.qty).toBe(d('200.00'));
    expect(byTicker.get(asTickerSymbol('BANK4'))?.fiscalCostBasisBrl).toBe(d('1000.00'));

    // FIIP11: 10 shares, cost 1000 - 100 - 100 = 800.00
    expect(byTicker.get(asTickerSymbol('FIIP11'))?.fiscalCostBasisBrl).toBe(d('800.00'));

    // FND1: 98 quotas after come-cotas, CNPJ preserved
    expect(byTicker.get(asTickerSymbol('FND1'))?.qty).toBe(d('98.00'));
    expect(byTicker.get(asTickerSymbol('FND1'))?.cnpj).toBe('12.345.678/0001-99');
  });

  it('prevents same-day FIXED_INCOME/FUND/CRYPTO/INTERNATIONAL disposals from contaminating B3 DAY_TRADE and isolates taxYear totals', () => {
    const ledger = evaluateTaxLedger([
      {
        date: asCivilDate('2026-01-15'),
        assetClass: 'FIXED_INCOME',
        isDayTrade: true,
        grossSales: '10000.00',
        netGain: '500.00',
      },
      {
        date: asCivilDate('2026-01-15'),
        assetClass: 'FUND',
        isDayTrade: true,
        grossSales: '10000.00',
        netGain: '-300.00',
      },
      {
        date: asCivilDate('2026-01-15'),
        assetClass: 'CRYPTO',
        custodyJurisdiction: 'BR_EXCHANGE',
        isDayTrade: true,
        grossSales: '20000.00',
        netGain: '1000.00',
      },
      {
        date: asCivilDate('2026-01-15'),
        assetClass: 'INTERNATIONAL',
        isDayTrade: true,
        grossSales: '15000.00',
        netGain: '2000.00',
      },
    ]);

    expect(ledger.some((s) => s.bucket === 'DAY_TRADE')).toBe(false);
    expect(ledger.some((s) => s.bucket === 'WITHHELD_SOURCE')).toBe(true);
    expect(ledger.some((s) => s.bucket === 'CRYPTO_BR' && s.isExempt)).toBe(true);
    expect(ledger.some((s) => s.bucket === 'OFFSHORE_ANNUAL' && s.taxDue === '300.00')).toBe(true);
  });

  it('evaluateFullTaxReport isolates requested taxYear flows and aggregates carry-forward across B3 buckets', () => {
    const stockId = asAssetId('multi-stock');
    const fiiId = asAssetId('multi-fii');
    const cryptoId = asAssetId('multi-btc');
    const intlId = asAssetId('multi-voo');

    const state: PortfolioState = {
      portfolio: {
        id: 'multi-p1',
        name: 'Multi Year Tax',
        goalMode: 'percentage',
        toleranceBandPct: d('3'),
        currency: 'BRL',
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2026-12-31T00:00:00Z',
      },
      assets: [
        {
          id: stockId,
          ticker: asTickerSymbol('BANK4'),
          tickerHistory: [],
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
        },
        {
          id: fiiId,
          ticker: asTickerSymbol('FIIP11'),
          tickerHistory: [],
          assetClass: 'FII',
          status: 'portfolio',
          valuationProfile: 'FII_PAPER',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
        },
        {
          id: cryptoId,
          ticker: asTickerSymbol('BTC'),
          tickerHistory: [],
          assetClass: 'CRYPTO',
          custodyJurisdiction: 'BR_EXCHANGE',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
        },
        {
          id: intlId,
          ticker: asTickerSymbol('VOO'),
          tickerHistory: [],
          assetClass: 'INTERNATIONAL',
          currency: 'USD',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        // 2025 loss in STOCK (COMMON_SWING) and FII
        { id: 'm1', assetId: stockId, date: asCivilDate('2025-02-01'), side: 'BUY', qty: d('100'), unitPrice: d('300.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
        { id: 'm2', assetId: stockId, date: asCivilDate('2025-03-01'), side: 'SELL', qty: d('100'), unitPrice: d('290.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' }, // loss 1000
        { id: 'm3', assetId: fiiId, date: asCivilDate('2025-02-01'), side: 'BUY', qty: d('100'), unitPrice: d('100.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
        { id: 'm4', assetId: fiiId, date: asCivilDate('2025-04-01'), side: 'SELL', qty: d('100'), unitPrice: d('95.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' }, // loss 500
        // 2026 day-trade small tax (< R$ 10) + crypto BR > 35k + offshore
        { id: 'm5', assetId: stockId, date: asCivilDate('2026-05-10'), side: 'BUY', qty: d('10'), unitPrice: d('10.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
        { id: 'm6', assetId: stockId, date: asCivilDate('2026-05-10'), side: 'SELL', qty: d('10'), unitPrice: d('12.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' }, // gain 20 * 20% = 4.00 (< 10)
        { id: 'm7', assetId: cryptoId, date: asCivilDate('2026-06-01'), side: 'BUY', qty: d('1'), unitPrice: d('30000.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
        { id: 'm8', assetId: cryptoId, date: asCivilDate('2026-06-15'), side: 'SELL', qty: d('1'), unitPrice: d('40000.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' }, // gain 10000 * 15% = 1500
        { id: 'm9', assetId: intlId, date: asCivilDate('2026-07-01'), side: 'BUY', qty: d('10'), unitPrice: d('100.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' },
        { id: 'm10', assetId: intlId, date: asCivilDate('2026-08-01'), side: 'SELL', qty: d('10'), unitPrice: d('120.00'), fees: d('0'), isEstimatedPrice: false, fundedBy: 'NEW_CASH' }, // gain 200 * 15% = 30
      ],
      corporateActions: [],
      dividends: [],
      challenge: { enabled: false, preset: '60_aportes', cycleNumber: 1, enforceFloorRule: true, cells: [] },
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

    const report2026 = evaluateFullTaxReport(state, 2026);
    const b3 = report2026.domains.find((dom) => dom.domain === 'B3_DARF_6015')!;
    const crypto = report2026.domains.find((dom) => dom.domain === 'CRYPTO_BR_4600')!;
    const offshore = report2026.domains.find((dom) => dom.domain === 'OFFSHORE_ANNUAL_15')!;

    // 2026 B3 flows exclude 2025 sales (only the 2026-05 day trade of 120.00)
    expect(b3.totalGrossSales).toBe(d('120.00'));
    // Carry-forward losses from BOTH COMMON_SWING (1000) and FII (500) are preserved (sum = 1500.00)
    expect(b3.carryForwardLossEnd).toBe(d('1500.00'));
    expect(b3.darfCarryForwardEnd).toBe(d('4.00'));
    expect(crypto.totalDarfPayable).toBe(d('1500.00'));
    expect(offshore.totalTaxDue).toBe(d('30.00'));
  });
});

interface TaxFixtureAsset {
  id: string;
  ticker: string;
  assetClass: 'STOCK' | 'ETF' | 'FUND' | 'INTERNATIONAL';
  currency?: 'BRL' | 'USD';
  custodyJurisdiction?: 'BR_EXCHANGE' | 'FOREIGN_EXCHANGE';
  fundSpec?: { cnpj: string; fundTaxRegime: 'LONG_TERM' | 'SHORT_TERM'; hasComeCotas?: boolean };
}

interface TaxFixtureOrder {
  id: string;
  assetId: string;
  date: string;
  side: 'BUY' | 'SELL';
  qty: string;
  unitPrice: string;
  fees?: string;
  currency?: 'USD' | 'BRL';
  fxRateToBrl?: string;
}

interface TaxFixtureAction {
  id: string;
  assetId: string;
  date: string;
  type:
    | 'SPLIT'
    | 'REVERSE_SPLIT'
    | 'BONUS'
    | 'AMORTIZATION'
    | 'TICKER_CHANGE'
    | 'COME_COTAS';
  factor: string;
  attributedUnitCost?: string;
  cashAmount?: string;
  unitCashAmount?: string;
}

function makeTaxFixtureState(
  assets: TaxFixtureAsset[],
  orders: TaxFixtureOrder[],
  corporateActions: TaxFixtureAction[] = [],
): PortfolioState {
  return {
    portfolio: {
      id: 'f2-p1',
      name: 'F2 Fixture',
      goalMode: 'percentage',
      toleranceBandPct: d('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-31T00:00:00Z',
    },
    assets: assets.map((asset) => ({
      id: asAssetId(asset.id),
      ticker: asTickerSymbol(asset.ticker),
      tickerHistory: [],
      assetClass: asset.assetClass,
      status: 'portfolio' as const,
      valuationProfile: 'STOCK_DIVIDEND' as const,
      valuationRule: { type: 'DCA_ONLY' as const },
      targetWeightPct: d('100'),
      ...(asset.currency ? { currency: asset.currency } : {}),
      ...(asset.custodyJurisdiction ? { custodyJurisdiction: asset.custodyJurisdiction } : {}),
      ...(asset.fundSpec
        ? { fundSpec: { ...asset.fundSpec, hasComeCotas: asset.fundSpec.hasComeCotas ?? true } }
        : {}),
    })),
    cashLedger: [],
    contributionSessions: [],
    orders: orders.map((order) => ({
      id: order.id,
      assetId: asAssetId(order.assetId),
      date: asCivilDate(order.date),
      side: order.side,
      qty: d(order.qty),
      unitPrice: d(order.unitPrice),
      fees: d(order.fees ?? '0'),
      isEstimatedPrice: false,
      fundedBy: 'NEW_CASH' as const,
      ...(order.currency ? { currency: order.currency } : {}),
      ...(order.fxRateToBrl ? { fxRateToBrl: d(order.fxRateToBrl) } : {}),
    })),
    corporateActions: corporateActions.map((action) => ({
      id: action.id,
      assetId: asAssetId(action.assetId),
      date: asCivilDate(action.date),
      type: action.type,
      factor: d(action.factor),
      ...(action.attributedUnitCost
        ? { attributedUnitCost: d(action.attributedUnitCost) }
        : {}),
      ...(action.cashAmount ? { cashAmount: d(action.cashAmount) } : {}),
      ...(action.unitCashAmount ? { unitCashAmount: d(action.unitCashAmount) } : {}),
    })),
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
}

describe('F2: corporate-action parity (tax.ts ↔ position.ts), FX e custo de venda', () => {
  it('F2a: computeMonthlyTaxSummaries aplica COME_COTAS antes da alienação do fundo (WITHHELD_SOURCE)', () => {
    const state = makeTaxFixtureState(
      [
        {
          id: 'fnd-1',
          ticker: 'FND1',
          assetClass: 'FUND',
          fundSpec: {
            cnpj: '12.345.678/0001-99',
            fundTaxRegime: 'LONG_TERM',
            hasComeCotas: true,
          },
        },
      ],
      [
        { id: 'o1', assetId: 'fnd-1', date: '2026-01-10', side: 'BUY', qty: '100', unitPrice: '10.00' },
        { id: 'o2', assetId: 'fnd-1', date: '2026-06-15', side: 'SELL', qty: '98', unitPrice: '12.00' },
      ],
      [{ id: 'ca1', assetId: 'fnd-1', date: '2026-05-31', type: 'COME_COTAS', factor: '0.98' }],
    );

    const summaries = computeMonthlyTaxSummaries(state);
    const jun = summaries.find((s) => s.month === '2026-06');
    expect(jun?.bucket).toBe('WITHHELD_SOURCE');
    expect(jun?.grossSales).toBe(d('1176.00'));
    // COME_COTAS 0.98: 100 -> 98 cotas, custo fiscal intacto (1000).
    // Venda de 98 cotas a 12.00: ganho = 1176 - 1000 = 176.00 (não 196.00).
    expect(jun?.netGainBeforeLossOffset).toBe(d('176.00'));
    expect(jun?.taxDue).toBe(d('0.00'));
  });

  it('F2b: computeBensEDireitos aplica floor e remoção de custo fracionário no REVERSE_SPLIT', () => {
    const state = makeTaxFixtureState(
      [{ id: 'stk-1', ticker: 'STK1', assetClass: 'STOCK' }],
      [{ id: 'o1', assetId: 'stk-1', date: '2026-01-10', side: 'BUY', qty: '101', unitPrice: '10.00' }],
      [{ id: 'ca1', assetId: 'stk-1', date: '2026-06-01', type: 'REVERSE_SPLIT', factor: '0.5' }],
    );

    const items = computeBensEDireitos(state, 2026);
    expect(items).toHaveLength(1);
    // 101 × 0.5 = 50.5 -> 50 cotas; custo fracionário 1010 × 0.5/50.5 = 10 removido.
    expect(items[0]?.qty).toBe(d('50.00'));
    expect(items[0]?.fiscalCostBasisBrl).toBe(d('1000.00'));
    expect(items[0]?.averagePrice).toBe(d('20.00'));
  });

  it('F2c: computeBensEDireitos aplica fator de conversão no TICKER_CHANGE', () => {
    const state = makeTaxFixtureState(
      [{ id: 'stk-2', ticker: 'STK2', assetClass: 'STOCK' }],
      [{ id: 'o1', assetId: 'stk-2', date: '2026-01-10', side: 'BUY', qty: '100', unitPrice: '10.00' }],
      [{ id: 'ca1', assetId: 'stk-2', date: '2026-06-01', type: 'TICKER_CHANGE', factor: '2' }],
    );

    const items = computeBensEDireitos(state, 2026);
    expect(items[0]?.qty).toBe(d('200.00'));
    expect(items[0]?.fiscalCostBasisBrl).toBe(d('1000.00'));
    expect(items[0]?.averagePrice).toBe(d('5.00'));
  });

  it('F2d: computeBensEDireitos aplica floor nas frações de BONUS', () => {
    const state = makeTaxFixtureState(
      [{ id: 'stk-3', ticker: 'STK3', assetClass: 'STOCK' }],
      [{ id: 'o1', assetId: 'stk-3', date: '2026-01-10', side: 'BUY', qty: '105', unitPrice: '10.00' }],
      [
        {
          id: 'ca1',
          assetId: 'stk-3',
          date: '2026-06-01',
          type: 'BONUS',
          factor: '0.1',
          attributedUnitCost: '5.00',
        },
      ],
    );

    const items = computeBensEDireitos(state, 2026);
    // floor(105 × 0.1) = 10 bônus (não 10.5); custo += 10 × 5 = 50.
    expect(items[0]?.qty).toBe(d('115.00'));
    expect(items[0]?.fiscalCostBasisBrl).toBe(d('1100.00'));
  });

  it('F2e: computeBensEDireitos converte ordens USD quando a MOEDA DO ATIVO é USD (ordem sem currency)', () => {
    const state = makeTaxFixtureState(
      [
        {
          id: 'intl-1',
          ticker: 'INTL1',
          assetClass: 'INTERNATIONAL',
          currency: 'USD',
          custodyJurisdiction: 'FOREIGN_EXCHANGE',
        },
      ],
      [
        {
          id: 'o1',
          assetId: 'intl-1',
          date: '2026-05-12',
          side: 'BUY',
          qty: '10',
          unitPrice: '100.00',
          fxRateToBrl: '5.40',
        },
      ],
    );

    const items = computeBensEDireitos(state, 2026);
    expect(items[0]?.fiscalCostBasisBrl).toBe(d('5400.00'));
    expect(items[0]?.averagePrice).toBe(d('540.00'));
  });

  it('F2f: computeMonthlyTaxSummaries fecha o custo fiscal integral quando a venda excede a posição (>=)', () => {
    const state = makeTaxFixtureState(
      [{ id: 'etf-1', ticker: 'ETF1', assetClass: 'ETF' }],
      [
        { id: 'o1', assetId: 'etf-1', date: '2026-01-10', side: 'BUY', qty: '100', unitPrice: '10.00' },
        { id: 'o2', assetId: 'etf-1', date: '2026-06-15', side: 'SELL', qty: '120', unitPrice: '12.00' },
      ],
    );

    const summaries = computeMonthlyTaxSummaries(state);
    const jun = summaries.find((s) => s.month === '2026-06');
    expect(jun?.bucket).toBe('COMMON_SWING');
    expect(jun?.grossSales).toBe(d('1440.00'));
    // Venda de 120 sobre posição de 100: custo total 1000 (não 120 × avg 10 = 1200).
    expect(jun?.netGainBeforeLossOffset).toBe(d('440.00'));
    expect(jun?.taxableBase).toBe(d('440.00'));
    expect(jun?.taxDue).toBe(d('66.00'));
  });

  it('F2g: discriminationText usa 2 casas decimais para quantidade não-crypto', () => {
    const state = makeTaxFixtureState(
      [{ id: 'stk-4', ticker: 'STK4', assetClass: 'STOCK' }],
      [{ id: 'o1', assetId: 'stk-4', date: '2026-01-10', side: 'BUY', qty: '200', unitPrice: '10.00' }],
    );

    const items = computeBensEDireitos(state, 2026);
    const text = items[0]?.discriminationText ?? '';
    expect(text).toContain('Quantidade: 200.00\n');
    expect(text).not.toContain('200.0000');
  });
});
