/**
 * Pure daily equity curve, benchmark Base 100 comparisons (CDI / IBOV / IPCA),
 * TWR vs MWR (XIRR), Fisher real return and breakdown engine.
 *
 * - Uses decimal.js everywhere and CivilDate strings (never `new Date`).
 * - Split-adjusted holdings come from `computeAssetPosition` replayed per day.
 * - Prices use provided history bars with LOCF, falling back gracefully to
 *   quotes, last order prices, or synthetic annualized benchmarks offline.
 */

import { MIN_XIRR_HORIZON_DAYS } from '@/lib/domain/constants';
import type {
  AssetClass,
  AssetConfig,
  CivilDate,
  DecimalString,
  PortfolioState,
} from '@/lib/domain/types';
import type {
  AssetHistorySeries,
  BcbSeriesPoint,
  MarketContext,
  MarketQuote,
} from '@/lib/market/contracts';
import {
  D,
  HUNDRED,
  ONE,
  ZERO,
  addDaysToCivilDate,
  compareCivilDates,
  daysBetweenCivilDates,
  getCivilDateMonth,
  getTodayCivilDateSaoPaulo,
  roundDecimal,
  toDecimalString,
  type Decimal,
  type DecimalInput,
} from './decimal';
import { computeAssetPosition } from './position';
import {
  accumulateIpcaSeries,
  computeCdiBase100,
  computeCashBalance,
  computeNetExternalCashFlow,
  computeRealReturnFisher,
  computeTWR,
  computeXIRR,
  type XirrReason,
} from './returns';
import { evaluatePiggyBanks, type PiggyBanksEvaluation } from './piggybanks';

export const IPCA_LAG_NOTE = 'IPCA com defasagem oficial de ~1 mês';
export const DEFAULT_SYNTHETIC_IBOV_ANNUAL_PCT = '10';
export const DEFAULT_SYNTHETIC_CDI_ANNUAL_PCT = '10.5';
export const DEFAULT_SYNTHETIC_IPCA_ANNUAL_PCT = '4';
export const BUSINESS_DAYS_PER_YEAR = 252;
export const CALENDAR_DAYS_PER_YEAR = 365;

export type DailyCurveBenchmarkSource =
  | 'PROVIDED_SERIES'
  | 'MACRO_FALLBACK'
  | 'SYNTHETIC_FALLBACK';

export interface DailyCurveBenchmarkData {
  /** Daily CDI rates in % per business day (BCB SGS 12 style). */
  cdiDaily?: ReadonlyArray<BcbSeriesPoint>;
  /** Daily IBOV percentage returns (%, compounded like CDI). */
  ibovDaily?: ReadonlyArray<BcbSeriesPoint>;
  /** Official monthly IPCA rates in % (BCB SGS 433 style). */
  ipcaMonthly?: ReadonlyArray<BcbSeriesPoint>;
}

export interface BuildDailyCurveOptions {
  asOfDate?: CivilDate;
  startDate?: CivilDate;
  /** Daily history keyed by AssetId. */
  historyByAssetId?: Record<string, AssetHistorySeries>;
  /** Daily history keyed by ticker (current or historical tickers). */
  historyByTicker?: Record<string, AssetHistorySeries>;
  benchmarkData?: DailyCurveBenchmarkData;
  /** Optional overrides used only when no official series/macro value exists. */
  syntheticIbovAnnualPct?: DecimalInput;
  syntheticCdiAnnualPct?: DecimalInput;
  syntheticIpcaAnnualPct?: DecimalInput;
}

export interface DailyEquityPoint {
  date: CivilDate;
  holdingsValue: DecimalString;
  cashBalance: DecimalString;
  equity: DecimalString;
  externalCashFlow: DecimalString;
  portfolioBase100: DecimalString;
  cdiBase100: DecimalString;
  ibovBase100: DecimalString;
  ipcaBase100: DecimalString;
  realPortfolioBase100: DecimalString;
  twrCumulativePct: DecimalString;
}

export interface AssetClassBreakdownItem {
  assetClass: AssetClass;
  value: DecimalString;
  weightPct: DecimalString;
}

