/**
 * FROZEN CONTRACT (Wave 0) — Only the Coordinator may modify this file.
 * Core domain entities and branded primitive types for AporteLab.
 */

import type * as z from 'zod';

/**
 * Branded string types for compile-time domain safety.
 * Compatible 1-to-1 with Zod `.brand<...>()` in `src/lib/domain/schemas.ts`.
 */
export type DecimalString = string & z.core.$brand<'DecimalString'>;
export type CivilDate = string & z.core.$brand<'CivilDate'>;
export type TickerSymbol = string & z.core.$brand<'TickerSymbol'>;
export type AssetId = string & z.core.$brand<'AssetId'>;

export function asDecimalString(value: string): DecimalString {
  return value as DecimalString;
}

export function asCivilDate(value: string): CivilDate {
  return value as CivilDate;
}

export function asTickerSymbol(value: string): TickerSymbol {
  return value.trim().toUpperCase() as TickerSymbol;
}

export function asAssetId(value: string): AssetId {
  return value as AssetId;
}

/**
 * Domain enumerations.
 */
export type GoalMode = 'fixed_cycle' | 'percentage';

export type AssetClass =
  | 'STOCK'
  | 'FII'
  | 'ETF'
  | 'BDR'
  | 'FIXED_INCOME'
  | 'FUND'
  | 'INTERNATIONAL'
  | 'CRYPTO';

export type AssetCurrency = 'BRL' | 'USD';

export type CustodyJurisdiction =
  | 'BR_EXCHANGE'
  | 'FOREIGN_EXCHANGE'
  | 'SELF_CUSTODY';

export type FixedIncomeSubType =
  | 'TESOURO_SELIC'
  | 'TESOURO_IPCA'
  | 'TESOURO_PREFIXADO'
  | 'TESOURO_RENDA_MAIS'
  | 'TESOURO_EDUCA_MAIS'
  | 'CDB'
  | 'RDB'
  | 'LCI'
  | 'LCA'
  | 'CRI'
  | 'CRA'
  | 'DEBENTURE'
  | 'DEBENTURE_INCENTIVADA';

export type FixedIncomeIndexer = 'CDI' | 'SELIC' | 'IPCA' | 'PREFIXADO' | 'IGPM';

export type FixedIncomeRateMode = 'PCT_CDI' | 'SPREAD' | 'FIXED';

export type FixedIncomeLiquidity = 'DAILY' | 'MATURITY' | 'GRACE_PERIOD';

export interface FixedIncomeSpec {
  subType: FixedIncomeSubType;
  indexer: FixedIncomeIndexer;
  rateMode: FixedIncomeRateMode;
  ratePct: DecimalString;
  maturityDate?: CivilDate;
  issueDate?: CivilDate;
  issuer?: string;
  liquidity?: FixedIncomeLiquidity;
  isTaxExempt?: boolean;
  tesouroCode?: string;
  manualUnitPrice?: DecimalString;
}

export type FundTaxRegime =
  | 'LONG_TERM'
  | 'SHORT_TERM'
  | 'EQUITY_FUND'
  | 'PGBL'
  | 'VGBL';

export interface FundSpec {
  cnpj: string;
  fundTaxRegime: FundTaxRegime;
  hasComeCotas: boolean;
}

export type AssetStatus = 'portfolio' | 'watchlist';

export type ValuationProfile =
  | 'STOCK_DIVIDEND'
  | 'STOCK_GROWTH'
  | 'FII_PAPER'
  | 'FII_BRICK'
  | 'ETF_ACCUMULATION'
  | 'GENERIC_DCA';

export type ValuationRuleType =
  | 'MANUAL_CEILING'
  | 'BAZIN'
  | 'GRAHAM'
  | 'PVP_CAP'
  | 'PL_CAP'
  | 'DCA_ONLY';

export type BazinBasis = 'AVG_5Y' | 'TTM_12M';

export type CashLedgerEntryType =
  | 'DEPOSIT'
  | 'DIVIDEND_CREDIT'
  | 'BUY_DEBIT'
  | 'SELL_CREDIT'
  | 'WITHDRAWAL';

