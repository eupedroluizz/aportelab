import { describe, expect, it } from 'vitest';
import type {
  AssetConfig,
  AssetId,
  CivilDate,
  DecimalString,
  PortfolioState,
} from '@/lib/domain/types';
import { asAssetId, asCivilDate, asDecimalString, asTickerSymbol } from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import { D, daysBetweenCivilDates } from '@/lib/finance/decimal';
import { evaluatePortfolio } from '@/lib/finance/evaluator';

const ds = asDecimalString;
const cd = asCivilDate;
const AS_OF: CivilDate = cd('2026-12-28');

function basePortfolio(): PortfolioState['portfolio'] {
  return {
    id: 'p1',
    name: 'Test Portfolio',
    goalMode: 'fixed_cycle',
    toleranceBandPct: ds('3'),
    currency: 'BRL',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-12-28T00:00:00Z',
  };
}

function baseState(assets: AssetConfig[]): PortfolioState {
  return {
    portfolio: basePortfolio(),
    assets,
    cashLedger: [],
    contributionSessions: [],
    orders: [],
    corporateActions: [],
    dividends: [],
    challenge: { enabled: false, preset: 'custom', cycleNumber: 1, enforceFloorRule: false, cells: [] },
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

function fixedIncomeAsset(
  ticker: string,
  overrides: Partial<AssetConfig['fixedIncomeSpec']> = {},
  qty = '10',
  unitPrice = '100',
): AssetConfig {
  return {
    id: asAssetId(ticker.toLowerCase()),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass: 'FIXED_INCOME',
    status: 'portfolio',
    valuationProfile: 'GENERIC_DCA',
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: ds('50'),
    fixedIncomeSpec: {
      subType: 'CDB',
      indexer: 'CDI',
      rateMode: 'PCT_CDI',
      ratePct: ds('100'),
      issueDate: cd('2026-01-01'),
      ...overrides,
    },
  };
}

function stockAsset(ticker: string): AssetConfig {
  return {
    id: asAssetId(ticker.toLowerCase()),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass: 'STOCK',
    status: 'portfolio',
    valuationProfile: 'STOCK_DIVIDEND',
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: ds('50'),
  };
}

function buyOrder(assetId: string, date: CivilDate, qty: string, unitPrice: string) {
  return {
    id: asAssetId(`order-${assetId}-${date}`),
    assetId: asAssetId(assetId),
    date,
    side: 'BUY' as const,
    qty: ds(qty),
    unitPrice: ds(unitPrice),
    fees: ds('0'),
    isEstimatedPrice: false,
    fundedBy: 'NEW_CASH' as const,
  };
}

describe('evaluator — FIXED_INCOME pricing', () => {
  it('manualUnitPrice wins (MANUAL_PU)', () => {
    const asset = fixedIncomeAsset('TESOURO1', { manualUnitPrice: ds('50') });
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const result = evaluatePortfolio(state, undefined, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'TESOURO1')!;
    expect(pos.currentPrice).toBe('50.00');
    expect(pos.marketValue).toBe('500.00');
    expect(pos.valuation).toBeDefined();
  });

  it('Tesouro Direto sell price (TESOURO_DIRETO)', () => {
    const asset = fixedIncomeAsset('TESOURO2', {
      tesouroCode: 'TESOURO_SELIC_2029',
    });
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const market: MarketContext = {
      quotes: {},
      tesouroQuotes: {
        TESOURO_SELIC_2029: {
          code: 'TESOURO_SELIC_2029',
          title: 'Tesouro Selic 2029',
          maturityDate: cd('2029-03-01'),
          buyPrice: ds('98.00'),
          sellPrice: ds('98.50'),
          buyRatePct: ds('11.50'),
          sellRatePct: ds('11.75'),
          referenceDate: cd('2026-12-28'),
          freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false },
        },
      },
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'TESOURO2')!;
    expect(pos.currentPrice).toBe('98.50');
    expect(pos.marketValue).toBe('985.00');
  });

  it('curve marking CDI (CURVE)', () => {
    const asset = fixedIncomeAsset('TESOURO3', {
      indexer: 'CDI',
      rateMode: 'PCT_CDI',
      ratePct: ds('100'),
    });
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const market: MarketContext = {
      quotes: {},
      macro: { cdi: { value: ds('13.65') } } as unknown as MarketContext['macro'],
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'TESOURO3')!;
    expect(pos.currentPrice !== null && D(pos.currentPrice!).gt(D(100))).toBe(true);
    expect(D(pos.marketValue).gte(D(1000))).toBe(true);
  });

  it('curve marking PREFIXADO (CURVE)', () => {
    const asset = fixedIncomeAsset('PREFIX4', {
      subType: 'TESOURO_PREFIXADO',
      indexer: 'PREFIXADO',
      rateMode: 'FIXED',
      ratePct: ds('10'),
      issueDate: cd('2026-01-01'),
      maturityDate: cd('2027-01-01'),
    });
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const market: MarketContext = { quotes: {} };
    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'PREFIX4')!;
    // 10% p.a. over ~1 year => price above 100
    expect(D(pos.currentPrice!).gt(D(100))).toBe(true);
  });

  it('curve marking IPCA (CURVE)', () => {
    const asset = fixedIncomeAsset('IPCA5', {
      subType: 'TESOURO_IPCA',
      indexer: 'IPCA',
      rateMode: 'SPREAD',
      ratePct: ds('5'),
      issueDate: cd('2026-01-01'),
    });
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const market: MarketContext = {
      quotes: {},
      macro: { ipca12m: { value: ds('4.50') } } as unknown as MarketContext['macro'],
    };
    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'IPCA5')!;
    expect(D(pos.currentPrice!).gt(D(100))).toBe(true);
  });

  it('COST_BASIS fallback when no rate and no quote', () => {
    const asset = fixedIncomeAsset('CDB6', {});
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const result = evaluatePortfolio(state, { quotes: {} }, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'CDB6')!;
    expect(pos.currentPrice).toBe('100.00');
    expect(pos.marketValue).toBe('1000.00');
  });
});

