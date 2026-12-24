/**
 * Pure valuation criteria comparator (Compliance CVM Res. 19/20 — neutral user criteria).
 * Implements Bazin (LC 224/2025 JCP 15% -> 17.5%), Graham (double-negative guard),
 * dynamic P/VP (CVM VP/cota + VP <= 0 guard), Magic Number (FII median 12m / stock monthly equiv),
 * and Status vs. User Criteria.
 */

import {
  DEFAULT_PROXIMITY_BAND_PCT,
  EXTRAORDINARY_DIVIDEND_RATIO,
  SPLIT_SANITY_CHECK_TOLERANCE,
  getJcpTaxRate,
} from '@/lib/domain/constants';
import type {
  AssetConfig,
  CivilDate,
  DividendType,
  ValuationProfile,
} from '@/lib/domain/types';
import type {
  BazinEvaluation,
  GrahamEvaluation,
  MagicNumberEvaluation,
  PvpEvaluation,
  ValuationEvaluation,
  ValuationStatus,
} from '@/lib/finance/contracts';
import type { FiiCvmRecord, MarketQuote } from '@/lib/market/contracts';
import {
  D,
  Decimal,
  HUNDRED,
  ONE,
  ZERO,
  roundMoney,
  toDecimalString,
  type DecimalInput,
} from './decimal';

export interface PayoutItem {
  payDate: CivilDate;
  type: DividendType;
  perUnitGross: DecimalInput;
}

/**
 * Computes net per-unit dividend applying LC 224/2025 JCP withholding tax:
 * 15% up to 2025-12-31, 17.5% from 2026-01-01 onward.
 */
export function computeNetPayoutPerUnit(payout: PayoutItem): Decimal {
  const gross = D(payout.perUnitGross);
  if (gross.lte(ZERO)) return ZERO;
  if (payout.type === 'JCP') {
    const jcpTaxRate = D(getJcpTaxRate(payout.payDate));
    return gross.times(ONE.minus(jcpTaxRate));
  }
  return gross;
}

/**
 * Computes total net DPA across a list of itemized Dividend / JCP payouts.
 */
export function computeNetDpaFromPayouts(
  payouts: ReadonlyArray<PayoutItem>,
): Decimal {
  let total = ZERO;
  for (const payout of payouts) {
    total = total.plus(computeNetPayoutPerUnit(payout));
  }
  return total;
}

/**
 * Computes median of a non-empty array of Decimals.
 */
export function computeDecimalMedian(values: ReadonlyArray<Decimal>): Decimal {
  if (values.length === 0) {
    throw new RangeError('Cannot compute median of an empty list.');
  }
  const sorted = [...values].sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return sorted[mid - 1]!.plus(sorted[mid]!).div(D(2));
}

export interface EvaluateBazinParams {
  asset: AssetConfig;
  quote?: MarketQuote;
  netDpaAvg5y?: DecimalInput | null;
  netDpaTtm12m?: DecimalInput | null;
}

const BAZIN_DISABLED_PROFILES: ReadonlySet<ValuationProfile> = new Set([
  'STOCK_GROWTH',
  'ETF_ACCUMULATION',
  'GENERIC_DCA',
]);

