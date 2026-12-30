import { describe, expect, it } from 'vitest';
import type {
  CivilDate,
  FixedIncomeSpec,
  FixedIncomeSubType,
} from '@/lib/domain/types';
import { asCivilDate, asDecimalString } from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import {
  approximateBusinessDays,
  countBusinessDaysBetweenCivilDates,
  evaluateFixedIncomeValuation,
  evaluateFixedIncomeFromState,
  fixedIncomeGrowthFactor,
  fixedIncomeValuationDate,
  isFixedIncomeTaxExempt,
  regressiveIrRatePct,
  type FixedIncomeValuationResult,
} from '../fixed-income';
import { D, daysBetweenCivilDates } from '../decimal';

const asOfDate: CivilDate = asCivilDate('2026-12-28');
const cd = asCivilDate;
const ds = asDecimalString;

function makeSpec(overrides: Partial<FixedIncomeSpec> = {}): FixedIncomeSpec {
  return {
    subType: 'CDB',
    indexer: 'CDI',
    rateMode: 'PCT_CDI',
    ratePct: ds('100'),
    ...overrides,
  } as FixedIncomeSpec;
}

function makeMarket(overrides: Partial<MarketContext> = {}): MarketContext {
  return { quotes: {}, ...overrides } as MarketContext;
}

function freshness() {
  return {
    source: 'DEMO_FIXTURE' as const,
    fetchedAt: '2026-12-28T12:00:00Z',
    isStale: false,
  };
}

describe('countBusinessDaysBetweenCivilDates', () => {
  it('returns 0 for same day or reversed interval', () => {
    expect(countBusinessDaysBetweenCivilDates(cd('2026-01-01'), cd('2026-01-01'))).toBe(0);
    expect(countBusinessDaysBetweenCivilDates(cd('2026-01-05'), cd('2026-01-02'))).toBe(0);
  });

  it('counts only Seg–Sex (deterministic, no JS Date)', () => {
    // 2026-01-01 is Thursday. (start, end] = Fri Jan 2, Mon Jan 5 => 2 business days.
    expect(countBusinessDaysBetweenCivilDates(cd('2026-01-01'), cd('2026-01-05'))).toBe(2);
    // Thu Jan 1 -> Thu Jan 8: Fri,Mon,Tue,Wed,Thu = 5 business days.
    expect(countBusinessDaysBetweenCivilDates(cd('2026-01-01'), cd('2026-01-08'))).toBe(5);
  });

  it('weekday mapping (epochDay+4)%7 => 0=Dom..6=Sáb', () => {
    // Thursday 2026-01-01 -> weekday 4 (Qui)
    expect((daysBetweenCivilDates('1970-01-01', '2026-01-01') + 4) % 7).toBe(4);
    // Sunday 2026-01-04 -> weekday 0 (Dom)
    expect((daysBetweenCivilDates('1970-01-01', '2026-01-04') + 4) % 7).toBe(0);
  });
});

describe('approximateBusinessDays', () => {
  it('approximates via 252/365', () => {
    expect(approximateBusinessDays(365)).toBe(252);
    expect(approximateBusinessDays(30)).toBe(Math.round((30 * 252) / 365));
  });
});

