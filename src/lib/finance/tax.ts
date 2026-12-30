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
  CRYPTO_BR_EXEMPTION_MONTHLY_BRL,
  DARF_CODE,
  DARF_CRYPTO_CODE,
  DARF_MIN_AMOUNT,
  DIVIDEND_EXCESS_WITHHOLDING_RATE,
  DIVIDEND_MONTHLY_EXEMPTION_PER_COMPANY_BRL,
  EVENT_PRIORITY,
  OFFSHORE_ANNUAL_TAX_RATE,
  STOCK_SWING_EXEMPTION_MONTHLY_BRL,
  TAX_RATE_CRYPTO_BR,
  TAX_RATE_DAY_TRADE,
  TAX_RATE_FII,
  TAX_RATE_STOCK_SWING,
  getJcpTaxRate,
} from '@/lib/domain/constants';
import {
  asCivilDate,
  asTickerSymbol,
} from '@/lib/domain/types';
import type {
  AssetClass,
  AssetId,
  CivilDate,
  CorporateAction,
  CustodyJurisdiction,
  Order,
  PortfolioState,
  TickerSymbol,
} from '@/lib/domain/types';
import type {
  BensEDireitosItem,
  DividendAnnualSummary,
  DividendTaxAlert,
  FullTaxReport,
  MonthlyTaxSummary,
  TaxBucket,
  TaxDarfCode,
  TaxDomainId,
  TaxDomainSummary,
} from '@/lib/finance/contracts';
import {
  clampMinZero,
  compareCivilDates,
  convertUsdToBrl,
  D,
  asUsdAmount,
  getCivilDateMonth,
  minDecimal,
  ONE,
  roundDecimal,
  roundMoney,
  toDecimalString,
  type Decimal,
  type DecimalInput,
} from './decimal';

const ZERO: Decimal = D(0);

function usdToBrl(usdAmount: Decimal, fxRate: Decimal): Decimal {
  return D(convertUsdToBrl(asUsdAmount(toDecimalString(usdAmount)), fxRate));
}

function resolvePositiveFxRate(isUsd: boolean, rawFx?: DecimalInput | null): Decimal {
  if (!isUsd || rawFx == null || rawFx === '') return ONE;
  const parsed = D(rawFx);
  return parsed.gt(ZERO) ? parsed : ONE;
}

export interface TaxableDisposalEvent {
  date: CivilDate;
  assetClass: AssetClass;
  isDayTrade: boolean;
  grossSales: DecimalInput;
  netGain: DecimalInput;
  custodyJurisdiction?: CustodyJurisdiction;
}

export interface TaxEvaluationOptions {
  asOfDate?: CivilDate;
  initialCarryForwardLosses?: Partial<Record<TaxBucket, DecimalInput>>;
  initialDarfCarryForward?: Partial<Record<TaxBucket, DecimalInput>>;
}

/**
 * Ordem de processamento dos buckets dentro de um mês.
 * COMMON_SWING / DAY_TRADE / FII compõem o DARF 6015 (piso R$ 10,00 consolidado).
 * CRYPTO_BR compõe o DARF 4600 (piso separado).
 * WITHHELD_SOURCE e OFFSHORE_ANNUAL não geram DARF.
 */
const BUCKET_ORDER: readonly TaxBucket[] = [
  'COMMON_SWING',
  'DAY_TRADE',
  'FII',
  'CRYPTO_BR',
  'OFFSHORE_ANNUAL',
  'WITHHELD_SOURCE',
];

/**
 * Segrega estritamente cada evento de alienação num dos 4 domínios tributários.
 * FIXED_INCOME e FUND => WITHHELD_SOURCE (retido na fonte, nunca DARF 6015).
 * CRYPTO com custodyJurisdiction !== FOREIGN_EXCHANGE => CRYPTO_BR (DARF 4600).
 * INTERNATIONAL ou CRYPTO com custodyJurisdiction === FOREIGN_EXCHANGE => OFFSHORE_ANNUAL.
 * STOCK / ETF / BDR => COMMON_SWING (ou DAY_TRADE quando day trade).
 */