export interface PiggyBankBreakdownItem {
  piggyBankId: string;
  name: string;
  scope: 'INVESTMENT_CASH' | 'PERSONAL_GOAL';
  category: string;
  balance: DecimalString;
  status: 'META_BATIDA' | 'A_REPOR' | 'EM_ANDAMENTO';
}

export interface PiggyBankBreakdown {
  totalPersonalBalance: DecimalString;
  totalInvestmentCashBalance: DecimalString;
  totalUnallocatedPoolYield: DecimalString;
  globalConsolidatedBalance: DecimalString;
  banks: PiggyBankBreakdownItem[];
}

export interface DailyCurveBenchmarkSources {
  cdi: DailyCurveBenchmarkSource;
  ibov: DailyCurveBenchmarkSource;
  ipca: DailyCurveBenchmarkSource;
}

export interface DailyCurveMetrics {
  /** Percentage points (e.g. `7.25` means +7.25%). */
  twrPct: DecimalString;
  /** Maximum peak-to-trough drawdown in % of `points[].portfolioBase100` (0 or negative, e.g. `"-4.25"`). */
  maxDrawdownPct: DecimalString;
  /** Annualized MWR percentage points, null while horizon < 30 days or invalid. */
  mwrAnnualizedPct: DecimalString | null;
  mwrReason: XirrReason;
  mwrSimpleReturnPct: DecimalString | null;
  mwrHorizonDays: number;
  horizonDays: number;
  accumulatedIpcaPct: DecimalString;
  realReturnPct: DecimalString;
  ipcaPeriodPct: DecimalString;
  cdiPeriodPct: DecimalString;
  ibovPeriodPct: DecimalString;
  benchmarkSources: DailyCurveBenchmarkSources;
  ipcaLagNote: string;
  officialIpcaUntilLabel: string | null;
  minimumXirrHorizonDays: number;
}

export interface DailyEquityCurveResult {
  startDate: CivilDate;
  endDate: CivilDate;
  points: DailyEquityPoint[];
  metrics: DailyCurveMetrics;
  assetClassBreakdown: AssetClassBreakdownItem[];
  piggyBankBreakdown: PiggyBankBreakdown;
  piggyBanksEvaluation: PiggyBanksEvaluation;
}

const ZERO_BASE = HUNDRED;
const MONEY_DECIMALS = 2;
const BASE_DECIMALS = 4;
const PCT_DECIMALS = 2;

function moneyStr(value: Decimal): DecimalString {
  return toDecimalString(value, MONEY_DECIMALS);
}

function baseStr(value: Decimal): DecimalString {
  return toDecimalString(value, BASE_DECIMALS);
}

function pctStr(value: Decimal): DecimalString {
  return toDecimalString(roundDecimal(value, PCT_DECIMALS), PCT_DECIMALS);
}

/**
 * Computes maximum peak-to-trough drawdown in percentage points (`0.00` or negative,
 * e.g. `"-4.25"`) from a Base 100 / quota series using pure `decimal.js`.
 */
export function computeMaxDrawdownPct(
  series: ReadonlyArray<DecimalInput>,
): DecimalString {
  if (series.length === 0) {
    return pctStr(ZERO);
  }

  let peak = ZERO;
  let maxDrawdown = ZERO;

  for (const raw of series) {
    const value = D(raw);
    if (value.gt(peak)) {
      peak = value;
    } else if (peak.gt(ZERO)) {
      const drawdown = value.minus(peak).div(peak).times(HUNDRED);
      if (drawdown.lt(maxDrawdown)) {
        maxDrawdown = drawdown;
      }
    }
  }

  return maxDrawdown.isZero() ? pctStr(ZERO) : pctStr(maxDrawdown);
}

function findEarliestEventDate(state: PortfolioState): CivilDate | null {
  let earliest: CivilDate | null = null;
  const consider = (date: CivilDate | undefined) => {
    if (!date) return;
    if (earliest === null || compareCivilDates(date, earliest) < 0) {
      earliest = date;
    }
  };
  for (const order of state.orders) consider(order.date);
  for (const entry of state.cashLedger) consider(entry.date);
  for (const dividend of state.dividends) consider(dividend.payDate);
  for (const action of state.corporateActions) consider(action.date);
  return earliest;
}

