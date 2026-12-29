import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type AssetConfig,
  type CorporateAction,
  type DividendEvent,
  type Order,
} from '@/lib/domain/types';
import {
  D,
  Decimal,
  ZERO,
  addDaysToCivilDate,
  addMonthsToCivilDate,
  civilDateToEpochDay,
  compareCivilDates,
  daysBetweenCivilDates,
  epochDayToCivilDate,
  getCivilDateMonth,
  getTodayCivilDateSaoPaulo,
  isValidCivilDate,
  maxDecimal,
  minDecimal,
  roundMoney,
  toDecimalString,
  InsufficientPositionError,
  computeAssetPosition,
} from '@/lib/finance';

function makeAsset(
  ticker: string,
  overrides: Partial<AssetConfig> = {},
): AssetConfig {
  return {
    id: asAssetId(`asset-${ticker.toLowerCase()}`),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass: 'STOCK',
    status: 'portfolio',
    valuationProfile: 'STOCK_DIVIDEND',
    valuationRule: { type: 'BAZIN', targetDyPct: asDecimalString('6') },
    targetWeightPct: asDecimalString('20'),
    ...overrides,
  };
}

function makeOrder(
  id: string,
  assetId: string,
  date: string,
  side: Order['side'],
  qty: string,
  unitPrice: string,
  fees = '0',
  sequence?: number,
): Order {
  return {
    id,
    assetId: asAssetId(assetId),
    date: asCivilDate(date),
    side,
    qty: asDecimalString(qty),
    unitPrice: asDecimalString(unitPrice),
    fees: asDecimalString(fees),
    isEstimatedPrice: false,
    fundedBy: 'NEW_CASH',
    sequence,
  };
}