describe('fixedIncomeGrowthFactor', () => {
  const baseInputs = {
    asOfDate,
    cdiAnnualPct: ds('13.65'),
    selicAnnualPct: ds('11.75'),
    ipca12mPct: ds('4.50'),
    ipcaMonthlySeries: null,
  };

  it('PREFIXADO FIXED: (1 + ratePct/100)^(bd/252)', () => {
    const spec = makeSpec({
      indexer: 'PREFIXADO',
      rateMode: 'FIXED',
      ratePct: ds('100'),
    });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 252);
    expect(factor!.toFixed(6)).toBe('2.000000');
  });

  it('CDI PCT_CDI: 1 + (((1+cdi)^(bd/252))-1) * (ratePct/100)', () => {
    const spec = makeSpec({ indexer: 'CDI', rateMode: 'PCT_CDI', ratePct: ds('100') });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 252);
    expect(factor!.toFixed(4)).toBe('1.1365');
  });

  it('CDI SPREAD: ((1+cdi)*(1+rate))^(bd/252)', () => {
    const spec = makeSpec({ indexer: 'CDI', rateMode: 'SPREAD', ratePct: ds('1') });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 252);
    expect(factor!.toFixed(4)).toBe('1.1479');
  });

  it('SELIC PCT_CDI mirrors CDI using selic', () => {
    const spec = makeSpec({ indexer: 'SELIC', rateMode: 'PCT_CDI', ratePct: ds('100') });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 252);
    expect(factor!.toFixed(4)).toBe('1.1175');
  });

  it('SELIC SPREAD: ((1+selic)*(1+rate))^(bd/252)', () => {
    const spec = makeSpec({ indexer: 'SELIC', rateMode: 'SPREAD', ratePct: ds('1') });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 252);
    expect(factor!.toFixed(4)).toBe('1.1287');
  });

  it('IPCA SPREAD via Fisher: ((1+ipca12m)*(1+rate))^(bd/252)', () => {
    const spec = makeSpec({ indexer: 'IPCA', rateMode: 'SPREAD', ratePct: ds('5') });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 252);
    expect(factor!.toFixed(4)).toBe('1.0973');
  });

  it('IPCA accumulates ipcaMonthlySeries when ipca12m missing', () => {
    const spec = makeSpec({ indexer: 'IPCA', rateMode: 'SPREAD', ratePct: ds('0') });
    const inputs = {
      ...baseInputs,
      ipca12mPct: null,
      ipcaMonthlySeries: [{ date: cd('2026-01-01'), value: ds('1') }],
    };
    const factor = fixedIncomeGrowthFactor(spec, inputs, 252);
    expect(factor!.toFixed(4)).toBe('1.0100');
  });

  it('IGPM returns null (graceful fallback)', () => {
    const spec = makeSpec({ indexer: 'IGPM', rateMode: 'SPREAD', ratePct: ds('5') });
    expect(fixedIncomeGrowthFactor(spec, baseInputs, 252)).toBeNull();
  });

  it('PREFIXADO non-FIXED returns null', () => {
    const spec = makeSpec({ indexer: 'PREFIXADO', rateMode: 'PCT_CDI', ratePct: ds('100') });
    expect(fixedIncomeGrowthFactor(spec, baseInputs, 252)).toBeNull();
  });

  it('SELIC missing annual rate returns null', () => {
    const spec = makeSpec({ indexer: 'SELIC', rateMode: 'FIXED', ratePct: ds('100') });
    const inputs = { ...baseInputs, selicAnnualPct: null };
    expect(fixedIncomeGrowthFactor(spec, inputs, 252)).toBeNull();
  });

  it('IPCA non-SPREAD returns null', () => {
    const spec = makeSpec({ indexer: 'IPCA', rateMode: 'FIXED', ratePct: ds('100') });
    expect(fixedIncomeGrowthFactor(spec, baseInputs, 252)).toBeNull();
  });

  it('returns null when required market rate is missing', () => {
    const spec = makeSpec({ indexer: 'CDI', rateMode: 'PCT_CDI', ratePct: ds('100') });
    const inputs = { ...baseInputs, cdiAnnualPct: null };
    expect(fixedIncomeGrowthFactor(spec, inputs, 252)).toBeNull();
  });

  it('bd = 0 yields factor 1 (no growth)', () => {
    const spec = makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('100') });
    const factor = fixedIncomeGrowthFactor(spec, baseInputs, 0);
    expect(factor!.toFixed(6)).toBe('1.000000');
  });
});

describe('isFixedIncomeTaxExempt', () => {
  it('exempt sub-types', () => {
    for (const sub of ['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA'] as FixedIncomeSubType[]) {
      expect(isFixedIncomeTaxExempt(makeSpec({ subType: sub }))).toBe(true);
    }
  });

  it('non-exempt by default, explicit flag wins', () => {
    expect(isFixedIncomeTaxExempt(makeSpec({ subType: 'CDB' }))).toBe(false);
    expect(isFixedIncomeTaxExempt(makeSpec({ subType: 'CDB', isTaxExempt: true }))).toBe(true);
    expect(isFixedIncomeTaxExempt(makeSpec({ subType: 'LCI', isTaxExempt: false }))).toBe(true);
  });
});

