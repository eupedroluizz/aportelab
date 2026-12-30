/**
 * Pure portfolio return, YoC, goal deficit, monthly evolution, and benchmark math:
 * - Total Return (per-asset and zero-double-counting portfolio global)
 * - Yield on Cost (YoC)
 * - Goal deficit (fixed_cycle and percentage modes)
 * - TWR (quota method immune to large inflows / zero-balance freezes)
 * - MWR / XIRR (bracketing + Brent's method in Decimal, 30-day minimum horizon)
 * - Real Return (Fisher), IPCA geometric accumulation, CDI Base 100 (BCB SGS 12)
 * - Civil Date LOCF (Last Observation Carried Forward)
 */

import { MIN_XIRR_HORIZON_DAYS } from '@/lib/domain/constants';
import type {
  AssetConfig,
  CashLedgerEntry,
  CivilDate,
  DecimalString,
  DividendEvent,
  GoalMode,
  Order,
  PortfolioState,
  ValuationProfile,
} from '@/lib/domain/types';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';
import type { BcbSeriesPoint } from '@/lib/market/contracts';
import {
  D,
  HUNDRED,
  ONE,
  ZERO,
  addDaysToCivilDate,
  clampMinZero,
  compareCivilDates,
  daysBetweenCivilDates,
  getCivilDateMonth,
  maxDecimal,
  minDecimal,
  roundMoney,
  toDecimalString,
  type Decimal,
  type DecimalInput,
} from './decimal';

export interface AssetReturnMetrics {
  unrealizedPnL: Decimal;
  unrealizedPnLPct: Decimal | null;
  totalReturnAmount: Decimal;
  totalReturnPct: Decimal | null;
}

/**
 * Per-asset Total Return = (marketValue - fiscalCostBasis) + realizedPnL
 *                        + netDividendsReceived + amortizationExcessTaxable
 */
export function computeAssetTotalReturn(params: {
  marketValue: Decimal;
  fiscalCostBasis: Decimal;
  netExternalCostBasis?: Decimal;
  realizedPnL: Decimal;
  netDividendsReceived: Decimal;
  amortizationExcessTaxable: Decimal;
}): AssetReturnMetrics {
  const {
    marketValue,
    fiscalCostBasis,
    netExternalCostBasis,
    realizedPnL,
    netDividendsReceived,
    amortizationExcessTaxable,
  } = params;

  const unrealizedPnL = marketValue.minus(fiscalCostBasis);
  const unrealizedPnLPct = fiscalCostBasis.gt(ZERO)
    ? unrealizedPnL.div(fiscalCostBasis).times(HUNDRED)
    : null;

  const totalReturnAmount = unrealizedPnL
    .plus(realizedPnL)
    .plus(netDividendsReceived)
    .plus(amortizationExcessTaxable);

  const returnBase =
    netExternalCostBasis && netExternalCostBasis.gt(ZERO)
      ? netExternalCostBasis
      : fiscalCostBasis;

  const totalReturnPct = returnBase.gt(ZERO)
    ? totalReturnAmount.div(returnBase).times(HUNDRED)
    : null;

  return {
    unrealizedPnL,
    unrealizedPnLPct,
    totalReturnAmount,
    totalReturnPct,
  };
}

/**
 * Computes current Cash / Caixinha balance from CashLedgerEntry records.
 */
export function computeCashBalance(
  cashLedger: ReadonlyArray<CashLedgerEntry>,
  asOfDate?: CivilDate,
): Decimal {
  let balance = ZERO;
  for (const entry of cashLedger) {
    if (asOfDate && compareCivilDates(entry.date, asOfDate) > 0) continue;
    const amt = D(entry.amount);
    switch (entry.type) {
      case 'DEPOSIT':
      case 'DIVIDEND_CREDIT':
      case 'SELL_CREDIT':
        balance = balance.plus(amt);
        break;
      case 'BUY_DEBIT':
      case 'WITHDRAWAL':
        balance = balance.minus(amt);
        break;
    }
  }
  return balance;
}

/**
 * Computes Net External Cash Flow (zero double-counting of reinvested dividends):
 * sum(DEPOSIT) - sum(WITHDRAWAL).
 * When cashLedger is empty, falls back to net NEW_CASH order outflows.
 */