describe('Position State Machine (Official Spec Tests #1–#7 + Properties)', () => {
  it('#1 partial sell preserves exact averagePrice and deducts sell fees from realizedPnL', () => {
    const asset = makeAsset('ITSA4');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '100', '10.00', '2.00'),
      makeOrder('o2', asset.id, '2026-02-10', 'BUY', '100', '12.00', '2.00'),
      // Before sell: Q = 200, C = 2204.00, PM = 11.02
      makeOrder('o3', asset.id, '2026-03-10', 'SELL', '50', '15.00', '3.50'),
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: asCivilDate('2026-12-23'),
    });

    // costOut = 50 * 11.02 = 551.00; netProceeds = 750.00 - 3.50 = 746.50; realizedPnL = 195.50
    expect(pos.qty.toFixed()).toBe('150');
    expect(pos.averagePrice.toFixed(2)).toBe('11.02');
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('1653.00');
    expect(pos.realizedPnL.toFixed(2)).toBe('195.50');
  });

  it('#2 full zero-out resets qty, fiscalCostBasis, and averagePrice to exact 0 before re-entry', () => {
    const asset = makeAsset('SAPR4');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-05', 'BUY', '100', '5.00', '1.00'),
      makeOrder('o2', asset.id, '2026-02-05', 'SELL', '100', '6.00', '1.00'),
    ];

    const zeroed = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: asCivilDate('2026-02-28'),
    });

    expect(zeroed.qty.equals(ZERO)).toBe(true);
    expect(zeroed.fiscalCostBasis.equals(ZERO)).toBe(true);
    expect(zeroed.averagePrice.equals(ZERO)).toBe(true);
    expect(zeroed.netExternalCostBasis.equals(ZERO)).toBe(true);
    expect(zeroed.realizedPnL.toFixed(2)).toBe('98.00');

    // Re-entry starts clean from zero without residual contamination
    const reentered = computeAssetPosition({
      asset,
      orders: [
        ...orders,
        makeOrder('o3', asset.id, '2026-03-01', 'BUY', '10', '7.50', '0.00'),
      ],
      corporateActions: [],
      dividends: [],
      asOfDate: asCivilDate('2026-03-10'),
    });

    expect(reentered.qty.toFixed()).toBe('10');
    expect(reentered.fiscalCostBasis.toFixed(2)).toBe('75.00');
    expect(reentered.averagePrice.toFixed(2)).toBe('7.50');
    expect(reentered.netExternalCostBasis.toFixed(2)).toBe('75.00');
  });

  it('#3 ITSA4 10% bonus with attributed cost updates fiscalCostBasis & PM without inflating netExternalCostBasis', () => {
    const asset = makeAsset('ITSA4');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '100', '10.00', '0.00'),
    ];
    const actions: CorporateAction[] = [
      {
        id: 'ca-bonus-1',
        assetId: asset.id,
        date: asCivilDate('2026-06-01'),
        type: 'BONUS',
        factor: asDecimalString('0.10'),
        attributedUnitCost: asDecimalString('12.20'),
      },
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: actions,
      dividends: [],
      asOfDate: asCivilDate('2026-12-23'),
    });

    // Q_bonif = floor(100 * 0.10) = 10 -> Q' = 110
    // C' = 1000 + 10 * 12.20 = 1122.00; PM' = 1122 / 110 = 10.20
    expect(pos.qty.toFixed()).toBe('110');
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('1122.00');
    expect(pos.averagePrice.toFixed(2)).toBe('10.20');
    // Pocket external cash-flow basis MUST stay 1000.00
    expect(pos.netExternalCostBasis.toFixed(2)).toBe('1000.00');
  });

  it('#4 reverse split (inplit 1:10) with 0.5 fraction removes proportional fractional cost for auction reconciliation', () => {
    const asset = makeAsset('INPL3');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '105', '2.00', '0.00'),
    ];
    const actions: CorporateAction[] = [
      {
        id: 'ca-inplit-1',
        assetId: asset.id,
        date: asCivilDate('2026-05-01'),
        type: 'REVERSE_SPLIT',
        factor: asDecimalString('0.1'),
      },
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: actions,
      dividends: [],
      asOfDate: asCivilDate('2026-12-23'),
    });

    // Q_teor = 10.5, Q' = 10, Q_frac = 0.5
    // C = 210.00; C_frac = 210 * (0.5 / 10.5) = 10.00; C' = 200.00; PM' = 20.00
    expect(pos.qty.toFixed()).toBe('10');
    expect(pos.fractionalSharesRemoved.toFixed(1)).toBe('0.5');
    expect(pos.fractionalCostRemoved.toFixed(2)).toBe('10.00');
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('200.00');
    expect(pos.averagePrice.toFixed(2)).toBe('20.00');
  });

  it('#5 FII amortization reduces PM normally and taxes excess when amortization exceeds remaining cost basis', () => {
    const asset = makeAsset('GARE11', {
      assetClass: 'FII',
      valuationProfile: 'FII_BRICK',
    });
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '10.00', '0.00'),
    ];

    // Normal amortization: A = 10 * 2.00 = 20.00 <= C (100.00) -> C' = 80.00, PM' = 8.00
    const normalAmort: CorporateAction = {
      id: 'ca-amort-1',
      assetId: asset.id,
      date: asCivilDate('2026-03-15'),
      type: 'AMORTIZATION',
      factor: asDecimalString('1'),
      unitCashAmount: asDecimalString('2.00'),
    };

    const posNormal = computeAssetPosition({
      asset,
      orders,
      corporateActions: [normalAmort],
      dividends: [],
      asOfDate: asCivilDate('2026-04-01'),
    });

    expect(posNormal.fiscalCostBasis.toFixed(2)).toBe('80.00');
    expect(posNormal.averagePrice.toFixed(2)).toBe('8.00');
    expect(posNormal.amortizationExcessTaxable.equals(ZERO)).toBe(true);
    // Amortization must NEVER count as dividend income
    expect(posNormal.netDividendsReceived.equals(ZERO)).toBe(true);
    expect(posNormal.netDividends12m.equals(ZERO)).toBe(true);

    // Excess amortization: A = 95.00 > remaining C (80.00) -> C' = 0, PM' = 0, excess = 15.00
    const excessAmort: CorporateAction = {
      id: 'ca-amort-2',
      assetId: asset.id,
      date: asCivilDate('2026-06-15'),
      type: 'AMORTIZATION',
      factor: asDecimalString('1'),
      cashAmount: asDecimalString('95.00'),
    };

    const posExcess = computeAssetPosition({
      asset,
      orders,
      corporateActions: [normalAmort, excessAmort],
      dividends: [],
      asOfDate: asCivilDate('2026-07-01'),
    });

    expect(posExcess.fiscalCostBasis.equals(ZERO)).toBe(true);
    expect(posExcess.averagePrice.equals(ZERO)).toBe(true);
    expect(posExcess.amortizationExcessTaxable.toFixed(2)).toBe('15.00');
    expect(posExcess.netDividendsReceived.equals(ZERO)).toBe(true);
  });

  it('#6 ticker change CPLE6 -> CPLE3 preserves assetId, qty, PM, and history without false realized PnL', () => {
    const asset = makeAsset('CPLE6');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '100', '9.50', '0.00'),
    ];
    const actions: CorporateAction[] = [
      {
        id: 'ca-tc-1',
        assetId: asset.id,
        date: asCivilDate('2026-04-20'),
        type: 'TICKER_CHANGE',
        factor: asDecimalString('1'),
        newTicker: asTickerSymbol('CPLE3'),
      },
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: actions,
      dividends: [],
      asOfDate: asCivilDate('2026-12-23'),
    });

    expect(pos.assetId).toBe(asset.id);
    expect(pos.activeTicker).toBe('CPLE3');
    expect(pos.tickerHistory).toContain('CPLE6');
    expect(pos.qty.toFixed()).toBe('100');
    expect(pos.averagePrice.toFixed(2)).toBe('9.50');
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('950.00');
    expect(pos.realizedPnL.equals(ZERO)).toBe(true);
  });

  it('#7 decimal.js precision: 100 fractional buys (0.10 + 0.20, 0.03% fee) + full sell yields exact fiscalCostBasis === 0', () => {
    const asset = makeAsset('PREC4');
    const orders: Order[] = [];

    for (let i = 0; i < 100; i++) {
      const price = i % 2 === 0 ? '0.10' : '0.20';
      const fee = D(price).times(D('0.0003')).toFixed();
      orders.push(
        makeOrder(
          `buy-${i}`,
          asset.id,
          addDaysToCivilDate('2026-01-01', i),
          'BUY',
          '1',
          price,
          fee,
          i,
        ),
      );
    }

    orders.push(
      makeOrder('sell-all', asset.id, '2026-06-01', 'SELL', '100', '0.30', '0.009'),
    );

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: asCivilDate('2026-12-23'),
    });

    expect(pos.qty.equals(ZERO)).toBe(true);
    expect(pos.fiscalCostBasis.equals(ZERO)).toBe(true);
    expect(pos.averagePrice.equals(ZERO)).toBe(true);
    // Exact cost of 50*0.10 + 50*0.20 = 15.00; fees = 15.00 * 0.0003 = 0.0045; totalCost = 15.0045
    // Net proceeds = 30.00 - 0.009 = 29.991; realizedPnL = 29.991 - 15.0045 = 14.9865
    expect(pos.realizedPnL.toFixed(4)).toBe('14.9865');
  });

  it('handles splits, same-day event priority, dividends, subscriptions, and validation errors', () => {
    const asset = makeAsset('SPLT3');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-05', 'BUY', '10', '20.00', '0.00', 1),
      makeOrder('o2', asset.id, '2026-02-01', 'SUBSCRIPTION', '10', '10.00', '0.00', 1),
      makeOrder('o3', asset.id, '2026-02-01', 'SELL', '5', '12.00', '0.00', 2),
    ];
    const actions: CorporateAction[] = [
      // Same day as o2 & o3: SPLIT (priority 1) runs BEFORE SUBSCRIPTION (2) and SELL (3)
      {
        id: 'ca-split-1',
        assetId: asset.id,
        date: asCivilDate('2026-02-01'),
        type: 'SPLIT',
        factor: asDecimalString('2'),
      },
    ];
    const dividends: DividendEvent[] = [
      {
        id: 'div-1',
        assetId: asset.id,
        payDate: asCivilDate('2026-02-01'),
        type: 'DIVIDEND',
        grossAmount: asDecimalString('25.00'),
        withholdingTax: asDecimalString('0.00'),
        netAmount: asDecimalString('25.00'),
        taxRate: asDecimalString('0'),
      },
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: actions,
      dividends,
      asOfDate: asCivilDate('2026-12-23'),
    });

    // 10 @ 20 (C=200) -> SPLIT 2x => 20 @ 10 (C=200)
    // -> SUBSCRIPTION 10 @ 10 => 30 @ 10 (C=300)
    // -> SELL 5 @ 12 => 25 @ 10 (C=250, realizedPnL = +10)
    // -> DIVIDEND 25.00 on 25 shares => 1.00/sh
    expect(pos.qty.toFixed()).toBe('25');
    expect(pos.averagePrice.toFixed(2)).toBe('10.00');
    expect(pos.realizedPnL.toFixed(2)).toBe('10.00');
    expect(pos.netDividends12mPerShare.toFixed(2)).toBe('1.00');

    // Overselling throws InsufficientPositionError
    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('bad-sell', asset.id, '2026-01-10', 'SELL', '5', '10.00')],
        corporateActions: [],
        dividends: [],
      }),
    ).toThrow(InsufficientPositionError);

    // Invalid factors throw RangeError
    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '10.00')],
        corporateActions: [
          {
            id: 'bad-split',
            assetId: asset.id,
            date: asCivilDate('2026-01-02'),
            type: 'SPLIT',
            factor: asDecimalString('0.5'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '0', '10.00')],
        corporateActions: [],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '-1.00')],
        corporateActions: [],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '10.00')],
        corporateActions: [
          {
            id: 'bad-inplit',
            assetId: asset.id,
            date: asCivilDate('2026-01-02'),
            type: 'REVERSE_SPLIT',
            factor: asDecimalString('2'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '10.00')],
        corporateActions: [
          {
            id: 'bad-bonus',
            assetId: asset.id,
            date: asCivilDate('2026-01-02'),
            type: 'BONUS',
            factor: asDecimalString('0'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '10.00')],
        corporateActions: [
          {
            id: 'bad-bonus-cost',
            assetId: asset.id,
            date: asCivilDate('2026-01-02'),
            type: 'BONUS',
            factor: asDecimalString('0.5'),
            attributedUnitCost: asDecimalString('-1'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '10.00')],
        corporateActions: [
          {
            id: 'bad-amort',
            assetId: asset.id,
            date: asCivilDate('2026-01-02'),
            type: 'AMORTIZATION',
            factor: asDecimalString('1'),
            cashAmount: asDecimalString('-5'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAssetPosition({
        asset,
        orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '1', '10.00')],
        corporateActions: [
          {
            id: 'bad-tc',
            assetId: asset.id,
            date: asCivilDate('2026-01-02'),
            type: 'TICKER_CHANGE',
            factor: asDecimalString('0'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);
  });

  it('handles asOfDate filtering, other-asset filtering, reverse-split full wipeout, ticker-change ratio, and perUnitGross/qtyAtExDate dividends', () => {
    const asset = makeAsset('EDGE4');
    const otherId = asAssetId('asset-other');
    const pos = computeAssetPosition({
      asset,
      orders: [
        makeOrder('other-o', otherId, '2026-01-01', 'BUY', '50', '10.00'),
        makeOrder('o1', asset.id, '2025-01-01', 'BUY', '4', '10.00', '0.00'),
        makeOrder('o2', asset.id, '2026-01-01', 'BUY', '4', '10.00', '0.00'),
        makeOrder('future-o', asset.id, '2026-12-30', 'BUY', '100', '10.00'),
      ],
      corporateActions: [
        {
          id: 'other-ca',
          assetId: otherId,
          date: asCivilDate('2026-01-02'),
          type: 'SPLIT',
          factor: asDecimalString('2'),
        },
        {
          id: 'future-ca',
          assetId: asset.id,
          date: asCivilDate('2026-12-30'),
          type: 'SPLIT',
          factor: asDecimalString('2'),
        },
        {
          id: 'tc-ratio',
          assetId: asset.id,
          date: asCivilDate('2026-03-01'),
          type: 'TICKER_CHANGE',
          factor: asDecimalString('0.5'),
          newTicker: asTickerSymbol('EDGE3'),
        },
        // 4 shares * 0.1 = 0.4 -> floor = 0 shares (complete fractional wipeout)
        {
          id: 'inplit-zero',
          assetId: asset.id,
          date: asCivilDate('2026-04-01'),
          type: 'REVERSE_SPLIT',
          factor: asDecimalString('0.1'),
        },
      ],
      dividends: [
        {
          id: 'other-div',
          assetId: otherId,
          payDate: asCivilDate('2026-02-01'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('10.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('10.00'),
          taxRate: asDecimalString('0'),
        },
        // Outside 12m window
        {
          id: 'old-div',
          assetId: asset.id,
          payDate: asCivilDate('2025-02-01'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('4.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('4.00'),
          taxRate: asDecimalString('0'),
        },
        // Uses perUnitGross
        {
          id: 'jcp-per-unit',
          assetId: asset.id,
          payDate: asCivilDate('2026-02-01'),
          type: 'JCP',
          grossAmount: asDecimalString('8.00'),
          withholdingTax: asDecimalString('1.40'),
          netAmount: asDecimalString('6.60'),
          taxRate: asDecimalString('0.175'),
          perUnitGross: asDecimalString('1.00'),
        },
        // Uses qtyAtExDate
        {
          id: 'div-qty-ex',
          assetId: asset.id,
          payDate: asCivilDate('2026-02-15'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('4.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('4.00'),
          taxRate: asDecimalString('0'),
          qtyAtExDate: asDecimalString('8'),
        },
        // Future dividend ignored
        {
          id: 'future-div',
          assetId: asset.id,
          payDate: asCivilDate('2026-12-30'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('99.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('99.00'),
          taxRate: asDecimalString('0'),
        },
      ],
      asOfDate: asCivilDate('2026-06-01'),
    });

    expect(pos.activeTicker).toBe('EDGE3');
    expect(pos.qty.equals(ZERO)).toBe(true);
    expect(pos.fiscalCostBasis.equals(ZERO)).toBe(true);
    expect(pos.fractionalCostRemoved.toFixed(2)).toBe('80.00');
    expect(pos.netDividendsReceived.toFixed(2)).toBe('14.60');
    expect(pos.netDividends12m.toFixed(2)).toBe('10.60');

    // Empty events without asOfDate + same-day tie-breaking by sequence & id
    const emptyPos = computeAssetPosition({
      asset: makeAsset('EMPT4'),
      orders: [],
      corporateActions: [],
      dividends: [],
    });
    expect(emptyPos.qty.equals(ZERO)).toBe(true);

    const sameDayAsset = makeAsset('TIE4');
    const sameDayPos = computeAssetPosition({
      asset: sameDayAsset,
      orders: [
        makeOrder('b-seq-2', sameDayAsset.id, '2026-01-10', 'BUY', '10', '12.00', '0', 2),
        makeOrder('b-seq-1', sameDayAsset.id, '2026-01-10', 'BUY', '10', '10.00', '0', 1),
        makeOrder('b-id-b', sameDayAsset.id, '2026-01-11', 'BUY', '5', '11.00', '0'),
        makeOrder('b-id-a', sameDayAsset.id, '2026-01-11', 'BUY', '5', '11.00', '0'),
      ],
      corporateActions: [],
      dividends: [
        {
          id: 'd1',
          assetId: sameDayAsset.id,
          payDate: asCivilDate('2026-02-05'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('3.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('3.00'),
          taxRate: asDecimalString('0'),
        },
        {
          id: 'd2',
          assetId: sameDayAsset.id,
          payDate: asCivilDate('2026-02-20'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('6.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('6.00'),
          taxRate: asDecimalString('0'),
        },
      ],
    });
    expect(sameDayPos.qty.toFixed()).toBe('30');
    expect(sameDayPos.monthlyDividends12mPerShare).toHaveLength(1);
    expect(sameDayPos.monthlyDividends12mPerShare[0]!.amountPerShare.toFixed(2)).toBe('0.30');
  });

  it('validates decimal & civil date helpers thoroughly', () => {
    expect(isValidCivilDate('2024-02-29')).toBe(true);
    expect(isValidCivilDate('2025-02-29')).toBe(false);
    expect(isValidCivilDate('2026-04-31')).toBe(false);
    expect(isValidCivilDate('2026-13-01')).toBe(false);
    expect(isValidCivilDate('invalid')).toBe(false);
    expect(daysBetweenCivilDates('2024-02-28', '2024-03-01')).toBe(2);
    expect(epochDayToCivilDate(civilDateToEpochDay('1969-12-31'))).toBe('1969-12-31');
    expect(addMonthsToCivilDate('2024-02-29', -12)).toBe('2023-02-28');
    expect(compareCivilDates('2026-01-01', '2026-01-02')).toBe(-1);
    expect(compareCivilDates('2026-01-02', '2026-01-02')).toBe(0);
    expect(compareCivilDates('2026-01-03', '2026-01-02')).toBe(1);
    expect(getCivilDateMonth('2026-12-23')).toBe('2026-12');
    expect(isValidCivilDate(getTodayCivilDateSaoPaulo(Date.UTC(2026, 11, 24, 1, 0, 0)))).toBe(true);
    expect(getTodayCivilDateSaoPaulo(Date.UTC(2026, 11, 24, 1, 0, 0))).toBe('2026-12-23');
    expect(maxDecimal(D(5), D(10)).toFixed()).toBe('10');
    expect(maxDecimal(D(12), D(10)).toFixed()).toBe('12');
    expect(minDecimal(D(5), D(10)).toFixed()).toBe('5');
    expect(minDecimal(D(12), D(10)).toFixed()).toBe('10');
    expect(toDecimalString(D('-0'))).toBe('0');
    expect(toDecimalString(D('-0.0001'), 2)).toBe('0.00');
    expect(toDecimalString(D('0.00000001'))).toBe('0.00000001');
    expect(roundMoney(D('10.005'))).toBe('10.01');
    expect(() => D(Number.NaN)).toThrow(RangeError);
    expect(() => toDecimalString(new Decimal(Infinity))).toThrow(RangeError);
    expect(() => civilDateToEpochDay('2025-02-29')).toThrow(RangeError);
    expect(() => addMonthsToCivilDate('bad', 1)).toThrow(RangeError);
    expect(() => compareCivilDates('bad', '2026-01-01')).toThrow(RangeError);
    expect(() => compareCivilDates('2026-01-01', 'bad')).toThrow(RangeError);
    expect(() => getCivilDateMonth('bad')).toThrow(RangeError);
  });

  it('[Property-Based] random buy sequences followed by full sell ALWAYS reset fiscalCostBasis to exact 0', () => {
    const asset = makeAsset('PROP4');
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            qty: fc.integer({ min: 1, max: 500 }),
            priceCents: fc.integer({ min: 1, max: 50000 }),
            feeCents: fc.integer({ min: 0, max: 500 }),
          }),
          { minLength: 1, maxLength: 25 },
        ),
        fc.integer({ min: 1, max: 50000 }),
        (buys, sellPriceCents) => {
          let totalQty = 0;
          const orders: Order[] = buys.map((b, idx) => {
            totalQty += b.qty;
            return makeOrder(
              `p-buy-${idx}`,
              asset.id,
              addDaysToCivilDate('2026-01-01', idx),
              'BUY',
              String(b.qty),
              D(b.priceCents).div(100).toFixed(2),
              D(b.feeCents).div(100).toFixed(2),
              idx,
            );
          });

          orders.push(
            makeOrder(
              'p-sell-all',
              asset.id,
              '2026-12-01',
              'SELL',
              String(totalQty),
              D(sellPriceCents).div(100).toFixed(2),
              '0.00',
              999,
            ),
          );

          const pos = computeAssetPosition({
            asset,
            orders,
            corporateActions: [],
            dividends: [],
            asOfDate: asCivilDate('2026-12-31'),
          });

          expect(pos.qty.equals(ZERO)).toBe(true);
          expect(pos.fiscalCostBasis.equals(ZERO)).toBe(true);
          expect(pos.averagePrice.equals(ZERO)).toBe(true);
          expect(pos.netExternalCostBasis.equals(ZERO)).toBe(true);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('v1.1c-hardening: BONUS rescales netDividends12mPerShare and monthlyDividends12mPerShare', () => {
    const asset = makeAsset('BONU4');
    const pos = computeAssetPosition({
      asset,
      orders: [makeOrder('b1', asset.id, '2026-01-01', 'BUY', '100', '10.00')],
      corporateActions: [
        {
          id: 'bon-1',
          assetId: asset.id,
          date: asCivilDate('2026-06-01'),
          type: 'BONUS',
          factor: asDecimalString('0.25'), // +25 shares -> 125 total (factor 1.25x)
          attributedUnitCost: asDecimalString('0.00'),
        },
      ],
      dividends: [
        {
          id: 'div-1',
          assetId: asset.id,
          payDate: asCivilDate('2026-03-01'),
          type: 'DIVIDEND',
          grossAmount: asDecimalString('100.00'),
          withholdingTax: asDecimalString('0.00'),
          netAmount: asDecimalString('100.00'),
          taxRate: asDecimalString('0'),
          perUnitGross: asDecimalString('1.00'),
        },
      ],
      asOfDate: asCivilDate('2026-12-01'),
    });

    expect(pos.qty.toFixed(0)).toBe('125');
    // 1.00 / 1.25 = 0.80 per share post-bonus
    expect(pos.netDividends12mPerShare.toFixed(2)).toBe('0.80');
    expect(pos.monthlyDividends12mPerShare[0]?.amountPerShare.toFixed(2)).toBe('0.80');
  });

  it('v1.2b COME_COTAS reduces quota qty, preserves fiscalCostBasis intact, raises PM, and generates zero realizedPnL', () => {
    const fundAsset = makeAsset('FIMDEMO', {
      assetClass: 'FUND',
      valuationProfile: 'GENERIC_DCA',
      valuationRule: { type: 'DCA_ONLY' },
      fundSpec: {
        cnpj: '00.000.000/0001-91',
        fundTaxRegime: 'LONG_TERM',
        hasComeCotas: true,
      },
    });
    const pos = computeAssetPosition({
      asset: fundAsset,
      orders: [
        makeOrder('f1', fundAsset.id, '2026-01-10', 'BUY', '100', '10.00', '0.00'),
      ],
      corporateActions: [
        {
          id: 'cc-may',
          assetId: fundAsset.id,
          date: asCivilDate('2026-05-29'),
          type: 'COME_COTAS',
          factor: asDecimalString('0.985'),
          note: 'Come-cotas maio/2026',
        },
        {
          id: 'cc-nov',
          assetId: fundAsset.id,
          date: asCivilDate('2026-11-30'),
          type: 'COME_COTAS',
          factor: asDecimalString('0.99'),
          note: 'Come-cotas nov/2026',
        },
      ],
      dividends: [],
      asOfDate: asCivilDate('2026-12-15'),
    });

    // 100 * 0.985 * 0.99 = 97.515 quotas (fractional quotas preserved, never floored)
    expect(pos.qty.toFixed(3)).toBe('97.515');
    // Fiscal and external cost basis remain strictly R$ 1000.00
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('1000.00');
    expect(pos.netExternalCostBasis.toFixed(2)).toBe('1000.00');
    // Residual PM increases: 1000 / 97.515 = 10.254832...
    expect(pos.averagePrice.toFixed(4)).toBe('10.2548');
    // No realized gain/loss in B3 DARF 6015
    expect(pos.realizedPnL.equals(ZERO)).toBe(true);

    // Invalid COME_COTAS factors (<= 0 or > 1) throw RangeError
    expect(() =>
      computeAssetPosition({
        asset: fundAsset,
        orders: [makeOrder('f1', fundAsset.id, '2026-01-10', 'BUY', '100', '10.00')],
        corporateActions: [
          {
            id: 'cc-bad-high',
            assetId: fundAsset.id,
            date: asCivilDate('2026-05-29'),
            type: 'COME_COTAS',
            factor: asDecimalString('1.05'),
          },
        ],
        dividends: [],
      }),
    ).toThrow(RangeError);
  });
});
