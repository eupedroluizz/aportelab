/**
 * Fixed Income (Renda Fixa) pricing engine — AporteLab v1.2b.
 *
 * Pure decimal.js math. Zero React/Dexie/Next imports. Zero float64 money.
 * Zero new Date() — all dates are Civil Dates via ./decimal helpers.
 *
 * CVM Res. 19/20: neutral mathematical copy only. No "COMPRE/VENDA" or
 * return guarantees. IRPF 2026: FIXED_INCOME belongs to the WITHHELD_SOURCE
 * tax domain (retido na fonte), never DARF 6015.
 */

import type {
  CivilDate,
  DecimalString,
  FixedIncomeSpec,
  FixedIncomeSubType,
} from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import {
  D,
  Decimal,
  HUNDRED,
  ONE,
  ZERO,
  civilDateToEpochDay,
  clampMinZero,
  compareCivilDates,
  daysBetweenCivilDates,
  roundMoney,
} from './decimal';

/** Price source used by the unit-price hierarchy. */
export type FixedIncomePriceSource =
  | 'MANUAL_PU'
  | 'TESOURO_DIRETO'
  | 'CURVE'
  | 'COST_BASIS';

/** Result of marking a fixed-income position to its unit price. */
export interface FixedIncomeValuationResult {
  unitPrice: DecimalString;
  grossValue: DecimalString;
  grossGain: DecimalString;
  estimatedIrRatePct: DecimalString;
  estimatedIrAmount: DecimalString;
  estimatedNetValue: DecimalString;
  holdingDays: number;
  isTaxExempt: boolean;
  priceSource: FixedIncomePriceSource;
}

/** Macro/series inputs needed for curve marking. */
export interface FixedIncomeMarketInputs {
  asOfDate: CivilDate;
  startDate?: CivilDate;
  valuationDate?: CivilDate;
  cdiAnnualPct: DecimalString | null;
  selicAnnualPct: DecimalString | null;
  ipca12mPct: DecimalString | null;
  ipcaMonthlySeries:
    | ReadonlyArray<{ date: CivilDate; value: DecimalString }>
    | null;
}

/** Sub-types that are IR-exempt under Brazilian rules. */
const TAX_EXEMPT_SUB_TYPES: ReadonlySet<FixedIncomeSubType> = new Set([
  'LCI',
  'LCA',
  'CRI',
  'CRA',
  'DEBENTURE_INCENTIVADA',
]);

const CALENDAR_DAYS_PER_YEAR = 365;
const BUSINESS_DAYS_PER_YEAR = 252;

/**
 * Counts business days (Seg–Sex, deterministic, no JS Date) in the half-open
 * interval (start, end]. Uses civilDateToEpochDay where
 * (epochDay + 4) % 7 => 0=Dom,1=Seg,2=Ter,3=Qua,4=Qui,5=Sex,6=Sáb.
 */
export function countBusinessDaysBetweenCivilDates(
  start: CivilDate | string,
  end: CivilDate | string,
): number {
  const startEpoch = civilDateToEpochDay(start);
  const endEpoch = civilDateToEpochDay(end);
  if (endEpoch <= startEpoch) {
    return 0;
  }
  let count = 0;
  for (let day = startEpoch + 1; day <= endEpoch; day += 1) {
    const weekday = (((day + 4) % 7) + 7) % 7; // 0=Dom .. 6=Sáb
    if (weekday >= 1 && weekday <= 5) {
      count += 1;
    }
  }
  return count;
}

/**
 * Approximates business days from calendar days (252/365 convention).
 * Kept as a documented fallback; countBusinessDaysBetweenCivilDates is exact.
 */
export function approximateBusinessDays(calendarDays: number): number {
  return Math.round((calendarDays * BUSINESS_DAYS_PER_YEAR) / CALENDAR_DAYS_PER_YEAR);
}