function getBucketForDisposal(event: TaxableDisposalEvent): TaxBucket {
  if (event.assetClass === 'FIXED_INCOME' || event.assetClass === 'FUND') {
    return 'WITHHELD_SOURCE';
  }
  if (event.assetClass === 'CRYPTO') {
    return event.custodyJurisdiction === 'FOREIGN_EXCHANGE'
      ? 'OFFSHORE_ANNUAL'
      : 'CRYPTO_BR';
  }
  if (event.assetClass === 'INTERNATIONAL') {
    return 'OFFSHORE_ANNUAL';
  }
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
      return D(TAX_RATE_CRYPTO_BR);
    case 'OFFSHORE_ANNUAL':
      return D(OFFSHORE_ANNUAL_TAX_RATE);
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

  // OFFSHORE_ANNUAL é apurado anualmente: a chave de mês é o ano ("YYYY").
  const monthKey = (event: TaxableDisposalEvent): string => {
    const bucket = getBucketForDisposal(event);
    return bucket === 'OFFSHORE_ANNUAL'
      ? event.date.slice(0, 4)
      : getCivilDateMonth(event.date);
  };

  const monthBuckets = new Map<string, Map<TaxBucket, MonthlyBucketAccumulator>>();
  const allMonths = new Set<string>();

  for (const event of filtered) {
    const month = monthKey(event);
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
  const cryptoExemptionLimit = D(CRYPTO_BR_EXEMPTION_MONTHLY_BRL);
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
    darfCode: TaxDarfCode;
  }

  // DARF 6015 e DARF 4600 têm pisos mínimos independentes.
  const isDarF6015 = (bucket: TaxBucket) =>
    bucket === 'COMMON_SWING' || bucket === 'DAY_TRADE' || bucket === 'FII';
  const isDarF4600 = (bucket: TaxBucket) => bucket === 'CRYPTO_BR';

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
      let darfCode: TaxDarfCode = null;

      if (bucket === 'WITHHELD_SOURCE') {
        // Retido na fonte: sem imposto devido, sem DARF, sem prejuízo compensável.
        darfCode = null;
      } else if (bucket === 'OFFSHORE_ANNUAL') {
        // Apuração anual, alíquota fixa 15%, sem isenção de R$ 35k, sem DARF (recolhido na DAA).
        darfCode = null;
        if (acc.netGain.gt(ZERO)) {
          lossConsumed = minDecimal(lossPool.OFFSHORE_ANNUAL, acc.netGain);
          lossPool.OFFSHORE_ANNUAL = lossPool.OFFSHORE_ANNUAL.minus(lossConsumed);
          taxableBase = acc.netGain.minus(lossConsumed);
        } else if (acc.netGain.lt(ZERO)) {
          lossPool.OFFSHORE_ANNUAL = lossPool.OFFSHORE_ANNUAL.plus(
            acc.netGain.abs(),
          );
        }
      } else if (bucket === 'CRYPTO_BR') {
        // DARF 4600: isenção mensal de alienações <= R$ 35.000; acima, 15% sobre o ganho.
        // Prejuízos sempre acumulam no pool CRYPTO_BR (mesmo quando isento).
        darfCode = DARF_CRYPTO_CODE;
        const isCryptoExempt = acc.grossSales.lte(cryptoExemptionLimit);
        if (acc.netGain.gt(ZERO)) {
          if (isCryptoExempt) {
            isExempt = true;
            taxableBase = ZERO;
          } else {
            lossConsumed = minDecimal(lossPool.CRYPTO_BR, acc.netGain);
            lossPool.CRYPTO_BR = lossPool.CRYPTO_BR.minus(lossConsumed);
            taxableBase = acc.netGain.minus(lossConsumed);
          }
        } else if (acc.netGain.lt(ZERO)) {
          lossPool.CRYPTO_BR = lossPool.CRYPTO_BR.plus(acc.netGain.abs());
        }
      } else if (bucket === 'COMMON_SWING') {
        const hasStockSales = acc.stockSwingGrossSales.gt(ZERO);
        const hasNonStockSales = acc.nonStockSwingGrossSales.gt(ZERO);
        const stockUnderExemption =
          hasStockSales && acc.stockSwingGrossSales.lte(stockExemptionLimit);

        if (stockUnderExemption && acc.stockSwingNetGain.gt(ZERO)) {
          if (!hasNonStockSales) {
            isExempt = true;
            taxableBase = ZERO;
          } else {
            isExempt = false;
            if (acc.nonStockSwingNetGain.gt(ZERO)) {
              lossConsumed = minDecimal(
                lossPool.COMMON_SWING,
                acc.nonStockSwingNetGain,
              );
              lossPool.COMMON_SWING = lossPool.COMMON_SWING.minus(lossConsumed);
              taxableBase = acc.nonStockSwingNetGain.minus(lossConsumed);
            } else if (acc.nonStockSwingNetGain.lt(ZERO)) {
              lossPool.COMMON_SWING = lossPool.COMMON_SWING.plus(
                acc.nonStockSwingNetGain.abs(),
              );
            }
          }
        } else {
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
        darfCode = DARF_CODE;
      } else {
        // DAY_TRADE e FII: nunca isentos, pools de prejuízo estritamente isolados.
        if (acc.netGain.gt(ZERO)) {
          lossConsumed = minDecimal(lossPool[bucket], acc.netGain);
          lossPool[bucket] = lossPool[bucket].minus(lossConsumed);
          taxableBase = acc.netGain.minus(lossConsumed);
        } else if (acc.netGain.lt(ZERO)) {
          lossPool[bucket] = lossPool[bucket].plus(acc.netGain.abs());
        }
        darfCode = DARF_CODE;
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
        darfCode,
      });
    }

    // Pisos mínimos de DARF por código (6015 consolidado; 4600 separado).
    const activeBuckets = new Set(monthDrafts.map((d) => d.bucket));

    let pending6015 = ZERO;
    let pending4600 = ZERO;
    for (const draft of monthDrafts) {
      if (isDarF6015(draft.bucket)) {
        pending6015 = pending6015.plus(draft.pending);
      } else if (isDarF4600(draft.bucket)) {
        pending4600 = pending4600.plus(draft.pending);
      }
    }
    // Carry-forward de buckets inativos neste mês também participa do piso.
    for (const bucket of BUCKET_ORDER) {
      if (activeBuckets.has(bucket)) continue;
      if (isDarF6015(bucket) && darfPool[bucket].gt(ZERO)) {
        pending6015 = pending6015.plus(darfPool[bucket]);
      }
      if (isDarF4600(bucket) && darfPool[bucket].gt(ZERO)) {
        pending4600 = pending4600.plus(darfPool[bucket]);
      }
    }

    const meetsDarf6015 = pending6015.gte(darfMin);
    const meetsDarf4600 = pending4600.gte(darfMin);

    for (const draft of monthDrafts) {
      let darfPayableNow = ZERO;
      let darfCarryForwardOut = ZERO;

      if (isDarF6015(draft.bucket)) {
        darfPayableNow = meetsDarf6015 ? draft.pending : ZERO;
        darfCarryForwardOut = meetsDarf6015 ? ZERO : draft.pending;
      } else if (isDarF4600(draft.bucket)) {
        darfPayableNow = meetsDarf4600 ? draft.pending : ZERO;
        darfCarryForwardOut = meetsDarf4600 ? ZERO : draft.pending;
      }
      // WITHHELD_SOURCE / OFFSHORE_ANNUAL: darfCode null, sem DARF.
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
        darfCode: draft.darfCode,
      });
    }

    // Liquida carry-forward de buckets inativos quando o piso do respectivo DARF é atingido.
    if (meetsDarf6015) {
      for (const bucket of BUCKET_ORDER) {
        if (activeBuckets.has(bucket)) continue;
        if (!isDarF6015(bucket)) continue;
        if (darfPool[bucket].gt(ZERO)) {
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
    if (meetsDarf4600) {
      for (const bucket of BUCKET_ORDER) {
        if (activeBuckets.has(bucket)) continue;
        if (!isDarF4600(bucket)) continue;
        if (darfPool[bucket].gt(ZERO)) {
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
            darfCode: DARF_CRYPTO_CODE,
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
                custodyJurisdiction: asset.custodyJurisdiction,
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
        case 'COME_COTAS':
          if (qty.gt(ZERO)) {
            qty = qty.times(factor);
            averagePrice = qty.gt(ZERO) ? fiscalCostBasis.div(qty) : ZERO;
          }
          break;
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
          const fxRate = resolvePositiveFxRate(b.currency === 'USD' || asset.currency === 'USD', b.fxRateToBrl);
          totalBuyQty = totalBuyQty.plus(q);
          totalBuyCost = totalBuyCost.plus(
            usdToBrl(q.times(D(b.unitPrice)).plus(D(b.fees)), fxRate),
          );
        }

        let totalSellQty = ZERO;
        let totalSellGross = ZERO;
        let totalSellFees = ZERO;
        for (const s of daySells) {
          const q = D(s.qty);
          const fxRate = resolvePositiveFxRate(s.currency === 'USD' || asset.currency === 'USD', s.fxRateToBrl);
          totalSellQty = totalSellQty.plus(q);
          totalSellGross = totalSellGross.plus(
            usdToBrl(q.times(D(s.unitPrice)), fxRate),
          );
          totalSellFees = totalSellFees.plus(usdToBrl(D(s.fees), fxRate));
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
          custodyJurisdiction: asset.custodyJurisdiction,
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
          const costOut = excessSellQty.gte(qty)
            ? fiscalCostBasis
            : excessSellQty.times(averagePrice);
          const swingGain = swingNetProceeds.minus(costOut);

          disposalEvents.push({
            date,
            assetClass: asset.assetClass,
            isDayTrade: false,
            grossSales: swingGross,
            netGain: swingGain,
            custodyJurisdiction: asset.custodyJurisdiction,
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
          const fxRate = resolvePositiveFxRate(b.currency === 'USD' || asset.currency === 'USD', b.fxRateToBrl);
          const totalCost = usdToBrl(q.times(D(b.unitPrice)).plus(D(b.fees)), fxRate);
          qty = qty.plus(q);
          fiscalCostBasis = fiscalCostBasis.plus(totalCost);
          averagePrice = fiscalCostBasis.div(qty);
        }

        for (const s of daySells) {
          const q = D(s.qty);
          const fxRate = resolvePositiveFxRate(s.currency === 'USD' || asset.currency === 'USD', s.fxRateToBrl);
          const gross = usdToBrl(q.times(D(s.unitPrice)), fxRate);
          const netProceeds = gross.minus(usdToBrl(D(s.fees), fxRate));
          const costOut = q.gte(qty) ? fiscalCostBasis : q.times(averagePrice);
          const gain = netProceeds.minus(costOut);

          const assetConfig = assetById.get(s.assetId as AssetId);
          disposalEvents.push({
            date,
            assetClass: assetConfig?.assetClass ?? asset.assetClass,
            isDayTrade: false,
            grossSales: gross,
            netGain: gain,
            custodyJurisdiction: assetConfig?.custodyJurisdiction ?? asset.custodyJurisdiction,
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

/**
 * Calcula a posição fiscal (Bens e Direitos) em YYYY-12-31 para a Declaração
 * de Ajuste Anual do IRPF. Ignora posições com qty <= 0.
 *
 * O custo fiscal (fiscalCostBasisBrl) considera fxRateToBrl nas ordens
 * cotadas em USD; caso contrário o custo já está em BRL.
 */
export function computeBensEDireitos(
  state: PortfolioState,
  taxYear: number,
): BensEDireitosItem[] {
  const asOfDate = asCivilDate(`${taxYear}-12-31`);
  const items: BensEDireitosItem[] = [];

  for (const asset of state.assets) {
    const assetOrders = state.orders
      .filter((o) => o.assetId === asset.id && compareCivilDates(o.date, asOfDate) <= 0)
      .sort((a, b) => {
        const cmp = compareCivilDates(a.date, b.date);
        if (cmp !== 0) return cmp;
        const pA = a.side === 'SELL' ? 3 : 2;
        const pB = b.side === 'SELL' ? 3 : 2;
        if (pA !== pB) return pA - pB;
        return (a.sequence ?? 0) - (b.sequence ?? 0);
      });

    const assetActions = state.corporateActions
      .filter((ca) => ca.assetId === asset.id && compareCivilDates(ca.date, asOfDate) <= 0)
      .sort((a, b) => {
        const cmp = compareCivilDates(a.date, b.date);
        if (cmp !== 0) return cmp;
        return (a.sequence ?? 0) - (b.sequence ?? 0);
      });

    type TimelineItem =
      | { date: CivilDate; priority: number; seq: number; kind: 'ORDER'; order: (typeof assetOrders)[number] }
      | { date: CivilDate; priority: number; seq: number; kind: 'ACTION'; action: (typeof assetActions)[number] };

    const timeline: TimelineItem[] = [
      ...assetOrders.map((order, idx) => ({
        date: order.date,
        priority: order.side === 'SELL' ? 3 : 2,
        seq: order.sequence ?? idx,
        kind: 'ORDER' as const,
        order,
      })),
      ...assetActions.map((action, idx) => ({
        date: action.date,
        priority: action.type === 'AMORTIZATION' ? 4 : 1,
        seq: action.sequence ?? idx,
        kind: 'ACTION' as const,
        action,
      })),
    ].sort((a, b) => {
      const cmp = compareCivilDates(a.date, b.date);
      if (cmp !== 0) return cmp;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.seq - b.seq;
    });

    let qty = ZERO;
    let fiscalCostBasisBrl = ZERO;

    for (const item of timeline) {
      if (item.kind === 'ACTION') {
        const action = item.action;
        if (qty.lte(ZERO)) continue;
        if (action.type === 'SPLIT' || action.type === 'COME_COTAS') {
          qty = qty.times(D(action.factor));
        } else if (action.type === 'REVERSE_SPLIT') {
          const qTeor = qty.times(D(action.factor));
          const qNew = qTeor.floor();
          fiscalCostBasisBrl = qNew.isZero() ? ZERO : fiscalCostBasisBrl.minus(fiscalCostBasisBrl.times(qTeor.minus(qNew).div(qTeor)));
          qty = qNew;
        } else if (action.type === 'TICKER_CHANGE') {
          const f = D(action.factor);
          if (!f.equals(ONE)) qty = qty.times(f);
        } else if (action.type === 'BONUS') {
          const bonusQty = qty.times(D(action.factor)).floor();
          qty = qty.plus(bonusQty);
          if (action.attributedUnitCost) fiscalCostBasisBrl = fiscalCostBasisBrl.plus(bonusQty.times(D(action.attributedUnitCost)));
        } else if (action.type === 'AMORTIZATION') {
          const amortCash = action.cashAmount
            ? D(action.cashAmount)
            : action.unitCashAmount
              ? qty.times(D(action.unitCashAmount))
              : ZERO;
          fiscalCostBasisBrl = clampMinZero(fiscalCostBasisBrl.minus(amortCash));
        }
        continue;
      }

      const o = item.order;
      const q = D(o.qty);
      const unitPrice = D(o.unitPrice);
      const fees = D(o.fees);
      const fxRate = resolvePositiveFxRate(o.currency === 'USD' || asset.currency === 'USD', o.fxRateToBrl);
      const costInBrl = usdToBrl(q.times(unitPrice).plus(fees), fxRate);

      if (o.side === 'BUY' || o.side === 'SUBSCRIPTION') {
        qty = qty.plus(q);
        fiscalCostBasisBrl = fiscalCostBasisBrl.plus(costInBrl);
      } else if (o.side === 'SELL') {
        if (qty.gt(ZERO)) {
          const avgCostBrl = fiscalCostBasisBrl.div(qty);
          const costOut = q.gte(qty) ? fiscalCostBasisBrl : q.times(avgCostBrl);
          fiscalCostBasisBrl = clampMinZero(fiscalCostBasisBrl.minus(costOut));
          qty = clampMinZero(qty.minus(q));
        }
      }
    }

    if (qty.lte(ZERO)) continue;

    const averagePrice = qty.isZero() ? ZERO : fiscalCostBasisBrl.div(qty);
    const currency = asset.currency ?? 'BRL';
    const cnpj = asset.fundSpec?.cnpj;
    const custodyJurisdiction = asset.custodyJurisdiction;

    items.push({
      assetId: asset.id,
      ticker: asset.ticker,
      name: asset.name,
      assetClass: asset.assetClass,
      ...(cnpj ? { cnpj } : {}),
      qty:
        asset.assetClass === 'CRYPTO'
          ? toDecimalString(qty, 8)
          : toDecimalString(qty, 2),
      averagePrice: toDecimalString(averagePrice, 2),
      fiscalCostBasisBrl: toDecimalString(fiscalCostBasisBrl, 2),
      currency,
      ...(custodyJurisdiction ? { custodyJurisdiction } : {}),
      discriminationText: buildBensEDireitosDiscriminationText({
        ticker: asset.ticker,
        name: asset.name,
        assetClass: asset.assetClass,
        cnpj,
        qty,
        averagePrice,
        fiscalCostBasisBrl,
        currency,
        custodyJurisdiction,
        taxYear,
      }),
    });
  }

  return items;
}

interface DiscriminationTextInput {
  ticker: TickerSymbol;
  name?: string;
  assetClass: AssetClass;
  cnpj?: string;
  qty: Decimal;
  averagePrice: Decimal;
  fiscalCostBasisBrl: Decimal;
  currency: 'BRL' | 'USD';
  custodyJurisdiction?: CustodyJurisdiction;
  taxYear: number;
}

function buildBensEDireitosDiscriminationText(input: DiscriminationTextInput): string {
  const {
    ticker,
    name,
    assetClass,
    cnpj,
    qty,
    averagePrice,
    fiscalCostBasisBrl,
    currency,
    custodyJurisdiction,
    taxYear,
  } = input;
  const lines: string[] = [];
  lines.push(`Bens e Direitos - IRPF ${taxYear}`);
  lines.push(`Posição em ${taxYear}-12-31 (apuração fiscal, dados neutros e informativos).`);
  lines.push(`Ativo: ${ticker}${name ? ` - ${name}` : ''}`);
  lines.push(`Classe: ${assetClass}`);
  lines.push(`CNPJ: ${cnpj ?? 'Não aplicável'}`);
  lines.push(
    `Quantidade: ${
      assetClass === 'CRYPTO' ? toDecimalString(qty, 8) : toDecimalString(qty, 2)
    }`,
  );
  lines.push(`Preço médio de aquisição: ${toDecimalString(averagePrice, 2)}`);
  lines.push(`Custo fiscal total (BRL): ${toDecimalString(fiscalCostBasisBrl, 2)}`);
  lines.push(`Moeda: ${currency}`);
  lines.push(`Custódia: ${custodyJurisdiction ?? 'Não informada'}`);
  return lines.join('\n');
}

/**
 * Agrega proventos do `taxYear` e emite alertas de IRPF:
 * - DIVIDEND_50K_THRESHOLD: dividendos da mesma empresa em um mesmo mês
 *   ultrapassando R$ 50.000,00 (10% sobre o total do mês, Lei 15.270/2025).
 * - JCP_WITHHOLDING_2026: JCP em 2026+ (alíquota 17,5% via getJcpTaxRate).
 */
export function evaluateDividendTaxAlerts(
  state: PortfolioState,
  taxYear: number,
): DividendAnnualSummary {
  const yearStr = String(taxYear);
  const yearDivs = state.dividends.filter((d) => d.payDate.slice(0, 4) === yearStr);

  let exemptDividendsTotal = ZERO;
  let fiiYieldsTotal = ZERO;
  let jcpGrossTotal = ZERO;
  let jcpWithholdingTotal = ZERO;
  let jcpNetTotal = ZERO;
  let foreignWithholdingTotal = ZERO;
  let foreignDividendsGrossBrl = ZERO;
  const alerts: DividendTaxAlert[] = [];

  // Dividendos por (assetId, month) para verificação do limite de R$ 50k/mês.
  const dividendByAssetMonth = new Map<
    string,
    { gross: Decimal; assetId: AssetId; ticker: TickerSymbol; month: string }
  >();

  for (const d of yearDivs) {
    const month = d.payDate.slice(0, 7);
    const gross = D(d.grossAmount);
    const asset = state.assets.find((a) => a.id === d.assetId);
    const ticker = asset?.ticker ?? asTickerSymbol(d.assetId);

    const isForeign =
      asset?.assetClass === 'INTERNATIONAL' ||
      d.currency === 'USD' ||
      asset?.currency === 'USD';
    const fx = resolvePositiveFxRate(d.currency === 'USD' || asset?.currency === 'USD', d.fxRateToBrl);
    const grossBrl = usdToBrl(gross, fx);

    foreignWithholdingTotal = foreignWithholdingTotal.plus(
      usdToBrl(D(d.foreignWithholdingTax ?? '0'), fx),
    );

    if (d.type === 'DIVIDEND') {
      if (isForeign) {
        // Dividendos do exterior (Lei 15.270/2025): não entram na isenção
        // mensal de R$ 50.000 por empresa brasileira nem no gatilho do mesmo
        // ativo/mês; são apurados separadamente, já convertidos em BRL.
        foreignDividendsGrossBrl = foreignDividendsGrossBrl.plus(grossBrl);
      } else {
        const key = `${d.assetId}|${month}`;
        const existing = dividendByAssetMonth.get(key);
        if (existing) {
          existing.gross = existing.gross.plus(gross);
        } else {
          dividendByAssetMonth.set(key, { gross, assetId: d.assetId, ticker, month });
        }
      }
    } else if (d.type === 'FII_YIELD') {
      fiiYieldsTotal = fiiYieldsTotal.plus(gross);
    } else if (d.type === 'JCP') {
      jcpGrossTotal = jcpGrossTotal.plus(gross);
      const rate = D(getJcpTaxRate(d.payDate));
      const withholding = roundDecimal(gross.times(rate), 2);
      jcpWithholdingTotal = jcpWithholdingTotal.plus(withholding);
      jcpNetTotal = jcpNetTotal.plus(gross.minus(withholding));
      if (getJcpTaxRate(d.payDate) === '0.175') {
        alerts.push({
          month,
          assetId: d.assetId,
          ticker,
          kind: 'JCP_WITHHOLDING_2026',
          grossAmount: roundMoney(gross),
          withholdingTax: roundMoney(withholding),
          netAmount: roundMoney(gross.minus(withholding)),
          taxRate: toDecimalString(rate),
          thresholdExceeded: false,
          message: `JCP de ${ticker} em ${month} sujeito a IRRF de 17,5% (LC 224/2025, a partir de 2026).`,
        });
      }
    }
  }

  const limit = D(DIVIDEND_MONTHLY_EXEMPTION_PER_COMPANY_BRL);
  const excessRate = D(DIVIDEND_EXCESS_WITHHOLDING_RATE);

  for (const info of dividendByAssetMonth.values()) {
    const { gross } = info;
    if (gross.gt(limit)) {
      // Lei 15.270/2025: 10% sobre o total do mês quando excede R$ 50.000,00.
      const tax = roundDecimal(gross.times(excessRate), 2);
      alerts.push({
        month: info.month,
        assetId: info.assetId,
        ticker: info.ticker,
        kind: 'DIVIDEND_50K_THRESHOLD',
        grossAmount: roundMoney(gross),
        withholdingTax: roundMoney(tax),
        netAmount: roundMoney(gross.minus(tax)),
        taxRate: toDecimalString(excessRate),
        thresholdExceeded: true,
        message: `Dividendos de ${info.ticker} em ${info.month} totalizam ${roundMoney(gross)} (acima de R$ 50.000,00/mês); incide 10% sobre o total do mês (Lei 15.270/2025).`,
      });
    } else {
      exemptDividendsTotal = exemptDividendsTotal.plus(gross);
    }
  }

  return {
    taxYear,
    exemptDividendsTotal: toDecimalString(exemptDividendsTotal, 2),
    fiiYieldsTotal: toDecimalString(fiiYieldsTotal, 2),
    jcpGrossTotal: toDecimalString(jcpGrossTotal, 2),
    jcpWithholdingTotal: toDecimalString(jcpWithholdingTotal, 2),
    jcpNetTotal: toDecimalString(jcpNetTotal, 2),
    foreignDividendsGrossBrl: toDecimalString(foreignDividendsGrossBrl, 2),
    foreignWithholdingTotal: toDecimalString(foreignWithholdingTotal, 2),
    alerts,
  };
}

/**
 * Relatório fiscal completo: consolida b3Monthly, os 4 domínios tributários,
 * Bens e Direitos e resumo de dividendos/proventos.
 */
export function evaluateFullTaxReport(
  state: PortfolioState,
  taxYear: number,
  asOfDate?: CivilDate,
): FullTaxReport {
  const effectiveAsOfDate = asOfDate ?? asCivilDate(`${taxYear}-12-31`);
  const summaries = computeMonthlyTaxSummaries(state, {
    asOfDate: effectiveAsOfDate,
  });

  const domainMeta: Record<
    TaxDomainId,
    { label: string; darfCode: TaxDarfCode; periodicity: 'MONTHLY' | 'ANNUAL' | 'AT_SOURCE' }
  > = {
    B3_DARF_6015: {
      label: 'B3 - Renda Variável (DARF 6015)',
      darfCode: '6015',
      periodicity: 'MONTHLY',
    },
    CRYPTO_BR_4600: {
      label: 'Criptoativos no Brasil (DARF 4600)',
      darfCode: '4600',
      periodicity: 'MONTHLY',
    },
    OFFSHORE_ANNUAL_15: {
      label: 'Exterior / Cripto Offshore (15% anual, DAA)',
      darfCode: null,
      periodicity: 'ANNUAL',
    },
    WITHHELD_SOURCE: {
      label: 'Renda Fixa / Fundos (retido na fonte)',
      darfCode: null,
      periodicity: 'AT_SOURCE',
    },
  };

  type DomainAccum = {
    totalGrossSales: Decimal;
    totalNetGain: Decimal;
    totalTaxableBase: Decimal;
    totalTaxDue: Decimal;
    totalDarfPayable: Decimal;
    carryForwardLossEnd: Decimal;
    darfCarryForwardEnd: Decimal;
    monthlySummaries: MonthlyTaxSummary[];
  };

  const zeroAccum = (): DomainAccum => ({
    totalGrossSales: ZERO,
    totalNetGain: ZERO,
    totalTaxableBase: ZERO,
    totalTaxDue: ZERO,
    totalDarfPayable: ZERO,
    carryForwardLossEnd: ZERO,
    darfCarryForwardEnd: ZERO,
    monthlySummaries: [],
  });

  const yearStr = String(taxYear);
  const belongsToTaxYear = (month: string): boolean =>
    month === yearStr || month.startsWith(`${yearStr}-`);

  const b3Monthly = summaries.filter(
    (s) =>
      belongsToTaxYear(s.month) &&
      (s.bucket === 'COMMON_SWING' || s.bucket === 'DAY_TRADE' || s.bucket === 'FII'),
  );

  const latestLossByBucket = new Map<TaxBucket, Decimal>();
  const latestDarfByBucket = new Map<TaxBucket, Decimal>();

  const accumMap = new Map<TaxDomainId, DomainAccum>([
    ['B3_DARF_6015', zeroAccum()],
    ['CRYPTO_BR_4600', zeroAccum()],
    ['OFFSHORE_ANNUAL_15', zeroAccum()],
    ['WITHHELD_SOURCE', zeroAccum()],
  ]);

  const bucketToDomain = (bucket: TaxBucket): TaxDomainId =>
    bucket === 'CRYPTO_BR'
      ? 'CRYPTO_BR_4600'
      : bucket === 'OFFSHORE_ANNUAL'
        ? 'OFFSHORE_ANNUAL_15'
        : bucket === 'WITHHELD_SOURCE'
          ? 'WITHHELD_SOURCE'
          : 'B3_DARF_6015';

  for (const s of summaries) {
    // Track latest carry-forward pools per bucket across all periods up to effectiveAsOfDate.
    latestLossByBucket.set(s.bucket, D(s.carryForwardLossEnd));
    latestDarfByBucket.set(s.bucket, D(s.darfCarryForwardOut));

    // Only aggregate flow totals for the requested taxYear.
    if (!belongsToTaxYear(s.month)) continue;
    const domain = bucketToDomain(s.bucket);
    const acc = accumMap.get(domain)!;
    acc.totalGrossSales = acc.totalGrossSales.plus(D(s.grossSales));
    acc.totalNetGain = acc.totalNetGain.plus(D(s.netGainBeforeLossOffset));
    acc.totalTaxableBase = acc.totalTaxableBase.plus(D(s.taxableBase));
    acc.totalTaxDue = acc.totalTaxDue.plus(D(s.taxDue));
    acc.totalDarfPayable = acc.totalDarfPayable.plus(D(s.darfPayableNow));
    acc.monthlySummaries.push(s);
  }

  for (const [bucket, loss] of latestLossByBucket.entries()) {
    const acc = accumMap.get(bucketToDomain(bucket))!;
    acc.carryForwardLossEnd = acc.carryForwardLossEnd.plus(loss);
  }
  for (const [bucket, darf] of latestDarfByBucket.entries()) {
    const acc = accumMap.get(bucketToDomain(bucket))!;
    acc.darfCarryForwardEnd = acc.darfCarryForwardEnd.plus(darf);
  }

  const domains: TaxDomainSummary[] = Array.from(accumMap.entries()).map(
    ([domain, acc]) => {
      const meta = domainMeta[domain];
      return {
        domain,
        label: meta.label,
        darfCode: meta.darfCode,
        periodicity: meta.periodicity,
        totalGrossSales: toDecimalString(acc.totalGrossSales, 2),
        totalNetGain: toDecimalString(acc.totalNetGain, 2),
        totalTaxableBase: toDecimalString(acc.totalTaxableBase, 2),
        totalTaxDue: toDecimalString(acc.totalTaxDue, 2),
        totalDarfPayable: toDecimalString(acc.totalDarfPayable, 2),
        carryForwardLossEnd: toDecimalString(acc.carryForwardLossEnd, 2),
        darfCarryForwardEnd: toDecimalString(acc.darfCarryForwardEnd, 2),
        monthlySummaries: acc.monthlySummaries,
      };
    },
  );

  return {
    taxYear,
    asOfDate: effectiveAsOfDate,
    b3Monthly,
    domains,
    bensEDireitos: computeBensEDireitos(state, taxYear),
    dividendsSummary: evaluateDividendTaxAlerts(state, taxYear),
  };
}
