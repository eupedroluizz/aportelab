/**
 * FROZEN CONTRACT (Wave 0) — Only the Coordinator may modify this file.
 * Action Patch protocol (`aportelab.patch.v1.json`) with 13 strict discriminated operations
 * and PatchDiffReport contract for Human-in-the-Loop review.
 */

import { z } from 'zod';
import {
  MAX_PATCH_OPERATIONS,
  PATCH_KIND,
  SAFE_ENTITY_ID_REGEX,
} from '@/lib/domain/constants';
import {
  AssetClassSchema,
  AssetCurrencySchema,
  AssetGoalBasisSchema,
  AssetIdSchema,
  AssetManualOverridesSchema,
  AssetStatusSchema,
  CashLedgerEntryTypeSchema,
  ChallengeCellStatusSchema,
  ChallengePresetSchema,
  CivilDateSchema,
  CorporateActionTypeSchema,
  CustodyPoolStatusSchema,
  CustomGoalTypeSchema,
  DividendTypeSchema,
  GoalModeSchema,
  IncomeOriginKindSchema,
  IncomeSourceKindSchema,
  IsoTimestampSchema,
  MonthlyDistributionSliceSchema,
  NonNegativeDecimalStringSchema,
  OrderFundingSourceSchema,
  OrderSideSchema,
  PiggyBankCategorySchema,
  PiggyBankEntryTypeSchema,
  PiggyBankScopeSchema,
  PositiveDecimalStringSchema,
  ScheduledAmountChangeSchema,
  TickerSymbolSchema,
  ValuationProfileSchema,
  ValuationRuleSchema,
  WaterfallStepSchema,
  YearMonthSchema,
} from '@/lib/domain/schemas';
import type { AssetCurrency, DecimalString, TickerSymbol } from '@/lib/domain/types';
import type { PortfolioEvaluation } from '@/lib/finance/contracts';

/**
 * Inline order item used inside ADD_CONTRIBUTION_SESSION.
 */
export const SessionOrderInputSchema = z.strictObject({
  ticker: TickerSymbolSchema,
  assetId: AssetIdSchema.optional(),
  side: OrderSideSchema,
  qty: PositiveDecimalStringSchema,
  unitPrice: PositiveDecimalStringSchema,
  fees: NonNegativeDecimalStringSchema,
  isEstimatedPrice: z.boolean(),
  fundedBy: OrderFundingSourceSchema,
  note: z.string().max(500).optional(),
});

/**
 * 13 closed Action Patch operations (strictObject + discriminatedUnion on `op`).
 */
export const UpsertAssetOpSchema = z.strictObject({
  op: z.literal('UPSERT_ASSET'),
  assetId: AssetIdSchema.optional(),
  ticker: TickerSymbolSchema,
  name: z.string().max(160).optional(),
  sector: z.string().max(120).optional(),
  assetClass: AssetClassSchema,
  status: AssetStatusSchema,
  valuationProfile: ValuationProfileSchema,
  valuationRule: ValuationRuleSchema,
  targetWeightPct: NonNegativeDecimalStringSchema,
  targetFixedAmount: NonNegativeDecimalStringSchema.optional(),
  goalBasis: AssetGoalBasisSchema.optional(),
  targetShares: NonNegativeDecimalStringSchema.optional(),
  targetDate: CivilDateSchema.optional(),
  priorityOrder: z.number().int().min(1).optional(),
  phaseGroup: z.number().int().min(1).max(12).optional(),
  manualOverrides: AssetManualOverridesSchema.optional(),
  thesisNotes: z.string().max(4000).optional(),
});

export const SetAssetStatusOpSchema = z.strictObject({
  op: z.literal('SET_ASSET_STATUS'),
  ticker: TickerSymbolSchema,
  assetId: AssetIdSchema.optional(),
  status: AssetStatusSchema,
  forceIfHasPosition: z.boolean().optional(),
});

export const AddContributionSessionOpSchema = z.strictObject({
  op: z.literal('ADD_CONTRIBUTION_SESSION'),
  date: CivilDateSchema,
  newCashInjected: NonNegativeDecimalStringSchema,
  sourceLabel: z.string().max(120).optional(),
  orders: z.array(SessionOrderInputSchema).max(50),
  challengeCellIds: z.array(z.number().int().min(1)).max(60),
  note: z.string().max(500).optional(),
});

export const AddOrderOpSchema = z.strictObject({
  op: z.literal('ADD_ORDER'),
  ticker: TickerSymbolSchema,
  assetId: AssetIdSchema.optional(),
  sessionId: z.string().min(1).max(128).optional(),
  date: CivilDateSchema,
  side: OrderSideSchema,
  qty: PositiveDecimalStringSchema,
  unitPrice: PositiveDecimalStringSchema,
  fees: NonNegativeDecimalStringSchema,
  isEstimatedPrice: z.boolean(),
  fundedBy: OrderFundingSourceSchema,
  currency: AssetCurrencySchema.optional(),
  fxRateToBrl: NonNegativeDecimalStringSchema.optional(),
  note: z.string().max(500).optional(),
});