/**
 * Computes the indexer growth factor over `bd` business days for a given
 * FixedIncomeSpec. Returns null when the required market rate is unavailable
 * (caller falls back to cost basis).
 *
 * Formulas:
 *   PREFIXADO/FIXED:            (1 + ratePct/100)^(bd/252)
 *   CDI PCT_CDI (ANBIMA daily): (1 + (((1 + cdi/100)^(1/252)) - 1) * (ratePct/100))^bd
 *   CDI SPREAD:                 ((1 + cdi/100) * (1 + ratePct/100))^(bd/252)
 *   SELIC: same as CDI using selic annual
 *   IPCA SPREAD (Fisher):       ((1 + ipca12m/100) * (1 + ratePct/100))^(bd/252)
 *   IPCA with monthly series:   prod(1 + ipcaMonthly/100) * (1 + ratePct/100)^(bd/252)
 *   IGPM: treated like IPCA with graceful fallback -> null if no data
 */
export function fixedIncomeGrowthFactor(
  spec: FixedIncomeSpec,
  inputs: FixedIncomeMarketInputs,
  bd: number,
): Decimal | null {
  if (bd <= 0) {
    return ONE;
  }
  const { indexer, rateMode, ratePct } = spec;
  const r = D(ratePct).div(HUNDRED);
  const bdFactor = D(bd).div(D(BUSINESS_DAYS_PER_YEAR));

  const safePow = (base: Decimal): Decimal | null => {
    if (base.lte(ZERO)) return null;
    return base.pow(bdFactor);
  };

  const compoundDailyPctRate = (annual: Decimal): Decimal | null => {
    const annualBase = ONE.plus(annual.div(HUNDRED));
    if (annualBase.lte(ZERO)) return null;
    const dailyBase = annualBase.pow(ONE.div(D(BUSINESS_DAYS_PER_YEAR)));
    const dailyFactor = ONE.plus(dailyBase.minus(ONE).times(r));
    if (dailyFactor.lte(ZERO)) return null;
    return dailyFactor.pow(D(bd));
  };

  switch (indexer) {
    case 'PREFIXADO': {
      if (rateMode === 'FIXED') {
        return safePow(ONE.plus(r));
      }
      return null;
    }
    case 'CDI': {
      const cdi = inputs.cdiAnnualPct ? D(inputs.cdiAnnualPct) : null;
      if (cdi === null) return null;
      if (rateMode === 'PCT_CDI') {
        return compoundDailyPctRate(cdi);
      }
      if (rateMode === 'SPREAD') {
        const combinedAnnual = ONE.plus(cdi.div(HUNDRED)).times(ONE.plus(r));
        return safePow(combinedAnnual);
      }
      if (rateMode === 'FIXED') {
        return safePow(ONE.plus(r));
      }
      return null;
    }
    case 'SELIC': {
      const selic = inputs.selicAnnualPct ? D(inputs.selicAnnualPct) : null;
      if (selic === null) return null;
      if (rateMode === 'PCT_CDI') {
        return compoundDailyPctRate(selic);
      }
      if (rateMode === 'SPREAD') {
        const combinedAnnual = ONE.plus(selic.div(HUNDRED)).times(ONE.plus(r));
        return safePow(combinedAnnual);
      }
      if (rateMode === 'FIXED') {
        return safePow(ONE.plus(r));
      }
      return null;
    }
    case 'IPCA': {
      if (rateMode === 'SPREAD') {
        const series = inputs.ipcaMonthlySeries;
        if (series && series.length > 0) {
          const filtered =
            inputs.startDate && inputs.valuationDate
              ? series.filter(
                  (pt) =>
                    compareCivilDates(pt.date, inputs.startDate!) > 0 &&
                    compareCivilDates(pt.date, inputs.valuationDate!) <= 0,
                )
              : series;
          const expectedMinMonths =
            inputs.startDate && inputs.valuationDate
              ? Math.max(
                  1,
                  Math.floor(
                    daysBetweenCivilDates(inputs.startDate, inputs.valuationDate) / 31,
                  ) - 1,
                )
              : 1;
          if (filtered.length >= expectedMinMonths) {
            let acc = ONE;
            for (const point of filtered) {
              const monthFactor = ONE.plus(D(point.value).div(HUNDRED));
              if (monthFactor.lte(ZERO)) return null;
              acc = acc.times(monthFactor);
            }
            const realFactor = safePow(ONE.plus(r));
            if (realFactor === null) return null;
            return acc.times(realFactor);
          }
        }
        const ipca12m = inputs.ipca12mPct ? D(inputs.ipca12mPct) : null;
        if (ipca12m !== null) {
          const combinedAnnual = ONE.plus(ipca12m.div(HUNDRED)).times(ONE.plus(r));
          return safePow(combinedAnnual);
        }
      }
      return null;
    }
    case 'IGPM': {
      // Treated like IPCA with graceful fallback: no public IGPM series in
      // MarketContext, so we cannot mark the curve. Fall back to cost basis.
      return null;
    }
  }
  return null;
}