export function evaluateBazin(params: EvaluateBazinParams): BazinEvaluation {
  const { asset, quote, netDpaAvg5y, netDpaTtm12m } = params;
  const profile = asset.valuationProfile;

  const isFiiProfile = profile === 'FII_PAPER' || profile === 'FII_BRICK';
  const isExplicitBazin = asset.valuationRule.type === 'BAZIN';

  if (BAZIN_DISABLED_PROFILES.has(profile) || (isFiiProfile && !isExplicitBazin)) {
    return {
      value: null,
      status: 'NOT_APPLICABLE',
      dpaBase: null,
      basisUsed: null,
      targetDyPct: asset.valuationRule.targetDyPct ?? null,
      isGrossEstimate: false,
      extraordinaryDividendWarning: false,
    };
  }

  const targetDyRaw =
    asset.valuationRule.targetDyPct ?? (profile === 'STOCK_DIVIDEND' ? '6' : undefined);

  if (targetDyRaw === undefined) {
    return {
      value: null,
      status: 'INSUFFICIENT_DATA',
      dpaBase: null,
      basisUsed: null,
      targetDyPct: null,
      isGrossEstimate: false,
      extraordinaryDividendWarning: false,
    };
  }

  const targetDyPct = D(targetDyRaw);
  if (targetDyPct.lte(ZERO)) {
    return {
      value: null,
      status: 'NOT_APPLICABLE',
      dpaBase: null,
      basisUsed: null,
      targetDyPct: toDecimalString(targetDyPct),
      isGrossEstimate: false,
      extraordinaryDividendWarning: false,
    };
  }

  const fundamentals = quote?.fundamentals;
  const avg5yRaw =
    netDpaAvg5y !== undefined && netDpaAvg5y !== null
      ? D(netDpaAvg5y)
      : fundamentals?.dpaAvg5y !== undefined && fundamentals.dpaAvg5y !== null
        ? D(fundamentals.dpaAvg5y)
        : null;

  const ttm12mRaw =
    netDpaTtm12m !== undefined && netDpaTtm12m !== null
      ? D(netDpaTtm12m)
      : fundamentals?.dpa12m !== undefined && fundamentals.dpa12m !== null
        ? D(fundamentals.dpa12m)
        : null;

  const extraordinaryDividendWarning =
    avg5yRaw !== null &&
    ttm12mRaw !== null &&
    avg5yRaw.gt(ZERO) &&
    ttm12mRaw.gt(avg5yRaw.times(D(EXTRAORDINARY_DIVIDEND_RATIO)));

  let dpaBase: Decimal | null = null;
  let basisUsed: 'AVG_5Y' | 'TTM_12M' | 'MANUAL' | null = null;
  let isGrossEstimate = false;

  if (asset.manualOverrides?.dpaBase !== undefined) {
    dpaBase = D(asset.manualOverrides.dpaBase);
    basisUsed = 'MANUAL';
    isGrossEstimate = false;
  } else {
    const preferredBasis = asset.valuationRule.bazinBasis ?? 'AVG_5Y';
    const usedMarketSource =
      (preferredBasis === 'AVG_5Y' && netDpaAvg5y === undefined) ||
      (preferredBasis === 'TTM_12M' && netDpaTtm12m === undefined);

    if (preferredBasis === 'AVG_5Y') {
      if (avg5yRaw !== null) {
        dpaBase = avg5yRaw;
        basisUsed = 'AVG_5Y';
        isGrossEstimate =
          netDpaAvg5y === undefined && Boolean(fundamentals?.isGrossDividendEstimate);
      } else if (ttm12mRaw !== null) {
        dpaBase = ttm12mRaw;
        basisUsed = 'TTM_12M';
        isGrossEstimate =
          netDpaTtm12m === undefined && Boolean(fundamentals?.isGrossDividendEstimate);
      }
    } else {
      if (ttm12mRaw !== null) {
        dpaBase = ttm12mRaw;
        basisUsed = 'TTM_12M';
        isGrossEstimate =
          usedMarketSource && Boolean(fundamentals?.isGrossDividendEstimate);
      } else if (avg5yRaw !== null) {
        dpaBase = avg5yRaw;
        basisUsed = 'AVG_5Y';
        isGrossEstimate =
          netDpaAvg5y === undefined && Boolean(fundamentals?.isGrossDividendEstimate);
      }
    }
  }

  if (dpaBase === null) {
    return {
      value: null,
      status: 'INSUFFICIENT_DATA',
      dpaBase: null,
      basisUsed: null,
      targetDyPct: toDecimalString(targetDyPct),
      isGrossEstimate: false,
      extraordinaryDividendWarning,
    };
  }

  if (dpaBase.lte(ZERO)) {
    return {
      value: null,
      status: 'NOT_APPLICABLE',
      dpaBase: toDecimalString(dpaBase),
      basisUsed,
      targetDyPct: toDecimalString(targetDyPct),
      isGrossEstimate,
      extraordinaryDividendWarning,
    };
  }

  const ceiling = dpaBase.div(targetDyPct.div(HUNDRED));

  return {
    value: roundMoney(ceiling),
    status: 'OK',
    dpaBase: toDecimalString(dpaBase),
    basisUsed,
    targetDyPct: toDecimalString(targetDyPct),
    isGrossEstimate,
    extraordinaryDividendWarning,
  };
}

