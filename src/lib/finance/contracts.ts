/**
 * FROZEN CONTRACT (Wave 0) — Only the Coordinator may modify this file.
 * Finance evaluation and simulation interfaces decoupling Wave 1 parallel workers.
 */

import type {
  AssetClass,
  AssetCurrency,
  AssetGoalBasis,
  AssetId,
  AssetStatus,
  CivilDate,
  CustodyJurisdiction,
  CustomGoalType,
  DecimalString,
  PortfolioState,
  TickerSymbol,
} from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';

/**
 * Compliance CVM Res. 19/20 neutral valuation statuses (user-defined criteria).
 */
export type ValuationStatus =
  | 'BELOW_CEILING'
  | 'NEAR_CEILING'
  | 'ABOVE_CEILING'
  | 'DCA_NEUTRAL'
  | 'INSUFFICIENT_DATA';

export type ValuationMetricReason =
  | 'OK'
  | 'NOT_APPLICABLE'
  | 'NON_POSITIVE_FUNDAMENTALS'
  | 'NON_POSITIVE_VP'
  | 'INSUFFICIENT_DATA';

export interface BazinEvaluation {
  value: DecimalString | null;
  status: ValuationMetricReason;
  dpaBase: DecimalString | null;
  basisUsed: 'AVG_5Y' | 'TTM_12M' | 'MANUAL' | null;
  targetDyPct: DecimalString | null;
  isGrossEstimate: boolean;
  extraordinaryDividendWarning: boolean;
}

export interface GrahamEvaluation {
  value: DecimalString | null;
  reason: ValuationMetricReason;
  lpa: DecimalString | null;
  vpa: DecimalString | null;
  splitDistortionWarning: boolean;
  bankHoldingCaveat: boolean;
}

export interface PvpEvaluation {
  value: DecimalString | null;
  reason: ValuationMetricReason;
  vpReference: DecimalString | null;
  dataBaseVP: CivilDate | null;
  pvpCap: DecimalString | null;
}

export type MagicNumberBasis =
  | 'MEDIAN_12M_FII'
  | 'AVG_12M_FII'
  | 'MONTHLY_EQUIV_STOCK'
  | 'NOT_APPLICABLE';

export interface MagicNumberEvaluation {
  sharesNeeded: number | null;
  basis: MagicNumberBasis;
  monthlyIncomePerShare: DecimalString | null;
  currentShares: DecimalString;
  progressPct: DecimalString | null;
}

export interface ValuationEvaluation {
  assetId: AssetId;
  ticker: TickerSymbol;
  currentPrice: DecimalString | null;
  activeCeiling: DecimalString | null;
  marginToCeilingPct: DecimalString | null;
  status: ValuationStatus;
  bazin: BazinEvaluation;
  graham: GrahamEvaluation;
  pvp: PvpEvaluation;
  magicNumber: MagicNumberEvaluation;
  warnings: string[];
}

export type GoalPaceStatus =
  | 'NO_DEADLINE'
  | 'COMPLETED'
  | 'ON_TRACK'
  | 'BEHIND'
  | 'PAST_DUE';

export interface GoalDeadlineMetrics {
  targetDate: CivilDate | null;
  daysRemaining: number | null;
  monthsRemaining: DecimalString | null;
  requiredMonthlyContribution: DecimalString | null;
  paceStatus: GoalPaceStatus;
}

export interface CustomGoalEvaluation {
  id: string;
  title: string;
  type: CustomGoalType;
  assetClass?: AssetClass;
  targetAmount: DecimalString;
  currentAmount: DecimalString;
  remainingAmount: DecimalString;
  progressPct: DecimalString;
  deadline: GoalDeadlineMetrics;
  note?: string;
}