/** Returns the valuation date: asOfDate clamped to maturity (if earlier). */
export function fixedIncomeValuationDate(
  asOfDate: CivilDate,
  maturityDate?: CivilDate | null,
): CivilDate {
  if (!maturityDate) {
    return asOfDate;
  }
  return compareCivilDates(asOfDate, maturityDate) <= 0 ? asOfDate : maturityDate;
}

/** Returns whether a fixed-income sub-type is IR-exempt (LCI, LCA, CRI,
 * CRA, debenture incentivada) or explicitly flagged by the user. */
export function isFixedIncomeTaxExempt(spec: FixedIncomeSpec): boolean {
  if (spec.isTaxExempt === true) {
    return true;
  }
  return TAX_EXEMPT_SUB_TYPES.has(spec.subType);
}

/**
 * Regressive IR table (dias corridos between startDate and asOfDate):
 *   <= 180   -> 22.5%
 *   181..360 -> 20%
 *   361..720 -> 17.5%
 *   > 720    -> 15%
 */
export function regressiveIrRatePct(holdingDays: number): Decimal {
  if (holdingDays <= 180) return D('0.225');
  if (holdingDays <= 360) return D('0.20');
  if (holdingDays <= 720) return D('0.175');
  return D('0.15');
}

/**
 * Full fixed-income valuation. Hierarchy:
 *   1. spec.manualUnitPrice            -> MANUAL_PU
 *   2. market.tesouroQuotes[tesouroCode].sellPrice -> TESOURO_DIRETO
 *   3. curve marking from averagePrice -> CURVE
 *   4. averagePrice fallback           -> COST_BASIS
 */
export function evaluateFixedIncomeValuation(params: {
  spec: FixedIncomeSpec;
  averagePrice: DecimalString;
  quantity: DecimalString;
  startDate: CivilDate;
  asOfDate: CivilDate;
  market: MarketContext;
}): FixedIncomeValuationResult {
  const { spec, averagePrice, quantity, startDate, asOfDate, market } = params;

  const qty = D(quantity);
  const costBasis = D(averagePrice).times(qty);
  const isTaxExempt = isFixedIncomeTaxExempt(spec);
  const maturityDate = spec.maturityDate;
  const valuationDate = fixedIncomeValuationDate(asOfDate, maturityDate);
  const holdingDays = Math.max(0, daysBetweenCivilDates(startDate, valuationDate));

  const buildResult = (
    unitPrice: Decimal,
    priceSource: FixedIncomePriceSource,
  ): FixedIncomeValuationResult => {
    const grossValue = unitPrice.times(qty);
    const grossGain = clampMinZero(grossValue.minus(costBasis));
    const irRate = isTaxExempt ? ZERO : regressiveIrRatePct(holdingDays);
    const irAmount = grossGain.times(irRate);
    return {
      unitPrice: roundMoney(unitPrice),
      grossValue: roundMoney(grossValue),
      grossGain: roundMoney(grossGain),
      estimatedIrRatePct: roundMoney(irRate.times(HUNDRED)),
      estimatedIrAmount: roundMoney(irAmount),
      estimatedNetValue: roundMoney(grossValue.minus(irAmount)),
      holdingDays,
      isTaxExempt,
      priceSource,
    };
  };

  // 1. Manual unit price (user override — maximum priority).
  if (spec.manualUnitPrice !== undefined && D(spec.manualUnitPrice).gt(ZERO)) {
    return buildResult(D(spec.manualUnitPrice), 'MANUAL_PU');
  }

  // 2. Tesouro Direto quote (sell price for redemption/mark-to-market).
  if (
    spec.tesouroCode &&
    market.tesouroQuotes &&
    market.tesouroQuotes[spec.tesouroCode]
  ) {
    return buildResult(D(market.tesouroQuotes[spec.tesouroCode]!.sellPrice), 'TESOURO_DIRETO');
  }

  // 3. Curve marking from averagePrice over business days.
  const bd = countBusinessDaysBetweenCivilDates(startDate, valuationDate);

  const inputs: FixedIncomeMarketInputs = {
    asOfDate,
    startDate,
    valuationDate,
    cdiAnnualPct: market.macro?.cdi?.value ?? null,
    selicAnnualPct: market.macro?.selic?.value ?? null,
    ipca12mPct: market.macro?.ipca12m?.value ?? null,
    ipcaMonthlySeries: market.macroSeries?.ipcaMonthly ?? null,
  };

  const factor = fixedIncomeGrowthFactor(spec, inputs, bd);

  if (factor !== null && factor.gt(ZERO) && bd > 0) {
    return buildResult(D(averagePrice).times(factor), 'CURVE');
  }

  // 4. Fallback to cost basis (average price).
  return buildResult(D(averagePrice), 'COST_BASIS');
}