function findHistoryForAsset(
  asset: AssetConfig,
  options: BuildDailyCurveOptions,
): AssetHistorySeries | null {
  const byId = options.historyByAssetId?.[asset.id];
  if (byId && byId.bars.length > 0) return byId;
  const candidates = [asset.ticker, ...asset.tickerHistory];
  for (const ticker of candidates) {
    const series = options.historyByTicker?.[ticker];
    if (series && series.bars.length > 0) return series;
  }
  return null;
}

interface AssetPriceCursor {
  asset: AssetConfig;
  bars: Array<{ date: CivilDate; price: Decimal }>;
  pointer: number;
  currentFromBar: Decimal | null;
}

function buildPriceCursors(
  state: PortfolioState,
  options: BuildDailyCurveOptions,
): Map<string, AssetPriceCursor> {
  const cursors = new Map<string, AssetPriceCursor>();

  for (const asset of state.assets) {
    const history = findHistoryForAsset(asset, options);
    const bars: Array<{ date: CivilDate; price: Decimal }> = [];
    if (history) {
      const sorted = [...history.bars].sort((a, b) =>
        compareCivilDates(a.date, b.date),
      );
      for (const bar of sorted) {
        const price = D(bar.close);
        if (price.gt(ZERO)) bars.push({ date: bar.date, price });
      }
    }

    cursors.set(asset.id, {
      asset,
      bars,
      pointer: -1,
      currentFromBar: null,
    });
  }

  return cursors;
}

function priceFromBarsForDay(cursor: AssetPriceCursor, date: CivilDate): Decimal | null {
  while (
    cursor.pointer + 1 < cursor.bars.length &&
    compareCivilDates(cursor.bars[cursor.pointer + 1]!.date, date) <= 0
  ) {
    cursor.pointer += 1;
    cursor.currentFromBar = cursor.bars[cursor.pointer]!.price;
  }
  return cursor.currentFromBar;
}

/**
 * Resolve a factual USD -> BRL fx rate for an asset, in strict order:
 * 1. market?.macro?.usdBrl.value (if > 0)
 * 2. quote?.fxUsdBrl (if > 0)
 * 3. fxRateToBrl from the last order of the asset on/before `date` (if > 0)
 *
 * Returns `ONE` for non-USD assets (no conversion needed). Returns `null` for
 * USD assets when no factual rate exists, so callers never mix raw USD into
 * BRL totals (defensive: fall back to BRL cost basis instead of inventing).
 */
function resolveFxRateToBrl(params: {
  asset: AssetConfig;
  market: MarketContext | undefined;
  quote: MarketQuote | undefined;
  date: CivilDate;
  state: PortfolioState;
}): Decimal | null {
  const { asset, market, quote, date, state } = params;
  const isUsdAsset =
    asset.currency === 'USD' || (quote?.currency ?? '') === 'USD';
  if (!isUsdAsset) return ONE;

  let fxRate: Decimal | null = null;
  const macroUsdBrl = market?.macro?.usdBrl?.value;
  if (macroUsdBrl && D(macroUsdBrl).gt(ZERO)) {
    fxRate = D(macroUsdBrl);
  }
  if (!fxRate && quote?.fxUsdBrl && D(quote.fxUsdBrl).gt(ZERO)) {
    fxRate = D(quote.fxUsdBrl);
  }
  if (!fxRate) {
    const assetOrders = state.orders
      .filter((o) => o.assetId === asset.id && o.fxRateToBrl && D(o.fxRateToBrl).gt(ZERO) && compareCivilDates(o.date, date) <= 0)
      .sort((a, b) => compareCivilDates(a.date, b.date) || (a.sequence ?? 0) - (b.sequence ?? 0));
    const lastOrder = assetOrders[assetOrders.length - 1];
    if (lastOrder?.fxRateToBrl) {
      fxRate = D(lastOrder.fxRateToBrl);
    }
  }
  return fxRate;
}