export type OrderSide = 'BUY' | 'SELL' | 'SUBSCRIPTION';

export type OrderFundingSource = 'NEW_CASH' | 'CASH_BALANCE' | 'MIXED';

export type CorporateActionType =
  | 'SPLIT'
  | 'REVERSE_SPLIT'
  | 'BONUS'
  | 'AMORTIZATION'
  | 'TICKER_CHANGE'
  | 'COME_COTAS';

export type DividendType = 'DIVIDEND' | 'JCP' | 'FII_YIELD';

export type ChallengePreset = '60_aportes' | '52_semanas' | 'custom';

export type ChallengeCellStatus = 'OPEN' | 'COMPLETED';

export type GoalsLayout = 'cards' | 'grid' | 'list';

export type WalletLayout = 'cards' | 'table' | 'grid';

export type HomeGoalDisplay = 'value' | 'shares' | 'both';

export type AssetGoalBasis = 'WEIGHT' | 'VALUE' | 'SHARES' | 'NONE';

export type CustomGoalType =
  | 'TOTAL_EQUITY'
  | 'CLASS_EQUITY'
  | 'MONTHLY_PASSIVE_INCOME';

export type PiggyBankScope = 'INVESTMENT_CASH' | 'PERSONAL_GOAL';

export type PiggyBankCategory =
  | 'INVESTMENT_RESERVE'
  | 'DEBT_OBLIGATION'
  | 'RECURRING_EXPENSE'
  | 'LIVING_PERIOD'
  | 'EMERGENCY_BUFFER'
  | 'PERSONAL_OBJECTIVE'
  | 'EXTRA_RESERVE';

export type IncomeOriginKind =
  | 'FIXED_RECURRING'
  | 'EXTRA_VARIABLE'
  | 'YIELD'
  | 'TRANSFER';

export type PiggyBankEntryType =
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'YIELD_CREDIT'
  | 'REIMBURSEMENT';

export type CustodyPoolStatus = 'ACTIVE' | 'DISBANDED';

export interface CustodyPool {
  id: string;
  name: string;
  institution?: string;
  yieldRateCdiPct?: DecimalString;
  promoEndDate?: CivilDate;
  lastReportedRealBalance?: DecimalString;
  lastReconciledAt?: CivilDate;
  allocatedYieldTotal: DecimalString;
  status: CustodyPoolStatus;
  note?: string;
}

export interface PiggyBank {
  id: string;
  name: string;
  scope: PiggyBankScope;
  category: PiggyBankCategory;
  isDefaultInvestmentCash?: boolean;
  custodyPoolId?: string;
  targetAmount?: DecimalString;
  targetDate?: CivilDate;
  allowTemporaryOverdraft: boolean;
  allowedIncomeKinds?: IncomeOriginKind[];
  yieldRateCdiPct?: DecimalString;
  colorToken?: string;
  iconName?: string;
  priorityOrder?: number;
  archived: boolean;
  note?: string;
}

export interface PiggyBankEntry {
  id: string;
  piggyBankId: string;
  date: CivilDate;
  type: PiggyBankEntryType;
  amount: DecimalString;
  originKind?: IncomeOriginKind;
  linkedTransferId?: string;
  custodyPoolId?: string;
  note?: string;
}

export type IncomeSourceKind = 'FIXED_RECURRING' | 'EXTRA_VARIABLE';

export interface IncomeSource {
  id: string;
  name: string;
  kind: IncomeSourceKind;
  expectedAmount?: DecimalString;
  expectedDayOfMonth?: number;
  active: boolean;
  note?: string;
}

export interface WaterfallStep {
  id: string;
  priority: number;
  label: string;
  targetPiggyBankId: string;
  targetAmount?: DecimalString;
  isRemainder?: boolean;
  note?: string;
}

export interface IncomeWaterfall {
  id: string;
  name: string;
  incomeSourceId?: string;
  originKind: IncomeOriginKind;
  steps: WaterfallStep[];
  active: boolean;
  note?: string;
}

export interface ScheduledAmountChange {
  /** YYYY-MM */
  effectiveFromYearMonth: string;
  amount: DecimalString;
  note?: string;
}