/**
 * Convenience wrapper that evaluates per-lot FIFO (when orders carry `qty`)
 * or falls back to single-position evaluation using earliest BUY/SUBSCRIPTION
 * order date ?? spec.issueDate ?? asOfDate.
 */
export interface FixedIncomeLotOrderInput {
  date: CivilDate;
  side: string;
  qty?: DecimalString;
  unitPrice?: DecimalString;
  fees?: DecimalString;
  sequence?: number;
}

export interface EvaluateFixedIncomeFromStateParams {
  spec: FixedIncomeSpec;
  averagePrice: DecimalString;
  quantity: DecimalString;
  asOfDate: CivilDate;
  orders: ReadonlyArray<FixedIncomeLotOrderInput>;
  market: MarketContext;
}

interface FiFifoLot {
  date: CivilDate;
  qty: Decimal;
  unitCost: Decimal;
}

function buildRemainingFifoLots(
  orders: ReadonlyArray<FixedIncomeLotOrderInput>,
  asOfDate: CivilDate,
  fallbackAvg: Decimal,
): FiFifoLot[] {
  const sorted = orders
    .filter((o) => compareCivilDates(o.date, asOfDate) <= 0)
    .map((order, idx) => ({ order, idx }))
    .sort((a, b) => {
      const cmp = compareCivilDates(a.order.date, b.order.date);
      if (cmp !== 0) return cmp;
      const pA = a.order.side === 'SELL' ? 2 : 1;
      const pB = b.order.side === 'SELL' ? 2 : 1;
      if (pA !== pB) return pA - pB;
      return (a.order.sequence ?? a.idx) - (b.order.sequence ?? b.idx);
    });

  const lots: FiFifoLot[] = [];
  for (const { order } of sorted) {
    if (!order.qty) continue;
    const q = D(order.qty);
    if (q.lte(ZERO)) continue;
    if (order.side === 'BUY' || order.side === 'SUBSCRIPTION') {
      const unitCost = order.unitPrice
        ? D(order.unitPrice).plus(order.fees ? D(order.fees).div(q) : ZERO)
        : fallbackAvg;
      lots.push({ date: order.date, qty: q, unitCost });
    } else if (order.side === 'SELL') {
      let remaining = q;
      while (remaining.gt(ZERO) && lots.length > 0) {
        const head = lots[0]!;
        if (head.qty.lte(remaining)) {
          remaining = remaining.minus(head.qty);
          lots.shift();
        } else {
          head.qty = head.qty.minus(remaining);
          remaining = ZERO;
        }
      }
    }
  }
  return lots;
}