export const UpdateOrderOpSchema = z.strictObject({
  op: z.literal('UPDATE_ORDER'),
  orderId: z.string().min(1).max(128),
  date: CivilDateSchema.optional(),
  qty: PositiveDecimalStringSchema.optional(),
  unitPrice: PositiveDecimalStringSchema.optional(),
  fees: NonNegativeDecimalStringSchema.optional(),
  isEstimatedPrice: z.boolean().optional(),
  fundedBy: OrderFundingSourceSchema.optional(),
  note: z.string().max(500).optional(),
});

export const DeleteOrderOpSchema = z.strictObject({
  op: z.literal('DELETE_ORDER'),
  orderId: z.string().min(1).max(128),
  reason: z.string().max(300).optional(),
});

export const AddDividendOpSchema = z.strictObject({
  op: z.literal('ADD_DIVIDEND'),
  ticker: TickerSymbolSchema,
  assetId: AssetIdSchema.optional(),
  exDate: CivilDateSchema.optional(),
  payDate: CivilDateSchema,
  type: DividendTypeSchema,
  grossAmount: NonNegativeDecimalStringSchema,
  withholdingTax: NonNegativeDecimalStringSchema,
  netAmount: NonNegativeDecimalStringSchema,
  taxRate: NonNegativeDecimalStringSchema,
  qtyAtExDate: NonNegativeDecimalStringSchema.optional(),
  perUnitGross: NonNegativeDecimalStringSchema.optional(),
  currency: AssetCurrencySchema.optional(),
  fxRateToBrl: NonNegativeDecimalStringSchema.optional(),
  note: z.string().max(500).optional(),
});

export const AddCashEntryOpSchema = z.strictObject({
  op: z.literal('ADD_CASH_ENTRY'),
  date: CivilDateSchema,
  type: CashLedgerEntryTypeSchema,
  amount: PositiveDecimalStringSchema,
  sessionId: z.string().min(1).max(128).optional(),
  piggyBankId: z.string().min(1).max(128).optional(),
  note: z.string().max(500).optional(),
});

export const AddCorporateActionOpSchema = z.strictObject({
  op: z.literal('ADD_CORPORATE_ACTION'),
  ticker: TickerSymbolSchema,
  assetId: AssetIdSchema.optional(),
  date: CivilDateSchema,
  type: CorporateActionTypeSchema,
  factor: PositiveDecimalStringSchema,
  attributedUnitCost: NonNegativeDecimalStringSchema.optional(),
  cashAmount: NonNegativeDecimalStringSchema.optional(),
  unitCashAmount: NonNegativeDecimalStringSchema.optional(),
  newTicker: TickerSymbolSchema.optional(),
  note: z.string().max(500).optional(),
});

export const UpdatePortfolioGoalsOpSchema = z.strictObject({
  op: z.literal('UPDATE_PORTFOLIO_GOALS'),
  name: z.string().min(1).max(120).optional(),
  goalMode: GoalModeSchema.optional(),
  cycleTargetAmount: PositiveDecimalStringSchema.optional(),
  toleranceBandPct: NonNegativeDecimalStringSchema.optional(),
});

export const ConfigureChallengeOpSchema = z.strictObject({
  op: z.literal('CONFIGURE_CHALLENGE'),
  enabled: z.boolean(),
  preset: ChallengePresetSchema.optional(),
  cycleNumber: z.number().int().min(1).optional(),
  enforceFloorRule: z.boolean().optional(),
  customNominalValues: z.array(PositiveDecimalStringSchema).max(366).optional(),
  preserveCompletedCells: z.boolean().optional(),
});

export const ToggleChallengeCellOpSchema = z.strictObject({
  op: z.literal('TOGGLE_CHALLENGE_CELL'),
  cellId: z.number().int().min(1),
  status: ChallengeCellStatusSchema,
  actualAmount: NonNegativeDecimalStringSchema.optional(),
  completedDate: CivilDateSchema.optional(),
  sessionId: z.string().min(1).max(128).optional(),
  allowManualOverride: z.boolean().optional(),
});

export const SetManualOverridesOpSchema = z.strictObject({
  op: z.literal('SET_MANUAL_OVERRIDES'),
  ticker: TickerSymbolSchema,
  assetId: AssetIdSchema.optional(),
  overrides: AssetManualOverridesSchema,
});

