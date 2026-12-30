import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type {
  AssetConfig,
  CivilDate,
  DividendEvent,
  Order,
  PortfolioState,
} from '@/lib/domain/types';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
} from '@/lib/domain/types';
import { asUsdAmount, convertUsdToBrl, D, ZERO } from '@/lib/finance/decimal';
import { buildDailyEquityCurve } from '@/lib/finance/daily-curve';
import { computeAssetPosition } from '@/lib/finance/position';
import { evaluatePortfolio } from '@/lib/finance/evaluator';
import { formatAssetQty } from '@/lib/finance/format';
import {
  computeBensEDireitos,
  evaluateTaxLedger,
} from '@/lib/finance/tax';
import type { MarketContext } from '@/lib/market/contracts';
import { buildQuote } from '@/lib/market/__tests__/helpers';

const d = asDecimalString;
const cd = asCivilDate;

function makeCryptoAsset(
  ticker: string,
  overrides: Partial<AssetConfig> = {},
): AssetConfig {
  return {
    id: asAssetId(`asset-${ticker.toLowerCase()}`),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass: 'CRYPTO',
    status: 'portfolio',
    valuationProfile: 'GENERIC_DCA',
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: d('25'),
    currency: 'BRL',
    ...overrides,
  };
}

function makeIntlAsset(
  ticker: string,
  overrides: Partial<AssetConfig> = {},
): AssetConfig {
  return {
    id: asAssetId(`asset-${ticker.toLowerCase()}`),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass: 'INTERNATIONAL',
    status: 'portfolio',
    valuationProfile: 'GENERIC_DCA',
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: d('25'),
    currency: 'USD',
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
  overrides: Partial<Order> = {},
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
    ...overrides,
  };
}

function makeDividend(
  id: string,
  assetId: string,
  payDate: string,
  grossAmount: string,
  withholdingTax: string,
  netAmount: string,
  taxRate: string,
  overrides: Partial<DividendEvent> = {},
): DividendEvent {
  return {
    id,
    assetId: asAssetId(assetId),
    payDate: asCivilDate(payDate),
    type: 'DIVIDEND',
    grossAmount: asDecimalString(grossAmount),
    withholdingTax: asDecimalString(withholdingTax),
    netAmount: asDecimalString(netAmount),
    taxRate: asDecimalString(taxRate),
    ...overrides,
  };
}

describe('Crypto 8-decimal precision (satoshi-level)', () => {
  it('preserves 0.00000001 BTC across multiple buys and partial sell', () => {
    const asset = makeCryptoAsset('BTC');
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '0.00000001', '500000.00', '0.00'),
      makeOrder('o2', asset.id, '2026-02-10', 'BUY', '0.00000002', '520000.00', '0.00'),
      // qty = 0.00000003, cost = 0.005 + 0.0104 = 0.0154
      makeOrder('o3', asset.id, '2026-03-10', 'SELL', '0.00000001', '600000.00', '0.00'),
      // costOut = 0.00000001 * (0.0154 / 0.00000003) = 0.0154/3 = 0.0051333333
      // realizedPnL = 0.006 - 0.0051333333 = 0.0008666667
      // fiscalCostBasis = 0.0154 - 0.0051333333 = 0.0102666667
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: cd('2026-12-23'),
    });

    // qty = 0.00000003 - 0.00000001 = 0.00000002
    expect(pos.qty.toFixed(8)).toBe('0.00000002');
    // fiscalCostBasis = 0.0154 - 0.0051333333 = 0.0102666667
    expect(pos.fiscalCostBasis.toFixed(8)).toBe('0.01026667');
    // averagePrice = 0.0102666667 / 0.00000002 = 513333.33333335
    expect(pos.averagePrice.toFixed(2)).toBe('513333.33');
    // realizedPnL = 0.006 - 0.0051333333 = 0.0008666667
    expect(pos.realizedPnL.toFixed(8)).toBe('0.00086667');
  });

  it('BTC tiny qty does not truncate to zero', () => {
    const asset = makeCryptoAsset('BTC');
    const pos = computeAssetPosition({
      asset,
      orders: [
        makeOrder('o1', asset.id, '2026-01-10', 'BUY', '0.00000001', '1000000.00', '0.00'),
      ],
      corporateActions: [],
      dividends: [],
      asOfDate: cd('2026-12-23'),
    });

    expect(pos.qty.equals(ZERO)).toBe(false);
    expect(pos.qty.toFixed(8)).toBe('0.00000001');
    // 0.00000001 * 1,000,000 = 0.01
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('0.01');
  });
});