export function computeNetExternalCashFlow(
  cashLedger: ReadonlyArray<CashLedgerEntry>,
  orders: ReadonlyArray<Order> = [],
  asOfDate?: CivilDate,
): Decimal {
  const filteredLedger = asOfDate
    ? cashLedger.filter((e) => compareCivilDates(e.date, asOfDate) <= 0)
    : cashLedger;
  const hasExternalLedgerEntries = filteredLedger.some(
    (e) => e.type === 'DEPOSIT' || e.type === 'WITHDRAWAL',
  );

  if (hasExternalLedgerEntries) {
    let netExternal = ZERO;
    for (const entry of filteredLedger) {
      if (entry.type === 'DEPOSIT') {
        netExternal = netExternal.plus(D(entry.amount));
      } else if (entry.type === 'WITHDRAWAL') {
        netExternal = netExternal.minus(D(entry.amount));
      }
    }
    return netExternal;
  }

  let fallbackExternal = ZERO;
  for (const order of orders) {
    if (asOfDate && compareCivilDates(order.date, asOfDate) > 0) continue;
    const q = D(order.qty);
    const p = D(order.unitPrice);
    const f = D(order.fees);
    if (
      (order.side === 'BUY' || order.side === 'SUBSCRIPTION') &&
      order.fundedBy !== 'CASH_BALANCE'
    ) {
      fallbackExternal = fallbackExternal.plus(q.times(p).plus(f));
    } else if (order.side === 'SELL') {
      fallbackExternal = fallbackExternal.minus(q.times(p).minus(f));
    }
  }
  return fallbackExternal;
}

/**
 * Computes portfolio global Total Return without double-counting reinvested dividends:
 * totalReturn = (totalMarketValue + cashBalance) - netExternalCashFlow.
 */
export function computePortfolioGlobalReturn(params: {
  totalMarketValue: Decimal;
  cashBalance: Decimal;
  netExternalCashFlow: Decimal;
}): {
  totalEquity: Decimal;
  totalReturnAmount: Decimal;
  totalReturnPct: Decimal | null;
} {
  const totalEquity = params.totalMarketValue.plus(params.cashBalance);
  const totalReturnAmount = totalEquity.minus(params.netExternalCashFlow);
  const totalReturnPct = params.netExternalCashFlow.gt(ZERO)
    ? totalReturnAmount.div(params.netExternalCashFlow).times(HUNDRED)
    : null;
  return { totalEquity, totalReturnAmount, totalReturnPct };
}

/**
 * Yield on Cost (YoC %) = (netDividends12mPerShare / averagePrice) * 100.
 * Returns null if averagePrice <= 0 or ETF_ACCUMULATION. Excludes amortizations.
 */
export function computeYieldOnCostPct(
  netDividends12mPerShare: Decimal,
  averagePrice: Decimal,
  valuationProfile: ValuationProfile,
): Decimal | null {
  if (valuationProfile === 'ETF_ACCUMULATION' || averagePrice.lte(ZERO)) {
    return null;
  }
  return netDividends12mPerShare.div(averagePrice).times(HUNDRED);
}

export interface GoalDeficitResult {
  goalTargetAmount: Decimal;
  remainingToGoalAmount: Decimal;
  goalProgressPct: Decimal;
}

/**
 * Computes goal target, remaining deficit, and progress percentage for both
 * `fixed_cycle` and `percentage` goal modes.
 */
export function computeGoalDeficit(params: {
  goalMode: GoalMode;
  targetWeightPct: Decimal;
  targetFixedAmount?: Decimal;
  cycleTargetAmount?: Decimal;
  totalEquity: Decimal;
  marketValue: Decimal;
  contributedAmount: Decimal;
}): GoalDeficitResult {
  const {
    goalMode,
    targetWeightPct,
    targetFixedAmount,
    cycleTargetAmount,
    totalEquity,
    marketValue,
    contributedAmount,
  } = params;

  if (goalMode === 'fixed_cycle') {
    const goalTargetAmount =
      targetFixedAmount !== undefined
        ? targetFixedAmount
        : cycleTargetAmount !== undefined
          ? cycleTargetAmount.times(targetWeightPct).div(HUNDRED)
          : ZERO;

    const remainingToGoalAmount = clampMinZero(
      goalTargetAmount.minus(contributedAmount),
    );
    const goalProgressPct = goalTargetAmount.gt(ZERO)
      ? contributedAmount.div(goalTargetAmount).times(HUNDRED)
      : ZERO;
    return { goalTargetAmount, remainingToGoalAmount, goalProgressPct };
  }

  const goalTargetAmount = totalEquity.times(targetWeightPct).div(HUNDRED);
  const remainingToGoalAmount = clampMinZero(
    goalTargetAmount.minus(marketValue),
  );
  const goalProgressPct = goalTargetAmount.gt(ZERO)
    ? marketValue.div(goalTargetAmount).times(HUNDRED)
    : ZERO;

  return { goalTargetAmount, remainingToGoalAmount, goalProgressPct };
}

