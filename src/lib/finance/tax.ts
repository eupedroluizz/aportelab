/**
 * Brazilian IRPF 2026 tax calculation engine (IN RFB 1.585/2015, LC 224/2025, Lei 15.270/2025).
 *
 * Tax buckets:
 * - COMMON_SWING (Bucket 1, 15%): Stocks, ETFs, BDRs swing trades.
 *   Stock swing sales <= R$ 20,000/month are exempt and do NOT consume carry-forward loss.
 *   ETFs & BDRs have NO R$ 20,000 exemption and cross-offset losses with Stocks in Bucket 1.
 * - DAY_TRADE (Bucket 2, 20%): Isolated day-trade bucket (no R$ 20k exemption).
 * - FII (Bucket 3, 20%): Strictly isolated FII bucket (sales + excess amortizations; no exemption).
 *
 * DARF code 6015 minimum R$ 10.00: amounts < R$ 10.00 carry forward to the next month without penalty.
 */

import {
  DARF_CODE,
  DARF_MIN_AMOUNT,
  DIVIDEND_EXCESS_WITHHOLDING_RATE,
  DIVIDEND_MONTHLY_EXEMPTION_PER_COMPANY_BRL,
  EVENT_PRIORITY,
  STOCK_SWING_EXEMPTION_MONTHLY_BRL,
  TAX_RATE_DAY_TRADE,
  TAX_RATE_FII,
  TAX_RATE_STOCK_SWING,
  getJcpTaxRate,
} from '@/lib/domain/constants';
import type {
  AssetClass,
  AssetId,
  CivilDate,
  CorporateAction,
  Order,
  PortfolioState,
} from '@/lib/domain/types';
import type { MonthlyTaxSummary, TaxBucket } from '@/lib/finance/contracts';
import {
  D,
  ONE,
  ZERO,
  clampMinZero,
  compareCivilDates,
  getCivilDateMonth,
  minDecimal,
  roundDecimal,
  roundMoney,
  toDecimalString,
  type Decimal,
  type DecimalInput,
} from './decimal';

export interface TaxableDisposalEvent {
  date: CivilDate;
  assetClass: AssetClass;
  isDayTrade: boolean;
  grossSales: DecimalInput;
  netGain: DecimalInput;
}

export interface TaxEvaluationOptions {
  asOfDate?: CivilDate;
  initialCarryForwardLosses?: Partial<Record<TaxBucket, DecimalInput>>;
  initialDarfCarryForward?: Partial<Record<TaxBucket, DecimalInput>>;
}

const BUCKET_ORDER: readonly TaxBucket[] = ['COMMON_SWING', 'DAY_TRADE', 'FII'];

function getBucketForDisposal(event: TaxableDisposalEvent): TaxBucket {
  if (event.assetClass === 'FII') {
    return 'FII';
  }
  if (event.isDayTrade) {
    return 'DAY_TRADE';
  }
  return 'COMMON_SWING';
}

function getBucketTaxRate(bucket: TaxBucket): Decimal {
  switch (bucket) {
    case 'COMMON_SWING':
      return D(TAX_RATE_STOCK_SWING);
    case 'DAY_TRADE':
      return D(TAX_RATE_DAY_TRADE);
    case 'FII':
      return D(TAX_RATE_FII);
    case 'CRYPTO_BR':
    case 'OFFSHORE_ANNUAL':
      return D('0.15');
    case 'WITHHELD_SOURCE':
      return ZERO;
  }
}

interface MonthlyBucketAccumulator {
  grossSales: Decimal;
  netGain: Decimal;
  stockSwingGrossSales: Decimal;
  stockSwingNetGain: Decimal;
  nonStockSwingGrossSales: Decimal;
  nonStockSwingNetGain: Decimal;
}

function createEmptyAccumulator(): MonthlyBucketAccumulator {
  return {
    grossSales: ZERO,
    netGain: ZERO,
    stockSwingGrossSales: ZERO,
    stockSwingNetGain: ZERO,
    nonStockSwingGrossSales: ZERO,
    nonStockSwingNetGain: ZERO,
  };
}

/**
 * Evaluates normalized taxable disposal events into monthly IRPF 2026 bucket summaries,
 * enforcing R$ 20k stock swing exemption without loss consumption, cross-bucket isolation,
 * and DARF 6015 R$ 10.00 minimum carry-forward accumulation.
 */