describe('USD -> BRL conversion in position.ts', () => {
  it('BUY in USD converts cost to BRL via fxRateToBrl', () => {
    const asset = makeIntlAsset('VOO', { currency: 'USD' });
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        fxRateToBrl: d('5.00'),
      }),
      // cost = 10 * 100 * 5 = 5000 BRL
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: cd('2026-12-23'),
    });

    expect(pos.qty.toFixed()).toBe('10');
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('5000.00');
    expect(pos.averagePrice.toFixed(2)).toBe('500.00');
    expect(pos.netExternalCostBasis.toFixed(2)).toBe('5000.00');
  });

  it('SELL in USD converts proceeds to BRL via fxRateToBrl', () => {
    const asset = makeIntlAsset('VOO', { currency: 'USD' });
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        fxRateToBrl: d('5.00'),
      }),
      makeOrder('o2', asset.id, '2026-02-10', 'SELL', '5', '120.00', '0.00', {
        currency: 'USD',
        fxRateToBrl: d('5.20'),
      }),
      // buy cost BRL = 5000; averagePrice = 500 BRL/share
      // sell: netProceedsNative = 5*120 = 600 USD; BRL = 600 * 5.20 = 3120
      // costOut = 5 * 500 = 2500 BRL
      // realizedPnL = 3120 - 2500 = 620 BRL
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: cd('2026-12-23'),
    });

    expect(pos.qty.toFixed()).toBe('5');
    expect(pos.realizedPnL.toFixed(2)).toBe('620.00');
    expect(pos.fiscalCostBasis.toFixed(2)).toBe('2500.00');
  });

  it('USD order without fxRateToBrl uses defensive factor 1 (no NaN)', () => {
    const asset = makeIntlAsset('VOO', { currency: 'USD' });
    const orders: Order[] = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        // no fxRateToBrl -> factor 1
      }),
    ];

    const pos = computeAssetPosition({
      asset,
      orders,
      corporateActions: [],
      dividends: [],
      asOfDate: cd('2026-12-23'),
    });

    expect(pos.fiscalCostBasis.toFixed(2)).toBe('1000.00');
    expect(pos.averagePrice.toFixed(2)).toBe('100.00');
    expect(pos.fiscalCostBasis.isFinite()).toBe(true);
  });

  it('USD dividend converts netAmount to BRL via fxRateToBrl', () => {
    const asset = makeIntlAsset('VOO', { currency: 'USD' });
    const dividends: DividendEvent[] = [
      makeDividend('div1', asset.id, '2026-03-10', '100.00', '30.00', '70.00', '0.30', {
        currency: 'USD',
        fxRateToBrl: d('5.00'),
      }),
      // netAmount = 70 USD * 5 = 350 BRL
    ];

    const pos = computeAssetPosition({
      asset,
      orders: [],
      corporateActions: [],
      dividends,
      asOfDate: cd('2026-12-23'),
    });

    expect(pos.netDividendsReceived.toFixed(2)).toBe('350.00');
  });
});