export interface EvaluateGrahamParams {
  asset: AssetConfig;
  quote?: MarketQuote;
}

const BANK_HOLDING_SECTOR_REGEX = /banc|bank|financ|holding|segur/i;

export function evaluateGraham(params: EvaluateGrahamParams): GrahamEvaluation {
  const { asset, quote } = params;
  const bankHoldingCaveat = Boolean(
    asset.sector && BANK_HOLDING_SECTOR_REGEX.test(asset.sector),
  );

  if (
    asset.valuationProfile !== 'STOCK_DIVIDEND' ||
    asset.assetClass !== 'STOCK'
  ) {
    return {
      value: null,
      reason: 'NOT_APPLICABLE',
      lpa: null,
      vpa: null,
      splitDistortionWarning: false,
      bankHoldingCaveat,
    };
  }

  const lpaRaw = asset.manualOverrides?.lpa ?? quote?.fundamentals?.lpa ?? null;
  const vpaRaw =
    asset.manualOverrides?.vpa ??
    quote?.fundamentals?.vpa ??
    quote?.fundamentals?.bookValue ??
    null;

  if (lpaRaw === null || vpaRaw === null) {
    return {
      value: null,
      reason: 'INSUFFICIENT_DATA',
      lpa: lpaRaw !== null ? toDecimalString(D(lpaRaw)) : null,
      vpa: vpaRaw !== null ? toDecimalString(D(vpaRaw)) : null,
      splitDistortionWarning: false,
      bankHoldingCaveat,
    };
  }

  const lpa = D(lpaRaw);
  const vpa = D(vpaRaw);

  // Mandatory double-negative guard BEFORE multiplication.
  if (lpa.lte(ZERO) || vpa.lte(ZERO)) {
    return {
      value: null,
      reason: 'NON_POSITIVE_FUNDAMENTALS',
      lpa: toDecimalString(lpa),
      vpa: toDecimalString(vpa),
      splitDistortionWarning: false,
      bankHoldingCaveat,
    };
  }

  const grahamValue = D('22.5').times(lpa).times(vpa).sqrt();

  let splitDistortionWarning = false;
  const trailingPeRaw = quote?.fundamentals?.trailingPE;
  if (quote?.price && trailingPeRaw !== undefined && trailingPeRaw !== null) {
    const price = D(quote.price);
    const trailingPe = D(trailingPeRaw);
    if (price.gt(ZERO) && trailingPe.gt(ZERO)) {
      const impliedPe = price.div(lpa);
      const ratioDeviation = impliedPe.div(trailingPe).minus(ONE).abs();
      if (ratioDeviation.gt(D(SPLIT_SANITY_CHECK_TOLERANCE))) {
        splitDistortionWarning = true;
      }
    }
  }

  return {
    value: roundMoney(grahamValue),
    reason: 'OK',
    lpa: toDecimalString(lpa),
    vpa: toDecimalString(vpa),
    splitDistortionWarning,
    bankHoldingCaveat,
  };
}

export interface EvaluatePvpParams {
  asset: AssetConfig;
  quote?: MarketQuote;
  fiiCvmRecord?: FiiCvmRecord;
}

const PVP_DISABLED_PROFILES: ReadonlySet<ValuationProfile> = new Set([
  'STOCK_GROWTH',
  'ETF_ACCUMULATION',
  'GENERIC_DCA',
]);

