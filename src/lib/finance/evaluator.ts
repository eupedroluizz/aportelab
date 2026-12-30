/**
 * PortfolioEvaluator implementation combining chronological position replay,
 * valuation criteria comparator, zero-double-counting returns, challenge tracking,
 * and rebalancing contribution simulator.
 */

import type {
  AssetClass,
  AssetConfig,
  CivilDate,
  CustomGoal,
  DecimalString,
  PortfolioState,
} from '@/lib/domain/types';
import type {
  ChallengeSummary,
  CustomGoalEvaluation,
  GoalDeadlineMetrics,
  PortfolioEvaluation,
  PortfolioEvaluator,
  PortfolioSummary,
  PositionSnapshot,
  SimulationInput,
  SimulationPlan,
} from '@/lib/finance/contracts';
import type {
  FiiCvmRecord,
  MarketContext,
  MarketQuote,
} from '@/lib/market/contracts';
import {
  D,
  HUNDRED,
  ZERO,
  asUsdAmount,
  clampMinZero,
  compareCivilDates,
  convertUsdToBrl,
  daysBetweenCivilDates,
  getTodayCivilDateSaoPaulo,
  maxDecimal,
  minDecimal,
  roundDecimal,
  roundMoney,
  toDecimalString,
  type Decimal,
} from './decimal';
import { computeAssetPosition } from './position';
import {
  evaluateFixedIncomeFromState,
  type FixedIncomeValuationResult,
} from './fixed-income';
import {
  computeAssetGoalMetrics,
  computeAssetTotalReturn,
  computeCashBalance,
  computeMonthlyEvolution,
  computeNetExternalCashFlow,
  computePortfolioGlobalReturn,
  computeYieldOnCostPct,
} from './returns';
import { resolveDefaultInvestmentCashId } from '@/lib/domain/piggybank-helpers';
import { simulateContributionPlan } from './simulator';
import { evaluateAssetValuation } from './valuation';

/**
 * Computes goal deadline metrics from pure Civil Date arithmetic and exact
 * Decimal math. Never produces Infinity or NaN:
 * - no targetDate -> NO_DEADLINE;
 * - already reached -> COMPLETED;
 * - deadline reached/passed with remaining amount -> PAST_DUE;
 * - less than 30 days left with remaining amount -> BEHIND;
 * - otherwise -> ON_TRACK.
 */
export function computeGoalDeadlineMetrics(params: {
  targetAmount: Decimal;
  currentAmount: Decimal;
  targetDate?: CivilDate;
  asOfDate: CivilDate;
}): GoalDeadlineMetrics {
  const { targetAmount, currentAmount, targetDate, asOfDate } = params;

  if (!targetDate) {
    return {
      targetDate: null,
      daysRemaining: null,
      monthsRemaining: null,
      requiredMonthlyContribution: null,
      paceStatus: 'NO_DEADLINE',
    };
  }

  const remaining = clampMinZero(targetAmount.minus(currentAmount));
  const daysRemaining = daysBetweenCivilDates(asOfDate, targetDate);
  const monthsClamped = maxDecimal(ZERO, D(daysRemaining).div(30));
  const monthsRemaining = toDecimalString(roundDecimal(monthsClamped, 2));

  if (remaining.lte(ZERO)) {
    return {
      targetDate,
      daysRemaining,
      monthsRemaining,
      requiredMonthlyContribution: roundMoney(ZERO),
      paceStatus: 'COMPLETED',
    };
  }

  if (daysRemaining <= 0) {
    return {
      targetDate,
      daysRemaining,
      monthsRemaining,
      requiredMonthlyContribution: roundMoney(remaining),
      paceStatus: 'PAST_DUE',
    };
  }

  const requiredMonthly = remaining.times(30).div(daysRemaining);
  return {
    targetDate,
    daysRemaining,
    monthsRemaining,
    requiredMonthlyContribution: roundMoney(requiredMonthly),
    paceStatus: daysRemaining < 30 ? 'BEHIND' : 'ON_TRACK',
  };
}

export { computeAssetGoalMetrics, type AssetGoalMetrics } from './returns';