describe('regressiveIrRatePct', () => {
  it('<= 180 dias -> 22.5%', () => {
    expect(regressiveIrRatePct(0).toFixed(4)).toBe('0.2250');
    expect(regressiveIrRatePct(180).toFixed(4)).toBe('0.2250');
  });
  it('181..360 dias -> 20%', () => {
    expect(regressiveIrRatePct(181).toFixed(4)).toBe('0.2000');
    expect(regressiveIrRatePct(360).toFixed(4)).toBe('0.2000');
  });
  it('361..720 dias -> 17.5%', () => {
    expect(regressiveIrRatePct(361).toFixed(4)).toBe('0.1750');
    expect(regressiveIrRatePct(720).toFixed(4)).toBe('0.1750');
  });
  it('> 720 dias -> 15%', () => {
    expect(regressiveIrRatePct(721).toFixed(4)).toBe('0.1500');
  });
});

describe('fixedIncomeValuationDate', () => {
  it('clamps to maturity when maturity is earlier than asOfDate', () => {
    expect(fixedIncomeValuationDate(cd('2026-12-28'), cd('2026-06-01'))).toBe('2026-06-01');
    expect(fixedIncomeValuationDate(cd('2026-12-28'), cd('2027-01-01'))).toBe('2026-12-28');
    expect(fixedIncomeValuationDate(cd('2026-12-28'), undefined)).toBe('2026-12-28');
  });
});

function evaluate(
  spec: Partial<FixedIncomeSpec>,
  market: Partial<MarketContext> = {},
): FixedIncomeValuationResult {
  return evaluateFixedIncomeValuation({
    spec: makeSpec(spec),
    averagePrice: ds('100'),
    quantity: ds('10'),
    startDate: cd('2026-01-01'),
    asOfDate,
    market: makeMarket(market),
  });
}

describe('evaluateFixedIncomeValuation — hierarchy', () => {
  it('MANUAL_PU has maximum priority', () => {
    const r = evaluate({ manualUnitPrice: ds('50') });
    expect(r.priceSource).toBe('MANUAL_PU');
    expect(r.unitPrice).toBe('50.00');
    expect(r.grossValue).toBe('500.00');
  });

  it('TESOURO_DIRETO uses sellPrice', () => {
    const r = evaluate(
      { tesouroCode: 'TESOURO_SELIC_2029' },
      {
        tesouroQuotes: {
          TESOURO_SELIC_2029: {
            code: 'TESOURO_SELIC_2029',
            title: 'Tesouro Selic',
            maturityDate: cd('2029-03-01'),
            buyPrice: ds('98.00'),
            sellPrice: ds('98.50'),
            buyRatePct: ds('11.50'),
            sellRatePct: ds('11.75'),
            referenceDate: cd('2026-12-28'),
            freshness: freshness(),
          },
        },
      },
    );
    expect(r.priceSource).toBe('TESOURO_DIRETO');
    expect(r.unitPrice).toBe('98.50');
    expect(r.grossValue).toBe('985.00');
  });

  it('CURVE marks from averagePrice using CDI indexer', () => {
    const r = evaluate(
      { indexer: 'CDI', rateMode: 'PCT_CDI', ratePct: ds('100') },
      { macro: { cdi: { value: ds('13.65') } } as unknown as MarketContext['macro'] },
    );
    expect(r.priceSource).toBe('CURVE');
    expect(D(r.unitPrice).gt(D(100))).toBe(true);
    // grossValue = unitPrice * qty (allow 0.01 for double rounding).
    expect(D(r.grossValue).sub(D(r.unitPrice).times(10)).abs().lte(D('0.02'))).toBe(true);
  });

  it('COST_BASIS fallback when no rate and no quote', () => {
    const r = evaluate({});
    expect(r.priceSource).toBe('COST_BASIS');
    expect(r.unitPrice).toBe('100.00');
    expect(r.grossValue).toBe('1000.00');
    expect(r.grossGain).toBe('0.00');
  });
});