export function evaluatePvp(params: EvaluatePvpParams): PvpEvaluation {
  const { asset, quote, fiiCvmRecord } = params;
  const pvpCap =
    asset.manualOverrides?.pvpCap ?? asset.valuationRule.pvpCap ?? null;

  if (
    PVP_DISABLED_PROFILES.has(asset.valuationProfile) &&
    asset.valuationRule.type !== 'PVP_CAP'
  ) {
    return {
      value: null,
      reason: 'NOT_APPLICABLE',
      vpReference: null,
      dataBaseVP: null,
      pvpCap,
    };
  }

  let vpRaw: string | null = null;
  let dataBaseVP: CivilDate | null = null;

  if (asset.manualOverrides?.vpReference !== undefined) {
    vpRaw = asset.manualOverrides.vpReference;
    dataBaseVP = asset.manualOverrides.vpReferenceDate ?? null;
  } else if (fiiCvmRecord?.vpPerShare !== undefined) {
    vpRaw = fiiCvmRecord.vpPerShare;
    dataBaseVP = fiiCvmRecord.dataBaseVP;
  } else if (asset.manualOverrides?.vpa !== undefined) {
    vpRaw = asset.manualOverrides.vpa;
    dataBaseVP = asset.manualOverrides.vpReferenceDate ?? null;
  } else if (quote?.fundamentals?.vpa !== undefined && quote.fundamentals.vpa !== null) {
    vpRaw = quote.fundamentals.vpa;
  } else if (
    quote?.fundamentals?.bookValue !== undefined &&
    quote.fundamentals.bookValue !== null
  ) {
    vpRaw = quote.fundamentals.bookValue;
  }

  if (vpRaw === null) {
    return {
      value: null,
      reason: 'INSUFFICIENT_DATA',
      vpReference: null,
      dataBaseVP,
      pvpCap,
    };
  }

  const vp = D(vpRaw);
  // Mandatory VP <= 0 guard (prevents negative P/VP passing <= cap checks).
  if (vp.lte(ZERO)) {
    return {
      value: null,
      reason: 'NON_POSITIVE_VP',
      vpReference: toDecimalString(vp),
      dataBaseVP,
      pvpCap,
    };
  }

  if (!quote?.price || D(quote.price).lte(ZERO)) {
    return {
      value: null,
      reason: 'INSUFFICIENT_DATA',
      vpReference: toDecimalString(vp),
      dataBaseVP,
      pvpCap,
    };
  }

  const pvpValue = D(quote.price).div(vp);

  return {
    value: toDecimalString(pvpValue.toDecimalPlaces(4, Decimal.ROUND_HALF_UP)),
    reason: 'OK',
    vpReference: toDecimalString(vp),
    dataBaseVP,
    pvpCap,
  };
}

export interface EvaluateMagicNumberParams {
  asset: AssetConfig;
  currentPrice: Decimal | null;
  currentShares: Decimal;
  /** Strictly non-amortization monthly per-share yields over last 12 months. */
  monthlyYields12m?: ReadonlyArray<DecimalInput>;
  /** Net 12m per-share dividend (for dividend stocks or fallback). */
  netDpa12m?: DecimalInput | null;
}

const MAGIC_NUMBER_DISABLED_PROFILES: ReadonlySet<ValuationProfile> = new Set([
  'STOCK_GROWTH',
  'ETF_ACCUMULATION',
  'GENERIC_DCA',
]);

