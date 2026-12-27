/**
 * PortfolioEvaluator implementation combining chronological position replay,
 * valuation criteria comparator, zero-double-counting returns, challenge tracking,
 * and rebalancing contribution simulator.
 */

import type {
  AssetConfig,
  CivilDate,
  PortfolioState,
} from '@/lib/domain/types';
import type {
  ChallengeSummary,
  PortfolioEvaluation,
  PortfolioEvaluator,
  PortfolioSummary,
  PositionSnapshot,
  SimulationInput,
  SimulationPlan,
} from '@/lib/finance/contracts';
import type { MarketContext } from '@/lib/market/contracts';
import {
  D,
  HUNDRED,
  ZERO,
  compareCivilDates,
  getTodayCivilDateSaoPaulo,
  minDecimal,
  roundMoney,
  toDecimalString,
  type Decimal,
} from './decimal';
import { computeAssetPosition } from './position';
import {
  computeAssetTotalReturn,
  computeCashBalance,
  computeGoalDeficit,
  computeMonthlyEvolution,
  computeNetExternalCashFlow,
  computePortfolioGlobalReturn,
  computeYieldOnCostPct,
} from './returns';
import { simulateContributionPlan } from './simulator';
import { evaluateAssetValuation } from './valuation';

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
  let totalDeposits = ZERO;
  let hasDepositEntries = false;
  for (const entry of state.cashLedger) {
    if (compareCivilDates(entry.date, asOfDate) > 0) continue;
    if (entry.type === 'DEPOSIT') {
      hasDepositEntries = true;
      totalDeposits = totalDeposits.plus(D(entry.amount));
    }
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
  const evaluatedAssets = state.assets.map((asset: AssetConfig) => {
    const pos = computeAssetPosition({
      asset,
      orders: state.orders,
      corporateActions: state.corporateActions,
      dividends: state.dividends,
      asOfDate: effectiveAsOfDate,
    });
    const quote =
      market?.quotes[asset.ticker] ?? market?.quotes[pos.activeTicker];
    const fiiCvm =
      market?.fiiCvm?.[asset.ticker] ?? market?.fiiCvm?.[pos.activeTicker];

    const currentPrice =
      quote?.price !== undefined && D(quote.price).gt(ZERO)
        ? D(quote.price)
        : null;
    const marketValue =
      currentPrice !== null ? pos.qty.times(currentPrice) : pos.fiscalCostBasis;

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
      currentPrice,
      marketValue,
      valuation,
    };
  });

  let totalMarketValue = ZERO;
  let totalFiscalCostBasis = ZERO;
  let totalUnrealizedPnL = ZERO;
  let totalRealizedPnL = ZERO;
  let totalNetDividends = ZERO;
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
    const { asset, pos, currentPrice, marketValue, valuation } = item;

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

    const goal = computeGoalDeficit({
      goalMode: state.portfolio.goalMode,
      targetWeightPct: targetWeight,
      targetFixedAmount:
        asset.targetFixedAmount !== undefined
          ? D(asset.targetFixedAmount)
          : undefined,
      cycleTargetAmount,
      totalEquity: globalReturn.totalEquity,
      marketValue,
      contributedAmount: pos.netExternalCostBasis,
    });

    if (asset.status === 'portfolio' && goal.goalTargetAmount.gt(ZERO)) {
      totalGoalTarget = totalGoalTarget.plus(goal.goalTargetAmount);
      const achieved =
        state.portfolio.goalMode === 'fixed_cycle'
          ? minDecimal(pos.netExternalCostBasis, goal.goalTargetAmount)
          : minDecimal(marketValue, goal.goalTargetAmount);
      totalGoalAchieved = totalGoalAchieved.plus(achieved);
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

    const snapshot: PositionSnapshot = {
      assetId: asset.id,
      ticker: pos.activeTicker,
      assetClass: asset.assetClass,
      status: asset.status,
      qty: toDecimalString(pos.qty),
      averagePrice: roundMoney(pos.averagePrice),
      fiscalCostBasis: roundMoney(pos.fiscalCostBasis),
      netExternalCostBasis: roundMoney(pos.netExternalCostBasis),
      currentPrice: currentPrice !== null ? roundMoney(currentPrice) : null,
      marketValue: roundMoney(marketValue),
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
      targetShares: asset.targetShares ?? null,
      remainingSharesToGoal: estimatedRemainingShares,
      estimatedTargetShares,
      estimatedRemainingShares,
      goalDeadline: {
        targetDate: asset.targetDate ?? null,
        daysRemaining: null,
        monthsRemaining: null,
        requiredMonthlyContribution: null,
        paceStatus: 'NO_DEADLINE',
      },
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
    monthlyPassiveIncomeRunRate: roundMoney(ZERO),
  };

  const evolution = computeMonthlyEvolution({
    cashLedger: state.cashLedger,
    orders: state.orders,
    dividends: state.dividends,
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
    customGoals: [],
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