export function evaluateTaxLedger(
  events: ReadonlyArray<TaxableDisposalEvent>,
  options: TaxEvaluationOptions = {},
): MonthlyTaxSummary[] {
  const { asOfDate, initialCarryForwardLosses, initialDarfCarryForward } =
    options;

  const filtered = asOfDate
    ? events.filter((e) => compareCivilDates(e.date, asOfDate) <= 0)
    : events;

  if (filtered.length === 0) {
    return [];
  }

  const monthBuckets = new Map<string, Map<TaxBucket, MonthlyBucketAccumulator>>();
  const allMonths = new Set<string>();

  for (const event of filtered) {
    const month = getCivilDateMonth(event.date);
    const bucket = getBucketForDisposal(event);
    allMonths.add(month);

    let perBucket = monthBuckets.get(month);
    if (!perBucket) {
      perBucket = new Map();
      monthBuckets.set(month, perBucket);
    }

    let acc = perBucket.get(bucket);
    if (!acc) {
      acc = createEmptyAccumulator();
      perBucket.set(bucket, acc);
    }

    const gross = D(event.grossSales);
    const gain = D(event.netGain);
    acc.grossSales = acc.grossSales.plus(gross);
    acc.netGain = acc.netGain.plus(gain);

    if (bucket === 'COMMON_SWING') {
      if (event.assetClass === 'STOCK') {
        acc.stockSwingGrossSales = acc.stockSwingGrossSales.plus(gross);
        acc.stockSwingNetGain = acc.stockSwingNetGain.plus(gain);
      } else {
        acc.nonStockSwingGrossSales = acc.nonStockSwingGrossSales.plus(gross);
        acc.nonStockSwingNetGain = acc.nonStockSwingNetGain.plus(gain);
      }
    }
  }

  const lossPool: Record<TaxBucket, Decimal> = {
    COMMON_SWING: clampMinZero(D(initialCarryForwardLosses?.COMMON_SWING ?? '0')),
    DAY_TRADE: clampMinZero(D(initialCarryForwardLosses?.DAY_TRADE ?? '0')),
    FII: clampMinZero(D(initialCarryForwardLosses?.FII ?? '0')),
    CRYPTO_BR: clampMinZero(D(initialCarryForwardLosses?.CRYPTO_BR ?? '0')),
    OFFSHORE_ANNUAL: clampMinZero(D(initialCarryForwardLosses?.OFFSHORE_ANNUAL ?? '0')),
    WITHHELD_SOURCE: ZERO,
  };

  const darfPool: Record<TaxBucket, Decimal> = {
    COMMON_SWING: clampMinZero(D(initialDarfCarryForward?.COMMON_SWING ?? '0')),
    DAY_TRADE: clampMinZero(D(initialDarfCarryForward?.DAY_TRADE ?? '0')),
    FII: clampMinZero(D(initialDarfCarryForward?.FII ?? '0')),
    CRYPTO_BR: clampMinZero(D(initialDarfCarryForward?.CRYPTO_BR ?? '0')),
    OFFSHORE_ANNUAL: clampMinZero(D(initialDarfCarryForward?.OFFSHORE_ANNUAL ?? '0')),
    WITHHELD_SOURCE: ZERO,
  };

  const stockExemptionLimit = D(STOCK_SWING_EXEMPTION_MONTHLY_BRL);
  const darfMin = D(DARF_MIN_AMOUNT);
  const sortedMonths = Array.from(allMonths).sort((a, b) => a.localeCompare(b));
  const summaries: MonthlyTaxSummary[] = [];

  interface PendingBucketDraft {
    bucket: TaxBucket;
    grossSales: Decimal;
    netGainBeforeLossOffset: Decimal;
    isExempt: boolean;
    lossConsumed: Decimal;
    carryForwardLossEnd: Decimal;
    taxableBase: Decimal;
    taxDue: Decimal;
    darfIn: Decimal;
    pending: Decimal;
  }

  for (const month of sortedMonths) {
    const perBucket = monthBuckets.get(month)!;
    const monthDrafts: PendingBucketDraft[] = [];

    for (const bucket of BUCKET_ORDER) {
      const acc = perBucket.get(bucket);
      if (!acc) continue;

      const rate = getBucketTaxRate(bucket);
      const darfIn = darfPool[bucket];
      let isExempt = false;
      let lossConsumed = ZERO;
      let taxableBase = ZERO;

      if (bucket === 'COMMON_SWING') {
        const hasStockSales = acc.stockSwingGrossSales.gt(ZERO);
        const hasNonStockSales = acc.nonStockSwingGrossSales.gt(ZERO);
        const stockUnderExemption =
          hasStockSales && acc.stockSwingGrossSales.lte(stockExemptionLimit);

        if (stockUnderExemption && acc.stockSwingNetGain.gt(ZERO)) {
          // Stock swing gain <= R$ 20k is exempt and MUST NOT consume carry-forward loss.
          if (!hasNonStockSales) {
            isExempt = true;
            taxableBase = ZERO;
          } else {
            // ETF/BDR in the same month is NOT exempt; process only non-stock portion.
            isExempt = false;
            if (acc.nonStockSwingNetGain.gt(ZERO)) {
              lossConsumed = minDecimal(lossPool.COMMON_SWING, acc.nonStockSwingNetGain);
              lossPool.COMMON_SWING = lossPool.COMMON_SWING.minus(lossConsumed);
              taxableBase = acc.nonStockSwingNetGain.minus(lossConsumed);
            } else if (acc.nonStockSwingNetGain.lt(ZERO)) {
              lossPool.COMMON_SWING = lossPool.COMMON_SWING.plus(
                acc.nonStockSwingNetGain.abs(),
              );
            }
          }
        } else {
          // Either stock sales > R$ 20k, stock had loss (accumulates even under 20k!),
          // or only ETF/BDR sales occurred.
          const combinedGain = acc.stockSwingNetGain.plus(
            acc.nonStockSwingNetGain,
          );
          if (combinedGain.gt(ZERO)) {
            lossConsumed = minDecimal(lossPool.COMMON_SWING, combinedGain);
            lossPool.COMMON_SWING = lossPool.COMMON_SWING.minus(lossConsumed);
            taxableBase = combinedGain.minus(lossConsumed);
          } else if (combinedGain.lt(ZERO)) {
            lossPool.COMMON_SWING = lossPool.COMMON_SWING.plus(
              combinedGain.abs(),
            );
          }
        }
      } else {
        // DAY_TRADE and FII: never exempt, strictly isolated loss pools.
        if (acc.netGain.gt(ZERO)) {
          lossConsumed = minDecimal(lossPool[bucket], acc.netGain);
          lossPool[bucket] = lossPool[bucket].minus(lossConsumed);
          taxableBase = acc.netGain.minus(lossConsumed);
        } else if (acc.netGain.lt(ZERO)) {
          lossPool[bucket] = lossPool[bucket].plus(acc.netGain.abs());
        }
      }

      const taxDue = taxableBase.gt(ZERO)
        ? roundDecimal(taxableBase.times(rate), 2)
        : ZERO;
      const pending = darfIn.plus(taxDue);

      monthDrafts.push({
        bucket,
        grossSales: acc.grossSales,
        netGainBeforeLossOffset: acc.netGain,
        isExempt,
        lossConsumed,
        carryForwardLossEnd: lossPool[bucket],
        taxableBase,
        taxDue,
        darfIn,
        pending,
      });
    }

    // Consolidate DARF 6015 R$ 10.00 minimum monthly over the sum of all 3 buckets
    // (including carry-forward DARF balances from buckets with no disposal this month).
    const activeBuckets = new Set(monthDrafts.map((d) => d.bucket));
    let totalMonthDarfPending = ZERO;
    for (const draft of monthDrafts) {
      totalMonthDarfPending = totalMonthDarfPending.plus(draft.pending);
    }
    for (const bucket of BUCKET_ORDER) {
      if (!activeBuckets.has(bucket) && darfPool[bucket].gt(ZERO)) {
        totalMonthDarfPending = totalMonthDarfPending.plus(darfPool[bucket]);
      }
    }

    const meetsDarfFloor = totalMonthDarfPending.gte(darfMin);

    for (const draft of monthDrafts) {
      const darfPayableNow = meetsDarfFloor ? draft.pending : ZERO;
      const darfCarryForwardOut = meetsDarfFloor ? ZERO : draft.pending;
      darfPool[draft.bucket] = darfCarryForwardOut;

      summaries.push({
        month,
        bucket: draft.bucket,
        grossSales: roundMoney(draft.grossSales),
        netGainBeforeLossOffset: roundMoney(draft.netGainBeforeLossOffset),
        isExempt: draft.isExempt,
        lossConsumed: roundMoney(draft.lossConsumed),
        carryForwardLossEnd: roundMoney(draft.carryForwardLossEnd),
        taxableBase: roundMoney(draft.taxableBase),
        taxDue: roundMoney(draft.taxDue),
        darfAccumulatedIn: roundMoney(draft.darfIn),
        darfPayableNow: roundMoney(darfPayableNow),
        darfCarryForwardOut: roundMoney(darfCarryForwardOut),
        darfCode: DARF_CODE,
      });
    }

    if (meetsDarfFloor) {
      for (const bucket of BUCKET_ORDER) {
        if (!activeBuckets.has(bucket) && darfPool[bucket].gt(ZERO)) {
          const carried = darfPool[bucket];
          darfPool[bucket] = ZERO;
          summaries.push({
            month,
            bucket,
            grossSales: roundMoney(ZERO),
            netGainBeforeLossOffset: roundMoney(ZERO),
            isExempt: false,
            lossConsumed: roundMoney(ZERO),
            carryForwardLossEnd: roundMoney(lossPool[bucket]),
            taxableBase: roundMoney(ZERO),
            taxDue: roundMoney(ZERO),
            darfAccumulatedIn: roundMoney(carried),
            darfPayableNow: roundMoney(carried),
            darfCarryForwardOut: roundMoney(ZERO),
            darfCode: DARF_CODE,
          });
        }
      }
    }
  }

  return summaries;
}