export function evaluateMagicNumber(
  params: EvaluateMagicNumberParams,
): MagicNumberEvaluation {
  const { asset, currentPrice, currentShares, monthlyYields12m, netDpa12m } =
    params;

  const currentSharesStr = toDecimalString(currentShares);

  if (
    MAGIC_NUMBER_DISABLED_PROFILES.has(asset.valuationProfile) ||
    currentPrice === null ||
    currentPrice.lte(ZERO)
  ) {
    return {
      sharesNeeded: null,
      basis: 'NOT_APPLICABLE',
      monthlyIncomePerShare: null,
      currentShares: currentSharesStr,
      progressPct: null,
    };
  }

  const isFii =
    asset.assetClass === 'FII' ||
    asset.valuationProfile === 'FII_PAPER' ||
    asset.valuationProfile === 'FII_BRICK';

  let monthlyIncome: Decimal | null = null;
  let basis: MagicNumberEvaluation['basis'] = 'NOT_APPLICABLE';

  if (isFii) {
    const positiveMonthly = (monthlyYields12m ?? [])
      .map((v) => D(v))
      .filter((v) => v.gt(ZERO));

    if (positiveMonthly.length >= 6) {
      monthlyIncome = computeDecimalMedian(positiveMonthly);
      basis = 'MEDIAN_12M_FII';
    } else if (positiveMonthly.length > 0) {
      let sum = ZERO;
      for (const v of positiveMonthly) {
        sum = sum.plus(v);
      }
      monthlyIncome = sum.div(D(positiveMonthly.length));
      basis = 'AVG_12M_FII';
    } else if (netDpa12m !== undefined && netDpa12m !== null && D(netDpa12m).gt(ZERO)) {
      monthlyIncome = D(netDpa12m).div(D(12));
      basis = 'AVG_12M_FII';
    }
  } else {
    if (netDpa12m !== undefined && netDpa12m !== null && D(netDpa12m).gt(ZERO)) {
      monthlyIncome = D(netDpa12m).div(D(12));
      basis = 'MONTHLY_EQUIV_STOCK';
    }
  }

  if (monthlyIncome === null || monthlyIncome.lte(ZERO)) {
    return {
      sharesNeeded: null,
      basis: 'NOT_APPLICABLE',
      monthlyIncomePerShare: null,
      currentShares: currentSharesStr,
      progressPct: null,
    };
  }

  const sharesNeeded = currentPrice.div(monthlyIncome).ceil().toNumber();
  const progressPct =
    sharesNeeded > 0
      ? roundMoney(currentShares.div(D(sharesNeeded)).times(HUNDRED))
      : null;

  return {
    sharesNeeded,
    basis,
    monthlyIncomePerShare: toDecimalString(
      monthlyIncome.toDecimalPlaces(6, Decimal.ROUND_HALF_UP),
    ),
    currentShares: currentSharesStr,
    progressPct,
  };
}

export interface EvaluateAssetValuationParams {
  asset: AssetConfig;
  currentShares: Decimal;
  quote?: MarketQuote;
  fiiCvmRecord?: FiiCvmRecord;
  monthlyYields12m?: ReadonlyArray<DecimalInput>;
  netDpaAvg5y?: DecimalInput | null;
  netDpaTtm12m?: DecimalInput | null;
}

/**
 * Full valuation evaluation for a single asset against user-defined criteria.
 */