export function evaluateFixedIncomeFromState(
  params: EvaluateFixedIncomeFromStateParams,
): FixedIncomeValuationResult {
  const { spec, asOfDate, orders, market } = params;
  const fallbackAvg = D(params.averagePrice);
  const hasLotQty = orders.some(
    (o) => (o.side === 'BUY' || o.side === 'SUBSCRIPTION') && o.qty !== undefined,
  );

  if (hasLotQty) {
    const lots = buildRemainingFifoLots(orders, asOfDate, fallbackAvg);
    if (lots.length > 0) {
      const isTaxExempt = isFixedIncomeTaxExempt(spec);
      const valuationDate = fixedIncomeValuationDate(asOfDate, spec.maturityDate);
      const holdingDays = Math.max(0, daysBetweenCivilDates(lots[0]!.date, valuationDate));
      const baseInputs: FixedIncomeMarketInputs = {
        asOfDate,
        valuationDate,
        cdiAnnualPct: market.macro?.cdi?.value ?? null,
        selicAnnualPct: market.macro?.selic?.value ?? null,
        ipca12mPct: market.macro?.ipca12m?.value ?? null,
        ipcaMonthlySeries: market.macroSeries?.ipcaMonthly ?? null,
      };

      const fixedUnitPrice =
        spec.manualUnitPrice !== undefined && D(spec.manualUnitPrice).gt(ZERO)
          ? { price: D(spec.manualUnitPrice), source: 'MANUAL_PU' as const }
          : spec.tesouroCode && market.tesouroQuotes?.[spec.tesouroCode]
            ? { price: D(market.tesouroQuotes[spec.tesouroCode]!.sellPrice), source: 'TESOURO_DIRETO' as const }
            : null;

      let priceSource: FixedIncomePriceSource = fixedUnitPrice?.source ?? 'COST_BASIS';
      let lotGrossList: Decimal[];
      if (fixedUnitPrice) {
        lotGrossList = lots.map((lot) => lot.qty.times(fixedUnitPrice.price));
      } else {
        const curveValues: Decimal[] = [];
        let allValid = true;
        let anyAccrued = false;
        for (const lot of lots) {
          const bd = countBusinessDaysBetweenCivilDates(lot.date, valuationDate);
          const cost = lot.qty.times(lot.unitCost);
          if (bd <= 0) {
            curveValues.push(cost);
            continue;
          }
          const factor = fixedIncomeGrowthFactor(spec, { ...baseInputs, startDate: lot.date }, bd);
          if (factor !== null && factor.gt(ZERO)) {
            curveValues.push(cost.times(factor));
            anyAccrued = true;
          } else {
            allValid = false;
            break;
          }
        }
        if (allValid && anyAccrued) {
          priceSource = 'CURVE';
          lotGrossList = curveValues;
        } else {
          priceSource = 'COST_BASIS';
          lotGrossList = lots.map((lot) => lot.qty.times(lot.unitCost));
        }
      }

      let totalQty = ZERO;
      let totalGross = ZERO;
      let totalGain = ZERO;
      let totalIr = ZERO;
      for (let i = 0; i < lots.length; i += 1) {
        const lot = lots[i]!;
        const gross = lotGrossList[i]!;
        const cost = lot.qty.times(lot.unitCost);
        const gain = clampMinZero(gross.minus(cost));
        const lotDays = Math.max(0, daysBetweenCivilDates(lot.date, valuationDate));
        const irRate = isTaxExempt ? ZERO : regressiveIrRatePct(lotDays);
        totalQty = totalQty.plus(lot.qty);
        totalGross = totalGross.plus(gross);
        totalGain = totalGain.plus(gain);
        totalIr = totalIr.plus(gain.times(irRate));
      }

      const unitPrice = totalQty.gt(ZERO) ? totalGross.div(totalQty) : fallbackAvg;
      const effectiveIrRate = isTaxExempt
        ? ZERO
        : totalGain.gt(ZERO)
          ? totalIr.div(totalGain)
          : regressiveIrRatePct(holdingDays);

      return {
        unitPrice: roundMoney(unitPrice),
        grossValue: roundMoney(totalGross),
        grossGain: roundMoney(totalGain),
        estimatedIrRatePct: roundMoney(effectiveIrRate.times(HUNDRED)),
        estimatedIrAmount: roundMoney(totalIr),
        estimatedNetValue: roundMoney(totalGross.minus(totalIr)),
        holdingDays,
        isTaxExempt,
        priceSource,
      };
    }
  }

  let earliestOrderDate: CivilDate | null = null;
  for (const order of orders) {
    if (order.side === 'BUY' || order.side === 'SUBSCRIPTION') {
      if (
        earliestOrderDate === null ||
        compareCivilDates(order.date, earliestOrderDate) < 0
      ) {
        earliestOrderDate = order.date;
      }
    }
  }
  const startDate = earliestOrderDate ?? spec.issueDate ?? asOfDate;

  return evaluateFixedIncomeValuation({
    spec,
    averagePrice: params.averagePrice,
    quantity: params.quantity,
    startDate,
    asOfDate,
    market,
  });
}