export interface AssetGoalMetrics {
  goalTargetAmount: Decimal;
  remainingToGoalAmount: Decimal;
  goalProgressPct: Decimal;
  targetShares: DecimalString | null;
  remainingSharesToGoal: DecimalString | null;
  includedInOverall: boolean;
  achievedAmount: Decimal;
}

/**
 * Computes per-asset goal metrics across all goalBasis modes:
 * WEIGHT (legacy percentage/fixed_cycle), VALUE, SHARES, and NONE.
 */
export function computeAssetGoalMetrics(params: {
  asset: AssetConfig;
  goalMode: PortfolioState['portfolio']['goalMode'];
  targetWeight: Decimal;
  cycleTargetAmount?: Decimal;
  totalEquity: Decimal;
  marketValue: Decimal;
  contributedAmount: Decimal;
  qty: Decimal;
  currentPrice: Decimal | null;
}): AssetGoalMetrics {
  const {
    asset,
    goalMode,
    targetWeight,
    cycleTargetAmount,
    totalEquity,
    marketValue,
    contributedAmount,
    qty,
    currentPrice,
  } = params;

  const basis = asset.goalBasis ?? 'WEIGHT';

  if (basis === 'NONE') {
    return {
      goalTargetAmount: ZERO,
      remainingToGoalAmount: ZERO,
      goalProgressPct: ZERO,
      targetShares: asset.targetShares ?? null,
      remainingSharesToGoal: null,
      includedInOverall: false,
      achievedAmount: ZERO,
    };
  }

  if (basis === 'VALUE') {
    const target =
      asset.targetFixedAmount !== undefined
        ? maxDecimal(ZERO, D(asset.targetFixedAmount))
        : ZERO;
    const remaining = clampMinZero(target.minus(marketValue));
    const progress = target.gt(ZERO)
      ? marketValue.div(target).times(HUNDRED)
      : ZERO;
    return {
      goalTargetAmount: target,
      remainingToGoalAmount: remaining,
      goalProgressPct: progress,
      targetShares: asset.targetShares ?? null,
      remainingSharesToGoal: null,
      includedInOverall: target.gt(ZERO),
      achievedAmount: minDecimal(marketValue, target),
    };
  }

  if (basis === 'SHARES') {
    const configuredShares =
      asset.targetShares !== undefined
        ? maxDecimal(ZERO, D(asset.targetShares))
        : null;
    if (configuredShares === null || configuredShares.lte(ZERO)) {
      return {
        goalTargetAmount: ZERO,
        remainingToGoalAmount: ZERO,
        goalProgressPct: ZERO,
        targetShares: asset.targetShares ?? null,
        remainingSharesToGoal:
          configuredShares !== null ? toDecimalString(ZERO) : null,
        includedInOverall: false,
        achievedAmount: ZERO,
      };
    }

    const remainingShares = clampMinZero(configuredShares.minus(qty));
    const targetAmount =
      currentPrice !== null ? configuredShares.times(currentPrice) : ZERO;
    const remainingAmount =
      currentPrice !== null ? remainingShares.times(currentPrice) : ZERO;
    const rawProgress = qty.div(configuredShares).times(HUNDRED);
    const progress = minDecimal(HUNDRED, maxDecimal(ZERO, rawProgress));

    return {
      goalTargetAmount: targetAmount,
      remainingToGoalAmount: remainingAmount,
      goalProgressPct: progress,
      targetShares: toDecimalString(configuredShares),
      remainingSharesToGoal: toDecimalString(remainingShares),
      includedInOverall: targetAmount.gt(ZERO),
      achievedAmount: minDecimal(marketValue, targetAmount),
    };
  }

  // WEIGHT — legacy v1 behavior via computeGoalDeficit.
  const goal = computeGoalDeficit({
    goalMode,
    targetWeightPct: targetWeight,
    targetFixedAmount:
      asset.targetFixedAmount !== undefined
        ? D(asset.targetFixedAmount)
        : undefined,
    cycleTargetAmount,
    totalEquity,
    marketValue,
    contributedAmount,
  });

  const achieved =
    goalMode === 'fixed_cycle'
      ? minDecimal(contributedAmount, goal.goalTargetAmount)
      : minDecimal(marketValue, goal.goalTargetAmount);

  return {
    goalTargetAmount: goal.goalTargetAmount,
    remainingToGoalAmount: goal.remainingToGoalAmount,
    goalProgressPct: goal.goalProgressPct,
    targetShares: asset.targetShares ?? null,
    remainingSharesToGoal: null,
    includedInOverall: goal.goalTargetAmount.gt(ZERO),
    achievedAmount: achieved,
  };
}