function computeChallengeSummary(
  state: PortfolioState,
  asOfDate: CivilDate,
): ChallengeSummary {
  const { challenge } = state;
  let completedCount = 0;
  let completedNominalTotal = ZERO;
  let completedActualTotal = ZERO;
  let remainingNominalTotal = ZERO;
  let minOpenCellValue: Decimal | null = null;

  for (const cell of challenge.cells) {
    const nominal = D(cell.nominalValue);
    if (cell.status === 'COMPLETED') {
      completedCount += 1;
      completedNominalTotal = completedNominalTotal.plus(nominal);
      completedActualTotal = completedActualTotal.plus(
        cell.actualAmount !== undefined ? D(cell.actualAmount) : nominal,
      );
    } else {
      remainingNominalTotal = remainingNominalTotal.plus(nominal);
      if (minOpenCellValue === null || nominal.lt(minOpenCellValue)) {
        minOpenCellValue = nominal;
      }
    }
  }

  const totalNominal = completedNominalTotal.plus(remainingNominalTotal);
  const progressPct = totalNominal.gt(ZERO)
    ? roundMoney(completedNominalTotal.div(totalNominal).times(HUNDRED))
    : roundMoney(ZERO);

  // Verify accounting invariant: sum(new cash deposited) >= sum(completed cell nominals).
  // Exclude internal INVESTMENT_CASH <-> INVESTMENT_CASH pairs (same linkedTransferId
  // appearing as both WITHDRAWAL and DEPOSIT in cashLedger), as they cancel out.
  const defaultCashId = resolveDefaultInvestmentCashId(state.piggyBanks);
  const investmentCashIds = new Set(
    state.piggyBanks
      .filter((pb) => pb.scope === 'INVESTMENT_CASH')
      .map((pb) => pb.id),
  );
  investmentCashIds.add(defaultCashId);

  const withdrawalLinkedIds = new Set<string>();
  const depositLinkedIds = new Set<string>();
  for (const entry of state.cashLedger) {
    if (compareCivilDates(entry.date, asOfDate) > 0) continue;
    if (!entry.linkedTransferId) continue;
    const pbId = entry.piggyBankId ?? defaultCashId;
    if (!investmentCashIds.has(pbId)) continue;
    if (entry.type === 'WITHDRAWAL') {
      withdrawalLinkedIds.add(entry.linkedTransferId);
    } else if (entry.type === 'DEPOSIT') {
      depositLinkedIds.add(entry.linkedTransferId);
    }
  }

  const internalTransferIds = new Set<string>();
  for (const lid of depositLinkedIds) {
    if (withdrawalLinkedIds.has(lid)) {
      internalTransferIds.add(lid);
    }
  }

  let totalDeposits = ZERO;
  let hasDepositEntries = false;
  for (const entry of state.cashLedger) {
    if (compareCivilDates(entry.date, asOfDate) > 0) continue;
    if (entry.type !== 'DEPOSIT') continue;
    if (
      entry.linkedTransferId &&
      internalTransferIds.has(entry.linkedTransferId)
    ) {
      continue;
    }
    hasDepositEntries = true;
    totalDeposits = totalDeposits.plus(D(entry.amount));
  }

  if (!hasDepositEntries) {
    for (const session of state.contributionSessions) {
      if (compareCivilDates(session.date, asOfDate) > 0) continue;
      totalDeposits = totalDeposits.plus(D(session.newCashInjected));
    }
  }

  const invariantSatisfied =
    !challenge.enabled ||
    completedCount === 0 ||
    totalDeposits.gte(completedNominalTotal);

  return {
    enabled: challenge.enabled,
    completedCount,
    totalCount: challenge.cells.length,
    completedNominalTotal: roundMoney(completedNominalTotal),
    completedActualTotal: roundMoney(completedActualTotal),
    remainingNominalTotal: roundMoney(remainingNominalTotal),
    progressPct,
    minOpenCellValue:
      minOpenCellValue !== null ? roundMoney(minOpenCellValue) : null,
    invariantSatisfied,
  };
}

