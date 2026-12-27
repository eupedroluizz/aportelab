/**
 * Pure contribution & rebalancing simulator (RF-07 & Challenge anti-duplication invariant).
 *
 * Strict invariants:
 * 1. Zero empty recommendations: every allocated item has integer qty >= 1.
 * 2. Strict budget cap: sum(qty_i * price_i) + totalEstimatedFees <= effectiveBudget.
 * 3. Challenge anti-duplication: challengeCellToMark.nominalValue <= input.newCashAmount
 *    (never uses pre-existing Caixinha balance to mark a new cell).
 */

import { DEFAULT_FEE_BUFFER_PCT } from '@/lib/domain/constants';
import type {
  AssetConfig,
  CivilDate,
  PortfolioState,
} from '@/lib/domain/types';
import type {
  SimulationAllocationItem,
  SimulationAlternativeOption,
  SimulationInput,
  SimulationPlan,
  SimulationPlanFlag,
  SimulationSkippedAsset,
} from '@/lib/finance/contracts';
import type { MarketContext } from '@/lib/market/contracts';
import {
  D,
  Decimal,
  ZERO,
  clampMinZero,
  getTodayCivilDateSaoPaulo,
  roundDecimal,
  roundMoney,
  toDecimalString,
} from './decimal';
import { computeAssetPosition } from './position';
import { computeAssetGoalMetrics, computeCashBalance } from './returns';
import { evaluateAssetValuation } from './valuation';

interface EligibleCandidate {
  asset: AssetConfig;
  unitPrice: Decimal;
  phaseGroup: number;
  priorityOrder: number;
  initialDeficit: Decimal;
  remainingDeficit: Decimal;
  allocatedQty: number;
}

function estimateFeeForCost(cost: Decimal, feeBufferPct: Decimal): Decimal {
  if (feeBufferPct.lte(ZERO) || cost.lte(ZERO)) {
    return ZERO;
  }
  return roundDecimal(cost.times(feeBufferPct), 2);
}

function computeTotalWithFee(
  qty: number,
  unitPrice: Decimal,
  feeBufferPct: Decimal,
): { cost: Decimal; fee: Decimal; total: Decimal } {
  const cost = D(qty).times(unitPrice);
  const fee = estimateFeeForCost(cost, feeBufferPct);
  return { cost, fee, total: cost.plus(fee) };
}

function compareCandidates(
  a: EligibleCandidate,
  b: EligibleCandidate,
  respectPhases: boolean,
): number {
  if (respectPhases && a.phaseGroup !== b.phaseGroup) {
    return a.phaseGroup - b.phaseGroup;
  }
  if (a.priorityOrder !== b.priorityOrder) {
    return a.priorityOrder - b.priorityOrder;
  }
  const deficitCmp = b.remainingDeficit.comparedTo(a.remainingDeficit);
  if (deficitCmp !== 0) {
    return deficitCmp;
  }
  return a.asset.ticker.localeCompare(b.asset.ticker);
}

function selectChallengeCell(
  state: PortfolioState,
  newCash: Decimal,
): {
  cellId: number | null;
  nominalValue: PortfolioState['challenge']['cells'][number]['nominalValue'] | null;
  flag: SimulationPlanFlag | null;
} {
  if (!state.challenge.enabled) {
    return { cellId: null, nominalValue: null, flag: null };
  }

  const openCells = state.challenge.cells.filter((c) => c.status === 'OPEN');
  if (openCells.length === 0) {
    return { cellId: null, nominalValue: null, flag: null };
  }

  // Anti-duplication invariant: ALWAYS bounded by newCash (never effectiveBudget).
  const eligibleCells = openCells.filter((c) =>
    state.challenge.enforceFloorRule ? D(c.nominalValue).lte(newCash) : true,
  );

  if (eligibleCells.length === 0) {
    return {
      cellId: null,
      nominalValue: null,
      flag: 'BELOW_MIN_OPEN_CELL',
    };
  }

  // Pick the highest open cell that fits within newCash (tie-break: lowest id).
  eligibleCells.sort((a, b) => {
    const valCmp = D(b.nominalValue).comparedTo(D(a.nominalValue));
    if (valCmp !== 0) return valCmp;
    return a.id - b.id;
  });

  const chosen = eligibleCells[0]!;
  return {
    cellId: chosen.id,
    nominalValue: chosen.nominalValue,
    flag: 'CHALLENGE_CELL_ELIGIBLE',
  };
}