/**
 * Builds chronological monthly evolution series of cumulative net external
 * contributions and monthly/cumulative net dividends.
 */
export function computeMonthlyEvolution(params: {
  cashLedger: ReadonlyArray<CashLedgerEntry>;
  orders: ReadonlyArray<Order>;
  dividends: ReadonlyArray<DividendEvent>;
  assets?: ReadonlyArray<Pick<AssetConfig, 'id' | 'currency'>>;
  usdBrlRate?: DecimalInput | null;
  asOfDate?: CivilDate;
}): MonthlyEvolutionPoint[] {
  const { cashLedger, orders, dividends, assets, usdBrlRate, asOfDate } = params;
  const assetById = new Map((assets ?? []).map((a) => [a.id, a]));
  const fallbackUsdBrl = usdBrlRate && D(usdBrlRate).gt(ZERO) ? D(usdBrlRate) : ONE;
  const externalByMonth = new Map<string, Decimal>();
  const dividendsByMonth = new Map<string, Decimal>();
  const allMonths = new Set<string>();
  const filteredLedger = asOfDate ? cashLedger.filter((e) => compareCivilDates(e.date, asOfDate) <= 0) : cashLedger;
  const hasExternalLedgerEntries = filteredLedger.some(
    (e) => e.type === 'DEPOSIT' || e.type === 'WITHDRAWAL',
  );

  if (hasExternalLedgerEntries) {
    for (const entry of filteredLedger) {
      if (entry.type !== 'DEPOSIT' && entry.type !== 'WITHDRAWAL') continue;
      const month = getCivilDateMonth(entry.date);
      allMonths.add(month);
      const prev = externalByMonth.get(month) ?? ZERO;
      const delta =
        entry.type === 'DEPOSIT' ? D(entry.amount) : D(entry.amount).neg();
      externalByMonth.set(month, prev.plus(delta));
    }
  } else {
    for (const order of orders) {
      if (asOfDate && compareCivilDates(order.date, asOfDate) > 0) continue;
      if (
        (order.side === 'BUY' || order.side === 'SUBSCRIPTION') &&
        order.fundedBy !== 'CASH_BALANCE'
      ) {
        const month = getCivilDateMonth(order.date);
        allMonths.add(month);
        const prev = externalByMonth.get(month) ?? ZERO;
        const cost = D(order.qty).times(D(order.unitPrice)).plus(D(order.fees));
        externalByMonth.set(month, prev.plus(cost));
      } else if (order.side === 'SELL') {
        const month = getCivilDateMonth(order.date);
        allMonths.add(month);
        const prev = externalByMonth.get(month) ?? ZERO;
        const proceeds = D(order.qty)
          .times(D(order.unitPrice))
          .minus(D(order.fees));
        externalByMonth.set(month, prev.minus(proceeds));
      }
    }
  }

  for (const dividend of dividends) {
    if (asOfDate && compareCivilDates(dividend.payDate, asOfDate) > 0) continue;
    const month = getCivilDateMonth(dividend.payDate);
    allMonths.add(month);
    const prev = dividendsByMonth.get(month) ?? ZERO;
    const isUsd = dividend.currency === 'USD' || assetById.get(dividend.assetId)?.currency === 'USD';
    const fx = isUsd ? (dividend.fxRateToBrl && D(dividend.fxRateToBrl).gt(ZERO) ? D(dividend.fxRateToBrl) : fallbackUsdBrl) : ONE;
    dividendsByMonth.set(month, prev.plus(D(dividend.netAmount).times(fx)));
  }

  const sortedMonths = Array.from(allMonths).sort((a, b) => a.localeCompare(b));
  const series: MonthlyEvolutionPoint[] = [];

  let cumulativeExternal = ZERO;
  let cumulativeDividends = ZERO;

  for (const month of sortedMonths) {
    cumulativeExternal = cumulativeExternal.plus(
      externalByMonth.get(month) ?? ZERO,
    );
    const monthlyDiv = dividendsByMonth.get(month) ?? ZERO;
    cumulativeDividends = cumulativeDividends.plus(monthlyDiv);

    series.push({
      month,
      netExternalContributedCumulative: roundMoney(cumulativeExternal),
      monthlyNetDividends: roundMoney(monthlyDiv),
      cumulativeNetDividends: roundMoney(cumulativeDividends),
    });
  }

  return series;
}