/**
 * Extracts all taxable disposal events (including Day Trade segregation and excess FII
 * amortizations) from a PortfolioState and computes monthly IRPF 2026 summaries.
 */
export function computeMonthlyTaxSummaries(
  state: PortfolioState,
  options: TaxEvaluationOptions = {},
): MonthlyTaxSummary[] {
  const { asOfDate } = options;
  const assetById = new Map(state.assets.map((a) => [a.id, a]));
  const disposalEvents: TaxableDisposalEvent[] = [];

  for (const asset of state.assets) {
    const assetOrders = state.orders.filter(
      (o) =>
        o.assetId === asset.id &&
        (!asOfDate || compareCivilDates(o.date, asOfDate) <= 0),
    );
    const assetActions = state.corporateActions.filter(
      (a) =>
        a.assetId === asset.id &&
        (!asOfDate || compareCivilDates(a.date, asOfDate) <= 0),
    );

    if (assetOrders.length === 0 && assetActions.length === 0) continue;

    // Group orders by Civil Date to detect Day Trades cleanly.
    const dates = new Set<CivilDate>();
    for (const o of assetOrders) dates.add(o.date);
    for (const a of assetActions) dates.add(a.date);

    const sortedDates = Array.from(dates).sort(compareCivilDates);

    let qty = ZERO;
    let fiscalCostBasis = ZERO;
    let averagePrice = ZERO;

    const applyAction = (action: CorporateAction): void => {
      const factor = D(action.factor);
      switch (action.type) {
        case 'SPLIT': {
          if (qty.gt(ZERO)) {
            qty = qty.times(factor);
            averagePrice = fiscalCostBasis.div(qty);
          }
          break;
        }
        case 'REVERSE_SPLIT': {
          if (qty.gt(ZERO)) {
            const qTeor = qty.times(factor);
            const qNew = qTeor.floor();
            const qFrac = qTeor.minus(qNew);
            const cFrac = fiscalCostBasis.times(qFrac.div(qTeor));
            qty = qNew;
            fiscalCostBasis = qty.isZero() ? ZERO : fiscalCostBasis.minus(cFrac);
            averagePrice = qty.gt(ZERO) ? fiscalCostBasis.div(qty) : ZERO;
          }
          break;
        }
        case 'BONUS': {
          if (qty.gt(ZERO)) {
            const qBonif = qty.times(factor).floor();
            if (qBonif.gt(ZERO)) {
              fiscalCostBasis = fiscalCostBasis.plus(
                qBonif.times(D(action.attributedUnitCost ?? '0')),
              );
              qty = qty.plus(qBonif);
              averagePrice = fiscalCostBasis.div(qty);
            }
          }
          break;
        }
        case 'AMORTIZATION': {
          const totalAmort =
            action.cashAmount !== undefined
              ? D(action.cashAmount)
              : qty.times(D(action.unitCashAmount ?? '0'));
          if (totalAmort.gt(ZERO)) {
            if (totalAmort.lte(fiscalCostBasis)) {
              fiscalCostBasis = fiscalCostBasis.minus(totalAmort);
              averagePrice = qty.gt(ZERO) ? fiscalCostBasis.div(qty) : ZERO;
            } else {
              const excess = totalAmort.minus(fiscalCostBasis);
              fiscalCostBasis = ZERO;
              averagePrice = ZERO;
              disposalEvents.push({
                date: action.date,
                assetClass: asset.assetClass,
                isDayTrade: false,
                grossSales: totalAmort,
                netGain: excess,
              });
            }
          }
          break;
        }
        case 'TICKER_CHANGE': {
          if (qty.gt(ZERO) && !factor.equals(ONE)) {
            qty = qty.times(factor);
            averagePrice = fiscalCostBasis.div(qty);
          }
          break;
        }
      }
    };

    for (const date of sortedDates) {
      const dayActions = assetActions
        .filter((a) => a.date === date)
        .sort(
          (a, b) =>
            (a.type === 'AMORTIZATION'
              ? EVENT_PRIORITY.AMORTIZATION
              : EVENT_PRIORITY.CORPORATE_ACTION) -
              (b.type === 'AMORTIZATION'
                ? EVENT_PRIORITY.AMORTIZATION
                : EVENT_PRIORITY.CORPORATE_ACTION) ||
            (a.sequence ?? 0) - (b.sequence ?? 0),
        );

      for (const action of dayActions) {
        if (action.type !== 'AMORTIZATION') applyAction(action);
      }

      const dayOrders = assetOrders
        .filter((o) => o.date === date)
        .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));

      const dayBuys: Order[] = dayOrders.filter(
        (o) => o.side === 'BUY' || o.side === 'SUBSCRIPTION',
      );
      const daySells: Order[] = dayOrders.filter((o) => o.side === 'SELL');

      if (dayBuys.length > 0 && daySells.length > 0) {
        // Day Trade matching on the same Civil Date.
        let totalBuyQty = ZERO;
        let totalBuyCost = ZERO;
        for (const b of dayBuys) {
          const q = D(b.qty);
          totalBuyQty = totalBuyQty.plus(q);
          totalBuyCost = totalBuyCost.plus(q.times(D(b.unitPrice)).plus(D(b.fees)));
        }

        let totalSellQty = ZERO;
        let totalSellGross = ZERO;
        let totalSellFees = ZERO;
        for (const s of daySells) {
          const q = D(s.qty);
          totalSellQty = totalSellQty.plus(q);
          totalSellGross = totalSellGross.plus(q.times(D(s.unitPrice)));
          totalSellFees = totalSellFees.plus(D(s.fees));
        }

        const matchedQty = minDecimal(totalBuyQty, totalSellQty);
        const avgDayBuyCost = totalBuyCost.div(totalBuyQty);
        const avgDaySellPrice = totalSellGross.div(totalSellQty);
        const sellFeePerUnit = totalSellFees.div(totalSellQty);

        const dtGross = matchedQty.times(avgDaySellPrice);
        const dtNetProceeds = dtGross.minus(matchedQty.times(sellFeePerUnit));
        const dtCost = matchedQty.times(avgDayBuyCost);
        const dtGain = dtNetProceeds.minus(dtCost);

        disposalEvents.push({
          date,
          assetClass: asset.assetClass,
          isDayTrade: true,
          grossSales: dtGross,
          netGain: dtGain,
        });

        // Remaining excess buys go into swing position.
        const excessBuyQty = totalBuyQty.minus(matchedQty);
        if (excessBuyQty.gt(ZERO)) {
          const excessCost = excessBuyQty.times(avgDayBuyCost);
          qty = qty.plus(excessBuyQty);
          fiscalCostBasis = fiscalCostBasis.plus(excessCost);
          averagePrice = fiscalCostBasis.div(qty);
        }

        // Remaining excess sells close prior swing position.
        const excessSellQty = totalSellQty.minus(matchedQty);
        if (excessSellQty.gt(ZERO) && qty.gt(ZERO)) {
          const swingGross = excessSellQty.times(avgDaySellPrice);
          const swingNetProceeds = swingGross.minus(
            excessSellQty.times(sellFeePerUnit),
          );
          const costOut = excessSellQty.equals(qty)
            ? fiscalCostBasis
            : excessSellQty.times(averagePrice);
          const swingGain = swingNetProceeds.minus(costOut);

          disposalEvents.push({
            date,
            assetClass: asset.assetClass,
            isDayTrade: false,
            grossSales: swingGross,
            netGain: swingGain,
          });

          qty = clampMinZero(qty.minus(excessSellQty));
          fiscalCostBasis = qty.isZero()
            ? ZERO
            : clampMinZero(fiscalCostBasis.minus(costOut));
          if (qty.isZero()) averagePrice = ZERO;
        }
      } else {
        for (const b of dayBuys) {
          const q = D(b.qty);
          const totalCost = q.times(D(b.unitPrice)).plus(D(b.fees));
          qty = qty.plus(q);
          fiscalCostBasis = fiscalCostBasis.plus(totalCost);
          averagePrice = fiscalCostBasis.div(qty);
        }

        for (const s of daySells) {
          const q = D(s.qty);
          const gross = q.times(D(s.unitPrice));
          const netProceeds = gross.minus(D(s.fees));
          const costOut = q.equals(qty) ? fiscalCostBasis : q.times(averagePrice);
          const gain = netProceeds.minus(costOut);

          const assetConfig = assetById.get(s.assetId as AssetId);
          disposalEvents.push({
            date,
            assetClass: assetConfig?.assetClass ?? asset.assetClass,
            isDayTrade: false,
            grossSales: gross,
            netGain: gain,
          });

          qty = clampMinZero(qty.minus(q));
          fiscalCostBasis = qty.isZero()
            ? ZERO
            : clampMinZero(fiscalCostBasis.minus(costOut));
          if (qty.isZero()) averagePrice = ZERO;
        }
      }

      for (const action of dayActions) {
        if (action.type === 'AMORTIZATION') applyAction(action);
      }
    }
  }

  return evaluateTaxLedger(disposalEvents, options);
}