export interface PositionSnapshot {
  assetId: AssetId;
  ticker: TickerSymbol;
  assetClass: AssetClass;
  status: AssetStatus;
  qty: DecimalString;
  averagePrice: DecimalString;
  fiscalCostBasis: DecimalString;
  netExternalCostBasis: DecimalString;
  currentPrice: DecimalString | null;
  marketValue: DecimalString;
  currency?: AssetCurrency;
  nativePrice?: DecimalString | null;
  nativeCurrentValue?: DecimalString | null;
  fxRateUsed?: DecimalString | null;
  unrealizedPnL: DecimalString;
  unrealizedPnLPct: DecimalString | null;
  realizedPnL: DecimalString;
  netDividendsReceived: DecimalString;
  netDividends12m: DecimalString;
  amortizationExcessTaxable: DecimalString;
  totalReturnAmount: DecimalString;
  totalReturnPct: DecimalString | null;
  yieldOnCostPct: DecimalString | null;
  actualWeightPct: DecimalString;
  targetWeightPct: DecimalString;
  weightDeviationPct: DecimalString;
  goalBasis: AssetGoalBasis;
  goalTargetAmount: DecimalString;
  remainingToGoalAmount: DecimalString;
  goalProgressPct: DecimalString;
  targetShares: DecimalString | null;
  remainingSharesToGoal: DecimalString | null;
  estimatedTargetShares: DecimalString | null;
  estimatedRemainingShares: DecimalString | null;
  goalDeadline: GoalDeadlineMetrics;
  valuation: ValuationEvaluation;
}

export interface MonthlyEvolutionPoint {
  /** YYYY-MM */
  month: string;
  netExternalContributedCumulative: DecimalString;
  monthlyNetDividends: DecimalString;
  cumulativeNetDividends: DecimalString;
}

export interface ChallengeSummary {
  enabled: boolean;
  completedCount: number;
  totalCount: number;
  completedNominalTotal: DecimalString;
  completedActualTotal: DecimalString;
  remainingNominalTotal: DecimalString;
  progressPct: DecimalString;
  minOpenCellValue: DecimalString | null;
  invariantSatisfied: boolean;
}

export interface PortfolioSummary {
  totalMarketValue: DecimalString;
  cashBalance: DecimalString;
  totalEquity: DecimalString;
  netExternalCashFlow: DecimalString;
  totalFiscalCostBasis: DecimalString;
  totalUnrealizedPnL: DecimalString;
  totalRealizedPnL: DecimalString;
  totalNetDividends: DecimalString;
  totalReturnAmount: DecimalString;
  totalReturnPct: DecimalString | null;
  portfolioYieldOnCostPct: DecimalString | null;
  totalTargetWeightPct: DecimalString;
  targetWeightWarning: boolean;
  overallGoalProgressPct: DecimalString;
  monthlyPassiveIncomeRunRate: DecimalString;
}

export interface PortfolioEvaluation {
  asOfDate: CivilDate;
  summary: PortfolioSummary;
  positions: PositionSnapshot[];
  watchlist: PositionSnapshot[];
  evolution: MonthlyEvolutionPoint[];
  challenge: ChallengeSummary;
  customGoals: CustomGoalEvaluation[];
}

/**
 * Rebalancing simulator contracts (RF-07 & Challenge anti-duplication invariant).
 */
export interface SimulationInput {
  newCashAmount: DecimalString;
  useCashBalance: boolean;
  feeBufferPct?: DecimalString;
  respectUserLimits?: boolean;
  respectPhases?: boolean;
}

export interface SimulationAllocationItem {
  assetId: AssetId;
  ticker: TickerSymbol;
  /** Strictly integer >= 1 (invariant: zero empty recommendations). */
  qty: number;
  unitPrice: DecimalString;
  estimatedCost: DecimalString;
  estimatedFees: DecimalString;
  reason: string;
}

export type SimulationSkipReason =
  | 'PAUSED_BY_USER_LIMIT'
  | 'PRICE_EXCEEDS_BUDGET'
  | 'NO_MARKET_PRICE'
  | 'GOAL_COMPLETED';

export interface SimulationSkippedAsset {
  assetId: AssetId;
  ticker: TickerSymbol;
  reason: SimulationSkipReason;
  detail: string;
  missingForOneShare?: DecimalString;
}