describe('evaluator — FUND pricing', () => {
  it('fundQuotas by 14-digit CNPJ', () => {
    const cnpj = '12.345.678/0001-90';
    const asset: AssetConfig = {
      id: asAssetId('fundo1'),
      ticker: asTickerSymbol('FUNDO1'),
      tickerHistory: [],
      assetClass: 'FUND',
      status: 'portfolio',
      valuationProfile: 'GENERIC_DCA',
      valuationRule: { type: 'DCA_ONLY' },
      targetWeightPct: ds('50'),
      fundSpec: { cnpj, fundTaxRegime: 'LONG_TERM', hasComeCotas: false },
    };
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '100', '10')];

    const market: MarketContext = {
      quotes: {},
      fundQuotas: {
        '12345678000190': { cnpj, quotaValue: ds('10.50'), referenceDate: cd('2026-12-28'), freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false } },
      },
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'FUNDO1')!;
    expect(pos.currentPrice).toBe('10.50');
    expect(pos.marketValue).toBe('1050.00');
  });

  it('fundQuotas by formatted CNPJ key', () => {
    const cnpjDigits = '12345678000190';
    const asset: AssetConfig = {
      id: asAssetId('fundo2'),
      ticker: asTickerSymbol('FUNDO2'),
      tickerHistory: [],
      assetClass: 'FUND',
      status: 'portfolio',
      valuationProfile: 'GENERIC_DCA',
      valuationRule: { type: 'DCA_ONLY' },
      targetWeightPct: ds('50'),
      fundSpec: { cnpj: cnpjDigits, fundTaxRegime: 'LONG_TERM', hasComeCotas: false },
    };
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '100', '10')];

    const market: MarketContext = {
      quotes: {},
      fundQuotas: {
        '12.345.678/0001-90': { cnpj: cnpjDigits, quotaValue: ds('20.00'), referenceDate: cd('2026-12-28'), freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false } },
      },
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'FUNDO2')!;
    expect(pos.currentPrice).toBe('20.00');
    expect(pos.marketValue).toBe('2000.00');
  });

  it('FUND falls back to market.quotes[ticker]', () => {
    const asset: AssetConfig = {
      id: asAssetId('fundo3'),
      ticker: asTickerSymbol('FUNDO3'),
      tickerHistory: [],
      assetClass: 'FUND',
      status: 'portfolio',
      valuationProfile: 'GENERIC_DCA',
      valuationRule: { type: 'DCA_ONLY' },
      targetWeightPct: ds('50'),
      fundSpec: { cnpj: '99.999.999/0001-99', fundTaxRegime: 'LONG_TERM', hasComeCotas: false },
    };
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '100', '10')];

    const market: MarketContext = {
      quotes: { FUNDO3: { ticker: asTickerSymbol('FUNDO3'), currency: 'BRL', price: ds('30.00'), freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false } } },
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'FUNDO3')!;
    expect(pos.currentPrice).toBe('30.00');
    expect(pos.marketValue).toBe('3000.00');
  });

  it('FUND falls back to average price (cost basis)', () => {
    const asset: AssetConfig = {
      id: asAssetId('fundo4'),
      ticker: asTickerSymbol('FUNDO4'),
      tickerHistory: [],
      assetClass: 'FUND',
      status: 'portfolio',
      valuationProfile: 'GENERIC_DCA',
      valuationRule: { type: 'DCA_ONLY' },
      targetWeightPct: ds('50'),
      fundSpec: { cnpj: '00.000.000/0001-00', fundTaxRegime: 'LONG_TERM', hasComeCotas: false },
    };
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '100', '10')];

    const result = evaluatePortfolio(state, { quotes: {} }, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'FUNDO4')!;
    expect(pos.currentPrice).toBeNull();
    expect(pos.marketValue).toBe('1000.00');
  });
});