function resolveHoldingsValueForDay(params: {
  portfolioAssets: ReadonlyArray<AssetConfig>;
  cursors: Map<string, AssetPriceCursor>;
  state: PortfolioState;
  market: MarketContext | undefined;
  date: CivilDate;
  allowQuoteFallback: boolean;
}): { holdingsValue: Decimal; classValues: Map<AssetClass, Decimal> } {
  const { portfolioAssets, cursors, state, market, date, allowQuoteFallback } = params;
  let holdingsValue = ZERO;
  const classValues = new Map<AssetClass, Decimal>();

  for (const asset of portfolioAssets) {
    const cursor = cursors.get(asset.id);
    if (!cursor) continue;
    const position = computeAssetPosition({
      asset,
      orders: state.orders,
      corporateActions: state.corporateActions,
      dividends: state.dividends,
      asOfDate: date,
    });
    if (position.qty.lte(ZERO)) continue;

    const barPrice = priceFromBarsForDay(cursor, date);
    const quote =
      market?.quotes[position.activeTicker] ?? market?.quotes[asset.ticker];
    const isUsdAsset =
      asset.currency === 'USD' || (quote?.currency ?? '') === 'USD';
    const fxRate = isUsdAsset
      ? resolveFxRateToBrl({ asset, market, quote, date, state })
      : ONE;

    let value: Decimal;
    if (barPrice !== null && barPrice.gt(ZERO)) {
      value =
        fxRate === null
          ? position.fiscalCostBasis
          : position.qty.times(barPrice).times(fxRate);
    } else if (allowQuoteFallback) {
      const quotePrice =
        quote?.price !== undefined && D(quote.price).gt(ZERO)
          ? D(quote.price)
          : null;
      value =
        quotePrice !== null
          ? fxRate === null
            ? position.fiscalCostBasis
            : position.qty.times(quotePrice).times(fxRate)
          : position.fiscalCostBasis;
    } else {
      // Avoid look-ahead bias on historical dates prior to first bar (e.g. pre-SPLIT).
      value = position.fiscalCostBasis;
    }

    holdingsValue = holdingsValue.plus(value);
    classValues.set(
      asset.assetClass,
      (classValues.get(asset.assetClass) ?? ZERO).plus(value),
    );
  }

  return { holdingsValue, classValues };
}

interface RawDailyRow {
  date: CivilDate;
  holdingsValue: Decimal;
  cashBalance: Decimal;
  equity: Decimal;
  externalCashFlow: Decimal;
  classValues: Map<AssetClass, Decimal>;
}

function buildRawDailyRows(
  state: PortfolioState,
  market: MarketContext | undefined,
  options: BuildDailyCurveOptions,
  startDate: CivilDate,
  endDate: CivilDate,
): { rows: RawDailyRow[]; initialEquity: Decimal } {
  const cursors = buildPriceCursors(state, options);
  const portfolioAssets = state.assets.filter(
    (asset) => asset.status === 'portfolio',
  );

  const previousDay = addDaysToCivilDate(startDate, -1);
  let previousCumulativeExternal = computeNetExternalCashFlow(
    state.cashLedger,
    state.orders,
    previousDay,
  );

  // Seed initial equity at startDate - 1 (no quote look-ahead on prior days).
  const initialHoldings = resolveHoldingsValueForDay({
    portfolioAssets,
    cursors,
    state,
    market,
    date: previousDay,
    allowQuoteFallback: false,
  });
  const initialCash = computeCashBalance(state.cashLedger, previousDay);
  const initialEquity = initialHoldings.holdingsValue.plus(initialCash);

  const totalDays = Math.max(0, daysBetweenCivilDates(startDate, endDate));
  const rows: RawDailyRow[] = [];

  for (let offset = 0; offset <= totalDays; offset++) {
    const date = addDaysToCivilDate(startDate, offset);
    const { holdingsValue, classValues } = resolveHoldingsValueForDay({
      portfolioAssets,
      cursors,
      state,
      market,
      date,
      allowQuoteFallback: date === endDate,
    });

    const cashBalance = computeCashBalance(state.cashLedger, date);
    const equity = holdingsValue.plus(cashBalance);
    const cumulativeExternal = computeNetExternalCashFlow(
      state.cashLedger,
      state.orders,
      date,
    );
    const externalCashFlow = cumulativeExternal.minus(previousCumulativeExternal);
    previousCumulativeExternal = cumulativeExternal;

    rows.push({
      date,
      holdingsValue,
      cashBalance,
      equity,
      externalCashFlow,
      classValues,
    });
  }

  return { rows, initialEquity };
}