export interface SimulationAlternativeOption {
  kind: 'ACCUMULATE_FOR_PRIORITY' | 'CONVERT_CAIXINHA';
  targetTicker?: TickerSymbol;
  missingAmount?: DecimalString;
  description: string;
}

export type SimulationPlanFlag =
  | 'BELOW_MIN_OPEN_CELL'
  | 'BUDGET_BELOW_MIN_ASSET'
  | 'BUDGET_BELOW_PRIORITY_ASSET'
  | 'ALL_ASSETS_PAUSED_BY_LIMIT'
  | 'CHALLENGE_CELL_ELIGIBLE';

export interface SimulationPlan {
  newCashAmount: DecimalString;
  cashBalanceUsed: DecimalString;
  effectiveBudget: DecimalString;
  allocations: SimulationAllocationItem[];
  totalAllocatedCost: DecimalString;
  totalEstimatedFees: DecimalString;
  leftoverToCash: DecimalString;
  /**
   * Strictly bounded by `nominalValue <= newCashAmount` when enforceFloorRule is enabled.
   * Never uses pre-existing Caixinha balance to mark a new cell.
   */
  challengeCellToMark: number | null;
  challengeCellNominalValue: DecimalString | null;
  skippedAssets: SimulationSkippedAsset[];
  alternatives: SimulationAlternativeOption[];
  flags: SimulationPlanFlag[];
}

/**
 * Brazilian IRPF 2026 tax bucket types (IN RFB 1.585/2015, Lei 14.754/2023,
 * LC 224/2025, Lei 15.270/2025).
 */
export type TaxBucket =
  | 'COMMON_SWING'
  | 'DAY_TRADE'
  | 'FII'
  | 'CRYPTO_BR'
  | 'OFFSHORE_ANNUAL'
  | 'WITHHELD_SOURCE';

export type TaxDarfCode = '6015' | '4600' | null;

export interface MonthlyTaxSummary {
  /** YYYY-MM (or YYYY for annual offshore bucket summaries) */
  month: string;
  bucket: TaxBucket;
  grossSales: DecimalString;
  netGainBeforeLossOffset: DecimalString;
  isExempt: boolean;
  lossConsumed: DecimalString;
  carryForwardLossEnd: DecimalString;
  taxableBase: DecimalString;
  taxDue: DecimalString;
  darfAccumulatedIn: DecimalString;
  darfPayableNow: DecimalString;
  darfCarryForwardOut: DecimalString;
  darfCode: TaxDarfCode;
}

export type TaxDomainId =
  | 'B3_DARF_6015'
  | 'CRYPTO_BR_4600'
  | 'OFFSHORE_ANNUAL_15'
  | 'WITHHELD_SOURCE';

export interface TaxDomainSummary {
  domain: TaxDomainId;
  label: string;
  darfCode: TaxDarfCode;
  periodicity: 'MONTHLY' | 'ANNUAL' | 'AT_SOURCE';
  totalGrossSales: DecimalString;
  totalNetGain: DecimalString;
  totalTaxableBase: DecimalString;
  totalTaxDue: DecimalString;
  totalDarfPayable: DecimalString;
  carryForwardLossEnd: DecimalString;
  darfCarryForwardEnd: DecimalString;
  monthlySummaries: MonthlyTaxSummary[];
}

export interface BensEDireitosItem {
  assetId: AssetId;
  ticker: TickerSymbol;
  name?: string;
  assetClass: AssetClass;
  cnpj?: string;
  qty: DecimalString;
  averagePrice: DecimalString;
  fiscalCostBasisBrl: DecimalString;
  currency: AssetCurrency;
  custodyJurisdiction?: CustodyJurisdiction;
  discriminationText: string;
}

export interface DividendTaxAlert {
  /** YYYY-MM */
  month: string;
  assetId: AssetId;
  ticker: TickerSymbol;
  kind: 'DIVIDEND_50K_THRESHOLD' | 'JCP_WITHHOLDING_2026';
  grossAmount: DecimalString;
  withholdingTax: DecimalString;
  netAmount: DecimalString;
  taxRate: DecimalString;
  thresholdExceeded: boolean;
  message: string;
}