/**
 * Resolves a fund unit price from market.fundQuotas keyed by CNPJ.
 * Tries the 14-digit CNPJ, then the formatted CNPJ (XX.XXX.XXX/0001-XX), then
 * any fundQuotas key normalized to digits. Falls back to market.quotes[ticker].
 * Returns null when no price is available (caller uses fiscal cost basis).
 */
function resolveFundPrice(
  asset: AssetConfig,
  market: MarketContext | undefined,
): Decimal | null {
  const fundSpec = asset.fundSpec;
  if (!fundSpec) {
    return null;
  }
  const digits = fundSpec.cnpj.replace(/\D/g, '');
  if (digits.length !== 14) {
    return null;
  }
  const fundQuotas = market?.fundQuotas;
  if (fundQuotas) {
    const byDigits = fundQuotas[digits];
    if (byDigits) {
      return D(byDigits.quotaValue);
    }
    const formatted = formatCnpj(digits);
    const byFormatted = fundQuotas[formatted];
    if (byFormatted) {
      return D(byFormatted.quotaValue);
    }
    for (const key of Object.keys(fundQuotas)) {
      if (key.replace(/\D/g, '') === digits) {
        const record = fundQuotas[key];
        if (record) {
          return D(record.quotaValue);
        }
      }
    }
  }
  const quote = market?.quotes[asset.ticker];
  if (quote?.price !== undefined && D(quote.price).gt(ZERO)) {
    return D(quote.price);
  }
  return null;
}