/**
 * Time-Weighted Return (TWR) via Quota Method:
 * - Contributions (`cf > 0`) assumed at start of day: denom = prevEndValue + cf.
 * - Withdrawals (`cf < 0`) assumed at end of day: denom = prevEndValue.
 * - Supports optional `initialValue` for subperiod curves.
 * - Guards against irreversible collapse to 0.0000 (-100%) on total withdrawals
 *   or zero-capital periods.
 */
export interface TwrDailyPoint {
  date: CivilDate;
  endValue: DecimalInput;
  externalCashFlow?: DecimalInput;
}

export interface TwrQuotaPoint {
  date: CivilDate;
  dailyReturn: Decimal;
  quotaValue: Decimal;
  cumulativeReturn: Decimal;
}

export interface TwrResult {
  totalReturn: Decimal;
  finalQuota: Decimal;
  series: TwrQuotaPoint[];
}

export function computeTWR(
  dailyPoints: ReadonlyArray<TwrDailyPoint>,
  initialValue?: DecimalInput,
): TwrResult {
  if (dailyPoints.length === 0) {
    return { totalReturn: ZERO, finalQuota: HUNDRED, series: [] };
  }

  const sorted = [...dailyPoints].sort((a, b) =>
    compareCivilDates(a.date, b.date),
  );

  let quota = HUNDRED;
  let prevEndValue = initialValue !== undefined ? D(initialValue) : ZERO;
  const series: TwrQuotaPoint[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const point = sorted[i]!;
    const endVal = D(point.endValue);
    const cf = point.externalCashFlow !== undefined ? D(point.externalCashFlow) : ZERO;

    let dailyReturn = ZERO;
    if (cf.gt(ZERO)) {
      const denominator = prevEndValue.plus(cf);
      dailyReturn = denominator.gt(ZERO)
        ? endVal.minus(prevEndValue).minus(cf).div(denominator)
        : ZERO;
    } else if (cf.lt(ZERO)) {
      dailyReturn = prevEndValue.gt(ZERO)
        ? endVal.minus(cf).minus(prevEndValue).div(prevEndValue)
        : ZERO;
      if (endVal.isZero() && dailyReturn.lte(ONE.neg())) {
        dailyReturn = ZERO;
      }
    } else {
      dailyReturn = prevEndValue.gt(ZERO)
        ? endVal.minus(prevEndValue).div(prevEndValue)
        : ZERO;
    }

    quota = quota.times(ONE.plus(dailyReturn));
    series.push({
      date: point.date,
      dailyReturn,
      quotaValue: quota,
      cumulativeReturn: quota.div(HUNDRED).minus(ONE),
    });

    prevEndValue = endVal;
  }

  return {
    totalReturn: quota.div(HUNDRED).minus(ONE),
    finalQuota: quota,
    series,
  };
}

/**
 * Money-Weighted Return (XIRR) using bracketing in [-0.9999, 100.0] + Brent's method.
 * Enforces minimum 30-day horizon; returns simpleReturn when horizon < 30 days.
 */
export interface XirrCashFlow {
  date: CivilDate;
  amount: DecimalInput;
}

export type XirrReason =
  | 'OK'
  | 'HORIZON_UNDER_30_DAYS'
  | 'INVALID_CASH_FLOWS'
  | 'NO_CONVERGENCE';

export interface XirrResult {
  annualizedRate: Decimal | null;
  reason: XirrReason;
  simpleReturn: Decimal | null;
  horizonDays: number;
  iterations: number;
}

const XIRR_TOLERANCE = D('1e-7');
const XIRR_MAX_ITERATIONS = 100;
const DAYS_IN_YEAR = D(365);