describe('USD -> BRL conversion in evaluator.ts', () => {
  const AS_OF: CivilDate = cd('2026-12-28');

  function baseState(assets: AssetConfig[]): PortfolioState {
    return {
      portfolio: {
        id: 'p1',
        name: 'Test',
        goalMode: 'fixed_cycle',
        toleranceBandPct: d('3'),
        currency: 'BRL',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
      assets,
      cashLedger: [],
      contributionSessions: [],
      orders: [],
      corporateActions: [],
      dividends: [],
      challenge: {
        enabled: false,
        preset: 'custom',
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
        defaultWithdrawalDay: 5,
        incomeSources: [],
        waterfalls: [],
        expenseRules: [],
        planTemplates: [],
        executions: [],
      },
      appliedPatches: [],
    };
  }

  it('converts USD quote to BRL using macro.usdBrl', () => {
    const asset = makeIntlAsset('VOO');
    const state = baseState([asset]);
    state.orders = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        fxRateToBrl: d('5.00'),
      }),
    ];

    const market: MarketContext = {
      quotes: {
        VOO: buildQuote('VOO', {
          currency: 'USD',
          price: d('110.00'),
          fxUsdBrl: undefined,
        }),
      },
      macro: { usdBrl: { value: d('5.50'), unit: 'BRL' } } as unknown as MarketContext['macro'],
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'VOO')!;

    // nativePrice = 110.00 USD, fxRate = 5.50, currentPrice = 605.00 BRL
    expect(pos.nativePrice).toBe('110.00');
    expect(pos.fxRateUsed).toBe(d('5.5'));
    expect(pos.currency).toBe('USD');
    expect(pos.currentPrice).toBe('605.00');
    expect(pos.marketValue).toBe('6050.00');
    expect(pos.nativeCurrentValue).toBe('1100.00');
  });

  it('uses quote.fxUsdBrl when macro.usdBrl is absent', () => {
    const asset = makeIntlAsset('VOO');
    const state = baseState([asset]);
    state.orders = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        fxRateToBrl: d('5.00'),
      }),
    ];

    const market: MarketContext = {
      quotes: {
        VOO: buildQuote('VOO', {
          currency: 'USD',
          price: d('110.00'),
          fxUsdBrl: d('5.20'),
        }),
      },
    } as unknown as MarketContext;

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'VOO')!;

    expect(pos.fxRateUsed).toBe(d('5.2'));
    expect(pos.currentPrice).toBe('572.00');
    expect(pos.marketValue).toBe('5720.00');
  });

  it('uses last order fxRateToBrl when no macro or quote fx', () => {
    const asset = makeIntlAsset('VOO');
    const state = baseState([asset]);
    state.orders = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        fxRateToBrl: d('4.80'),
      }),
    ];

    const market: MarketContext = {
      quotes: {
        VOO: buildQuote('VOO', {
          currency: 'USD',
          price: d('110.00'),
        }),
      },
    } as unknown as MarketContext;

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'VOO')!;

    expect(pos.fxRateUsed).toBe(d('4.8'));
    expect(pos.currentPrice).toBe('528.00');
    expect(pos.marketValue).toBe('5280.00');
  });

  it('ignores non-positive fxRateToBrl orders and tiebreaks same-day orders by sequence', () => {
    const asset = makeIntlAsset('VOO');
    const state = baseState([asset]);
    state.orders = [
      {
        ...makeOrder('o1', asset.id, '2026-01-10', 'BUY', '5', '100.00', '0.00', {
          currency: 'USD',
          fxRateToBrl: d('4.90'),
        }),
        sequence: 1,
      },
      {
        ...makeOrder('o2', asset.id, '2026-01-10', 'BUY', '5', '100.00', '0.00', {
          currency: 'USD',
          fxRateToBrl: d('5.10'),
        }),
        sequence: 2,
      },
      {
        ...makeOrder('o3', asset.id, '2026-01-15', 'BUY', '1', '100.00', '0.00', {
          currency: 'USD',
          fxRateToBrl: d('0'),
        }),
      },
    ];
    state.dividends = [
      {
        id: 'd-zero-fx',
        assetId: asset.id,
        payDate: '2026-02-10' as never,
        type: 'DIVIDEND',
        grossAmount: d('10.00'),
        withholdingTax: d('3.00'),
        netAmount: d('7.00'),
        taxRate: d('0.30'),
        currency: 'USD',
        fxRateToBrl: d('0'),
      },
    ];

    const market: MarketContext = {
      quotes: {
        VOO: buildQuote('VOO', {
          currency: 'USD',
          price: d('110.00'),
        }),
      },
    } as unknown as MarketContext;

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'VOO')!;

    expect(pos.fxRateUsed).toBe(d('5.1'));
    expect(pos.netDividendsReceived).toBe('7.00');

    const curve = buildDailyEquityCurve(state, market, { asOfDate: AS_OF });
    expect(curve.points.length).toBeGreaterThan(0);
  });

  it('falls back defensively (no fx rate invented) when no factual rate exists', () => {
    const asset = makeIntlAsset('VOO');
    const state = baseState([asset]);
    state.orders = [
      makeOrder('o1', asset.id, '2026-01-10', 'BUY', '10', '100.00', '0.00', {
        currency: 'USD',
        // no fxRateToBrl
      }),
    ];

    const market: MarketContext = {
      quotes: {
        VOO: buildQuote('VOO', {
          currency: 'USD',
          price: d('110.00'),
        }),
      },
    } as unknown as MarketContext;

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'VOO')!;

    // No factual rate -> safe fallback to BRL fiscalCostBasis (never mix raw USD into BRL)
    expect(pos.fxRateUsed).toBeNull();
    expect(pos.currentPrice).toBeNull();
    expect(pos.marketValue).toBe('1000.00');
    expect(pos.nativePrice).toBe('110.00');
    expect(pos.nativeCurrentValue).toBeNull();
  });
});