/**
 * Computes IRRF withholding on JCP under LC 224/2025:
 * 15% up to 2025-12-31; 17.5% from 2026-01-01 onward.
 */
export function computeJcpWithholding(
  grossAmount: DecimalInput,
  payDate: CivilDate,
): {
  taxRate: ReturnType<typeof toDecimalString>;
  withholdingTax: ReturnType<typeof roundMoney>;
  netAmount: ReturnType<typeof roundMoney>;
} {
  const gross = clampMinZero(D(grossAmount));
  const rate = D(getJcpTaxRate(payDate));
  const withholdingTax = roundDecimal(gross.times(rate), 2);
  const netAmount = gross.minus(withholdingTax);
  return {
    taxRate: toDecimalString(rate),
    withholdingTax: roundMoney(withholdingTax),
    netAmount: roundMoney(netAmount),
  };
}

/**
 * Computes dividend withholding under Lei 15.270/2025:
 * Exempt up to R$ 50,000/month per paying company; 10% withholding above R$ 50,000.
 */
export function computeDividendWithholding2026(
  monthlyDividendsFromSameCompany: DecimalInput,
): {
  isExempt: boolean;
  withholdingTax: ReturnType<typeof roundMoney>;
  netAmount: ReturnType<typeof roundMoney>;
} {
  const gross = clampMinZero(D(monthlyDividendsFromSameCompany));
  const limit = D(DIVIDEND_MONTHLY_EXEMPTION_PER_COMPANY_BRL);
  if (gross.lte(limit)) {
    return {
      isExempt: true,
      withholdingTax: roundMoney(ZERO),
      netAmount: roundMoney(gross),
    };
  }
  const tax = roundDecimal(gross.times(D(DIVIDEND_EXCESS_WITHHOLDING_RATE)), 2);
  return {
    isExempt: false,
    withholdingTax: roundMoney(tax),
    netAmount: roundMoney(gross.minus(tax)),
  };
}