function formatCnpj(digits: string): string {
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

export function evaluatePortfolio(
  state: PortfolioState,
  market?: MarketContext,
  asOfDate?: CivilDate,
): PortfolioEvaluation {
  const effectiveAsOfDate: CivilDate =
    asOfDate ?? market?.asOfDate ?? getTodayCivilDateSaoPaulo();

  const cashBalance = computeCashBalance(state.cashLedger, effectiveAsOfDate);
  const netExternalCashFlow = computeNetExternalCashFlow(
    state.cashLedger,
    state.orders,
    effectiveAsOfDate,
  );

  // Pass 1: replay position state & compute market values for all assets.
  // FIXED_INCOME and FUND are priced through dedicated paths (fixed-income.ts
  // and fund quotas), keeping Ações/FIIs/ETFs/BDRs rules untouched.
  const evaluatedAssets = state.assets.map((asset: AssetConfig) => {
    const pos = computeAssetPosition({
      asset,
      orders: state.orders,
      corporateActions: state.corporateActions,
      dividends: state.dividends,
      asOfDate: effectiveAsOfDate,
    });

    let quote: MarketQuote | undefined;
    let fiiCvm: FiiCvmRecord | undefined;
    let currentPrice: Decimal | null = null;
    let marketValue: Decimal = ZERO;
    let nativePrice: Decimal | null = null;
    let nativeCurrentValue: Decimal | null = null;
    let fxRateUsed: Decimal | null = null;

    if (asset.assetClass === 'FIXED_INCOME' && asset.fixedIncomeSpec) {
      const fi: FixedIncomeValuationResult = evaluateFixedIncomeFromState({
        spec: asset.fixedIncomeSpec,
        averagePrice: toDecimalString(pos.averagePrice),
        quantity: toDecimalString(pos.qty),
        asOfDate: effectiveAsOfDate,
        orders: state.orders.filter((o) => o.assetId === asset.id),
        market: market ?? { quotes: {} },
      });
      currentPrice = D(fi.unitPrice);
      marketValue = D(fi.grossValue);
      // Neutral valuation (CVM Res. 19/20): no market quote for fixed income.
    } else if (asset.assetClass === 'FUND') {
      const fundPrice = resolveFundPrice(asset, market);
      if (fundPrice !== null) {
        currentPrice = fundPrice;
        marketValue = pos.qty.times(fundPrice);
      } else {
        currentPrice = null;
        marketValue = pos.fiscalCostBasis;
      }
    } else {
      quote =
        market?.quotes[asset.ticker] ?? market?.quotes[pos.activeTicker];
      fiiCvm =
        market?.fiiCvm?.[asset.ticker] ?? market?.fiiCvm?.[pos.activeTicker];

      const quotePrice =
        quote?.price !== undefined && D(quote.price).gt(ZERO)
          ? D(quote.price)
          : null;

      const isUsdAsset =
        asset.currency === 'USD' || quote?.currency === 'USD';

      if (quotePrice !== null) {
        nativePrice = quotePrice;
        nativeCurrentValue = pos.qty.times(quotePrice);

        if (isUsdAsset) {
          // Resolve USD -> BRL fx rate in strict order:
          // 1. market?.macro?.usdBrl?.value (if > 0)
          // 2. quote?.fxUsdBrl (if > 0)
          // 3. fxRateToBrl from last order of the asset with fxRateToBrl > 0
          // 4. No factual rate -> defensive factor 1, never invent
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
              .filter((o) => o.assetId === asset.id && o.fxRateToBrl && D(o.fxRateToBrl).gt(ZERO) && compareCivilDates(o.date, effectiveAsOfDate) <= 0)
              .sort((a, b) => compareCivilDates(a.date, b.date) || (a.sequence ?? 0) - (b.sequence ?? 0));
            const lastOrder = assetOrders[assetOrders.length - 1];
            if (lastOrder?.fxRateToBrl) {
              fxRate = D(lastOrder.fxRateToBrl);
            }
          }

          if (fxRate) {
            fxRateUsed = fxRate;
            currentPrice = D(convertUsdToBrl(asUsdAmount(toDecimalString(quotePrice)), fxRate));
            marketValue = pos.qty.times(currentPrice);
          } else {
            // No factual FX rate available: fall back safely to BRL cost basis
            // rather than mixing raw USD into BRL totals.
            currentPrice = null;
            marketValue = pos.fiscalCostBasis;
            nativeCurrentValue = null;
          }
        } else {
          currentPrice = quotePrice;
          marketValue = pos.qty.times(currentPrice);
          nativeCurrentValue = marketValue;
        }
      } else {
        currentPrice = null;
        marketValue = pos.fiscalCostBasis;
        nativeCurrentValue = isUsdAsset ? null : marketValue;
      }
    }

    const valuation = evaluateAssetValuation({
      asset,
      currentShares: pos.qty,
      quote,
      fiiCvmRecord: fiiCvm,
      monthlyYields12m: pos.monthlyDividends12mPerShare.map(
        (m) => m.amountPerShare,
      ),
      netDpaTtm12m: pos.netDividends12mPerShare.gt(ZERO)
        ? pos.netDividends12mPerShare
        : undefined,
    });

    return {
      asset,
      pos,
      quote,
      currentPrice,
      marketValue,
      nativePrice,
      nativeCurrentValue,
      fxRateUsed,
      valuation,
    };
  });

  let totalMarketValue = ZERO;
  let totalFiscalCostBasis = ZERO;
  let totalUnrealizedPnL = ZERO;
  let totalRealizedPnL = ZERO;
  let totalNetDividends = ZERO;
  let totalNetDividends12m = ZERO;
  let totalNetDividends12mForYoC = ZERO;
  let totalTargetWeightPct = ZERO;

  for (const item of evaluatedAssets) {
    totalRealizedPnL = totalRealizedPnL.plus(item.pos.realizedPnL);
    totalNetDividends = totalNetDividends.plus(item.pos.netDividendsReceived);

    if (item.asset.status === 'portfolio') {
      totalMarketValue = totalMarketValue.plus(item.marketValue);
      totalFiscalCostBasis = totalFiscalCostBasis.plus(item.pos.fiscalCostBasis);
      totalUnrealizedPnL = totalUnrealizedPnL.plus(
        item.marketValue.minus(item.pos.fiscalCostBasis),
      );
      totalTargetWeightPct = totalTargetWeightPct.plus(
        D(item.asset.targetWeightPct),
      );
      totalNetDividends12m = totalNetDividends12m.plus(item.pos.netDividends12m);
      if (item.asset.valuationProfile !== 'ETF_ACCUMULATION') {
        totalNetDividends12mForYoC = totalNetDividends12mForYoC.plus(
          item.pos.netDividends12m,
        );
      }
    }
  }

  const globalReturn = computePortfolioGlobalReturn({
    totalMarketValue,
    cashBalance,
    netExternalCashFlow,
  });

  const cycleTargetAmount =
    state.portfolio.cycleTargetAmount !== undefined
      ? D(state.portfolio.cycleTargetAmount)
      : undefined;

  // Pass 2: build PositionSnapshots with weights and goal deficits.
  const positions: PositionSnapshot[] = [];
  const watchlist: PositionSnapshot[] = [];

  let totalGoalTarget = ZERO;
  let totalGoalAchieved = ZERO;

  for (const item of evaluatedAssets) {
    const {
      asset,
      pos,
      quote,
      currentPrice,
      marketValue,
      nativePrice,
      nativeCurrentValue,
      fxRateUsed,
      valuation,
    } = item;

    const returns = computeAssetTotalReturn({
      marketValue,
      fiscalCostBasis: pos.fiscalCostBasis,
      netExternalCostBasis: pos.netExternalCostBasis,
      realizedPnL: pos.realizedPnL,
      netDividendsReceived: pos.netDividendsReceived,
      amortizationExcessTaxable: pos.amortizationExcessTaxable,
    });

    const yocPct = computeYieldOnCostPct(
      pos.netDividends12mPerShare,
      pos.averagePrice,
      asset.valuationProfile,
    );

    const targetWeight = D(asset.targetWeightPct);
    const actualWeight =
      asset.status === 'portfolio' && totalMarketValue.gt(ZERO)
        ? marketValue.div(totalMarketValue).times(HUNDRED)
        : ZERO;
    const weightDeviation = actualWeight.minus(targetWeight);

    const goal = computeAssetGoalMetrics({
      asset,
      goalMode: state.portfolio.goalMode,
      targetWeight,
      cycleTargetAmount,
      totalEquity: globalReturn.totalEquity,
      marketValue,
      contributedAmount: pos.netExternalCostBasis,
      qty: pos.qty,
      currentPrice,
    });

    if (
      asset.status === 'portfolio' &&
      goal.includedInOverall &&
      goal.goalTargetAmount.gt(ZERO)
    ) {
      totalGoalTarget = totalGoalTarget.plus(goal.goalTargetAmount);
      totalGoalAchieved = totalGoalAchieved.plus(goal.achievedAmount);
    }

    const estimatedTargetShares =
      currentPrice !== null && goal.goalTargetAmount.gt(ZERO)
        ? toDecimalString(goal.goalTargetAmount.div(currentPrice).ceil())
        : null;
    const estimatedRemainingShares =
      currentPrice !== null
        ? goal.remainingToGoalAmount.gt(ZERO)
          ? toDecimalString(goal.remainingToGoalAmount.div(currentPrice).ceil())
          : toDecimalString(ZERO)
        : null;

    const remainingSharesToGoal =
      (asset.goalBasis ?? 'WEIGHT') === 'SHARES' ||
      (asset.goalBasis ?? 'WEIGHT') === 'NONE'
        ? goal.remainingSharesToGoal
        : estimatedRemainingShares;

    const goalBasis = asset.goalBasis ?? 'WEIGHT';
    let goalDeadline: GoalDeadlineMetrics;
    if (goalBasis === 'NONE') {
      goalDeadline = computeGoalDeadlineMetrics({
        targetAmount: ZERO,
        currentAmount: ZERO,
        asOfDate: effectiveAsOfDate,
      });
    } else if (goal.goalTargetAmount.gt(ZERO)) {
      goalDeadline = computeGoalDeadlineMetrics({
        targetAmount: goal.goalTargetAmount,
        currentAmount: goal.goalTargetAmount.minus(
          goal.remainingToGoalAmount,
        ),
        targetDate: asset.targetDate,
        asOfDate: effectiveAsOfDate,
      });
    } else if (
      goalBasis === 'SHARES' &&
      asset.targetShares !== undefined &&
      D(asset.targetShares).gt(ZERO)
    ) {
      // No market quote: track pace using share counts directly.
      const configuredShares = D(asset.targetShares);
      goalDeadline = computeGoalDeadlineMetrics({
        targetAmount: configuredShares,
        currentAmount: minDecimal(configuredShares, pos.qty),
        targetDate: asset.targetDate,
        asOfDate: effectiveAsOfDate,
      });
    } else {
      goalDeadline = computeGoalDeadlineMetrics({
        targetAmount: ZERO,
        currentAmount: ZERO,
        asOfDate: effectiveAsOfDate,
      });
    }

    const formatUnitPrice = (price: Decimal | null) => {
      if (price === null) return null;
      if (asset.assetClass === 'CRYPTO' && price.abs().lt(D('1'))) {
        return toDecimalString(roundDecimal(price, 8));
      }
      return roundMoney(price);
    };

    const snapshot: PositionSnapshot = {
      assetId: asset.id,
      ticker: pos.activeTicker,
      assetClass: asset.assetClass,
      status: asset.status,
      qty: toDecimalString(pos.qty),
      averagePrice: (formatUnitPrice(pos.averagePrice) ?? '0.00') as DecimalString,
      fiscalCostBasis: roundMoney(pos.fiscalCostBasis),
      netExternalCostBasis: roundMoney(pos.netExternalCostBasis),
      currentPrice: formatUnitPrice(currentPrice),
      marketValue: roundMoney(marketValue),
      currency:
        asset.currency ?? (quote?.currency === 'USD' ? 'USD' : 'BRL'),
      nativePrice: formatUnitPrice(nativePrice),
      nativeCurrentValue:
        nativeCurrentValue !== null ? roundMoney(nativeCurrentValue) : null,
      fxRateUsed: fxRateUsed !== null ? toDecimalString(fxRateUsed) : null,
      unrealizedPnL: roundMoney(returns.unrealizedPnL),
      unrealizedPnLPct:
        returns.unrealizedPnLPct !== null
          ? roundMoney(returns.unrealizedPnLPct)
          : null,
      realizedPnL: roundMoney(pos.realizedPnL),
      netDividendsReceived: roundMoney(pos.netDividendsReceived),
      netDividends12m: roundMoney(pos.netDividends12m),
      amortizationExcessTaxable: roundMoney(pos.amortizationExcessTaxable),
      totalReturnAmount: roundMoney(returns.totalReturnAmount),
      totalReturnPct:
        returns.totalReturnPct !== null
          ? roundMoney(returns.totalReturnPct)
          : null,
      yieldOnCostPct: yocPct !== null ? roundMoney(yocPct) : null,
      actualWeightPct: roundMoney(actualWeight),
      targetWeightPct: roundMoney(targetWeight),
      weightDeviationPct: roundMoney(weightDeviation),
      goalBasis: asset.goalBasis ?? 'WEIGHT',
      goalTargetAmount: roundMoney(goal.goalTargetAmount),
      remainingToGoalAmount: roundMoney(goal.remainingToGoalAmount),
      goalProgressPct: roundMoney(goal.goalProgressPct),
      targetShares: goal.targetShares,
      remainingSharesToGoal,
      estimatedTargetShares,
      estimatedRemainingShares,
      goalDeadline,
      valuation,
    };

    if (asset.status === 'portfolio') {
      positions.push(snapshot);
    } else {
      watchlist.push(snapshot);
    }
  }

  const portfolioYieldOnCostPct = totalFiscalCostBasis.gt(ZERO)
    ? roundMoney(
        totalNetDividends12mForYoC.div(totalFiscalCostBasis).times(HUNDRED),
      )
    : null;

  const targetWeightWarning =
    positions.length > 0 &&
    totalTargetWeightPct.minus(HUNDRED).abs().gt(D('0.01'));

  const overallGoalProgressPct = totalGoalTarget.gt(ZERO)
    ? roundMoney(totalGoalAchieved.div(totalGoalTarget).times(HUNDRED))
    : roundMoney(ZERO);

  const monthlyPassiveIncomeRunRate = roundMoney(
    totalNetDividends12m.div(12),
  );

  const summary: PortfolioSummary = {
    totalMarketValue: roundMoney(totalMarketValue),
    cashBalance: roundMoney(cashBalance),
    totalEquity: roundMoney(globalReturn.totalEquity),
    netExternalCashFlow: roundMoney(netExternalCashFlow),
    totalFiscalCostBasis: roundMoney(totalFiscalCostBasis),
    totalUnrealizedPnL: roundMoney(totalUnrealizedPnL),
    totalRealizedPnL: roundMoney(totalRealizedPnL),
    totalNetDividends: roundMoney(totalNetDividends),
    totalReturnAmount: roundMoney(globalReturn.totalReturnAmount),
    totalReturnPct:
      globalReturn.totalReturnPct !== null
        ? roundMoney(globalReturn.totalReturnPct)
        : null,
    portfolioYieldOnCostPct,
    totalTargetWeightPct: roundMoney(totalTargetWeightPct),
    targetWeightWarning,
    overallGoalProgressPct,
    monthlyPassiveIncomeRunRate,
  };

  // Custom goals (user-defined free goals) evaluated against portfolio totals.
  const classEquityByClass = new Map<AssetClass, Decimal>();
  for (const item of evaluatedAssets) {
    if (item.asset.status !== 'portfolio') continue;
    const prev = classEquityByClass.get(item.asset.assetClass) ?? ZERO;
    classEquityByClass.set(item.asset.assetClass, prev.plus(item.marketValue));
  }

  const runRateDecimal = D(monthlyPassiveIncomeRunRate);
  const customGoals: CustomGoalEvaluation[] = state.customGoals.map(
    (goal: CustomGoal): CustomGoalEvaluation => {
      const targetAmount = D(goal.targetAmount);
      let currentAmount = ZERO;
      switch (goal.type) {
        case 'TOTAL_EQUITY':
          currentAmount = globalReturn.totalEquity;
          break;
        case 'CLASS_EQUITY':
          currentAmount =
            goal.assetClass !== undefined
              ? (classEquityByClass.get(goal.assetClass) ?? ZERO)
              : ZERO;
          break;
        case 'MONTHLY_PASSIVE_INCOME':
          currentAmount = runRateDecimal;
          break;
      }

      const remainingAmount = clampMinZero(
        targetAmount.minus(currentAmount),
      );
      const progressPct = targetAmount.gt(ZERO)
        ? roundMoney(
            minDecimal(
              HUNDRED,
              maxDecimal(ZERO, currentAmount.div(targetAmount).times(HUNDRED)),
            ),
          )
        : roundMoney(ZERO);
      const deadline = computeGoalDeadlineMetrics({
        targetAmount,
        currentAmount,
        targetDate: goal.targetDate,
        asOfDate: effectiveAsOfDate,
      });

      return {
        id: goal.id,
        title: goal.title,
        type: goal.type,
        ...(goal.assetClass !== undefined
          ? { assetClass: goal.assetClass }
          : {}),
        targetAmount: roundMoney(targetAmount),
        currentAmount: roundMoney(currentAmount),
        remainingAmount: roundMoney(remainingAmount),
        progressPct,
        deadline,
        ...(goal.note !== undefined ? { note: goal.note } : {}),
      };
    },
  );

  const evolution = computeMonthlyEvolution({
    cashLedger: state.cashLedger,
    orders: state.orders,
    dividends: state.dividends,
    assets: state.assets,
    usdBrlRate: market?.macro?.usdBrl?.value ?? null,
    asOfDate: effectiveAsOfDate,
  });

  const challenge = computeChallengeSummary(state, effectiveAsOfDate);

  return {
    asOfDate: effectiveAsOfDate,
    summary,
    positions,
    watchlist,
    evolution,
    challenge,
    customGoals,
  };
}

export function createPortfolioEvaluator(): PortfolioEvaluator {
  return {
    evaluate(
      state: PortfolioState,
      market?: MarketContext,
      asOfDate?: CivilDate,
    ): PortfolioEvaluation {
      return evaluatePortfolio(state, market, asOfDate);
    },
    simulateContribution(
      state: PortfolioState,
      input: SimulationInput,
      market?: MarketContext,
    ): SimulationPlan {
      return simulateContributionPlan(state, input, market);
    },
  };
}

export const portfolioEvaluator: PortfolioEvaluator =
  createPortfolioEvaluator();