describe('Tax segregation for CRYPTO and INTERNATIONAL', () => {
  it('CRYPTO BR_EXCHANGE -> CRYPTO_BR (DARF 4600, R$ 35k exemption)', () => {
    const summaries = evaluateTaxLedger([
      {
        date: cd('2026-03-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '30000.00',
        netGain: '4000.00',
        custodyJurisdiction: 'BR_EXCHANGE',
      },
    ]);
    const cr = summaries.find((s) => s.bucket === 'CRYPTO_BR')!;
    expect(cr.darfCode).toBe('4600');
    expect(cr.isExempt).toBe(true);
    expect(cr.taxDue).toBe(d('0.00'));
  });

  it('CRYPTO FOREIGN_EXCHANGE -> OFFSHORE_ANNUAL (15% annual)', () => {
    const summaries = evaluateTaxLedger([
      {
        date: cd('2026-05-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '60000.00',
        netGain: '12000.00',
        custodyJurisdiction: 'FOREIGN_EXCHANGE',
      },
    ]);
    const off = summaries.find((s) => s.bucket === 'OFFSHORE_ANNUAL')!;
    expect(off.darfCode).toBeNull();
    expect(off.taxDue).toBe(d('1800.00')); // 15% of 12000
  });

  it('CRYPTO SELF_CUSTODY -> CRYPTO_BR (not FOREIGN_EXCHANGE)', () => {
    const summaries = evaluateTaxLedger([
      {
        date: cd('2026-06-10'),
        assetClass: 'CRYPTO',
        isDayTrade: false,
        grossSales: '35000.00',
        netGain: '1000.00',
        custodyJurisdiction: 'SELF_CUSTODY',
      },
    ]);
    const cr = summaries.find((s) => s.bucket === 'CRYPTO_BR')!;
    expect(cr.darfCode).toBe('4600');
    expect(cr.isExempt).toBe(true);
  });

  it('INTERNATIONAL -> OFFSHORE_ANNUAL_15 (15% annual, DAA)', () => {
    const summaries = evaluateTaxLedger([
      {
        date: cd('2026-08-10'),
        assetClass: 'INTERNATIONAL',
        isDayTrade: false,
        grossSales: '50000.00',
        netGain: '10000.00',
        custodyJurisdiction: 'FOREIGN_EXCHANGE',
      },
    ]);
    const off = summaries.find((s) => s.bucket === 'OFFSHORE_ANNUAL')!;
    expect(off.darfCode).toBeNull();
    expect(off.taxDue).toBe(d('1500.00')); // 15% of 10000
  });

  it('computeBensEDireitos keeps CRYPTO custodyJurisdiction and separates from DARF 6015', () => {
    const btcId = asAssetId('asset-btc');
    const vooId = asAssetId('asset-voo');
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
          id: btcId,
          ticker: asTickerSymbol('BTC'),
          tickerHistory: [],
          assetClass: 'CRYPTO',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
          currency: 'BRL',
          custodyJurisdiction: 'BR_EXCHANGE',
        },
        {
          id: vooId,
          ticker: asTickerSymbol('VOO'),
          tickerHistory: [],
          assetClass: 'INTERNATIONAL',
          status: 'portfolio',
          valuationProfile: 'GENERIC_DCA',
          valuationRule: { type: 'DCA_ONLY' },
          targetWeightPct: d('25'),
          currency: 'USD',
          custodyJurisdiction: 'FOREIGN_EXCHANGE',
        },
      ],
      cashLedger: [],
      contributionSessions: [],
      orders: [
        {
          id: 'o1',
          assetId: btcId,
          date: cd('2026-01-10'),
          side: 'BUY',
          qty: d('0.00000001'),
          unitPrice: d('500000.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
          currency: 'BRL',
        },
        {
          id: 'o2',
          assetId: vooId,
          date: cd('2026-03-01'),
          side: 'BUY',
          qty: d('10'),
          unitPrice: d('100.00'),
          fees: d('0.00'),
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
          currency: 'USD',
          fxRateToBrl: d('5.00'),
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

    const btc = byTicker.get(asTickerSymbol('BTC'))!;
    // M1: CRYPTO qty preserva ate 8 casas decimais (nao trunca para '0.00').
    expect(btc.qty).toBe(d('0.00000001'));
    // 0.00000001 * 500000 = 0.005 -> rounded to 2 decimals = 0.01
    expect(btc.fiscalCostBasisBrl).toBe(d('0.01'));
    expect(btc.custodyJurisdiction).toBe('BR_EXCHANGE');
    expect(btc.discriminationText).toContain('Custódia: BR_EXCHANGE');

    const voo = byTicker.get(asTickerSymbol('VOO'))!;
    expect(voo.qty).toBe(d('10.00'));
    expect(voo.fiscalCostBasisBrl).toBe(d('5000.00')); // 10 * 100 * 5
    expect(voo.currency).toBe('USD');
    expect(voo.custodyJurisdiction).toBe('FOREIGN_EXCHANGE');
  });
});

describe('formatAssetQty', () => {
  it('preserves up to 8 decimal places for CRYPTO without trailing zeros', () => {
    expect(formatAssetQty('0.00000001', 'CRYPTO')).toBe('0,00000001');
    expect(formatAssetQty('0.00250000', 'CRYPTO')).toBe('0,0025');
    expect(formatAssetQty('2.00000000', 'CRYPTO')).toBe('2');
    expect(formatAssetQty('1250.5', 'CRYPTO')).toBe('1.250,5');
    expect(formatAssetQty(D('-0.00000001'), 'CRYPTO')).toBe('−0,00000001');
    expect(formatAssetQty('0', 'CRYPTO')).toBe('0');
  });

  it('formats standard asset classes cleanly and guards invalid input', () => {
    expect(formatAssetQty('20', 'FII')).toBe('20');
    expect(formatAssetQty('1234.5600', 'STOCK')).toBe('1.234,56');
    expect(formatAssetQty('not-a-number', 'CRYPTO')).toBe('0');
  });
});

describe('convertUsdToBrl (branded currency conversion)', () => {
  it('property: for any usd > 0 and fx > 1, convertUsdToBrl(usd, fx) !== usd', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000_00 }).map((cents) =>
          asUsdAmount(D(cents).div(100).toFixed(2)),
        ),
        fc.integer({ min: 101, max: 2000 }).map((bps) => D(bps).div(100).toFixed(2)),
        (usd, fx) => {
          const brl = convertUsdToBrl(usd, fx);
          expect(brl).not.toBe(usd);
          expect(D(brl).gt(D(usd))).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('rejects fxRateToBrl <= 0', () => {
    const usd = asUsdAmount('100.00');
    expect(() => convertUsdToBrl(usd, '0')).toThrow(RangeError);
    expect(() => convertUsdToBrl(usd, '-5.20')).toThrow(RangeError);
  });
});