export interface DividendAnnualSummary {
  taxYear: number;
  exemptDividendsTotal: DecimalString;
  fiiYieldsTotal: DecimalString;
  jcpGrossTotal: DecimalString;
  jcpWithholdingTotal: DecimalString;
  jcpNetTotal: DecimalString;
  foreignDividendsGrossBrl?: DecimalString;
  foreignWithholdingTotal: DecimalString;
  alerts: DividendTaxAlert[];
}

export interface FullTaxReport {
  taxYear: number;
  asOfDate: CivilDate;
  b3Monthly: MonthlyTaxSummary[];
  domains: TaxDomainSummary[];
  bensEDireitos: BensEDireitosItem[];
  dividendsSummary: DividendAnnualSummary;
}

/**
 * Monthly planning & waterfall allocation contracts (v1.2a).
 */
export interface WaterfallStepAllocation {
  stepId: string;
  priority: number;
  label: string;
  targetPiggyBankId: string;
  targetAmount: DecimalString | null;
  alreadyFilled: DecimalString;
  allocatedAmount: DecimalString;
  remainingToFill: DecimalString;
  isRemainder: boolean;
}

export interface WaterfallAllocationResult {
  waterfallId: string;
  receivedAmount: DecimalString;
  totalAllocated: DecimalString;
  unallocatedRemainder: DecimalString;
  steps: WaterfallStepAllocation[];
}

export type MonthlyAuditIssueCode =
  | 'DISTRIBUTION_MISMATCH'
  | 'LEAD_TIME_VIOLATION'
  | 'PROJECTED_NEGATIVE_BALANCE'
  | 'ORIGIN_RESTRICTION_VIOLATION';

export interface MonthlyAuditIssue {
  code: MonthlyAuditIssueCode;
  severity: 'WARNING' | 'CRITICAL';
  /** YYYY-MM */
  yearMonth: string;
  piggyBankId?: string;
  ruleId?: string;
  templateId?: string;
  shortfallAmount?: DecimalString;
  message: string;
}

export interface MonthlyProjectionPoint {
  /** YYYY-MM */
  yearMonth: string;
  totalInflows: DecimalString;
  totalOutflows: DecimalString;
  netFlow: DecimalString;
  endingBalanceByPiggyBank: Record<string, DecimalString>;
  totalEndingBalance: DecimalString;
}

export interface MonthlyChecklistItem {
  ruleId: string;
  name: string;
  piggyBankId: string;
  dueDayOfMonth?: number;
  plannedAmount: DecimalString;
  actualAmount: DecimalString | null;
  savingsAmount: DecimalString;
  completed: boolean;
  executionId?: string;
}

export interface MonthlyChecklist {
  /** YYYY-MM */
  yearMonth: string;
  plannedWithdrawals: MonthlyChecklistItem[];
  totalPlannedWithdrawals: DecimalString;
  totalActualWithdrawals: DecimalString;
  totalSavings: DecimalString;
  plannedInflows: DecimalString;
  recordedInflows: DecimalString;
}

export interface MonthlyPlanEvaluation {
  enabled: boolean;
  asOfDate: CivilDate;
  /** YYYY-MM */
  currentYearMonth: string;
  checklist: MonthlyChecklist;
  issues: MonthlyAuditIssue[];
  projection: MonthlyProjectionPoint[];
  isShielded: boolean;
}

/**
 * Decoupling contract implemented by `src/lib/finance/` (W1-Quant)
 * and consumed by `src/lib/ai/patch-engine.ts` (W1-StorageAI) + UI hooks.
 */
export interface PortfolioEvaluator {
  evaluate(
    state: PortfolioState,
    market?: MarketContext,
    asOfDate?: CivilDate,
  ): PortfolioEvaluation;
  simulateContribution(
    state: PortfolioState,
    input: SimulationInput,
    market?: MarketContext,
  ): SimulationPlan;
}