export function evaluateAssetValuation(
  params: EvaluateAssetValuationParams,
): ValuationEvaluation {
  const {
    asset,
    currentShares,
    quote,
    fiiCvmRecord,
    monthlyYields12m,
    netDpaAvg5y,
    netDpaTtm12m,
  } = params;

  const currentPrice =
    quote?.price !== undefined && D(quote.price).gt(ZERO)
      ? D(quote.price)
      : null;

  const bazin = evaluateBazin({
    asset,
    quote,
    netDpaAvg5y,
    netDpaTtm12m,
  });

  const graham = evaluateGraham({
    asset,
    quote,
  });

  const pvp = evaluatePvp({
    asset,
    quote,
    fiiCvmRecord,
  });

  const effectiveDpa12m =
    netDpaTtm12m !== undefined && netDpaTtm12m !== null && D(netDpaTtm12m).gt(ZERO)
      ? netDpaTtm12m
      : asset.manualOverrides?.dpaBase ?? quote?.fundamentals?.dpa12m ?? null;

  const magicNumber = evaluateMagicNumber({
    asset,
    currentPrice,
    currentShares,
    monthlyYields12m,
    netDpa12m: effectiveDpa12m,
  });

  const warnings: string[] = [];
  if (bazin.extraordinaryDividendWarning) {
    warnings.push('Possível dividendo extraordinário (TTM 12m > 1,5x média 5a)');
  }
  if (bazin.isGrossEstimate) {
    warnings.push('Estimativa de provento bruto (fonte não separa Dividendo de JCP)');
  }
  if (graham.splitDistortionWarning) {
    warnings.push('Fundamentos em atualização (possível split recente)');
  }
  if (graham.bankHoldingCaveat && graham.reason === 'OK') {
    warnings.push('Referência matemática de Graham tem limitações para bancos/holdings');
  }

  // Determine active ceiling and ValuationStatus against user criteria.
  const rule = asset.valuationRule;
  const isDcaProfile =
    asset.valuationProfile === 'STOCK_GROWTH' ||
    asset.valuationProfile === 'ETF_ACCUMULATION' ||
    asset.valuationProfile === 'GENERIC_DCA';

  let activeCeiling: Decimal | null = null;
  let status: ValuationStatus;

  if (rule.type === 'DCA_ONLY') {
    activeCeiling = null;
    status = 'DCA_NEUTRAL';
  } else {
    switch (rule.type) {
      case 'MANUAL_CEILING': {
        const manual = asset.manualOverrides?.manualCeiling ?? rule.manualCeiling;
        activeCeiling = manual !== undefined ? D(manual) : null;
        break;
      }
      case 'BAZIN': {
        activeCeiling = bazin.value !== null ? D(bazin.value) : null;
        break;
      }
      case 'GRAHAM': {
        activeCeiling = graham.value !== null ? D(graham.value) : null;
        break;
      }
      case 'PVP_CAP': {
        const vpRef = pvp.vpReference !== null ? D(pvp.vpReference) : null;
        const cap = pvp.pvpCap !== null ? D(pvp.pvpCap) : null;
        if (vpRef !== null && vpRef.gt(ZERO) && cap !== null && cap.gt(ZERO)) {
          activeCeiling = vpRef.times(cap);
        }
        break;
      }
      case 'PL_CAP': {
        const lpaRaw = asset.manualOverrides?.lpa ?? quote?.fundamentals?.lpa;
        const plCapRaw = rule.plCap;
        if (
          lpaRaw !== undefined &&
          lpaRaw !== null &&
          plCapRaw !== undefined &&
          D(lpaRaw).gt(ZERO) &&
          D(plCapRaw).gt(ZERO)
        ) {
          activeCeiling = D(lpaRaw).times(D(plCapRaw));
        }
        break;
      }
    }

    if (
      isDcaProfile &&
      activeCeiling === null &&
      rule.type !== 'MANUAL_CEILING' &&
      rule.type !== 'PL_CAP'
    ) {
      status = 'DCA_NEUTRAL';
    } else if (activeCeiling === null || currentPrice === null) {
      status = 'INSUFFICIENT_DATA';
    } else {
      const bandRatio = D(
        rule.proximityBandPct ?? DEFAULT_PROXIMITY_BAND_PCT,
      ).div(HUNDRED);
      const nearFloor = activeCeiling.times(ONE.minus(bandRatio));

      if (currentPrice.gt(activeCeiling)) {
        status = 'ABOVE_CEILING';
      } else if (currentPrice.gte(nearFloor)) {
        status = 'NEAR_CEILING';
      } else {
        status = 'BELOW_CEILING';
      }
    }
  }

  const marginToCeilingPct =
    activeCeiling !== null &&
    activeCeiling.gt(ZERO) &&
    currentPrice !== null
      ? roundMoney(
          activeCeiling.minus(currentPrice).div(activeCeiling).times(HUNDRED),
        )
      : null;

  return {
    assetId: asset.id,
    ticker: asset.ticker,
    currentPrice: currentPrice !== null ? roundMoney(currentPrice) : null,
    activeCeiling: activeCeiling !== null ? roundMoney(activeCeiling) : null,
    marginToCeilingPct,
    status,
    bazin,
    graham,
    pvp,
    magicNumber,
    warnings,
  };
}