export interface PlannedExpenseRule {
  id: string;
  name: string;
  piggyBankId: string;
  amount: DecimalString;
  dueDayOfMonth?: number;
  leadTimeMonths: number;
  /** 1..12; when omitted, active every month */
  activeMonthsOfYear?: number[];
  /** YYYY-MM values explicitly skipped */
  excludedYearMonths?: string[];
  scheduledChanges?: ScheduledAmountChange[];
  active: boolean;
  note?: string;
}

export interface MonthlyDistributionSlice {
  id: string;
  piggyBankId: string;
  amount: DecimalString;
  originKind?: IncomeOriginKind;
  note?: string;
}

export interface MonthlyPlanTemplate {
  id: string;
  name: string;
  incomeSourceId?: string;
  slices: MonthlyDistributionSlice[];
  active: boolean;
  note?: string;
}

export type MonthlyExecutionKind =
  | 'WATERFALL'
  | 'DISTRIBUTION'
  | 'EXPENSE_CHECKLIST';

export interface MonthlyExecutionRecord {
  id: string;
  /** YYYY-MM */
  yearMonth: string;
  date: CivilDate;
  kind: MonthlyExecutionKind;
  waterfallId?: string;
  templateId?: string;
  ruleId?: string;
  incomeSourceId?: string;
  plannedAmount?: DecimalString;
  actualAmount: DecimalString;
  savingsAmount?: DecimalString;
  savingsRedirectPiggyBankId?: string;
  generatedEntryIds: string[];
  note?: string;
}

export interface MonthlyPlanningState {
  enabled: boolean;
  defaultWithdrawalDay: number;
  incomeSources: IncomeSource[];
  waterfalls: IncomeWaterfall[];
  expenseRules: PlannedExpenseRule[];
  planTemplates: MonthlyPlanTemplate[];
  executions: MonthlyExecutionRecord[];
}

export interface UiPreferences {
  goalsLayout?: GoalsLayout;
  walletLayout?: WalletLayout;
  walletVisibleColumns?: string[];
  homeGoalDisplay?: HomeGoalDisplay;
  hiddenNavIds?: string[];
  hiddenHomeWidgets?: string[];
}

export interface CustomGoal {
  id: string;
  title: string;
  type: CustomGoalType;
  targetAmount: DecimalString;
  targetDate?: CivilDate;
  assetClass?: AssetClass;
  note?: string;
}

/**
 * Valuation configuration & user manual overrides.
 */
export interface ValuationRule {
  type: ValuationRuleType;
  targetDyPct?: DecimalString;
  manualCeiling?: DecimalString;
  pvpCap?: DecimalString;
  plCap?: DecimalString;
  bazinBasis?: BazinBasis;
  proximityBandPct?: DecimalString;
}

export interface AssetManualOverrides {
  vpReference?: DecimalString;
  vpReferenceDate?: CivilDate;
  lpa?: DecimalString;
  vpa?: DecimalString;
  dpaBase?: DecimalString;
  manualCeiling?: DecimalString;
  pvpCap?: DecimalString;
  updatedAt?: string;
}

/**
 * Core domain entities.
 */