const XIRR_BRACKET_GRID: readonly string[] = [
  '-0.9999',
  '-0.999',
  '-0.99',
  '-0.95',
  '-0.9',
  '-0.75',
  '-0.5',
  '-0.3',
  '-0.15',
  '-0.05',
  '0',
  '0.05',
  '0.1',
  '0.2',
  '0.35',
  '0.5',
  '0.75',
  '1',
  '1.5',
  '2',
  '3',
  '5',
  '10',
  '20',
  '50',
  '100',
];

function evaluateXnpv(
  rate: Decimal,
  flows: ReadonlyArray<{ amount: Decimal; yearFraction: Decimal }>,
): Decimal {
  const base = ONE.plus(rate);
  if (base.lte(ZERO)) {
    throw new RangeError('XIRR base (1 + r) must be strictly positive.');
  }
  let npv = ZERO;
  for (const flow of flows) {
    if (flow.yearFraction.isZero()) {
      npv = npv.plus(flow.amount);
    } else {
      npv = npv.plus(flow.amount.div(base.pow(flow.yearFraction)));
    }
  }
  return npv;
}

export function computeXIRR(
  cashFlows: ReadonlyArray<XirrCashFlow>,
): XirrResult {
  const nonZeroFlows = cashFlows.filter((cf) => !D(cf.amount).isZero());
  if (nonZeroFlows.length < 2) {
    return {
      annualizedRate: null,
      reason: 'INVALID_CASH_FLOWS',
      simpleReturn: null,
      horizonDays: 0,
      iterations: 0,
    };
  }

  const sorted = [...nonZeroFlows].sort((a, b) =>
    compareCivilDates(a.date, b.date),
  );

  let hasPositive = false;
  let hasNegative = false;
  let totalOutflows = ZERO;
  let totalInflows = ZERO;

  const d0 = sorted[0]!.date;
  const dn = sorted[sorted.length - 1]!.date;
  const horizonDays = daysBetweenCivilDates(d0, dn);

  const normalized = sorted.map((cf) => {
    const amount = D(cf.amount);
    if (amount.gt(ZERO)) {
      hasPositive = true;
      totalInflows = totalInflows.plus(amount);
    } else if (amount.lt(ZERO)) {
      hasNegative = true;
      totalOutflows = totalOutflows.plus(amount.abs());
    }
    const days = daysBetweenCivilDates(d0, cf.date);
    return {
      amount,
      yearFraction: D(days).div(DAYS_IN_YEAR),
    };
  });

  const simpleReturn = totalOutflows.gt(ZERO)
    ? totalInflows.minus(totalOutflows).div(totalOutflows)
    : null;

  if (!hasPositive || !hasNegative) {
    return {
      annualizedRate: null,
      reason: 'INVALID_CASH_FLOWS',
      simpleReturn,
      horizonDays,
      iterations: 0,
    };
  }

  if (horizonDays < MIN_XIRR_HORIZON_DAYS) {
    return {
      annualizedRate: null,
      reason: 'HORIZON_UNDER_30_DAYS',
      simpleReturn,
      horizonDays,
      iterations: 0,
    };
  }

  // Find a sign-changing bracket [a, b] inside [-0.9999, 100.0].
  let bracketA: Decimal | null = null;
  let bracketB: Decimal | null = null;
  let fa = ZERO;
  let fb = ZERO;

  let prevR = D(XIRR_BRACKET_GRID[0]!);
  let prevF = evaluateXnpv(prevR, normalized);
  if (prevF.abs().lte(XIRR_TOLERANCE)) {
    return {
      annualizedRate: prevR,
      reason: 'OK',
      simpleReturn,
      horizonDays,
      iterations: 0,
    };
  }

  for (let i = 1; i < XIRR_BRACKET_GRID.length; i++) {
    const currR = D(XIRR_BRACKET_GRID[i]!);
    const currF = evaluateXnpv(currR, normalized);
    if (currF.abs().lte(XIRR_TOLERANCE)) {
      return {
        annualizedRate: currR,
        reason: 'OK',
        simpleReturn,
        horizonDays,
        iterations: 0,
      };
    }
    if (
      (prevF.gt(ZERO) && currF.lt(ZERO)) ||
      (prevF.lt(ZERO) && currF.gt(ZERO))
    ) {
      bracketA = prevR;
      bracketB = currR;
      fa = prevF;
      fb = currF;
      break;
    }
    prevR = currR;
    prevF = currF;
  }

  if (bracketA === null || bracketB === null) {
    return {
      annualizedRate: null,
      reason: 'NO_CONVERGENCE',
      simpleReturn,
      horizonDays,
      iterations: 0,
    };
  }

  // Brent's method in exact Decimal arithmetic.
  let a = bracketA;
  let b = bracketB;
  if (fa.abs().lt(fb.abs())) {
    [a, b] = [b, a];
    [fa, fb] = [fb, fa];
  }

  let c = a;
  let fc = fa;
  let d = b.minus(a);
  let mflag = true;
  const two = D(2);
  const three = D(3);
  const four = D(4);

  for (let iter = 1; iter <= XIRR_MAX_ITERATIONS; iter++) {
    if (fb.abs().lte(XIRR_TOLERANCE) || b.minus(a).abs().lte(XIRR_TOLERANCE)) {
      return {
        annualizedRate: b,
        reason: 'OK',
        simpleReturn,
        horizonDays,
        iterations: iter,
      };
    }

    let s: Decimal;
    if (!fa.equals(fc) && !fb.equals(fc)) {
      // Inverse quadratic interpolation
      const term1 = a.times(fb).times(fc).div(fa.minus(fb).times(fa.minus(fc)));
      const term2 = b.times(fa).times(fc).div(fb.minus(fa).times(fb.minus(fc)));
      const term3 = c.times(fa).times(fb).div(fc.minus(fa).times(fc.minus(fb)));
      s = term1.plus(term2).plus(term3);
    } else {
      // Secant method
      s = b.minus(fb.times(b.minus(a)).div(fb.minus(fa)));
    }

    const lowBound = three.times(a).plus(b).div(four);
    const minBound = lowBound.lt(b) ? lowBound : b;
    const maxBound = lowBound.gt(b) ? lowBound : b;

    const cond1 = s.lt(minBound) || s.gt(maxBound);
    const cond2 = mflag && s.minus(b).abs().gte(b.minus(c).abs().div(two));
    const cond3 = !mflag && s.minus(b).abs().gte(c.minus(d).abs().div(two));
    const cond4 = mflag && b.minus(c).abs().lt(XIRR_TOLERANCE);
    const cond5 = !mflag && c.minus(d).abs().lt(XIRR_TOLERANCE);

    if (cond1 || cond2 || cond3 || cond4 || cond5) {
      s = a.plus(b).div(two);
      mflag = true;
    } else {
      mflag = false;
    }

    const fs = evaluateXnpv(s, normalized);
    d = c;
    c = b;
    fc = fb;

    if ((fa.gt(ZERO) && fs.lt(ZERO)) || (fa.lt(ZERO) && fs.gt(ZERO))) {
      b = s;
      fb = fs;
    } else {
      a = s;
      fa = fs;
    }

    if (fa.abs().lt(fb.abs())) {
      [a, b] = [b, a];
      [fa, fb] = [fb, fa];
    }
  }

  return {
    annualizedRate: b.minus(a).abs().lte(D('1e-5')) ? b : null,
    reason: b.minus(a).abs().lte(D('1e-5')) ? 'OK' : 'NO_CONVERGENCE',
    simpleReturn,
    horizonDays,
    iterations: XIRR_MAX_ITERATIONS,
  };
}