interface BenchmarkCurves {
  cdi: Decimal[];
  ibov: Decimal[];
  ipca: Decimal[];
  sources: DailyCurveBenchmarkSources;
  officialIpcaUntilLabel: string | null;
}

function locfBase100FromSeries(
  raw: ReadonlyArray<{ date: CivilDate; base100: Decimal }>,
  dates: ReadonlyArray<CivilDate>,
): Decimal[] {
  const byDate = new Map(raw.map((point) => [point.date, point.base100]));
  let current = ZERO_BASE;
  return dates.map((date) => {
    const found = byDate.get(date);
    if (found !== undefined) current = found;
    return current;
  });
}

function annualizedCompoundedBase100(
  annualPct: DecimalInput,
  elapsedDays: number,
): Decimal {
  const annualRate = D(annualPct).div(HUNDRED);
  const factor = ONE.plus(annualRate);
  if (factor.lte(ZERO)) return ZERO_BASE;
  const exponent = D(elapsedDays).div(D(CALENDAR_DAYS_PER_YEAR));
  return HUNDRED.times(factor.pow(exponent));
}

function buildBenchmarkCurves(
  dates: ReadonlyArray<CivilDate>,
  market: MarketContext | undefined,
  options: BuildDailyCurveOptions,
  startDate: CivilDate,
  endDate: CivilDate,
): BenchmarkCurves {
  const benchmarkData = options.benchmarkData ?? {};
  const macro = market?.macro;
  const firstDate = dates[0] ?? startDate;

  // CDI
  let cdi: Decimal[];
  let cdiSource: DailyCurveBenchmarkSource;
  if (benchmarkData.cdiDaily && benchmarkData.cdiDaily.length > 0) {
    const raw = computeCdiBase100(benchmarkData.cdiDaily, startDate).map(
      (point) => ({ date: point.date, base100: point.base100 }),
    );
    cdi = locfBase100FromSeries(raw, dates);
    cdiSource = 'PROVIDED_SERIES';
  } else {
    const macroCdi = macro?.cdi.value;
    const annualCdi =
      macroCdi !== null && macroCdi !== undefined
        ? macroCdi
        : (options.syntheticCdiAnnualPct ?? DEFAULT_SYNTHETIC_CDI_ANNUAL_PCT);
    cdiSource =
      macroCdi !== null && macroCdi !== undefined
        ? 'MACRO_FALLBACK'
        : 'SYNTHETIC_FALLBACK';
    cdi = dates.map((date) =>
      annualizedCompoundedBase100(
        annualCdi,
        daysBetweenCivilDates(firstDate, date),
      ),
    );
  }

  // IBOV
  let ibov: Decimal[];
  let ibovSource: DailyCurveBenchmarkSource;
  if (benchmarkData.ibovDaily && benchmarkData.ibovDaily.length > 0) {
    const raw = computeCdiBase100(benchmarkData.ibovDaily, startDate).map(
      (point) => ({ date: point.date, base100: point.base100 }),
    );
    ibov = locfBase100FromSeries(raw, dates);
    ibovSource = 'PROVIDED_SERIES';
  } else {
    const annualIbov =
      options.syntheticIbovAnnualPct ?? DEFAULT_SYNTHETIC_IBOV_ANNUAL_PCT;
    ibovSource = 'SYNTHETIC_FALLBACK';
    ibov = dates.map((date) =>
      annualizedCompoundedBase100(
        annualIbov,
        daysBetweenCivilDates(firstDate, date),
      ),
    );
  }

  // IPCA
  let ipca: Decimal[];
  let ipcaSource: DailyCurveBenchmarkSource;
  let officialIpcaUntilLabel: string | null = null;
  if (benchmarkData.ipcaMonthly && benchmarkData.ipcaMonthly.length > 0) {
    const startMonth = getCivilDateMonth(startDate);
    const sorted = [...benchmarkData.ipcaMonthly]
      .filter(
        (point) =>
          compareCivilDates(point.date, endDate) <= 0 &&
          getCivilDateMonth(point.date) >= startMonth,
      )
      .sort((a, b) => compareCivilDates(a.date, b.date));
    ipca = [];
    let factor = ONE;
    let baseline: Decimal | null = null;
    let pointer = 0;
    let currentBase = ZERO_BASE;
    for (const date of dates) {
      if (date === startDate && baseline === null) {
        // Keep Base 100 anchored at 100.0000 on startDate without swallowing
        // the startDate month's BCB YYYY-MM-01 observation into the baseline.
        baseline = factor;
        ipca.push(ZERO_BASE);
        continue;
      }
      while (
        pointer < sorted.length &&
        compareCivilDates(sorted[pointer]!.date, date) <= 0
      ) {
        factor = factor.times(ONE.plus(D(sorted[pointer]!.value).div(HUNDRED)));
        pointer += 1;
      }
      if (baseline === null) {
        baseline = factor;
      }
      currentBase = HUNDRED.times(factor.div(baseline));
      ipca.push(currentBase);
    }
    const accumulated = accumulateIpcaSeries(
      benchmarkData.ipcaMonthly,
      endDate,
    );
    officialIpcaUntilLabel = accumulated.officialUntilLabel;
    ipcaSource = 'PROVIDED_SERIES';
  } else {
    let monthlyRatePct: Decimal;
    if (
      macro?.ipcaMonthly.value !== null &&
      macro?.ipcaMonthly.value !== undefined
    ) {
      monthlyRatePct = D(macro.ipcaMonthly.value);
      ipcaSource = 'MACRO_FALLBACK';
    } else if (
      macro?.ipca12m.value !== null &&
      macro?.ipca12m.value !== undefined
    ) {
      const annualFactor = ONE.plus(D(macro.ipca12m.value).div(HUNDRED));
      monthlyRatePct = annualFactor.gt(ZERO)
        ? annualFactor.pow(D(ONE).div(D(12))).minus(ONE).times(HUNDRED)
        : ZERO;
      ipcaSource = 'MACRO_FALLBACK';
    } else {
      const annualFactor = ONE.plus(
        D(options.syntheticIpcaAnnualPct ?? DEFAULT_SYNTHETIC_IPCA_ANNUAL_PCT).div(
          HUNDRED,
        ),
      );
      monthlyRatePct = annualFactor.gt(ZERO)
        ? annualFactor.pow(D(ONE).div(D(12))).minus(ONE).times(HUNDRED)
        : ZERO;
      ipcaSource = 'SYNTHETIC_FALLBACK';
    }
    const monthlyFactor = ONE.plus(monthlyRatePct.div(HUNDRED));
    const daysPerMonth = D(365).div(D(12));
    ipca = dates.map((date) => {
      if (monthlyFactor.lte(ZERO)) return ZERO_BASE;
      const elapsed = daysBetweenCivilDates(firstDate, date);
      const exponent = D(elapsed).div(daysPerMonth);
      return HUNDRED.times(monthlyFactor.pow(exponent));
    });
  }

  return {
    cdi,
    ibov,
    ipca,
    sources: { cdi: cdiSource, ibov: ibovSource, ipca: ipcaSource },
    officialIpcaUntilLabel,
  };
}

