import { describe, expect, it } from 'vitest';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type AssetConfig,
} from '@/lib/domain/types';
import type { FiiCvmRecord, MarketQuote } from '@/lib/market/contracts';
import {
  D,
  computeDecimalMedian,
  computeNetDpaFromPayouts,
  computeNetPayoutPerUnit,
  evaluateAssetValuation,
  evaluateBazin,
  evaluateGraham,
  evaluateMagicNumber,
  evaluatePvp,
} from '@/lib/finance';

function makeQuote(
  ticker: string,
  price: string,
  fundamentals: MarketQuote['fundamentals'] = {},
): MarketQuote {
  return {
    ticker: asTickerSymbol(ticker),
    currency: 'BRL',
    price: asDecimalString(price),
    fundamentals,
    freshness: {
      source: 'DEMO_FIXTURE',
      fetchedAt: '2026-12-23T12:00:00Z',
      isStale: false,
    },
  };
}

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
    valuationRule: {
      type: 'BAZIN',
      targetDyPct: asDecimalString('6'),
      bazinBasis: 'AVG_5Y',
      proximityBandPct: asDecimalString('5'),
    },
    targetWeightPct: asDecimalString('20'),
    ...overrides,
  };
}

describe('Valuation Criteria Engine (Official Spec Tests #8–#13 + Edge Cases)', () => {
  it('#8 net Bazin applies LC 224/2025 JCP transition: 15% in 2025 (0.85) -> 17.5% in 2026 (0.825)', () => {
    const dpa2025 = computeNetDpaFromPayouts([
      {
        payDate: asCivilDate('2025-12-31'),
        type: 'JCP',
        perUnitGross: '1.00',
      },
    ]);
    expect(dpa2025.toFixed(4)).toBe('0.8500');

    const dpa2026 = computeNetDpaFromPayouts([
      {
        payDate: asCivilDate('2026-01-01'),
        type: 'JCP',
        perUnitGross: '1.00',
      },
    ]);
    expect(dpa2026.toFixed(4)).toBe('0.8250');

    const asset = makeAsset('ITSA4');
    const bazin2025 = evaluateBazin({ asset, netDpaAvg5y: dpa2025 });
    const bazin2026 = evaluateBazin({ asset, netDpaAvg5y: dpa2026 });

    // 0.85 / 0.06 = 14.17; 0.825 / 0.06 = 13.75
    expect(bazin2025.status).toBe('OK');
    expect(bazin2025.value).toBe('14.17');
    expect(bazin2026.status).toBe('OK');
    expect(bazin2026.value).toBe('13.75');
  });

  it('#9 flags extraordinaryDividendWarning when TTM_12M > 1.5 * AVG_5Y', () => {
    const asset = makeAsset('CPLE3');
    const quote = makeQuote('CPLE3', '10.00', {
      dpaAvg5y: asDecimalString('0.60'),
      dpa12m: asDecimalString('1.20'), // 2.0x > 1.5x
      isGrossDividendEstimate: true,
    });

    const evalRes = evaluateAssetValuation({
      asset,
      currentShares: D(10),
      quote,
    });

    expect(evalRes.bazin.status).toBe('OK');
    expect(evalRes.bazin.basisUsed).toBe('AVG_5Y');
    expect(evalRes.bazin.value).toBe('10.00');
    expect(evalRes.bazin.extraordinaryDividendWarning).toBe(true);
    expect(evalRes.bazin.isGrossEstimate).toBe(true);
    expect(evalRes.warnings.length).toBeGreaterThanOrEqual(2);
    expect(evalRes.status).toBe('NEAR_CEILING');
  });

  it('#10 Graham double-negative guard (LPA = -2, VPA = -5) returns NON_POSITIVE_FUNDAMENTALS and NEVER +15.00', () => {
    const asset = makeAsset('TURN3');
    const quote = makeQuote('TURN3', '8.00', {
      lpa: asDecimalString('-2'),
      vpa: asDecimalString('-5'),
    });

    const graham = evaluateGraham({ asset, quote });
    expect(graham.value).toBeNull();
    expect(graham.reason).toBe('NON_POSITIVE_FUNDAMENTALS');

    // Also guard single negative or zero
    const zeroLpa = evaluateGraham({
      asset,
      quote: makeQuote('TURN3', '8.00', {
        lpa: asDecimalString('0'),
        vpa: asDecimalString('10'),
      }),
    });
    expect(zeroLpa.value).toBeNull();
    expect(zeroLpa.reason).toBe('NON_POSITIVE_FUNDAMENTALS');
  });

  it('#11 FII Magic Number uses 12m median immune to outlier month (and ignores amortizations)', () => {
    const fiiAsset = makeAsset('MXRF11', {
      assetClass: 'FII',
      valuationProfile: 'FII_PAPER',
      valuationRule: {
        type: 'PVP_CAP',
        pvpCap: asDecimalString('1.02'),
        proximityBandPct: asDecimalString('5'),
      },
    });

    // 11 normal months at R$ 0.10 + 1 huge outlier month at R$ 1.00
    // Average would be ~0.175 (57 shares), median is strictly 0.10 (100 shares at price R$ 10.00)
    const monthlyYields = [
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '0.10',
      '1.00',
    ];

    const magic = evaluateMagicNumber({
      asset: fiiAsset,
      currentPrice: D('10.00'),
      currentShares: D(25),
      monthlyYields12m: monthlyYields,
    });

    expect(magic.basis).toBe('MEDIAN_12M_FII');
    expect(magic.monthlyIncomePerShare).toBe('0.1');
    expect(magic.sharesNeeded).toBe(100);
    expect(magic.progressPct).toBe('25.00');

    // Fallback to average when < 6 months available
    const magicShort = evaluateMagicNumber({
      asset: fiiAsset,
      currentPrice: D('10.00'),
      currentShares: D(10),
      monthlyYields12m: ['0.10', '0.12', '0.08'],
    });
    expect(magicShort.basis).toBe('AVG_12M_FII');
    expect(magicShort.sharesNeeded).toBe(100);
  });

  it('#12 NASD11 (0 dividend ETF) and WEGE3 (growth) return null Bazin/Graham/MagicNumber and DCA_NEUTRAL status', () => {
    const nasd11 = makeAsset('NASD11', {
      assetClass: 'ETF',
      valuationProfile: 'ETF_ACCUMULATION',
      valuationRule: { type: 'DCA_ONLY' },
    });
    const wege3 = makeAsset('WEGE3', {
      assetClass: 'STOCK',
      valuationProfile: 'STOCK_GROWTH',
      valuationRule: { type: 'DCA_ONLY' },
    });

    const nasdEval = evaluateAssetValuation({
      asset: nasd11,
      currentShares: D(5),
      quote: makeQuote('NASD11', '16.50', { dpa12m: asDecimalString('0') }),
    });

    expect(nasdEval.bazin.value).toBeNull();
    expect(nasdEval.bazin.status).toBe('NOT_APPLICABLE');
    expect(nasdEval.graham.value).toBeNull();
    expect(nasdEval.graham.reason).toBe('NOT_APPLICABLE');
    expect(nasdEval.magicNumber.sharesNeeded).toBeNull();
    expect(nasdEval.magicNumber.basis).toBe('NOT_APPLICABLE');
    expect(nasdEval.status).toBe('DCA_NEUTRAL');

    const wegeEval = evaluateAssetValuation({
      asset: wege3,
      currentShares: D(2),
      quote: makeQuote('WEGE3', '46.90', {
        lpa: asDecimalString('1.50'),
        vpa: asDecimalString('5.00'),
        dpa12m: asDecimalString('0.70'),
      }),
    });

    expect(wegeEval.bazin.value).toBeNull();
    expect(wegeEval.graham.value).toBeNull();
    expect(wegeEval.magicNumber.sharesNeeded).toBeNull();
    expect(wegeEval.status).toBe('DCA_NEUTRAL');
  });

  it('#13 P/VP with VP <= 0 returns null (NON_POSITIVE_VP) and never passes <= 1.00 criteria', () => {
    const asset = makeAsset('NEG11', {
      assetClass: 'FII',
      valuationProfile: 'FII_BRICK',
      valuationRule: {
        type: 'PVP_CAP',
        pvpCap: asDecimalString('1.00'),
      },
    });

    const negCvm: FiiCvmRecord = {
      ticker: asTickerSymbol('NEG11'),
      cnpj: '00.000.000/0001-00',
      name: 'FII Negativo',
      vpPerShare: asDecimalString('-5.00'),
      dataBaseVP: asCivilDate('2026-11-30'),
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt: '2026-12-01T00:00:00Z',
        isStale: false,
      },
    };

    const pvp = evaluatePvp({
      asset,
      quote: makeQuote('NEG11', '8.00'),
      fiiCvmRecord: negCvm,
    });

    expect(pvp.value).toBeNull();
    expect(pvp.reason).toBe('NON_POSITIVE_VP');
    expect(pvp.dataBaseVP).toBe('2026-11-30');

    const fullEval = evaluateAssetValuation({
      asset,
      currentShares: D(1),
      quote: makeQuote('NEG11', '8.00'),
      fiiCvmRecord: negCvm,
    });
    expect(fullEval.status).toBe('INSUFFICIENT_DATA');
    expect(fullEval.activeCeiling).toBeNull();
  });

  it('covers Graham split sanity check, bank caveat, CVM VP preference, stock Magic Number, MANUAL_CEILING, and PL_CAP', () => {
    const bank = makeAsset('ITSA4', {
      sector: 'Bancos e Holdings',
      valuationRule: {
        type: 'GRAHAM',
        proximityBandPct: asDecimalString('5'),
      },
    });
    const bankQuote = makeQuote('ITSA4', '10.00', {
      lpa: asDecimalString('2.00'),
      vpa: asDecimalString('8.00'),
      // Implied P/E = 10/2 = 5.0 vs trailingPE = 10.0 -> 50% deviation > 15%
      trailingPE: asDecimalString('10.00'),
      dpa12m: asDecimalString('1.20'),
    });

    const bankEval = evaluateAssetValuation({
      asset: bank,
      currentShares: D(20),
      quote: bankQuote,
    });
    // Graham = sqrt(22.5 * 2 * 8) = sqrt(360) = 18.97
    expect(bankEval.graham.reason).toBe('OK');
    expect(bankEval.graham.value).toBe('18.97');
    expect(bankEval.graham.splitDistortionWarning).toBe(true);
    expect(bankEval.graham.bankHoldingCaveat).toBe(true);
    expect(bankEval.status).toBe('BELOW_CEILING');
    // Stock monthly equiv Magic Number: 10 / (1.20 / 12) = 100
    expect(bankEval.magicNumber.basis).toBe('MONTHLY_EQUIV_STOCK');
    expect(bankEval.magicNumber.sharesNeeded).toBe(100);

    // MANUAL_CEILING above ceiling
    const manualAsset = makeAsset('SAPR4', {
      valuationRule: {
        type: 'MANUAL_CEILING',
        manualCeiling: asDecimalString('6.00'),
      },
    });
    const manualEval = evaluateAssetValuation({
      asset: manualAsset,
      currentShares: D(10),
      quote: makeQuote('SAPR4', '6.50'),
    });
    expect(manualEval.activeCeiling).toBe('6.00');
    expect(manualEval.status).toBe('ABOVE_CEILING');

    // PL_CAP
    const plAsset = makeAsset('WEGE3', {
      valuationProfile: 'STOCK_GROWTH',
      valuationRule: {
        type: 'PL_CAP',
        plCap: asDecimalString('30'),
      },
    });
    const plEval = evaluateAssetValuation({
      asset: plAsset,
      currentShares: D(1),
      quote: makeQuote('WEGE3', '42.00', { lpa: asDecimalString('1.50') }),
    });
    // Active ceiling = 1.50 * 30 = 45.00; 42.00 is below 45 * 0.95 = 42.75 -> BELOW_CEILING
    expect(plEval.activeCeiling).toBe('45.00');
    expect(plEval.status).toBe('BELOW_CEILING');
  });

  it('covers Bazin TTM_12M/MANUAL/fallback/zero paths, Graham insufficient data, P/VP precedence, and Magic Number edge cases', () => {
    expect(
      computeNetPayoutPerUnit({
        payDate: asCivilDate('2026-01-01'),
        type: 'DIVIDEND',
        perUnitGross: '0.50',
      }).toFixed(2),
    ).toBe('0.50');
    expect(
      computeNetPayoutPerUnit({
        payDate: asCivilDate('2026-01-01'),
        type: 'DIVIDEND',
        perUnitGross: '0',
      }).toFixed(2),
    ).toBe('0.00');
    expect(computeDecimalMedian([D('1'), D('3'), D('5')]).toFixed()).toBe('3');
    expect(() => computeDecimalMedian([])).toThrow(RangeError);

    // Bazin manual override
    const manualBazin = evaluateBazin({
      asset: makeAsset('MANU4', {
        manualOverrides: { dpaBase: asDecimalString('1.20') },
      }),
    });
    expect(manualBazin.basisUsed).toBe('MANUAL');
    expect(manualBazin.value).toBe('20.00');

    // Bazin TTM_12M requested + fallback to AVG_5Y
    const ttmAsset = makeAsset('TTM4', {
      valuationRule: {
        type: 'BAZIN',
        targetDyPct: asDecimalString('6'),
        bazinBasis: 'TTM_12M',
      },
    });
    expect(
      evaluateBazin({
        asset: ttmAsset,
        quote: makeQuote('TTM4', '10.00', { dpa12m: asDecimalString('0.60') }),
      }).basisUsed,
    ).toBe('TTM_12M');
    expect(
      evaluateBazin({
        asset: ttmAsset,
        quote: makeQuote('TTM4', '10.00', { dpaAvg5y: asDecimalString('0.60') }),
      }).basisUsed,
    ).toBe('AVG_5Y');

    // Bazin AVG_5Y fallback to TTM_12M
    expect(
      evaluateBazin({
        asset: makeAsset('FBK4'),
        quote: makeQuote('FBK4', '10.00', { dpa12m: asDecimalString('0.60') }),
      }).basisUsed,
    ).toBe('TTM_12M');

    // Bazin FII explicit without targetDy -> INSUFFICIENT_DATA; targetDy <= 0 -> NOT_APPLICABLE; dpa <= 0 -> NOT_APPLICABLE
    const fiiBazinNoDy = makeAsset('FIIB11', {
      assetClass: 'FII',
      valuationProfile: 'FII_BRICK',
      valuationRule: { type: 'BAZIN' },
    });
    expect(evaluateBazin({ asset: fiiBazinNoDy }).status).toBe('INSUFFICIENT_DATA');
    expect(
      evaluateBazin({
        asset: makeAsset('ZERO4', {
          valuationRule: { type: 'BAZIN', targetDyPct: asDecimalString('0') },
        }),
      }).status,
    ).toBe('NOT_APPLICABLE');
    expect(
      evaluateBazin({
        asset: makeAsset('NODPA4'),
        quote: makeQuote('NODPA4', '10.00', { dpa12m: asDecimalString('0') }),
      }).status,
    ).toBe('NOT_APPLICABLE');
    expect(evaluateBazin({ asset: makeAsset('EMPTY4') }).status).toBe(
      'INSUFFICIENT_DATA',
    );

    // Graham insufficient data
    expect(
      evaluateGraham({ asset: makeAsset('NOLPA4'), quote: makeQuote('NOLPA4', '10') })
        .reason,
    ).toBe('INSUFFICIENT_DATA');

    // P/VP override precedence & insufficient data
    const pvpManual = evaluatePvp({
      asset: makeAsset('OVRD11', {
        assetClass: 'FII',
        valuationProfile: 'FII_PAPER',
        manualOverrides: {
          vpReference: asDecimalString('10.00'),
          vpReferenceDate: asCivilDate('2026-11-30'),
        },
      }),
      quote: makeQuote('OVRD11', '9.80'),
    });
    expect(pvpManual.value).toBe('0.98');
    expect(pvpManual.dataBaseVP).toBe('2026-11-30');

    const pvpVpaOverride = evaluatePvp({
      asset: makeAsset('VPA4', {
        manualOverrides: { vpa: asDecimalString('10.00') },
      }),
      quote: makeQuote('VPA4', '12.00'),
    });
    expect(pvpVpaOverride.value).toBe('1.2');

    const pvpBookVal = evaluatePvp({
      asset: makeAsset('BOOK4'),
      quote: makeQuote('BOOK4', '15.00', { bookValue: asDecimalString('10.00') }),
    });
    expect(pvpBookVal.value).toBe('1.5');

    const pvpNoPrice = evaluatePvp({
      asset: makeAsset('NOP4', {
        manualOverrides: { vpReference: asDecimalString('10.00') },
      }),
    });
    expect(pvpNoPrice.reason).toBe('INSUFFICIENT_DATA');

    const pvpNoVp = evaluatePvp({
      asset: makeAsset('NOVP4'),
      quote: makeQuote('NOVP4', '10.00'),
    });
    expect(pvpNoVp.reason).toBe('INSUFFICIENT_DATA');

    // Magic Number FII fallback to netDpa12m and zero income stock
    const fiiFallback = evaluateMagicNumber({
      asset: makeAsset('FIIF11', {
        assetClass: 'FII',
        valuationProfile: 'FII_PAPER',
      }),
      currentPrice: D('12.00'),
      currentShares: D('0'),
      netDpa12m: '1.20',
    });
    expect(fiiFallback.basis).toBe('AVG_12M_FII');
    expect(fiiFallback.sharesNeeded).toBe(120);

    const noDivStock = evaluateMagicNumber({
      asset: makeAsset('NODIV4'),
      currentPrice: D('10.00'),
      currentShares: D('5'),
      netDpa12m: '0',
    });
    expect(noDivStock.sharesNeeded).toBeNull();
    expect(noDivStock.basis).toBe('NOT_APPLICABLE');

    // Asset with STOCK_GROWTH and BAZIN rule -> DCA_NEUTRAL fallback
    const growthWithBazin = evaluateAssetValuation({
      asset: makeAsset('GRW3', {
        valuationProfile: 'STOCK_GROWTH',
        valuationRule: { type: 'BAZIN', targetDyPct: asDecimalString('6') },
      }),
      currentShares: D('1'),
      quote: makeQuote('GRW3', '50.00'),
    });
    expect(growthWithBazin.status).toBe('DCA_NEUTRAL');
  });

  it('v1.1c-hardening: evaluateBazin handles null netDpa via == null for isGrossEstimate', () => {
    const bazinAvg = evaluateBazin({
      asset: makeAsset('ESTI4', {
        valuationRule: { type: 'BAZIN', targetDyPct: asDecimalString('6'), bazinBasis: 'AVG_5Y' },
      }),
      quote: makeQuote('ESTI4', '10.00', {
        dpaAvg5y: asDecimalString('0.90'),
        isGrossDividendEstimate: true,
      }),
      netDpaAvg5y: null as unknown as undefined,
    });
    expect(bazinAvg.status).toBe('OK');
    expect(bazinAvg.isGrossEstimate).toBe(true);

    const bazinTtm = evaluateBazin({
      asset: makeAsset('ESTT4', {
        valuationRule: { type: 'BAZIN', targetDyPct: asDecimalString('6'), bazinBasis: 'TTM_12M' },
      }),
      quote: makeQuote('ESTT4', '10.00', {
        dpa12m: asDecimalString('0.60'),
        isGrossDividendEstimate: true,
      }),
      netDpaTtm12m: null as unknown as undefined,
    });
    expect(bazinTtm.status).toBe('OK');
    expect(bazinTtm.isGrossEstimate).toBe(true);
  });
});