/**
 * Fisher real return equation: (1 + r_nominal) / (1 + ipca_accumulated) - 1.
 */
export function computeRealReturnFisher(
  nominalRate: DecimalInput,
  accumulatedIpca: DecimalInput,
): Decimal {
  const denom = ONE.plus(D(accumulatedIpca));
  if (denom.lte(ZERO)) {
    throw new RangeError('1 + accumulatedIpca must be strictly positive.');
  }
  return ONE.plus(D(nominalRate)).div(denom).minus(ONE);
}

export interface IpcaAccumulationResult {
  accumulatedRate: Decimal;
  lastOfficialMonth: string | null;
  officialUntilLabel: string | null;
  isCurrentMonthFrozen: boolean;
}

/**
 * Geometrically compounds monthly IPCA rates (BCB SGS 433, values in % e.g. "0.52").
 * Freezes the index on the last official month when asOfDate is in a newer month.
 */
export function accumulateIpcaSeries(
  monthlyPoints: ReadonlyArray<BcbSeriesPoint>,
  asOfDate?: CivilDate,
): IpcaAccumulationResult {
  const filtered = monthlyPoints
    .filter((p) => !asOfDate || compareCivilDates(p.date, asOfDate) <= 0)
    .sort((a, b) => compareCivilDates(a.date, b.date));

  if (filtered.length === 0) {
    return {
      accumulatedRate: ZERO,
      lastOfficialMonth: null,
      officialUntilLabel: null,
      isCurrentMonthFrozen: Boolean(asOfDate),
    };
  }

  let factor = ONE;
  for (const point of filtered) {
    factor = factor.times(ONE.plus(D(point.value).div(HUNDRED)));
  }

  const lastDate = filtered[filtered.length - 1]!.date;
  const lastOfficialMonth = getCivilDateMonth(lastDate);
  const officialUntilLabel = `${lastOfficialMonth.slice(5, 7)}/${lastOfficialMonth.slice(0, 4)}`;
  const isCurrentMonthFrozen = asOfDate
    ? getCivilDateMonth(asOfDate) > lastOfficialMonth
    : false;

  return {
    accumulatedRate: factor.minus(ONE),
    lastOfficialMonth,
    officialUntilLabel,
    isCurrentMonthFrozen,
  };
}