describe('evaluateFixedIncomeValuation — IR regressivo', () => {
  it('tax-exempt sub-types have 0% IR', () => {
    for (const sub of ['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA'] as FixedIncomeSubType[]) {
      const r = evaluate({ subType: sub, indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('100') });
      expect(r.isTaxExempt).toBe(true);
      expect(r.estimatedIrRatePct).toBe('0.00');
      expect(r.estimatedIrAmount).toBe('0.00');
    }
  });

  it('holdingDays <= 180 -> 22.5% on gain', () => {
    const r = evaluateFixedIncomeValuation({
      spec: makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') }),
      averagePrice: ds('100'),
      quantity: ds('10'),
      startDate: cd('2026-01-01'),
      asOfDate: cd('2026-06-30'), // 180 days
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(180);
    expect(r.estimatedIrRatePct).toBe('22.50');
    expect(r.grossGain).toBe('0.00');
    expect(r.estimatedIrAmount).toBe('0.00');
  });

  it('holdingDays = 181 -> 20% on gain', () => {
    const r = evaluateFixedIncomeValuation({
      spec: makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') }),
      averagePrice: ds('100'),
      quantity: ds('10'),
      startDate: cd('2026-01-01'),
      asOfDate: cd('2026-07-01'), // 181 days
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(181);
    expect(r.estimatedIrRatePct).toBe('20.00');
  });

  it('grossGain clamps to 0 on loss (no negative IR)', () => {
    const r = evaluate(
      { tesouroCode: 'X' },
      {
        tesouroQuotes: {
          X: {
            code: 'X',
            title: 'X',
            maturityDate: cd('2030-01-01'),
            buyPrice: ds('100.00'),
            sellPrice: ds('90.00'),
            buyRatePct: ds('12'),
            sellRatePct: ds('12'),
            referenceDate: cd('2026-12-28'),
            freshness: freshness(),
          },
        },
      },
    );
    expect(r.grossGain).toBe('0.00');
    expect(r.estimatedIrAmount).toBe('0.00');
    expect(r.estimatedNetValue).toBe(r.grossValue);
  });
});

describe('evaluateFixedIncomeValuation — result consistency', () => {
  it('estimatedNetValue = grossValue - estimatedIrAmount', () => {
    const r = evaluate({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') });
    expect(D(r.estimatedNetValue).toFixed(2)).toBe(
      D(r.grossValue).minus(D(r.estimatedIrAmount)).toFixed(2),
    );
  });

  it('estimatedIrRatePct matches rate * 100', () => {
    const r = evaluate({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') });
    expect(r.estimatedIrRatePct).toBe(
      D(regressiveIrRatePct(daysBetweenCivilDates(cd('2026-01-01'), asOfDate)))
        .times(100)
        .toFixed(2),
    );
  });
});

describe('evaluateFixedIncomeFromState — startDate resolution', () => {
  it('prioritizes earliest BUY order date over issueDate (secondary market / Tesouro)', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({ issueDate: cd('2025-01-01'), indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') }),
      averagePrice: ds('100'),
      quantity: ds('1'),
      asOfDate,
      orders: [{ date: cd('2026-01-01'), side: 'BUY' }],
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(daysBetweenCivilDates(cd('2026-01-01'), asOfDate));
  });

  it('uses issueDate when there are no BUY/SUBSCRIPTION orders', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({ issueDate: cd('2025-01-01'), indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') }),
      averagePrice: ds('100'),
      quantity: ds('1'),
      asOfDate,
      orders: [],
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(daysBetweenCivilDates(cd('2025-01-01'), asOfDate));
  });

  it('caps holdingDays at maturityDate for matured bonds', () => {
    const r = evaluateFixedIncomeValuation({
      spec: makeSpec({
        indexer: 'PREFIXADO',
        rateMode: 'FIXED',
        ratePct: ds('10'),
        maturityDate: cd('2026-04-01'),
      }),
      averagePrice: ds('100'),
      quantity: ds('1'),
      startDate: cd('2026-01-01'),
      asOfDate: cd('2028-12-28'),
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(daysBetweenCivilDates(cd('2026-01-01'), cd('2026-04-01')));
    expect(r.estimatedIrRatePct).toBe('22.50');
  });

  it('uses ANBIMA daily compounding for PCT_CDI over long horizons (5y @ 120% CDI)', () => {
    const factor = fixedIncomeGrowthFactor(
      makeSpec({ indexer: 'CDI', rateMode: 'PCT_CDI', ratePct: ds('120') }),
      {
        asOfDate: cd('2026-12-28'),
        cdiAnnualPct: ds('10.5'),
        selicAnnualPct: null,
        ipca12mPct: null,
        ipcaMonthlySeries: null,
      },
      1260,
    );
    expect(factor).not.toBeNull();
    // ANBIMA daily: (1 + ((1.105^(1/252) - 1) * 1.2))^1260 ~= 1.8204
    expect(Number(factor!.toFixed(4))).toBeGreaterThan(1.81);
  });

  it('falls back to Fisher ipca12m when ipcaMonthlySeries only partially covers horizon', () => {
    const factor = fixedIncomeGrowthFactor(
      makeSpec({
        subType: 'TESOURO_IPCA',
        indexer: 'IPCA',
        rateMode: 'SPREAD',
        ratePct: ds('6'),
      }),
      {
        asOfDate: cd('2026-12-28'),
        startDate: cd('2023-12-28'),
        valuationDate: cd('2026-12-28'),
        cdiAnnualPct: null,
        selicAnnualPct: null,
        ipca12mPct: ds('4.5'),
        ipcaMonthlySeries: [
          { date: cd('2026-06-01'), value: ds('0.4') },
          { date: cd('2026-07-01'), value: ds('0.4') },
        ],
      },
      756,
    );
    expect(factor).not.toBeNull();
    // 3 years at (1.045 * 1.06)^3 = 1.359... (not just 2 months of IPCA!)
    expect(Number(factor!.toFixed(3))).toBeGreaterThan(1.34);
  });

  it('uses earliest BUY order date when no issueDate', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') }),
      averagePrice: ds('100'),
      quantity: ds('1'),
      asOfDate,
      orders: [
        { date: cd('2026-06-01'), side: 'BUY' },
        { date: cd('2026-03-01'), side: 'BUY' },
        { date: cd('2026-11-01'), side: 'SELL' },
      ],
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(daysBetweenCivilDates(cd('2026-03-01'), asOfDate));
  });

  it('falls back to asOfDate when no orders', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('0') }),
      averagePrice: ds('100'),
      quantity: ds('1'),
      asOfDate,
      orders: [],
      market: makeMarket(),
    });
    expect(r.holdingDays).toBe(0);
    expect(r.priceSource).toBe('COST_BASIS');
  });

  it('audit regression: SPREAD with bd != 252 uses single exponentiation and filters ipcaMonthlySeries by (startDate, valuationDate]', () => {
    const factor = fixedIncomeGrowthFactor(
      makeSpec({ indexer: 'CDI', rateMode: 'SPREAD', ratePct: ds('5') }),
      {
        asOfDate: cd('2026-07-01'),
        cdiAnnualPct: ds('10'),
        selicAnnualPct: null,
        ipca12mPct: null,
        ipcaMonthlySeries: null,
      },
      126,
    );
    expect(factor).not.toBeNull();
    // ((1 + 0.10) * (1 + 0.05))^(126/252) = 1.155^0.5 = 1.074709...
    expect(factor!.toFixed(4)).toBe('1.0747');

    const ipcaFactor = fixedIncomeGrowthFactor(
      makeSpec({
        subType: 'TESOURO_IPCA',
        indexer: 'IPCA',
        rateMode: 'SPREAD',
        ratePct: ds('6'),
      }),
      {
        asOfDate: cd('2026-03-31'),
        startDate: cd('2026-02-01'),
        valuationDate: cd('2026-03-31'),
        cdiAnnualPct: null,
        selicAnnualPct: null,
        ipca12mPct: null,
        ipcaMonthlySeries: [
          { date: cd('2025-12-01'), value: ds('1.00') },
          { date: cd('2026-01-01'), value: ds('1.00') },
          { date: cd('2026-02-28'), value: ds('0.50') },
          { date: cd('2026-03-31'), value: ds('0.50') },
        ],
      },
      42,
    );
    expect(ipcaFactor).not.toBeNull();
    expect(ipcaFactor!.toFixed(3)).toBe('1.020');
  });
});

describe('F4: FIFO por lote (avos) — IR regressivo por data de aquisição', () => {
  const fifoOrders = [
    { date: cd('2024-01-01'), side: 'BUY', qty: ds('10'), unitPrice: ds('100') },
    { date: cd('2026-11-01'), side: 'BUY', qty: ds('10'), unitPrice: ds('110') },
    { date: cd('2026-12-01'), side: 'SELL', qty: ds('5'), unitPrice: ds('120') },
  ];
  // Posição remanescente: 5 de 2024-01-01 (custo 500) + 10 de 2026-11-01 (custo 1100).
  const remainingAvg = ds('106.66666666666666666667');

  it('MANUAL_PU: aplica alíquota regressiva por lote (15% avo antigo + 22.5% avo novo)', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({
        indexer: 'PREFIXADO',
        rateMode: 'FIXED',
        ratePct: ds('0'),
        manualUnitPrice: ds('121'),
      }),
      averagePrice: remainingAvg,
      quantity: ds('15'),
      asOfDate,
      orders: fifoOrders,
      market: makeMarket(),
    });
    expect(r.priceSource).toBe('MANUAL_PU');
    expect(r.grossValue).toBe('1815.00');
    expect(r.grossGain).toBe('215.00');
    // lot A: 5 × (121-100) = 105 × 15% (1092 dias) = 15.75
    // lot B: 10 × (121-110) = 110 × 22.5% (57 dias) = 24.75
    expect(r.estimatedIrAmount).toBe('40.50');
    expect(r.estimatedNetValue).toBe('1774.50');
    expect(r.holdingDays).toBe(daysBetweenCivilDates(cd('2024-01-01'), asOfDate));
    expect(r.estimatedIrRatePct).toBe('18.84');
  });

  it('CURVE: marca cada lote a partir da data do próprio lote (não da posição inteira)', () => {
    const spec = makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('100') });
    const inputs = {
      asOfDate,
      cdiAnnualPct: null,
      selicAnnualPct: null,
      ipca12mPct: null,
      ipcaMonthlySeries: null,
    };
    const bd1 = countBusinessDaysBetweenCivilDates(cd('2025-12-28'), asOfDate);
    const bd2 = countBusinessDaysBetweenCivilDates(cd('2026-06-28'), asOfDate);
    const f1 = fixedIncomeGrowthFactor(spec, { ...inputs, startDate: cd('2025-12-28') }, bd1)!;
    const f2 = fixedIncomeGrowthFactor(spec, { ...inputs, startDate: cd('2026-06-28') }, bd2)!;
    const expectedGross = D('1000').times(f1).plus(D('1000').times(f2)).toFixed(2);
    // Legado (bug): marca a posição inteira (20 cotas) desde 2025-12-28.
    const legacyGross = D('2000').times(f1).toFixed(2);
    expect(expectedGross).not.toBe(legacyGross);

    const r = evaluateFixedIncomeFromState({
      spec,
      averagePrice: ds('100'),
      quantity: ds('20'),
      asOfDate,
      orders: [
        { date: cd('2025-12-28'), side: 'BUY', qty: ds('10'), unitPrice: ds('100') },
        { date: cd('2026-06-28'), side: 'BUY', qty: ds('10'), unitPrice: ds('100') },
      ],
      market: makeMarket(),
    });
    expect(r.priceSource).toBe('CURVE');
    expect(r.grossValue).toBe(expectedGross);
    expect(r.grossValue).not.toBe(legacyGross);
  });

  it('COST_BASIS: sem curva disponível, custo fiscal total (soma dos lotes) sem ganho', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({}),
      averagePrice: remainingAvg,
      quantity: ds('15'),
      asOfDate,
      orders: fifoOrders,
      market: makeMarket(),
    });
    expect(r.priceSource).toBe('COST_BASIS');
    expect(r.grossValue).toBe('1600.00');
    expect(r.grossGain).toBe('0.00');
    expect(r.estimatedIrAmount).toBe('0.00');
    expect(r.unitPrice).toBe('106.67');
  });

  it('TESOURO_DIRETO: mesmo motor FIFO por lote com sellPrice único', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({
        indexer: 'PREFIXADO',
        rateMode: 'FIXED',
        ratePct: ds('0'),
        tesouroCode: 'TESOURO_SELIC_2029',
      }),
      averagePrice: remainingAvg,
      quantity: ds('15'),
      asOfDate,
      orders: fifoOrders,
      market: makeMarket({
        tesouroQuotes: {
          TESOURO_SELIC_2029: {
            code: 'TESOURO_SELIC_2029',
            title: 'Tesouro Selic',
            maturityDate: cd('2029-03-01'),
            buyPrice: ds('118.00'),
            sellPrice: ds('121.00'),
            buyRatePct: ds('11.50'),
            sellRatePct: ds('11.75'),
            referenceDate: cd('2026-12-28'),
            freshness: freshness(),
          },
        },
      }),
    });
    expect(r.priceSource).toBe('TESOURO_DIRETO');
    expect(r.grossValue).toBe('1815.00');
    expect(r.estimatedIrAmount).toBe('40.50');
  });

  it('paridade: lote único com qty equivale ao legado evaluateFixedIncomeValuation', () => {
    const spec = makeSpec({
      indexer: 'PREFIXADO',
      rateMode: 'FIXED',
      ratePct: ds('0'),
      manualUnitPrice: ds('121'),
    });
    const legacy = evaluateFixedIncomeValuation({
      spec,
      averagePrice: ds('100'),
      quantity: ds('10'),
      startDate: cd('2026-01-01'),
      asOfDate,
      market: makeMarket(),
    });
    const fifo = evaluateFixedIncomeFromState({
      spec,
      averagePrice: ds('100'),
      quantity: ds('10'),
      asOfDate,
      orders: [{ date: cd('2026-01-01'), side: 'BUY', qty: ds('10'), unitPrice: ds('100') }],
      market: makeMarket(),
    });
    expect(fifo).toEqual(legacy);
  });

  it('legado preservado: ordens sem qty caem no caminho de posição única', () => {
    const r = evaluateFixedIncomeFromState({
      spec: makeSpec({
        indexer: 'PREFIXADO',
        rateMode: 'FIXED',
        ratePct: ds('0'),
        manualUnitPrice: ds('121'),
      }),
      averagePrice: remainingAvg,
      quantity: ds('15'),
      asOfDate,
      orders: [{ date: cd('2024-01-01'), side: 'BUY' }],
      market: makeMarket(),
    });
    expect(r.priceSource).toBe('MANUAL_PU');
    // Comportamento legado: alíquota única sobre holdingDays da posição inteira.
    expect(r.estimatedIrAmount).toBe('32.25');
  });

  it('FIFO cobre LCI isenta, fees no lote, lote no mesmo dia (bd=0) e resgate total de lote', () => {
    // 1. LCI isenta com fees e resgate que zera o 1o lote completamente
    const exempt = evaluateFixedIncomeFromState({
      spec: makeSpec({ subType: 'LCI', indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('12'), manualUnitPrice: ds('120') }),
      averagePrice: ds('100'),
      quantity: ds('5'),
      asOfDate,
      orders: [
        { date: cd('2025-01-02'), side: 'BUY', qty: ds('10'), unitPrice: ds('100'), fees: ds('10'), sequence: 1 },
        { date: cd('2025-01-02'), side: 'SELL', qty: ds('10'), unitPrice: ds('100'), sequence: 2 },
        { date: cd('2026-12-28'), side: 'BUY', qty: ds('5'), unitPrice: ds('100') },
      ],
      market: makeMarket(),
    });
    expect(exempt.isTaxExempt).toBe(true);
    expect(exempt.estimatedIrAmount).toBe('0.00');
    expect(exempt.estimatedIrRatePct).toBe('0.00');

    // 2. CURVE com um lote no mesmo dia (bd = 0) + lote anterior com curva
    const mixedBd = evaluateFixedIncomeFromState({
      spec: makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('10') }),
      averagePrice: ds('100'),
      quantity: ds('15'),
      asOfDate,
      orders: [
        { date: cd('2026-01-02'), side: 'BUY', qty: ds('10'), unitPrice: ds('100') },
        { date: cd('2026-12-28'), side: 'BUY', qty: ds('5') }, // sem unitPrice -> fallbackAvg
      ],
      market: makeMarket(),
    });
    expect(mixedBd.priceSource).toBe('CURVE');
    expect(Number(mixedBd.grossValue)).toBeGreaterThan(1500);

    // 3. Todos os lotes vendidos (lots.length === 0) cai no fallback seguro
    const soldOut = evaluateFixedIncomeFromState({
      spec: makeSpec({ indexer: 'PREFIXADO', rateMode: 'FIXED', ratePct: ds('10') }),
      averagePrice: ds('100'),
      quantity: ds('0'),
      asOfDate,
      orders: [
        { date: cd('2026-01-02'), side: 'BUY', qty: ds('10'), unitPrice: ds('100') },
        { date: cd('2026-06-02'), side: 'SELL', qty: ds('10'), unitPrice: ds('105') },
      ],
      market: makeMarket(),
    });
    expect(soldOut.grossValue).toBe('0.00');
  });
});