export const UpsertCustomGoalOpSchema = z.strictObject({
  op: z.literal('UPSERT_CUSTOM_GOAL'),
  id: z.string().min(1).max(128).optional(),
  title: z.string().min(1).max(160),
  type: CustomGoalTypeSchema,
  targetAmount: PositiveDecimalStringSchema,
  targetDate: CivilDateSchema.optional(),
  assetClass: AssetClassSchema.optional(),
  note: z.string().max(500).optional(),
});

export const DeleteCustomGoalOpSchema = z.strictObject({
  op: z.literal('DELETE_CUSTOM_GOAL'),
  goalId: z.string().min(1).max(128),
});

export const UpsertPiggyBankOpSchema = z.strictObject({
  op: z.literal('UPSERT_PIGGY_BANK'),
  id: z.string().min(1).max(128).regex(SAFE_ENTITY_ID_REGEX).optional(),
  name: z.string().min(1).max(160),
  scope: PiggyBankScopeSchema,
  category: PiggyBankCategorySchema,
  isDefaultInvestmentCash: z.boolean().optional(),
  custodyPoolId: z.string().min(1).max(128).nullable().optional(),
  targetAmount: PositiveDecimalStringSchema.nullable().optional(),
  targetDate: CivilDateSchema.nullable().optional(),
  allowTemporaryOverdraft: z.boolean().optional(),
  allowedIncomeKinds: z.array(IncomeOriginKindSchema).max(4).nullable().optional(),
  yieldRateCdiPct: PositiveDecimalStringSchema.nullable().optional(),
  colorToken: z.string().max(64).optional(),
  iconName: z.string().max(64).optional(),
  priorityOrder: z.number().int().min(1).optional(),
  archived: z.boolean().optional(),
  note: z.string().max(500).optional(),
});

export const UpsertCustodyPoolOpSchema = z.strictObject({
  op: z.literal('UPSERT_CUSTODY_POOL'),
  id: z.string().min(1).max(128).regex(SAFE_ENTITY_ID_REGEX).optional(),
  name: z.string().min(1).max(160),
  institution: z.string().max(120).optional(),
  yieldRateCdiPct: PositiveDecimalStringSchema.optional(),
  promoEndDate: CivilDateSchema.optional(),
  lastReportedRealBalance: NonNegativeDecimalStringSchema.optional(),
  lastReconciledAt: CivilDateSchema.optional(),
  status: CustodyPoolStatusSchema.optional(),
  note: z.string().max(500).optional(),
});

export const AddPiggyBankEntryOpSchema = z.strictObject({
  op: z.literal('ADD_PIGGY_BANK_ENTRY'),
  piggyBankId: z.string().min(1).max(128),
  date: CivilDateSchema,
  type: PiggyBankEntryTypeSchema,
  amount: PositiveDecimalStringSchema,
  originKind: IncomeOriginKindSchema.optional(),
  custodyPoolId: z.string().min(1).max(128).optional(),
  note: z.string().max(500).optional(),
});

export const TransferPiggyBankOpSchema = z.strictObject({
  op: z.literal('TRANSFER_PIGGY_BANK'),
  fromPiggyBankId: z.string().min(1).max(128),
  toPiggyBankId: z.string().min(1).max(128),
  date: CivilDateSchema,
  amount: PositiveDecimalStringSchema,
  note: z.string().max(500).optional(),
});

export const ReconcileCustodyPoolOpSchema = z.strictObject({
  op: z.literal('RECONCILE_CUSTODY_POOL'),
  custodyPoolId: z.string().min(1).max(128),
  date: CivilDateSchema,
  reportedRealBalance: NonNegativeDecimalStringSchema,
  allocateToPiggyBankId: z.string().min(1).max(128).optional(),
  allocateAmount: PositiveDecimalStringSchema.optional(),
  note: z.string().max(500).optional(),
});

export const UpsertIncomeSourceOpSchema = z.strictObject({
  op: z.literal('UPSERT_INCOME_SOURCE'),
  id: z.string().min(1).max(128).regex(SAFE_ENTITY_ID_REGEX).optional(),
  name: z.string().min(1).max(160),
  kind: IncomeSourceKindSchema,
  expectedAmount: PositiveDecimalStringSchema.optional(),
  expectedDayOfMonth: z.number().int().min(1).max(31).optional(),
  active: z.boolean().optional(),
  note: z.string().max(500).optional(),
});

export const UpsertIncomeWaterfallOpSchema = z.strictObject({
  op: z.literal('UPSERT_INCOME_WATERFALL'),
  id: z.string().min(1).max(128).regex(SAFE_ENTITY_ID_REGEX).optional(),
  name: z.string().min(1).max(160),
  incomeSourceId: z.string().min(1).max(128).optional(),
  originKind: IncomeOriginKindSchema,
  steps: z.array(WaterfallStepSchema).max(50),
  active: z.boolean().optional(),
  note: z.string().max(500).optional(),
});