describe('evaluator — existing classes untouched', () => {
  it('STOCK still priced via market quote', () => {
    const asset = stockAsset('WEGE3');
    const state = baseState([asset]);
    state.orders = [buyOrder(asset.id, cd('2026-01-10'), '10', '100')];

    const market: MarketContext = {
      quotes: {
        WEGE3: { ticker: asTickerSymbol('WEGE3'), currency: 'BRL', price: ds('150.00'), freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false } },
      },
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'WEGE3')!;
    expect(pos.currentPrice).toBe('150.00');
    expect(pos.marketValue).toBe('1500.00');
  });

  it('PERSONAL_GOAL piggyBankEntries are not mutated by evaluation', () => {
    const asset = stockAsset('ITSA4');
    const state = baseState([asset]);
    state.piggyBankEntries = [
      {
        id: 'pb-1',
        piggyBankId: 'pb-goal',
        date: cd('2026-01-01'),
        type: 'DEPOSIT',
        amount: ds('1000.00'),
        linkedTransferId: undefined,
      },
    ];
    const entriesBefore = JSON.stringify(state.piggyBankEntries);

    evaluatePortfolio(state, undefined, AS_OF);

    expect(JSON.stringify(state.piggyBankEntries)).toBe(entriesBefore);
  });
});

describe('evaluator — B1 crypto unit price < 1', () => {
  it('averagePrice < 1 em CRYPTO preserva ate 8 casas; >= 1 mantem 2 casas', () => {
    const shib = {
      id: asAssetId('asset-shib'),
      ticker: asTickerSymbol('SHIB'),
      tickerHistory: [],
      assetClass: 'CRYPTO' as const,
      status: 'portfolio' as const,
      valuationProfile: 'GENERIC_DCA' as const,
      valuationRule: { type: 'DCA_ONLY' } as const,
      targetWeightPct: ds('25'),
    };
    const state = baseState([shib]);
    // 1.000.000 SHIB @ 0.000025 = custo 25.00 -> averagePrice 0.000025
    state.orders = [buyOrder(shib.id, cd('2026-01-10'), '1000000', '0.000025')];

    const market: MarketContext = {
      quotes: {
        SHIB: {
          ticker: asTickerSymbol('SHIB'),
          currency: 'BRL',
          price: ds('0.000030'),
          freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false },
        },
      },
    };

    const result = evaluatePortfolio(state, market, AS_OF);
    const pos = result.positions.find((p) => p.ticker === 'SHIB')!;
    expect(pos.qty).toBe(ds('1000000'));
    expect(pos.fiscalCostBasis).toBe(ds('25.00'));
    // B1: averagePrice = 0.000025 preservado com ate 8 casas (nao '0.00').
    // formatUnitPrice usa toDecimalString (sem casas fixas), então '0.000025'.
    expect(pos.averagePrice).toBe('0.000025');

    // Compatibilidade: valor >= 1 mantem 2 casas (roundMoney).
    const stock = stockAsset('WEGE3');
    const state2 = baseState([stock]);
    state2.orders = [buyOrder(stock.id, cd('2026-01-10'), '10', '100')];
    const market2: MarketContext = {
      quotes: {
        WEGE3: {
          ticker: asTickerSymbol('WEGE3'),
          currency: 'BRL',
          price: ds('150.00'),
          freshness: { source: 'DEMO_FIXTURE', fetchedAt: '2026-12-28T12:00:00Z', isStale: false },
        },
      },
    };
    const result2 = evaluatePortfolio(state2, market2, AS_OF);
    const pos2 = result2.positions.find((p) => p.ticker === 'WEGE3')!;
    expect(pos2.averagePrice).toBe('100.00');
  });
});