function formatMoneyPreservingExactness(value: Decimal): ReturnType<typeof roundMoney> {
  return value.decimalPlaces() <= 2 ? roundMoney(value) : toDecimalString(value);
}

/**
 * Formats a Decimal as pt-BR BRL string without currency symbol (e.g. `1.234,56`).
 */
function formatBrlPtBr(value: Decimal): string {
  const fixed = roundMoney(value);
  const negative = fixed.startsWith('-');
  const unsigned = negative ? fixed.slice(1) : fixed;
  const [intPart = '0', decPart = '00'] = unsigned.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped},${decPart}`;
}

export function simulateContributionPlan(
  state: PortfolioState,
  input: SimulationInput,
  market?: MarketContext,
): SimulationPlan {
  const asOfDate: CivilDate = market?.asOfDate ?? getTodayCivilDateSaoPaulo();
  const newCash = clampMinZero(D(input.newCashAmount));
  const currentCashBalance = clampMinZero(
    computeCashBalance(state.cashLedger, asOfDate),
  );
  const cashBalanceUsed = input.useCashBalance ? currentCashBalance : ZERO;
  const effectiveBudget = newCash.plus(cashBalanceUsed);
  const feeBufferPct = clampMinZero(
    D(input.feeBufferPct ?? DEFAULT_FEE_BUFFER_PCT),
  );
  const respectUserLimits = input.respectUserLimits ?? true;
  const respectPhases = input.respectPhases ?? true;

  const flags: SimulationPlanFlag[] = [];
  const skippedAssets: SimulationSkippedAsset[] = [];
  const alternatives: SimulationAlternativeOption[] = [];

  // 1. Challenge cell eligibility strictly against newCashAmount.
  const challengeChoice = selectChallengeCell(state, newCash);
  if (challengeChoice.flag) {
    flags.push(challengeChoice.flag);
  }

  // 2. Evaluate positions & valuations for portfolio assets.
  const portfolioAssets = state.assets.filter((a) => a.status === 'portfolio');
  const positionSnapshots = portfolioAssets.map((asset) => {
    const pos = computeAssetPosition({
      asset,
      orders: state.orders,
      corporateActions: state.corporateActions,
      dividends: state.dividends,
      asOfDate,
    });
    const quote = market?.quotes[asset.ticker] ?? market?.quotes[pos.activeTicker];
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

  let totalCurrentMarketValue = ZERO;
  for (const snap of positionSnapshots) {
    totalCurrentMarketValue = totalCurrentMarketValue.plus(snap.marketValue);
  }
  const projectedTotalEquity = totalCurrentMarketValue
    .plus(currentCashBalance)
    .plus(newCash);

  // 3. Classify eligible vs. skipped portfolio assets.
  const eligible: EligibleCandidate[] = [];
  let pricedCount = 0;
  let pausedByLimitCount = 0;

  const cycleTargetAmount =
    state.portfolio.cycleTargetAmount !== undefined
      ? D(state.portfolio.cycleTargetAmount)
      : undefined;

  for (const snap of positionSnapshots) {
    const { asset, pos, currentPrice, marketValue, valuation } = snap;

    if (currentPrice === null || currentPrice.lte(ZERO)) {
      skippedAssets.push({
        assetId: asset.id,
        ticker: asset.ticker,
        reason: 'NO_MARKET_PRICE',
        detail: `Sem cotação disponível para ${asset.ticker}.`,
      });
      continue;
    }

    pricedCount += 1;

    if (respectUserLimits && valuation.status === 'ABOVE_CEILING') {
      pausedByLimitCount += 1;
      skippedAssets.push({
        assetId: asset.id,
        ticker: asset.ticker,
        reason: 'PAUSED_BY_USER_LIMIT',
        detail: `${asset.ticker} está acima do critério definido pelo usuário (teto: ${valuation.activeCeiling ?? 'N/A'}).`,
      });
      continue;
    }

    const goal = computeAssetGoalMetrics({
      asset,
      goalMode: state.portfolio.goalMode,
      targetWeight: D(asset.targetWeightPct),
      cycleTargetAmount,
      totalEquity: projectedTotalEquity,
      marketValue,
      contributedAmount: pos.netExternalCostBasis,
      qty: pos.qty,
      currentPrice,
    });

    const hasGoalCompleted =
      !goal.includedInOverall || goal.remainingToGoalAmount.lte(ZERO);

    if (hasGoalCompleted) {
      skippedAssets.push({
        assetId: asset.id,
        ticker: asset.ticker,
        reason: 'GOAL_COMPLETED',
        detail: `Meta do ativo ${asset.ticker} já atendida no momento.`,
      });
      continue;
    }

    eligible.push({
      asset,
      unitPrice: currentPrice,
      phaseGroup: asset.phaseGroup ?? Number.MAX_SAFE_INTEGER,
      priorityOrder: asset.priorityOrder ?? Number.MAX_SAFE_INTEGER,
      initialDeficit: goal.remainingToGoalAmount,
      remainingDeficit: goal.remainingToGoalAmount,
      allocatedQty: 0,
    });
  }

  if (pricedCount > 0 && pausedByLimitCount === pricedCount) {
    flags.push('ALL_ASSETS_PAUSED_BY_LIMIT');
  }

  // 4. Sort eligible candidates and check priority asset affordability.
  eligible.sort((a, b) => compareCandidates(a, b, respectPhases));

  const skippedPriceIds = new Set<string>();
  const topPriority = eligible[0];
  if (topPriority) {
    const oneShare = computeTotalWithFee(1, topPriority.unitPrice, feeBufferPct);
    if (oneShare.total.gt(effectiveBudget)) {
      const missing = oneShare.total.minus(effectiveBudget);
      flags.push('BUDGET_BELOW_PRIORITY_ASSET');
      alternatives.push({
        kind: 'ACCUMULATE_FOR_PRIORITY',
        targetTicker: topPriority.asset.ticker,
        missingAmount: roundMoney(missing),
        description: `Acumular na Caixinha mirando ${topPriority.asset.ticker} (faltam R$ ${formatBrlPtBr(missing)}).`,
      });
      skippedAssets.push({
        assetId: topPriority.asset.id,
        ticker: topPriority.asset.ticker,
        reason: 'PRICE_EXCEEDS_BUDGET',
        detail: `Preço unitário de ${topPriority.asset.ticker} excede o orçamento efetivo.`,
        missingForOneShare: roundMoney(missing),
      });
      skippedPriceIds.add(topPriority.asset.id);
    }
  }

  // 5. Greedy iterative allocation strictly respecting effectiveBudget.
  let remainingBudget = effectiveBudget;

  while (remainingBudget.gt(ZERO)) {
    const affordableWithDeficit = eligible.filter((candidate) => {
      if (candidate.remainingDeficit.lte(ZERO)) return false;
      const prev = computeTotalWithFee(
        candidate.allocatedQty,
        candidate.unitPrice,
        feeBufferPct,
      );
      const next = computeTotalWithFee(
        candidate.allocatedQty + 1,
        candidate.unitPrice,
        feeBufferPct,
      );
      const incrementalTotal = next.total.minus(prev.total);
      return incrementalTotal.lte(remainingBudget);
    });

    if (affordableWithDeficit.length === 0) {
      break;
    }

    affordableWithDeficit.sort((a, b) => compareCandidates(a, b, respectPhases));
    const pick = affordableWithDeficit[0]!;

    const prev = computeTotalWithFee(
      pick.allocatedQty,
      pick.unitPrice,
      feeBufferPct,
    );
    const next = computeTotalWithFee(
      pick.allocatedQty + 1,
      pick.unitPrice,
      feeBufferPct,
    );
    const incrementalTotal = next.total.minus(prev.total);

    pick.allocatedQty += 1;
    pick.remainingDeficit = clampMinZero(
      pick.remainingDeficit.minus(pick.unitPrice),
    );
    remainingBudget = remainingBudget.minus(incrementalTotal);
  }

  // 6. Build allocations (strict invariant: qty >= 1) and record skipped unaffordable assets.
  const allocations: SimulationAllocationItem[] = [];
  let totalAllocatedCost = ZERO;
  let totalEstimatedFees = ZERO;

  for (const candidate of eligible) {
    if (candidate.allocatedQty >= 1) {
      const totals = computeTotalWithFee(
        candidate.allocatedQty,
        candidate.unitPrice,
        feeBufferPct,
      );
      totalAllocatedCost = totalAllocatedCost.plus(totals.cost);
      totalEstimatedFees = totalEstimatedFees.plus(totals.fee);

      allocations.push({
        assetId: candidate.asset.id,
        ticker: candidate.asset.ticker,
        qty: candidate.allocatedQty,
        unitPrice: formatMoneyPreservingExactness(candidate.unitPrice),
        estimatedCost: formatMoneyPreservingExactness(totals.cost),
        estimatedFees: roundMoney(totals.fee),
        reason: `Déficit na meta de R$ ${formatBrlPtBr(candidate.initialDeficit)}`,
      });
    } else if (!skippedPriceIds.has(candidate.asset.id)) {
      const oneShare = computeTotalWithFee(1, candidate.unitPrice, feeBufferPct);
      if (oneShare.total.gt(effectiveBudget)) {
        const missing = oneShare.total.minus(effectiveBudget);
        skippedAssets.push({
          assetId: candidate.asset.id,
          ticker: candidate.asset.ticker,
          reason: 'PRICE_EXCEEDS_BUDGET',
          detail: `Preço unitário de ${candidate.asset.ticker} excede o orçamento efetivo.`,
          missingForOneShare: roundMoney(missing),
        });
      }
    }
  }

  // 7. Check BUDGET_BELOW_MIN_ASSET & CONVERT_CAIXINHA alternative.
  if (allocations.length === 0 && eligible.length > 0) {
    let cheapest = eligible[0]!;
    let cheapestTotal = computeTotalWithFee(
      1,
      cheapest.unitPrice,
      feeBufferPct,
    ).total;
    for (let i = 1; i < eligible.length; i++) {
      const candidate = eligible[i]!;
      const t = computeTotalWithFee(1, candidate.unitPrice, feeBufferPct).total;
      if (t.lt(cheapestTotal)) {
        cheapest = candidate;
        cheapestTotal = t;
      }
    }

    if (cheapestTotal.gt(effectiveBudget)) {
      flags.push('BUDGET_BELOW_MIN_ASSET');
      if (
        !input.useCashBalance &&
        currentCashBalance.gt(ZERO) &&
        newCash.plus(currentCashBalance).gte(cheapestTotal)
      ) {
        alternatives.push({
          kind: 'CONVERT_CAIXINHA',
          targetTicker: cheapest.asset.ticker,
          description: `Combinar com o saldo da Caixinha (R$ ${formatBrlPtBr(currentCashBalance)}) permite adquirir 1 cota de ${cheapest.asset.ticker}.`,
        });
      }
    }
  }

  const leftoverToCash = clampMinZero(
    effectiveBudget.minus(totalAllocatedCost).minus(totalEstimatedFees),
  );

  return {
    newCashAmount: formatMoneyPreservingExactness(newCash),
    cashBalanceUsed: formatMoneyPreservingExactness(cashBalanceUsed),
    effectiveBudget: formatMoneyPreservingExactness(effectiveBudget),
    allocations,
    totalAllocatedCost: formatMoneyPreservingExactness(totalAllocatedCost),
    totalEstimatedFees: roundMoney(totalEstimatedFees),
    leftoverToCash: formatMoneyPreservingExactness(leftoverToCash),
    challengeCellToMark: challengeChoice.cellId,
    challengeCellNominalValue: challengeChoice.nominalValue,
    skippedAssets,
    alternatives,
    flags,
  };
}