export interface CdiBase100Point {
  date: CivilDate;
  base100: Decimal;
  accumulatedReturn: Decimal;
}

/**
 * Compounds daily BCB SGS 12 CDI rates (% per business day) into a Base 100 curve,
 * starting capitalization on the 1st business day strictly after `startAfterDate` (if provided).
 */
export function computeCdiBase100(
  dailySgs12Points: ReadonlyArray<BcbSeriesPoint>,
  startAfterDate?: CivilDate,
): CdiBase100Point[] {
  const dedupedByDate = new Map<CivilDate, BcbSeriesPoint>();
  for (const point of dailySgs12Points) {
    dedupedByDate.set(point.date, point);
  }
  const sorted = Array.from(dedupedByDate.values()).sort((a, b) =>
    compareCivilDates(a.date, b.date),
  );

  const series: CdiBase100Point[] = [];
  let base = HUNDRED;

  if (startAfterDate) {
    series.push({
      date: startAfterDate,
      base100: HUNDRED,
      accumulatedReturn: ZERO,
    });
  }

  for (const point of sorted) {
    if (startAfterDate && compareCivilDates(point.date, startAfterDate) <= 0) {
      continue;
    }
    const dailyRate = D(point.value).div(HUNDRED);
    base = base.times(ONE.plus(dailyRate));
    series.push({
      date: point.date,
      base100: base,
      accumulatedReturn: base.div(HUNDRED).minus(ONE),
    });
  }

  return series;
}

export interface LocfPoint<T> {
  date: CivilDate;
  value: T;
  isCarriedForward: boolean;
}

/**
 * Last Observation Carried Forward (LOCF) across every calendar Civil Date
 * from `startDate` through `endDate` inclusive (fills weekends and holidays).
 */
export function carryForwardCivilDateSeries<T>(
  observations: ReadonlyArray<{ date: CivilDate; value: T }>,
  startDate: CivilDate,
  endDate: CivilDate,
): LocfPoint<T>[] {
  if (compareCivilDates(startDate, endDate) > 0) {
    return [];
  }

  const sorted = [...observations].sort((a, b) =>
    compareCivilDates(a.date, b.date),
  );
  const byDate = new Map<string, T>();
  let lastKnownValue: T | undefined;

  for (const obs of sorted) {
    byDate.set(obs.date, obs.value);
    if (compareCivilDates(obs.date, startDate) < 0) {
      lastKnownValue = obs.value;
    }
  }

  const totalDays = daysBetweenCivilDates(startDate, endDate);
  const result: LocfPoint<T>[] = [];

  for (let offset = 0; offset <= totalDays; offset++) {
    const currentDate = addDaysToCivilDate(startDate, offset);
    if (byDate.has(currentDate)) {
      lastKnownValue = byDate.get(currentDate)!;
      result.push({
        date: currentDate,
        value: lastKnownValue,
        isCarriedForward: false,
      });
    } else if (lastKnownValue !== undefined) {
      result.push({
        date: currentDate,
        value: lastKnownValue,
        isCarriedForward: true,
      });
    }
  }

  return result;
}

export { toDecimalString };