function inferPiggyBankCategoryLabel(category: string): string {
  return category;
}

/**
 * Builds the daily portfolio equity curve + benchmark/real return metrics.
 */
export function buildDailyEquityCurve(
  state: PortfolioState,
  market?: MarketContext,
  options: BuildDailyCurveOptions = {},
): DailyEquityCurveResult {
  const endDate = options.asOfDate ?? getTodayCivilDateSaoPaulo();
  const earliestEvent = findEarliestEventDate(state);
  let startDate = options.startDate ?? earliestEvent ?? endDate;
  if (compareCivilDates(startDate, endDate) > 0) {
    startDate = endDate;
  }

  const { rows: rawRows, initialEquity } = buildRawDailyRows(
    state,
    market,
    options,
    startDate,
    endDate,
  );
  const dates = rawRows.map((row) => row.date);

  // TWR quota method over daily equity + external cash flows, seeded with initialEquity for subperiods.
  const twr = computeTWR(
    rawRows.map((row) => ({
      date: row.date,
      endValue: row.equity,
      externalCashFlow: row.externalCashFlow,
    })),
    options.startDate !== undefined ? initialEquity : undefined,
  );

  const benchmarks = buildBenchmarkCurves(
    dates,
    market,
    options,
    startDate,
    endDate,
  );

  const finalRaw = rawRows[rawRows.length - 1];
  const finalTwrPoint = twr.series[twr.series.length - 1];
  const portfolioReturnFraction = twr.totalReturn;
  const ipcaFinal =
    benchmarks.ipca[benchmarks.ipca.length - 1] ?? ZERO_BASE;
  const ipcaAccumulatedFraction = ipcaFinal.div(HUNDRED).minus(ONE);
  const realReturnFraction =
    rawRows.length > 0
      ? computeRealReturnFisher(portfolioReturnFraction, ipcaAccumulatedFraction)
      : ZERO;

  const points: DailyEquityPoint[] = rawRows.map((row, index) => {
    const quota = twr.series[index]?.quotaValue ?? ZERO_BASE;
    const ipcaBase = benchmarks.ipca[index] ?? ZERO_BASE;
    const ipcaFraction = ipcaBase.div(HUNDRED).minus(ONE);
    let realBase = ZERO_BASE;
    try {
      const realFraction = computeRealReturnFisher(
        quota.div(HUNDRED).minus(ONE),
        ipcaFraction,
      );
      realBase = HUNDRED.times(ONE.plus(realFraction));
    } catch {
      realBase = ZERO_BASE;
    }

    return {
      date: row.date,
      holdingsValue: moneyStr(row.holdingsValue),
      cashBalance: moneyStr(row.cashBalance),
      equity: moneyStr(row.equity),
      externalCashFlow: moneyStr(row.externalCashFlow),
      portfolioBase100: baseStr(quota),
      cdiBase100: baseStr(benchmarks.cdi[index] ?? ZERO_BASE),
      ibovBase100: baseStr(benchmarks.ibov[index] ?? ZERO_BASE),
      ipcaBase100: baseStr(ipcaBase),
      realPortfolioBase100: baseStr(realBase),
      twrCumulativePct: pctStr(quota.div(HUNDRED).minus(ONE).times(HUNDRED)),
    };
  });

  // MWR / XIRR from external cash flows (outflows negative) + terminal equity.
  const xirrFlows: Array<{ date: CivilDate; amount: Decimal }> = [];
  if (options.startDate !== undefined && initialEquity.gt(ZERO)) {
    xirrFlows.push({
      date: addDaysToCivilDate(startDate, -1),
      amount: initialEquity.neg(),
    });
  }
  for (const row of rawRows) {
    if (row.externalCashFlow.gt(ZERO)) {
      xirrFlows.push({ date: row.date, amount: row.externalCashFlow.neg() });
    } else if (row.externalCashFlow.lt(ZERO)) {
      xirrFlows.push({ date: row.date, amount: row.externalCashFlow.abs() });
    }
  }
  if (finalRaw && finalRaw.equity.gt(ZERO)) {
    xirrFlows.push({ date: finalRaw.date, amount: finalRaw.equity });
  }
  const xirr = computeXIRR(xirrFlows);

  const horizonDays =
    rawRows.length > 0 ? daysBetweenCivilDates(startDate, endDate) : 0;
  const twrPctValue = portfolioReturnFraction.times(HUNDRED);
  const ipcaPeriodPct = ipcaFinal.minus(HUNDRED);
  const cdiFinal = benchmarks.cdi[benchmarks.cdi.length - 1] ?? ZERO_BASE;
  const ibovFinal = benchmarks.ibov[benchmarks.ibov.length - 1] ?? ZERO_BASE;
  const cdiPeriodPct = cdiFinal.minus(HUNDRED);
  const ibovPeriodPct = ibovFinal.minus(HUNDRED);

  const maxDrawdownPct = computeMaxDrawdownPct(
    points.map((point) => point.portfolioBase100),
  );

  const metrics: DailyCurveMetrics = {
    twrPct: pctStr(twrPctValue),
    maxDrawdownPct,
    mwrAnnualizedPct:
      xirr.annualizedRate !== null
        ? pctStr(xirr.annualizedRate.times(HUNDRED))
        : null,
    mwrReason: xirr.reason,
    mwrSimpleReturnPct:
      xirr.simpleReturn !== null
        ? pctStr(xirr.simpleReturn.times(HUNDRED))
        : null,
    mwrHorizonDays: xirr.horizonDays,
    horizonDays,
    accumulatedIpcaPct: pctStr(ipcaPeriodPct),
    realReturnPct: pctStr(realReturnFraction.times(HUNDRED)),
    ipcaPeriodPct: pctStr(ipcaPeriodPct),
    cdiPeriodPct: pctStr(cdiPeriodPct),
    ibovPeriodPct: pctStr(ibovPeriodPct),
    benchmarkSources: benchmarks.sources,
    ipcaLagNote: IPCA_LAG_NOTE,
    officialIpcaUntilLabel: benchmarks.officialIpcaUntilLabel,
    minimumXirrHorizonDays: MIN_XIRR_HORIZON_DAYS,
  };

  // Asset class breakdown from final-day holdings.
  const classValues = finalRaw?.classValues ?? new Map<AssetClass, Decimal>();
  let totalMarketValue = ZERO;
  for (const value of classValues.values()) {
    totalMarketValue = totalMarketValue.plus(value);
  }
  const assetClassBreakdown: AssetClassBreakdownItem[] = Array.from(
    classValues.entries(),
  )
    .filter(([, value]) => value.gt(ZERO))
    .sort((a, b) => b[1].cmp(a[1]))
    .map(([assetClass, value]) => ({
      assetClass,
      value: moneyStr(value),
      weightPct:
        totalMarketValue.gt(ZERO)
          ? pctStr(value.div(totalMarketValue).times(HUNDRED))
          : toDecimalString(ZERO, PCT_DECIMALS),
    }));

  // Piggy bank breakdown (personal cofrinhos + custody pools) at as-of date.
  const piggyBanksEvaluation = evaluatePiggyBanks(state, endDate);
  const piggyBankBreakdown: PiggyBankBreakdown = {
    totalPersonalBalance: moneyStr(
      piggyBanksEvaluation.totalPersonalBalance,
    ),
    totalInvestmentCashBalance: moneyStr(
      piggyBanksEvaluation.totalInvestmentCashBalance,
    ),
    totalUnallocatedPoolYield: moneyStr(
      piggyBanksEvaluation.totalUnallocatedPoolYield,
    ),
    globalConsolidatedBalance: moneyStr(
      piggyBanksEvaluation.globalConsolidatedBalance,
    ),
    banks: piggyBanksEvaluation.activePiggyBanks.map((item) => ({
      piggyBankId: item.piggyBank.id,
      name: item.piggyBank.name,
      scope: item.scope,
      category: inferPiggyBankCategoryLabel(item.piggyBank.category),
      balance: moneyStr(item.balance),
      status: item.status,
    })),
  };

  // Explicitly touch unused final TWR variable would be noise; kept metric above.
  void finalTwrPoint;
  void finalRaw;

  return {
    startDate,
    endDate,
    points,
    metrics,
    assetClassBreakdown,
    piggyBankBreakdown,
    piggyBanksEvaluation,
  };
}

/** Alias kept for callers that prefer the shorter name. */
export const buildDailyCurve = buildDailyEquityCurve;