export const UpsertMonthlyRuleOpSchema = z.strictObject({
  op: z.literal('UPSERT_MONTHLY_RULE'),
  id: z.string().min(1).max(128).regex(SAFE_ENTITY_ID_REGEX).optional(),
  name: z.string().min(1).max(160),
  piggyBankId: z.string().min(1).max(128),
  amount: PositiveDecimalStringSchema,
  dueDayOfMonth: z.number().int().min(1).max(31).optional(),
  leadTimeMonths: z.number().int().min(0).max(24),
  activeMonthsOfYear: z.array(z.number().int().min(1).max(12)).max(12).optional(),
  excludedYearMonths: z.array(YearMonthSchema).max(60).optional(),
  scheduledChanges: z.array(ScheduledAmountChangeSchema).max(24).optional(),
  active: z.boolean().optional(),
  note: z.string().max(500).optional(),
});

export const ExecuteMonthlyDistributionOpSchema = z.strictObject({
  op: z.literal('EXECUTE_MONTHLY_DISTRIBUTION'),
  yearMonth: YearMonthSchema,
  date: CivilDateSchema,
  waterfallId: z.string().min(1).max(128).optional(),
  templateId: z.string().min(1).max(128).optional(),
  incomeSourceId: z.string().min(1).max(128).optional(),
  receivedAmount: PositiveDecimalStringSchema.optional(),
  slices: z.array(MonthlyDistributionSliceSchema).min(1).max(50).optional(),
  originKind: IncomeOriginKindSchema.optional(),
  note: z.string().max(500).optional(),
});

export const PatchOperationSchema = z.discriminatedUnion('op', [
  UpsertAssetOpSchema,
  SetAssetStatusOpSchema,
  AddContributionSessionOpSchema,
  AddOrderOpSchema,
  UpdateOrderOpSchema,
  DeleteOrderOpSchema,
  AddDividendOpSchema,
  AddCashEntryOpSchema,
  AddCorporateActionOpSchema,
  UpdatePortfolioGoalsOpSchema,
  ConfigureChallengeOpSchema,
  ToggleChallengeCellOpSchema,
  SetManualOverridesOpSchema,
  UpsertCustomGoalOpSchema,
  DeleteCustomGoalOpSchema,
  UpsertPiggyBankOpSchema,
  UpsertCustodyPoolOpSchema,
  AddPiggyBankEntryOpSchema,
  TransferPiggyBankOpSchema,
  ReconcileCustodyPoolOpSchema,
  UpsertIncomeSourceOpSchema,
  UpsertIncomeWaterfallOpSchema,
  UpsertMonthlyRuleOpSchema,
  ExecuteMonthlyDistributionOpSchema,
]);

export const ActionPatchSchema = z.strictObject({
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  kind: z.literal(PATCH_KIND),
  patchId: z.string().min(1).max(128),
  createdAt: IsoTimestampSchema,
  authorAgent: z.string().min(1).max(120),
  summary: z.string().min(1).max(500),
  operations: z.array(PatchOperationSchema).min(1).max(MAX_PATCH_OPERATIONS),
});

export type SessionOrderInput = z.infer<typeof SessionOrderInputSchema>;
export type PatchOperation = z.infer<typeof PatchOperationSchema>;
export type ActionPatch = z.infer<typeof ActionPatchSchema>;

/**
 * Patch dry-run diff report consumed by patch-engine, PatchDiffModal, and /ia page.
 */
export type PatchOperationStatus = 'VALID' | 'REJECTED';

export interface PatchOperationDiff {
  index: number;
  op: PatchOperation['op'];
  status: PatchOperationStatus;
  summary: string;
  changes: string[];
  warnings: string[];
  error?: string;
  affectedTickers: TickerSymbol[];
}

export interface PatchMetricDelta {
  totalEquityBefore: DecimalString;
  totalEquityAfter: DecimalString;
  cashBalanceBefore: DecimalString;
  cashBalanceAfter: DecimalString;
  netExternalCashFlowBefore: DecimalString;
  netExternalCashFlowAfter: DecimalString;
  completedChallengeCellsBefore: number;
  completedChallengeCellsAfter: number;
}

export interface PatchDiffReport {
  patchId: string;
  authorAgent: string;
  summary: string;
  isValid: boolean;
  validCount: number;
  rejectedCount: number;
  operations: PatchOperationDiff[];
  warnings: string[];
  metrics: PatchMetricDelta;
  beforeEvaluation: PortfolioEvaluation;
  afterEvaluation: PortfolioEvaluation;
}