export interface Portfolio {
  id: string;
  name: string;
  goalMode: GoalMode;
  cycleTargetAmount?: DecimalString;
  toleranceBandPct: DecimalString;
  currency: 'BRL';
  ownerDisplayName?: string;
  ownerEmailLocal?: string;
  customFundingCategories?: string[];
  uiPreferences?: UiPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface AssetConfig {
  id: AssetId;
  ticker: TickerSymbol;
  tickerHistory: TickerSymbol[];
  name?: string;
  sector?: string;
  assetClass: AssetClass;
  status: AssetStatus;
  valuationProfile: ValuationProfile;
  valuationRule: ValuationRule;
  targetWeightPct: DecimalString;
  targetFixedAmount?: DecimalString;
  goalBasis?: AssetGoalBasis;
  targetShares?: DecimalString;
  targetDate?: CivilDate;
  priorityOrder?: number;
  phaseGroup?: number;
  fixedIncomeSpec?: FixedIncomeSpec;
  fundSpec?: FundSpec;
  currency?: AssetCurrency;
  custodyJurisdiction?: CustodyJurisdiction;
  manualOverrides?: AssetManualOverrides;
  thesisNotes?: string;
}

export interface CashLedgerEntry {
  id: string;
  date: CivilDate;
  type: CashLedgerEntryType;
  amount: DecimalString;
  sessionId?: string;
  orderId?: string;
  dividendId?: string;
  piggyBankId?: string;
  linkedTransferId?: string;
  note?: string;
}

export interface ContributionSession {
  id: string;
  date: CivilDate;
  newCashInjected: DecimalString;
  cashDelta: DecimalString;
  sourceLabel?: string;
  orderIds: string[];
  challengeCellIds: number[];
  note?: string;
}

export interface Order {
  id: string;
  assetId: AssetId;
  sessionId?: string;
  date: CivilDate;
  side: OrderSide;
  qty: DecimalString;
  unitPrice: DecimalString;
  fees: DecimalString;
  isEstimatedPrice: boolean;
  fundedBy: OrderFundingSource;
  currency?: AssetCurrency;
  fxRateToBrl?: DecimalString;
  foreignWithholdingTax?: DecimalString;
  sequence?: number;
  note?: string;
}

export interface CorporateAction {
  id: string;
  assetId: AssetId;
  date: CivilDate;
  type: CorporateActionType;
  /**
   * Numeric factor depending on event type:
   * - SPLIT: k > 1 (e.g. "2" for 2:1)
   * - REVERSE_SPLIT: 0 < k < 1 (e.g. "0.1" for 1:10)
   * - BONUS: bonus ratio r > 0 (e.g. "0.10" for 10% bonus)
   * - AMORTIZATION: "1" (use cashAmount or unitCashAmount)
   * - TICKER_CHANGE: conversion ratio (typically "1")
   */
  factor: DecimalString;
  attributedUnitCost?: DecimalString;
  cashAmount?: DecimalString;
  unitCashAmount?: DecimalString;
  newTicker?: TickerSymbol;
  sequence?: number;
  note?: string;
}

export interface DividendEvent {
  id: string;
  assetId: AssetId;
  exDate?: CivilDate;
  payDate: CivilDate;
  type: DividendType;
  grossAmount: DecimalString;
  withholdingTax: DecimalString;
  netAmount: DecimalString;
  taxRate: DecimalString;
  qtyAtExDate?: DecimalString;
  perUnitGross?: DecimalString;
  currency?: AssetCurrency;
  fxRateToBrl?: DecimalString;
  foreignWithholdingTax?: DecimalString;
  note?: string;
}

export interface ChallengeCell {
  id: number;
  nominalValue: DecimalString;
  status: ChallengeCellStatus;
  actualAmount?: DecimalString;
  completedDate?: CivilDate;
  sessionId?: string;
}

export interface SavingsChallenge {
  enabled: boolean;
  preset: ChallengePreset;
  cycleNumber: number;
  enforceFloorRule: boolean;
  cells: ChallengeCell[];
}

export interface AppliedPatchRecord {
  patchId: string;
  appliedAt: string;
  authorAgent: string;
  summary: string;
  operationCount: number;
  appliedOperationIndexes: number[];
}

export interface PortfolioState {
  portfolio: Portfolio;
  assets: AssetConfig[];
  cashLedger: CashLedgerEntry[];
  contributionSessions: ContributionSession[];
  orders: Order[];
  corporateActions: CorporateAction[];
  dividends: DividendEvent[];
  challenge: SavingsChallenge;
  customGoals: CustomGoal[];
  piggyBanks: PiggyBank[];
  custodyPools: CustodyPool[];
  piggyBankEntries: PiggyBankEntry[];
  monthlyPlanning: MonthlyPlanningState;
  appliedPatches: AppliedPatchRecord[];
}

export interface BackupEnvelope {
  schemaVersion: 4;
  app: 'aportelab';
  exportedAt: string;
  checksumSha256: string;
  payload: PortfolioState;
}
