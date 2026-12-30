import { describe, expect, it } from 'vitest';
import { evaluatePortfolio } from '../evaluator';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type AssetConfig,
  type CashLedgerEntry,
  type CorporateAction,
  type Order,
  type PiggyBank,
  type PiggyBankEntry,
  type PortfolioState,
} from '@/lib/domain/types';
import type {
  AssetHistorySeries,
  MarketContext,
  MacroIndicatorValue,
  MacroSnapshot,
} from '@/lib/market/contracts';
import {
  DEFAULT_SYNTHETIC_IBOV_ANNUAL_PCT,
  IPCA_LAG_NOTE,
  buildDailyCurve,
  buildDailyEquityCurve,
  computeMaxDrawdownPct,
} from '@/lib/finance';
import {
  createDemoMarketContext,
  createDemoPortfolioState,
} from '@/lib/storage/demo-fixtures';

function makeAsset(
  overrides: Omit<Partial<AssetConfig>, 'ticker'> & { ticker: string },
): AssetConfig {
  const { ticker, ...rest } = overrides;
  return {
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
    ...rest,
  };
}

function makeState(overrides: Partial<PortfolioState> = {}): PortfolioState {
  return {
    portfolio: {
      id: 'p-daily-test',
      name: 'Daily Curve Test',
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

function order(
  id: string,
  assetId: string,
  date: string,
  side: Order['side'],
  qty: string,
  unitPrice: string,
  sequence = 1,
): Order {
  return {
    id,
    assetId: asAssetId(assetId),
    date: asCivilDate(date),
    side,
    qty: asDecimalString(qty),
    unitPrice: asDecimalString(unitPrice),
    fees: asDecimalString('0.00'),
    isEstimatedPrice: false,
    fundedBy: 'NEW_CASH',
    sequence,
  };
}

function cash(
  id: string,
  date: string,
  type: CashLedgerEntry['type'],
  amount: string,
): CashLedgerEntry {
  return {
    id,
    date: asCivilDate(date),
    type,
    amount: asDecimalString(amount),
  };
}

function split(id: string, assetId: string, date: string, factor: string): CorporateAction {
  return {
    id,
    assetId: asAssetId(assetId),
    date: asCivilDate(date),
    type: 'SPLIT',
    factor: asDecimalString(factor),
  };
}

function history(
  ticker: string,
  bars: Array<[string, string]>,
): AssetHistorySeries {
  return {
    ticker: asTickerSymbol(ticker),
    interval: '1d',
    bars: bars.map(([date, close]) => ({
      date: asCivilDate(date),
      close: asDecimalString(close),
    })),
    splits: [],
    dividends: [],
    hasSplitAfterStart: false,
    freshness: {
      source: 'DEMO_FIXTURE',
      fetchedAt: '2026-01-10T12:00:00Z',
      isStale: false,
    },
  };
}

function macroIndicator(
  symbol: string,
  value: string | null,
  unit: MacroIndicatorValue['unit'],
): MacroIndicatorValue {
  return {
    symbol,
    label: symbol,
    value: value === null ? null : asDecimalString(value),
    unit,
  };
}

function makeMarket(
  macroOverrides: Partial<{
    cdi: string | null;
    ipcaMonthly: string | null;
    ipca12m: string | null;
    ibov: string | null;
  }> = {},
  quotes: MarketContext['quotes'] = {},
): MarketContext {
  const macro: MacroSnapshot = {
    ibov: macroIndicator('IBOV', macroOverrides.ibov ?? '128450.32', 'POINTS'),
    ifix: macroIndicator('IFIX', '3210.45', 'POINTS'),
    sp500: macroIndicator('SP500', '5840.12', 'POINTS'),
    usdBrl: macroIndicator('USDBRL', '5.42', 'BRL'),
    selic: macroIndicator('SELIC', '12.25', 'PCT_AA'),
    cdi: macroIndicator('CDI', macroOverrides.cdi === undefined ? '12.15' : macroOverrides.cdi, 'PCT_AA'),
    ipcaMonthly: macroIndicator(
      'IPCA_M',
      macroOverrides.ipcaMonthly === undefined ? '0.28' : macroOverrides.ipcaMonthly,
      'PCT_MONTHLY',
    ),
    ipca12m: macroIndicator(
      'IPCA_12M',
      macroOverrides.ipca12m === undefined ? '4.12' : macroOverrides.ipca12m,
      'PCT_12M',
    ),
    freshness: {
      source: 'DEMO_FIXTURE',
      fetchedAt: '2026-12-19T18:00:00Z',
      referenceDate: asCivilDate('2026-12-19'),
      isStale: false,
      label: 'Fixture',
    },
  };
  return { quotes, macro };
}

function quote(price: string) {
  return {
    ticker: asTickerSymbol('QUOTED3'),
    currency: 'BRL',
    price: asDecimalString(price),
    freshness: {
      source: 'DEMO_FIXTURE' as const,
      fetchedAt: '2026-01-10T12:00:00Z',
      isStale: false,
    },
  };
}

function personalBank(id: string): PiggyBank {
  return {
    id,
    name: 'Reserva',
    scope: 'PERSONAL_GOAL',
    category: 'EMERGENCY_BUFFER',
    targetAmount: asDecimalString('1000.00'),
    allowTemporaryOverdraft: false,
    archived: false,
  };
}

function personalEntry(id: string, bankId: string, amount: string): PiggyBankEntry {
  return {
    id,
    piggyBankId: bankId,
    date: asCivilDate('2026-01-02'),
    type: 'DEPOSIT',
    amount: asDecimalString(amount),
  };
}

describe('daily equity curve, benchmarks, TWR/MWR & real return', () => {
  it('builds daily split-adjusted equity series, LOCF prices, Base 100 benchmarks, TWR/MWR and breakdowns', () => {
    const asset = makeAsset({ ticker: 'ALFA3', id: asAssetId('asset-alfa') });
    const state = makeState({
      assets: [asset],
      orders: [order('o1', asset.id, '2026-01-02', 'BUY', '10', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '100.00'),
      ],
      piggyBanks: [
        {
          id: 'default-investment-cash',
          name: 'Caixa',
          scope: 'INVESTMENT_CASH',
          category: 'INVESTMENT_RESERVE',
          isDefaultInvestmentCash: true,
          allowTemporaryOverdraft: false,
          archived: false,
        },
        personalBank('pb-1'),
      ],
      piggyBankEntries: [personalEntry('e1', 'pb-1', '50.00')],
    });

    const result = buildDailyEquityCurve(
      state,
      makeMarket(),
      {
        asOfDate: asCivilDate('2026-01-05'),
        historyByTicker: {
          ALFA3: history('ALFA3', [
            ['2026-01-02', '10.00'],
            ['2026-01-03', '11.00'],
            ['2026-01-05', '12.00'],
          ]),
        },
        benchmarkData: {
          cdiDaily: [
            { date: asCivilDate('2026-01-02'), value: asDecimalString('0.05') },
            { date: asCivilDate('2026-01-03'), value: asDecimalString('0.10') },
            { date: asCivilDate('2026-01-05'), value: asDecimalString('0.20') },
          ],
          ibovDaily: [
            { date: asCivilDate('2026-01-03'), value: asDecimalString('0.50') },
          ],
          ipcaMonthly: [
            { date: asCivilDate('2026-01-01'), value: asDecimalString('0.50') },
            { date: asCivilDate('2026-01-05'), value: asDecimalString('1.00') },
          ],
        },
      },
    );

    expect(result.startDate).toBe('2026-01-02');
    expect(result.endDate).toBe('2026-01-05');
    expect(result.points.map((p) => p.date)).toEqual([
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
      '2026-01-05',
    ]);
    expect(result.points.map((p) => p.equity)).toEqual([
      '100.00',
      '110.00',
      '110.00',
      '120.00',
    ]);
    expect(result.points[0]?.externalCashFlow).toBe('100.00');
    expect(result.points[1]?.externalCashFlow).toBe('0.00');

    // LOCF: Jan 4 (Sunday) carries Jan 3's 11.00 price => 110.00.
    expect(result.points[2]?.holdingsValue).toBe('110.00');
    // Portfolio TWR quota Base 100: 100 -> 110 -> 110 -> 120.
    expect(result.points.map((p) => p.portfolioBase100)).toEqual([
      '100.0000',
      '110.0000',
      '110.0000',
      '120.0000',
    ]);
    // CDI ignores the startDate point and compounds 0.10% then 0.20% with LOCF.
    expect(result.points.map((p) => p.cdiBase100)).toEqual([
      '100.0000',
      '100.1000',
      '100.1000',
      '100.3002',
    ]);
    expect(result.points[3]?.ibovBase100).toBe('100.5000');
    expect(result.points.map((p) => p.ipcaBase100)).toEqual([
      '100.0000',
      '100.5000',
      '100.5000',
      '101.5050',
    ]);
    expect(result.points[3]?.realPortfolioBase100).toBe('118.2208');
    expect(result.points[3]?.twrCumulativePct).toBe('20.00');

    expect(result.metrics).toMatchObject({
      twrPct: '20.00',
      mwrAnnualizedPct: null,
      mwrReason: 'HORIZON_UNDER_30_DAYS',
      mwrSimpleReturnPct: '20.00',
      mwrHorizonDays: 3,
      horizonDays: 3,
      accumulatedIpcaPct: '1.51',
      ipcaPeriodPct: '1.51',
      realReturnPct: '18.22',
      cdiPeriodPct: '0.30',
      ibovPeriodPct: '0.50',
      ipcaLagNote: IPCA_LAG_NOTE,
      officialIpcaUntilLabel: '01/2026',
      minimumXirrHorizonDays: 30,
      benchmarkSources: {
        cdi: 'PROVIDED_SERIES',
        ibov: 'PROVIDED_SERIES',
        ipca: 'PROVIDED_SERIES',
      },
    });

    expect(result.assetClassBreakdown).toEqual([
      { assetClass: 'STOCK', value: '120.00', weightPct: '100.00' },
    ]);
    expect(result.piggyBankBreakdown).toMatchObject({
      totalPersonalBalance: '50.00',
      totalInvestmentCashBalance: '0.00',
      totalUnallocatedPoolYield: '0.00',
      globalConsolidatedBalance: '50.00',
    });
    expect(result.piggyBankBreakdown.banks).toEqual([
      {
        piggyBankId: 'default-investment-cash',
        name: 'Caixa',
        scope: 'INVESTMENT_CASH',
        category: 'INVESTMENT_RESERVE',
        balance: '0.00',
        status: 'EM_ANDAMENTO',
      },
      {
        piggyBankId: 'pb-1',
        name: 'Reserva',
        scope: 'PERSONAL_GOAL',
        category: 'EMERGENCY_BUFFER',
        balance: '50.00',
        status: 'EM_ANDAMENTO',
      },
    ]);
    expect(result.piggyBanksEvaluation.totalPersonalBalance.toFixed(2)).toBe(
      '50.00',
    );
  });

  it('computes MWR/XIRR for horizons >= 30 days and uses macro annual/monthly fallbacks', () => {
    const asset = makeAsset({ ticker: 'LONG3' });
    const state = makeState({
      assets: [asset],
      orders: [order('o1', asset.id, '2026-01-01', 'BUY', '10', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-01', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-01', 'BUY_DEBIT', '100.00'),
      ],
    });
    const result = buildDailyCurve(state, makeMarket(), {
      asOfDate: asCivilDate('2026-02-15'),
      historyByTicker: {
        LONG3: history('LONG3', [
          ['2026-01-01', '10.00'],
          ['2026-02-15', '11.00'],
        ]),
      },
    });

    expect(result.metrics.horizonDays).toBe(45);
    expect(result.metrics.mwrHorizonDays).toBe(45);
    expect(result.metrics.mwrReason).toBe('OK');
    expect(result.metrics.mwrAnnualizedPct).not.toBeNull();
    expect(Number(result.metrics.mwrAnnualizedPct)).toBeGreaterThan(0);
    expect(result.metrics.mwrSimpleReturnPct).toBe('10.00');
    expect(result.metrics.twrPct).toBe('10.00');
    expect(result.metrics.benchmarkSources).toEqual({
      cdi: 'MACRO_FALLBACK',
      ibov: 'SYNTHETIC_FALLBACK',
      ipca: 'MACRO_FALLBACK',
    });
    expect(Number(result.points.at(-1)?.cdiBase100)).toBeGreaterThan(100);
    expect(Number(result.points.at(-1)?.ibovBase100)).toBeGreaterThan(100);
    expect(Number(result.points.at(-1)?.ipcaBase100)).toBeGreaterThan(100);
    expect(result.metrics.ipcaPeriodPct).toBe('0.41');
    expect(result.metrics.cdiPeriodPct).not.toBe('0.00');
    expect(DEFAULT_SYNTHETIC_IBOV_ANNUAL_PCT).toBe('10');

    // Macro IPCA 12m fallback when monthly is null; CDI null -> synthetic.
    const macro12m = buildDailyEquityCurve(state, makeMarket({ cdi: null, ipcaMonthly: null }), {
      asOfDate: asCivilDate('2026-02-15'),
      historyByTicker: { LONG3: history('LONG3', [['2026-01-01', '10.00']]) },
      syntheticCdiAnnualPct: '0',
      syntheticIbovAnnualPct: '0',
      syntheticIpcaAnnualPct: '4',
    });
    expect(macro12m.metrics.benchmarkSources).toEqual({
      cdi: 'SYNTHETIC_FALLBACK',
      ibov: 'SYNTHETIC_FALLBACK',
      ipca: 'MACRO_FALLBACK',
    });
    expect(macro12m.points.at(-1)?.cdiBase100).toBe('100.0000');
    expect(macro12m.points.at(-1)?.ibovBase100).toBe('100.0000');
    expect(Number(macro12m.points.at(-1)?.ipcaBase100)).toBeGreaterThan(100);

    // Everything null and no market -> synthetic fallback branches.
    const synthetic = buildDailyEquityCurve(
      state,
      makeMarket({ cdi: null, ipcaMonthly: null, ipca12m: null }),
      {
        asOfDate: asCivilDate('2026-02-15'),
        historyByTicker: { LONG3: history('LONG3', [['2026-01-01', '10.00']]) },
      },
    );
    expect(synthetic.metrics.benchmarkSources.ipca).toBe('SYNTHETIC_FALLBACK');
    expect(Number(synthetic.points.at(-1)?.ipcaBase100)).toBeGreaterThan(100);

    const noMarket = buildDailyEquityCurve(state, undefined, {
      asOfDate: asCivilDate('2026-02-15'),
      historyByAssetId: { [asset.id]: history('LONG3', [['2026-01-01', '10.00']]) },
    });
    expect(noMarket.metrics.benchmarkSources).toEqual({
      cdi: 'SYNTHETIC_FALLBACK',
      ibov: 'SYNTHETIC_FALLBACK',
      ipca: 'SYNTHETIC_FALLBACK',
    });
    expect(noMarket.points.length).toBe(46);
  });

  it('adjusts holdings on split dates so equity continuity is preserved', () => {
    const asset = makeAsset({ ticker: 'SPLIT3', id: asAssetId('asset-split') });
    const state = makeState({
      assets: [asset],
      orders: [order('o1', asset.id, '2026-01-02', 'BUY', '10', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '100.00'),
      ],
      corporateActions: [split('ca1', asset.id, '2026-01-03', '2')],
    });
    const result = buildDailyEquityCurve(state, undefined, {
      asOfDate: asCivilDate('2026-01-03'),
      historyByAssetId: {
        [asset.id]: history('SPLIT3', [
          ['2026-01-02', '10.00'],
          ['2026-01-03', '5.00'],
        ]),
      },
    });
    expect(result.points.map((p) => p.equity)).toEqual(['100.00', '100.00']);
    expect(result.metrics.twrPct).toBe('0.00');
    expect(result.points[1]?.portfolioBase100).toBe('100.0000');
  });

  it('falls back gracefully to quotes, last order prices, and earliest bar before history starts', () => {
    const assetNoData = makeAsset({ ticker: 'LAST3', id: asAssetId('asset-last') });
    const state = makeState({
      assets: [assetNoData],
      orders: [order('o1', assetNoData.id, '2026-01-02', 'BUY', '1', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '10.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '10.00'),
      ],
    });
    const lastOrder = buildDailyEquityCurve(state, undefined, {
      asOfDate: asCivilDate('2026-01-02'),
    });
    expect(lastOrder.points[0]?.equity).toBe('10.00');
    expect(lastOrder.points[0]?.holdingsValue).toBe('10.00');

    // Quote fallback when there is no history and no order price yet? Order price exists
    // but quote takes precedence for quote-only assets without bars.
    const quotedAsset = makeAsset({ ticker: 'QUOTED3', id: asAssetId('asset-quoted') });
    const quotedState = makeState({
      assets: [quotedAsset],
      orders: [order('o1', quotedAsset.id, '2026-01-02', 'BUY', '1', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '10.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '10.00'),
      ],
    });
    const quoted = buildDailyEquityCurve(quotedState, makeMarket({}, { QUOTED3: quote('15.00') }), {
      asOfDate: asCivilDate('2026-01-02'),
    });
    expect(quoted.points[0]?.holdingsValue).toBe('15.00');

    // History starts after startDate: carries earliest bar backward.
    const histAsset = makeAsset({ ticker: 'LATER3', id: asAssetId('asset-later') });
    const histState = makeState({
      assets: [
        histAsset,
        makeAsset({ ticker: 'WATCH3', id: asAssetId('asset-watch'), status: 'watchlist' }),
      ],
      orders: [
        order('o1', histAsset.id, '2026-01-02', 'BUY', '1', '10.00'),
        order('o2', asAssetId('asset-watch'), '2026-01-02', 'BUY', '5', '99.00'),
      ],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '10.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '10.00'),
      ],
    });
    const later = buildDailyEquityCurve(histState, undefined, {
      startDate: asCivilDate('2026-01-01'),
      asOfDate: asCivilDate('2026-01-03'),
      historyByTicker: {
        LATER3: history('LATER3', [['2026-01-03', '20.00']]),
      },
    });
    expect(later.points.map((p) => p.date)).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ]);
    expect(later.points[0]?.equity).toBe('0.00');
    expect(later.points[1]?.equity).toBe('10.00');
    expect(later.points[2]?.equity).toBe('20.00');
    expect(later.assetClassBreakdown).toEqual([
      { assetClass: 'STOCK', value: '20.00', weightPct: '100.00' },
    ]);

    // Invalid/falsy history inputs fall through: empty byId bars -> tickerHistory match.
    const histAssetId = asAssetId('asset-history-id');
    const renamed = makeAsset({
      ticker: 'NEW3',
      id: histAssetId,
      tickerHistory: [asTickerSymbol('OLD3')],
    });
    const renamedState = makeState({
      assets: [renamed],
      orders: [order('o1', renamed.id, '2026-01-02', 'BUY', '2', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '20.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '20.00'),
      ],
    });
    const renamedCurve = buildDailyEquityCurve(renamedState, undefined, {
      asOfDate: asCivilDate('2026-01-02'),
      historyByAssetId: {
        [renamed.id]: {
          ...history('NEW3', []),
        },
      },
      historyByTicker: {
        OLD3: history('OLD3', [['2026-01-02', '12.00']]),
      },
    });
    expect(renamedCurve.points[0]?.holdingsValue).toBe('24.00');
  });

  it('converts USD assets to BRL in asset class breakdown (marketValue em BRL)', () => {
    const assetUsd = makeAsset({
      ticker: 'USD3',
      id: asAssetId('asset-usd3'),
      assetClass: 'INTERNATIONAL',
      currency: 'USD',
    });
    const state = makeState({
      assets: [assetUsd],
      orders: [
        {
          ...order(
            'o1',
            assetUsd.id,
            '2026-01-02',
            'BUY',
            '2',
            '100.00',
          ),
          currency: 'USD',
          fxRateToBrl: asDecimalString('5.40'),
        },
      ],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '225.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '225.00'),
      ],
    });
    const result = buildDailyEquityCurve(
      state,
      makeMarket(),
      {
        asOfDate: asCivilDate('2026-01-02'),
        historyByTicker: {
          USD3: history('USD3', [['2026-01-02', '112.50']]),
        },
      },
    );

    // 2 cotas x US$ 112,50 x R$ 5,42 (macro.usdBrl) = R$ 1.219,50
    expect(result.points[0]?.holdingsValue).toBe('1219.50');
    expect(result.assetClassBreakdown).toEqual([
      { assetClass: 'INTERNATIONAL', value: '1219.50', weightPct: '100.00' },
    ]);
  });

  it('handles empty state, invalid XIRR, startDate clamps, pre-start orders and multiple asset classes', () => {
    const empty = buildDailyEquityCurve(makeState(), undefined, {
      asOfDate: asCivilDate('2026-01-10'),
    });
    expect(empty.points).toHaveLength(1);
    expect(empty.points[0]).toMatchObject({
      date: '2026-01-10',
      equity: '0.00',
      cashBalance: '0.00',
      portfolioBase100: '100.0000',
      twrCumulativePct: '0.00',
    });
    expect(empty.metrics.mwrAnnualizedPct).toBeNull();
    expect(empty.metrics.mwrReason).toBe('INVALID_CASH_FLOWS');
    expect(empty.metrics.mwrSimpleReturnPct).toBeNull();
    expect(empty.metrics.twrPct).toBe('0.00');
    expect(empty.assetClassBreakdown).toEqual([]);
    expect(empty.points[0]?.cdiBase100).toBe('100.0000');

    // startDate > asOfDate clamps to asOfDate.
    const clamped = buildDailyEquityCurve(makeState(), undefined, {
      asOfDate: asCivilDate('2026-01-10'),
      startDate: asCivilDate('2026-03-01'),
    });
    expect(clamped.startDate).toBe('2026-01-10');
    expect(clamped.points).toHaveLength(1);

    // Explicit startDate after an order: pre-start orders seed last-order fallback price.
    const preAsset = makeAsset({ ticker: 'PRE3', id: asAssetId('asset-pre') });
    const preState = makeState({
      assets: [preAsset],
      orders: [order('o1', preAsset.id, '2026-01-02', 'BUY', '2', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '20.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '20.00'),
      ],
    });
    const preStart = buildDailyEquityCurve(preState, undefined, {
      startDate: asCivilDate('2026-01-03'),
      asOfDate: asCivilDate('2026-01-04'),
    });
    expect(preStart.points.map((p) => p.date)).toEqual([
      '2026-01-03',
      '2026-01-04',
    ]);
    expect(preStart.points[0]?.equity).toBe('20.00');
    expect(preStart.points[0]?.externalCashFlow).toBe('0.00');

    // Multiple asset classes + external withdrawal cash flow + dividend credit.
    const stock = makeAsset({ ticker: 'MULTI3', id: asAssetId('asset-multi'), assetClass: 'STOCK' });
    const fii = makeAsset({ ticker: 'MULTI11', id: asAssetId('asset-multi11'), assetClass: 'FII' });
    const multiState = makeState({
      assets: [stock, fii],
      orders: [
        order('o1', stock.id, '2026-01-02', 'BUY', '10', '10.00', 1),
        order('o2', fii.id, '2026-01-02', 'BUY', '5', '20.00', 2),
      ],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '250.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '100.00'),
        cash('c3', '2026-01-02', 'BUY_DEBIT', '100.00'),
        cash('c4', '2026-01-03', 'WITHDRAWAL', '50.00'),
        cash('c5', '2026-01-03', 'DIVIDEND_CREDIT', '10.00'),
      ],
    });
    const multi = buildDailyEquityCurve(multiState, undefined, {
      asOfDate: asCivilDate('2026-01-03'),
      historyByTicker: {
        MULTI3: history('MULTI3', [['2026-01-02', '10.00'], ['2026-01-03', '12.00']]),
        MULTI11: history('MULTI11', [['2026-01-02', '20.00'], ['2026-01-03', '20.00']]),
      },
    });
    expect(multi.assetClassBreakdown).toEqual([
      { assetClass: 'STOCK', value: '120.00', weightPct: '54.55' },
      { assetClass: 'FII', value: '100.00', weightPct: '45.45' },
    ]);
    expect(multi.points[1]?.externalCashFlow).toBe('-50.00');
    expect(multi.points[1]?.equity).toBe('230.00');
  });

  it('works end-to-end with the fictional demo fixtures and is pure/deterministic', () => {
    const demo = createDemoPortfolioState();
    const market = createDemoMarketContext();
    const first = buildDailyEquityCurve(demo, market, {
      asOfDate: asCivilDate('2026-12-19'),
    });
    const second = buildDailyEquityCurve(demo, market, {
      asOfDate: asCivilDate('2026-12-19'),
    });
    expect(first).toEqual(second);
    expect(first.points.length).toBeGreaterThan(300);
    expect(Number(first.points[0]?.portfolioBase100)).toBe(100);
    expect(first.points[0]?.date).toBe('2025-01-06');
    expect(first.assetClassBreakdown.map((item) => item.assetClass)).toContain('FII');
    expect(first.assetClassBreakdown.map((item) => item.assetClass)).toContain('STOCK');
    expect(first.piggyBankBreakdown.totalPersonalBalance).toBe('3345.00');
    expect(first.piggyBankBreakdown.totalInvestmentCashBalance).toBe('2339.15');
    expect(first.piggyBankBreakdown.banks.length).toBe(4);
    expect(first.metrics.ipcaLagNote).toContain('defasagem');
    expect(first.metrics.benchmarkSources.cdi).toBe('MACRO_FALLBACK');
    expect(first.metrics.benchmarkSources.ibov).toBe('SYNTHETIC_FALLBACK');
    expect(first.metrics.benchmarkSources.ipca).toBe('MACRO_FALLBACK');
    expect(Number.isFinite(Number(first.metrics.twrPct))).toBe(true);
  });

  it('v1.1c-hardening: 365d calendar compounding, IPCA guards, PERSONAL_GOAL isolation, subperiod initialEquity, pre-SPLIT no look-ahead & TICKER_CHANGE quote', () => {
    const asset = makeAsset({
      ticker: 'OLD3',
      id: asAssetId('asset-tc'),
    });
    const state = makeState({
      assets: [asset],
      orders: [order('o1', asset.id, '2025-01-01', 'BUY', '10', '100.00')],
      cashLedger: [
        cash('c1', '2025-01-01', 'DEPOSIT', '1000.00'),
        cash('c2', '2025-01-01', 'BUY_DEBIT', '1000.00'),
      ],
      corporateActions: [
        split('ca-split', asset.id, '2025-06-01', '10'),
        {
          id: 'ca-tc',
          assetId: asset.id,
          date: asCivilDate('2025-07-01'),
          type: 'TICKER_CHANGE',
          factor: asDecimalString('1'),
          newTicker: asTickerSymbol('NEW3'),
        },
      ],
      piggyBanks: [personalBank('pb-early')],
      // Entry years before portfolio must NOT shift curve startDate
      piggyBankEntries: [
        {
          id: 'pe-early',
          piggyBankId: 'pb-early',
          date: asCivilDate('2020-01-01'),
          type: 'DEPOSIT',
          amount: asDecimalString('500.00'),
        },
      ],
    });

    // Full period: 365 calendar days -> 10% synthetic CDI/IBOV equals EXACT 110.0000
    const full = buildDailyEquityCurve(
      state,
      makeMarket(
        { cdi: null, ipcaMonthly: null, ipca12m: null },
        {
          NEW3: {
            ticker: asTickerSymbol('NEW3'),
            currency: 'BRL',
            price: asDecimalString('12.00'),
            freshness: {
              source: 'DEMO_FIXTURE',
              fetchedAt: '2026-01-01T12:00:00Z',
              isStale: false,
            },
          },
        },
      ),
      {
        asOfDate: asCivilDate('2026-01-01'),
        syntheticCdiAnnualPct: '10',
        syntheticIbovAnnualPct: '10',
        syntheticIpcaAnnualPct: '-100', // guards monthlyFactor <= 0
      },
    );
    expect(full.startDate).toBe('2025-01-01');
    expect(full.points[0]?.equity).toBe('1000.00'); // no look-ahead bias pre-SPLIT
    expect(full.points.at(-1)?.equity).toBe('1200.00'); // TICKER_CHANGE quote NEW3: 100 * 12
    expect(full.points.at(-1)?.cdiBase100).toBe('110.0000'); // 365 calendar days, NOT 252
    expect(full.points.at(-1)?.ibovBase100).toBe('110.0000');
    expect(full.points.at(-1)?.ipcaBase100).toBe('100.0000'); // guarded against <= 0

    // Subperiod starting after purchase injects initialEquity into TWR and XIRR
    const subAsset = makeAsset({ ticker: 'SUB3', id: asAssetId('asset-sub') });
    const subState = makeState({
      assets: [subAsset],
      orders: [order('o1', subAsset.id, '2026-01-01', 'BUY', '10', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-01', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-01', 'BUY_DEBIT', '100.00'),
      ],
    });
    const sub = buildDailyEquityCurve(subState, undefined, {
      startDate: asCivilDate('2026-01-02'),
      asOfDate: asCivilDate('2026-02-15'),
      historyByTicker: {
        SUB3: history('SUB3', [
          ['2026-01-01', '10.00'],
          ['2026-02-15', '12.00'],
        ]),
      },
    });
    expect(sub.metrics.twrPct).toBe('20.00');
    expect(sub.metrics.maxDrawdownPct).toBe('0.00');
    expect(sub.metrics.mwrReason).toBe('OK');
    expect(sub.metrics.mwrSimpleReturnPct).toBe('20.00');
  });

  it('computes maxDrawdownPct for monotone, drawdown+recovery, and empty series', () => {
    // Empty series -> 0.00
    expect(computeMaxDrawdownPct([])).toBe('0.00');
    // Monotone rising series -> 0.00
    expect(computeMaxDrawdownPct(['100.0000', '105.0000', '105.0000', '112.5000'])).toBe('0.00');
    // Drawdown followed by full recovery -> captures worst peak-to-trough (-10.00%)
    expect(
      computeMaxDrawdownPct(['100.0000', '120.0000', '108.0000', '115.0000', '130.0000']),
    ).toBe('-10.00');
    // Multiple drawdowns -> captures deepest (-15.00% from 120 to 102)
    expect(
      computeMaxDrawdownPct(['100.0000', '110.0000', '104.5000', '120.0000', '102.0000', '118.0000']),
    ).toBe('-15.00');
    // Drop to zero -> -100.00; all-zero series -> 0.00
    expect(computeMaxDrawdownPct(['100.0000', '50.0000', '0.0000'])).toBe('-100.00');
    expect(computeMaxDrawdownPct(['0.0000', '0.0000'])).toBe('0.00');

    // End-to-end via buildDailyEquityCurve with drop & recovery
    const asset = makeAsset({ ticker: 'VOLA3', id: asAssetId('asset-vola') });
    const state = makeState({
      assets: [asset],
      orders: [order('o1', asset.id, '2026-01-01', 'BUY', '10', '10.00')],
      cashLedger: [
        cash('c1', '2026-01-01', 'DEPOSIT', '100.00'),
        cash('c2', '2026-01-01', 'BUY_DEBIT', '100.00'),
      ],
    });
    const curve = buildDailyEquityCurve(state, undefined, {
      asOfDate: asCivilDate('2026-01-04'),
      historyByTicker: {
        VOLA3: history('VOLA3', [
          ['2026-01-01', '10.00'],
          ['2026-01-02', '12.00'],
          ['2026-01-03', '11.49'], // -4.25% from 12.00
          ['2026-01-04', '13.00'], // full recovery
        ]),
      },
    });
    expect(curve.metrics.maxDrawdownPct).toBe('-4.25');
    expect(curve.metrics.twrPct).toBe('30.00');

    // Empty portfolio state -> 0.00
    const emptyCurve = buildDailyEquityCurve(makeState(), undefined, {
      asOfDate: asCivilDate('2026-01-10'),
    });
    expect(emptyCurve.metrics.maxDrawdownPct).toBe('0.00');
  });

  it('converts USD holdings to BRL using quote.fxUsdBrl and order.fxRateToBrl fallbacks', () => {
    const usdAsset = makeAsset({
      ticker: 'USAFX',
      id: asAssetId('asset-usafx'),
      assetClass: 'INTERNATIONAL',
      currency: 'USD',
    });
    const orderWithFx = {
      ...order('o-fx', usdAsset.id, '2026-01-02', 'BUY', '2', '100.00'),
      fxRateToBrl: asDecimalString('5.50'),
    };
    const state = makeState({
      assets: [usdAsset],
      orders: [orderWithFx],
      cashLedger: [
        cash('c1', '2026-01-02', 'DEPOSIT', '1100.00'),
        cash('c2', '2026-01-02', 'BUY_DEBIT', '1100.00'),
      ],
    });

    // Fallback 1: quote.fxUsdBrl when macro.usdBrl is absent
    const baseMarket = makeMarket();
    const marketWithQuoteFx: MarketContext = {
      ...baseMarket,
      macro: undefined,
      quotes: {
        USAFX: {
          ticker: asTickerSymbol('USAFX'),
          price: asDecimalString('110.00'),
          currency: 'USD',
          fxUsdBrl: asDecimalString('5.20'),
          freshness: baseMarket.macro!.freshness,
        },
      },
    };
    const curveFromQuoteFx = buildDailyEquityCurve(state, marketWithQuoteFx, {
      asOfDate: asCivilDate('2026-01-03'),
    });
    const intlSlice1 = curveFromQuoteFx.assetClassBreakdown.find(
      (s) => s.assetClass === 'INTERNATIONAL',
    );
    expect(intlSlice1?.value).toBe('1144.00');

    // Fallback 2: order.fxRateToBrl when both macro and quote FX are absent
    const curveFromOrderFx = buildDailyEquityCurve(state, undefined, {
      asOfDate: asCivilDate('2026-01-03'),
      historyByTicker: {
        USAFX: history('USAFX', [
          ['2026-01-02', '100.00'],
          ['2026-01-03', '105.00'],
        ]),
      },
    });
    const intlSlice2 = curveFromOrderFx.assetClassBreakdown.find(
      (s) => s.assetClass === 'INTERNATIONAL',
    );
    expect(intlSlice2?.value).toBe('1155.00');
  });

  it('F7 + USD dividends: zero future FX leakage in evaluator/daily-curve and cumulativeNetDividends converts USD to BRL (R$ 157,65 parity)', () => {
    const usdAsset = makeAsset({
      id: asAssetId('asset-us-f7'),
      ticker: 'USAF7',
      assetClass: 'INTERNATIONAL',
      currency: 'USD',
    });
    const state = makeState({
      assets: [usdAsset],
      orders: [
        {
          ...order('o-past', usdAsset.id, '2026-01-10', 'BUY', '10', '100.00'),
          currency: 'USD',
          fxRateToBrl: asDecimalString('5.00'),
        },
        {
          ...order('o-future', usdAsset.id, '2026-06-10', 'BUY', '5', '100.00'),
          currency: 'USD',
          fxRateToBrl: asDecimalString('7.00'),
        },
      ],
      cashLedger: [
        cash('c1', '2026-01-10', 'DEPOSIT', '5000.00'),
        cash('c2', '2026-01-10', 'BUY_DEBIT', '5000.00'),
      ],
    });
    const baseMarket = makeMarket();
    const marketNoMacroFx: MarketContext = {
      ...baseMarket,
      macro: undefined,
      quotes: {
        USAF7: {
          ticker: asTickerSymbol('USAF7'),
          price: asDecimalString('110.00'),
          currency: 'USD',
          freshness: baseMarket.macro!.freshness,
        },
      },
    };

    // Evaluating at 2026-03-01 MUST use past order FX (5.00), NOT future 2026-06-10 FX (7.00).
    const evalPast = evaluatePortfolio(state, marketNoMacroFx, asCivilDate('2026-03-01'));
    const pos = evalPast.positions.find((p) => p.ticker === 'USAF7');
    expect(pos?.marketValue).toBe('5500.00'); // 10 * 110 * 5.00 = 5500 (not 7700)

    const curvePast = buildDailyEquityCurve(state, marketNoMacroFx, {
      asOfDate: asCivilDate('2026-03-01'),
    });
    const intlSlice = curvePast.assetClassBreakdown.find((s) => s.assetClass === 'INTERNATIONAL');
    expect(intlSlice?.value).toBe('5500.00');

    // Demo portfolio: evolution cumulativeNetDividends converts USD dividend (USADEMO) to BRL,
    // matching Home's totalNetDividends (R$ 157,65 instead of raw R$ 126,85).
    const demoEval = evaluatePortfolio(
      createDemoPortfolioState(),
      createDemoMarketContext(),
      asCivilDate('2026-12-19'),
    );
    const lastEvo = demoEval.evolution[demoEval.evolution.length - 1];
    expect(lastEvo?.cumulativeNetDividends).toBe('157.65');
    expect(lastEvo?.cumulativeNetDividends).toBe(demoEval.summary.totalNetDividends);
  });
});
