/**
 * FROZEN CONTRACT (Wave 0) — Only the Coordinator may modify this file.
 * Strict Zod schemas mirroring `src/lib/domain/types.ts` 1-to-1 + BackupEnvelopeSchema.
 */

import { z } from 'zod';
import {
  APP_NAME,
  B3_TICKER_REGEX,
  BCB_ALLOWED_SERIES,
  CIVIL_DATE_REGEX,
  DECIMAL_STRING_REGEX,
  GLOBAL_TICKER_REGEX,
  ISO_TIMESTAMP_REGEX,
  MACRO_ALLOWED_INDICES,
  NON_NEGATIVE_DECIMAL_STRING_REGEX,
  POSITIVE_DECIMAL_STRING_REGEX,
  SAFE_ENTITY_ID_REGEX,
  SCHEMA_VERSION,
  YEAR_MONTH_REGEX,
} from './constants';

function isValidCivilDate(date: string): boolean {
  if (!CIVIL_DATE_REGEX.test(date)) {
    return false;
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDay =
    month === 2
      ? isLeap
        ? 29
        : 28
      : month === 4 || month === 6 || month === 9 || month === 11
        ? 30
        : 31;
  return day >= 1 && day <= maxDay;
}

/**
 * Branded primitive schemas.
 */
export const DecimalStringSchema = z
  .string()
  .regex(DECIMAL_STRING_REGEX, 'Expected a valid decimal string (e.g. "12.80")')
  .brand<'DecimalString'>();

export const NonNegativeDecimalStringSchema = z
  .string()
  .regex(
    NON_NEGATIVE_DECIMAL_STRING_REGEX,
    'Expected a non-negative decimal string (e.g. "0" or "12.80")',
  )
  .brand<'DecimalString'>();

export const PositiveDecimalStringSchema = z
  .string()
  .regex(
    POSITIVE_DECIMAL_STRING_REGEX,
    'Expected a strictly positive decimal string (e.g. "12.80")',
  )
  .brand<'DecimalString'>();

export const CivilDateSchema = z
  .string()
  .regex(CIVIL_DATE_REGEX, 'Expected a Civil Date in YYYY-MM-DD format')
  .refine(isValidCivilDate, 'Expected a real Gregorian Civil Date')
  .brand<'CivilDate'>();

export const TickerSymbolSchema = z
  .string()
  .regex(
    GLOBAL_TICKER_REGEX,
    'Expected an uppercase ticker symbol (1-15 alphanumeric, dot, or hyphen chars)',
  )
  .brand<'TickerSymbol'>();

export const B3TickerSchema = z
  .string()
  .regex(B3_TICKER_REGEX, 'Expected a valid B3 ticker (e.g. ITSA4, MXRF11, NASD11)')
  .brand<'TickerSymbol'>();

export const AssetIdSchema = z.string().min(1).max(128).brand<'AssetId'>();

export const IsoTimestampSchema = z
  .string()
  .regex(ISO_TIMESTAMP_REGEX, 'Expected an ISO-8601 timestamp with timezone');

export const YearMonthSchema = z
  .string()
  .regex(YEAR_MONTH_REGEX, 'Expected a YearMonth in YYYY-MM format');

/**
 * Enum schemas.
 */
export const GoalModeSchema = z.enum(['fixed_cycle', 'percentage']);

export const AssetClassSchema = z.enum([
  'STOCK',
  'FII',
  'ETF',
  'BDR',
  'FIXED_INCOME',
  'FUND',
  'INTERNATIONAL',
  'CRYPTO',
]);

export const AssetCurrencySchema = z.enum(['BRL', 'USD']);

export const CustodyJurisdictionSchema = z.enum([
  'BR_EXCHANGE',
  'FOREIGN_EXCHANGE',
  'SELF_CUSTODY',
]);

export const FixedIncomeSubTypeSchema = z.enum([
  'TESOURO_SELIC',
  'TESOURO_IPCA',
  'TESOURO_PREFIXADO',
  'TESOURO_RENDA_MAIS',
  'TESOURO_EDUCA_MAIS',
  'CDB',
  'RDB',
  'LCI',
  'LCA',
  'CRI',
  'CRA',
  'DEBENTURE',
  'DEBENTURE_INCENTIVADA',
]);

export const FixedIncomeIndexerSchema = z.enum([
  'CDI',
  'SELIC',
  'IPCA',
  'PREFIXADO',
  'IGPM',
]);

export const FixedIncomeRateModeSchema = z.enum(['PCT_CDI', 'SPREAD', 'FIXED']);

export const FixedIncomeLiquiditySchema = z.enum([
  'DAILY',
  'MATURITY',
  'GRACE_PERIOD',
]);

export const FixedIncomeSpecSchema = z.strictObject({
  subType: FixedIncomeSubTypeSchema,
  indexer: FixedIncomeIndexerSchema,
  rateMode: FixedIncomeRateModeSchema,
  ratePct: DecimalStringSchema,
  maturityDate: CivilDateSchema.optional(),
  issueDate: CivilDateSchema.optional(),
  issuer: z.string().max(160).optional(),
  liquidity: FixedIncomeLiquiditySchema.optional(),
  isTaxExempt: z.boolean().optional(),
  tesouroCode: z.string().max(64).optional(),
  manualUnitPrice: PositiveDecimalStringSchema.optional(),
});

export const FundTaxRegimeSchema = z.enum([
  'LONG_TERM',
  'SHORT_TERM',
  'EQUITY_FUND',
  'PGBL',
  'VGBL',
]);

export const FundSpecSchema = z.strictObject({
  cnpj: z.string().min(11).max(20),
  fundTaxRegime: FundTaxRegimeSchema,
  hasComeCotas: z.boolean(),
});

export const AssetStatusSchema = z.enum(['portfolio', 'watchlist']);

export const ValuationProfileSchema = z.enum([
  'STOCK_DIVIDEND',
  'STOCK_GROWTH',
  'FII_PAPER',
  'FII_BRICK',
  'ETF_ACCUMULATION',
  'GENERIC_DCA',
]);

export const ValuationRuleTypeSchema = z.enum([
  'MANUAL_CEILING',
  'BAZIN',
  'GRAHAM',
  'PVP_CAP',
  'PL_CAP',
  'DCA_ONLY',
]);

export const BazinBasisSchema = z.enum(['AVG_5Y', 'TTM_12M']);

export const CashLedgerEntryTypeSchema = z.enum([
  'DEPOSIT',
  'DIVIDEND_CREDIT',
  'BUY_DEBIT',
  'SELL_CREDIT',
  'WITHDRAWAL',
]);

export const OrderSideSchema = z.enum(['BUY', 'SELL', 'SUBSCRIPTION']);

export const OrderFundingSourceSchema = z.enum([
  'NEW_CASH',
  'CASH_BALANCE',
  'MIXED',
]);

export const CorporateActionTypeSchema = z.enum([
  'SPLIT',
  'REVERSE_SPLIT',
  'BONUS',
  'AMORTIZATION',
  'TICKER_CHANGE',
  'COME_COTAS',
]);

export const DividendTypeSchema = z.enum(['DIVIDEND', 'JCP', 'FII_YIELD']);

export const ChallengePresetSchema = z.enum([
  '60_aportes',
  '52_semanas',
  'custom',
]);

export const ChallengeCellStatusSchema = z.enum(['OPEN', 'COMPLETED']);

export const GoalsLayoutSchema = z.enum(['cards', 'grid', 'list']);

export const WalletLayoutSchema = z.enum(['cards', 'table', 'grid']);

export const HomeGoalDisplaySchema = z.enum(['value', 'shares', 'both']);

export const AssetGoalBasisSchema = z.enum(['WEIGHT', 'VALUE', 'SHARES', 'NONE']);

export const CustomGoalTypeSchema = z.enum([
  'TOTAL_EQUITY',
  'CLASS_EQUITY',
  'MONTHLY_PASSIVE_INCOME',
]);

export const PiggyBankScopeSchema = z.enum(['INVESTMENT_CASH', 'PERSONAL_GOAL']);

export const PiggyBankCategorySchema = z.enum([
  'INVESTMENT_RESERVE',
  'DEBT_OBLIGATION',
  'RECURRING_EXPENSE',
  'LIVING_PERIOD',
  'EMERGENCY_BUFFER',
  'PERSONAL_OBJECTIVE',
  'EXTRA_RESERVE',
]);

export const IncomeOriginKindSchema = z.enum([
  'FIXED_RECURRING',
  'EXTRA_VARIABLE',
  'YIELD',
  'TRANSFER',
]);

export const PiggyBankEntryTypeSchema = z.enum([
  'DEPOSIT',
  'WITHDRAWAL',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'YIELD_CREDIT',
  'REIMBURSEMENT',
]);

export const CustodyPoolStatusSchema = z.enum(['ACTIVE', 'DISBANDED']);

export const IncomeSourceKindSchema = z.enum([
  'FIXED_RECURRING',
  'EXTRA_VARIABLE',
]);

export const MonthlyExecutionKindSchema = z.enum([
  'WATERFALL',
  'DISTRIBUTION',
  'EXPENSE_CHECKLIST',
]);

/**
 * Route/API allowlist schemas.
 */
export const BcbSeriesParamSchema = z.enum(BCB_ALLOWED_SERIES);
export const MacroIndexParamSchema = z.enum(MACRO_ALLOWED_INDICES);

/**
 * Entity schemas (strictObject prevents silent unknown fields).
 */
export const ValuationRuleSchema = z.strictObject({
  type: ValuationRuleTypeSchema,
  targetDyPct: PositiveDecimalStringSchema.optional(),
  manualCeiling: PositiveDecimalStringSchema.optional(),
  pvpCap: PositiveDecimalStringSchema.optional(),
  plCap: PositiveDecimalStringSchema.optional(),
  bazinBasis: BazinBasisSchema.optional(),
  proximityBandPct: NonNegativeDecimalStringSchema.optional(),
});

export const AssetManualOverridesSchema = z.strictObject({
  vpReference: PositiveDecimalStringSchema.optional(),
  vpReferenceDate: CivilDateSchema.optional(),
  lpa: DecimalStringSchema.optional(),
  vpa: DecimalStringSchema.optional(),
  dpaBase: NonNegativeDecimalStringSchema.optional(),
  manualCeiling: PositiveDecimalStringSchema.optional(),
  pvpCap: PositiveDecimalStringSchema.optional(),
  updatedAt: IsoTimestampSchema.optional(),
});

export const UiPreferencesSchema = z.strictObject({
  goalsLayout: GoalsLayoutSchema.optional(),
  walletLayout: WalletLayoutSchema.optional(),
  walletVisibleColumns: z.array(z.string().min(1).max(64)).max(32).optional(),
  homeGoalDisplay: HomeGoalDisplaySchema.optional(),
  hiddenNavIds: z.array(z.string().min(1).max(64)).max(32).optional(),
  hiddenHomeWidgets: z.array(z.string().min(1).max(64)).max(32).optional(),
});

export const CustomGoalSchema = z.strictObject({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(160),
  type: CustomGoalTypeSchema,
  targetAmount: PositiveDecimalStringSchema,
  targetDate: CivilDateSchema.optional(),
  assetClass: AssetClassSchema.optional(),
  note: z.string().max(500).optional(),
});

export const CustodyPoolSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  name: z.string().min(1).max(160),
  institution: z.string().max(120).optional(),
  yieldRateCdiPct: PositiveDecimalStringSchema.optional(),
  promoEndDate: CivilDateSchema.optional(),
  lastReportedRealBalance: NonNegativeDecimalStringSchema.optional(),
  lastReconciledAt: CivilDateSchema.optional(),
  allocatedYieldTotal: NonNegativeDecimalStringSchema,
  status: CustodyPoolStatusSchema,
  note: z.string().max(500).optional(),
});

export const PiggyBankSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  name: z.string().min(1).max(160),
  scope: PiggyBankScopeSchema,
  category: PiggyBankCategorySchema,
  isDefaultInvestmentCash: z.boolean().optional(),
  custodyPoolId: z.string().min(1).max(128).optional(),
  targetAmount: PositiveDecimalStringSchema.optional(),
  targetDate: CivilDateSchema.optional(),
  allowTemporaryOverdraft: z.boolean(),
  allowedIncomeKinds: z.array(IncomeOriginKindSchema).max(4).optional(),
  yieldRateCdiPct: PositiveDecimalStringSchema.optional(),
  colorToken: z.string().max(64).optional(),
  iconName: z.string().max(64).optional(),
  priorityOrder: z.number().int().min(1).optional(),
  archived: z.boolean(),
  note: z.string().max(500).optional(),
});

export const PiggyBankEntrySchema = z.strictObject({
  id: z.string().min(1).max(128),
  piggyBankId: z.string().min(1).max(128),
  date: CivilDateSchema,
  type: PiggyBankEntryTypeSchema,
  amount: PositiveDecimalStringSchema,
  originKind: IncomeOriginKindSchema.optional(),
  linkedTransferId: z.string().min(1).max(128).optional(),
  custodyPoolId: z.string().min(1).max(128).optional(),
  note: z.string().max(500).optional(),
});

export const IncomeSourceSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  name: z.string().min(1).max(160),
  kind: IncomeSourceKindSchema,
  expectedAmount: PositiveDecimalStringSchema.optional(),
  expectedDayOfMonth: z.number().int().min(1).max(31).optional(),
  active: z.boolean(),
  note: z.string().max(500).optional(),
});

export const WaterfallStepSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  priority: z.number().int().min(1),
  label: z.string().min(1).max(160),
  targetPiggyBankId: z.string().min(1).max(128),
  targetAmount: PositiveDecimalStringSchema.optional(),
  isRemainder: z.boolean().optional(),
  note: z.string().max(500).optional(),
});

export const IncomeWaterfallSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  name: z.string().min(1).max(160),
  incomeSourceId: z.string().min(1).max(128).optional(),
  originKind: IncomeOriginKindSchema,
  steps: z.array(WaterfallStepSchema).max(50),
  active: z.boolean(),
  note: z.string().max(500).optional(),
});

export const ScheduledAmountChangeSchema = z.strictObject({
  effectiveFromYearMonth: YearMonthSchema,
  amount: PositiveDecimalStringSchema,
  note: z.string().max(500).optional(),
});

export const PlannedExpenseRuleSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  name: z.string().min(1).max(160),
  piggyBankId: z.string().min(1).max(128),
  amount: PositiveDecimalStringSchema,
  dueDayOfMonth: z.number().int().min(1).max(31).optional(),
  leadTimeMonths: z.number().int().min(0).max(24),
  activeMonthsOfYear: z.array(z.number().int().min(1).max(12)).max(12).optional(),
  excludedYearMonths: z.array(YearMonthSchema).max(60).optional(),
  scheduledChanges: z.array(ScheduledAmountChangeSchema).max(24).optional(),
  active: z.boolean(),
  note: z.string().max(500).optional(),
});

export const MonthlyDistributionSliceSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  piggyBankId: z.string().min(1).max(128),
  amount: PositiveDecimalStringSchema,
  originKind: IncomeOriginKindSchema.optional(),
  note: z.string().max(500).optional(),
});

export const MonthlyPlanTemplateSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(
      SAFE_ENTITY_ID_REGEX,
      'Expected an identifier using only letters, digits, ".", "_" or "-"',
    ),
  name: z.string().min(1).max(160),
  incomeSourceId: z.string().min(1).max(128).optional(),
  slices: z.array(MonthlyDistributionSliceSchema).max(50),
  active: z.boolean(),
  note: z.string().max(500).optional(),
});

export const MonthlyExecutionRecordSchema = z.strictObject({
  id: z.string().min(1).max(128),
  yearMonth: YearMonthSchema,
  date: CivilDateSchema,
  kind: MonthlyExecutionKindSchema,
  waterfallId: z.string().min(1).max(128).optional(),
  templateId: z.string().min(1).max(128).optional(),
  ruleId: z.string().min(1).max(128).optional(),
  incomeSourceId: z.string().min(1).max(128).optional(),
  plannedAmount: NonNegativeDecimalStringSchema.optional(),
  actualAmount: NonNegativeDecimalStringSchema,
  savingsAmount: NonNegativeDecimalStringSchema.optional(),
  savingsRedirectPiggyBankId: z.string().min(1).max(128).optional(),
  generatedEntryIds: z.array(z.string().min(1).max(128)),
  note: z.string().max(500).optional(),
});

export const MonthlyPlanningStateSchema = z.strictObject({
  enabled: z.boolean(),
  defaultWithdrawalDay: z.number().int().min(1).max(31),
  incomeSources: z.array(IncomeSourceSchema),
  waterfalls: z.array(IncomeWaterfallSchema),
  expenseRules: z.array(PlannedExpenseRuleSchema),
  planTemplates: z.array(MonthlyPlanTemplateSchema),
  executions: z.array(MonthlyExecutionRecordSchema),
});

export const PortfolioSchema = z.strictObject({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  goalMode: GoalModeSchema,
  cycleTargetAmount: PositiveDecimalStringSchema.optional(),
  toleranceBandPct: NonNegativeDecimalStringSchema,
  currency: z.literal('BRL'),
  ownerDisplayName: z.string().max(120).optional(),
  ownerEmailLocal: z.string().max(160).optional(),
  customFundingCategories: z.array(z.string().min(1).max(80)).max(50).optional(),
  uiPreferences: UiPreferencesSchema.optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});

export const AssetConfigSchema = z.strictObject({
  id: AssetIdSchema,
  ticker: TickerSymbolSchema,
  tickerHistory: z.array(TickerSymbolSchema),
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
  fixedIncomeSpec: FixedIncomeSpecSchema.optional(),
  fundSpec: FundSpecSchema.optional(),
  currency: AssetCurrencySchema.optional(),
  custodyJurisdiction: CustodyJurisdictionSchema.optional(),
  manualOverrides: AssetManualOverridesSchema.optional(),
  thesisNotes: z.string().max(4000).optional(),
});

export const CashLedgerEntrySchema = z.strictObject({
  id: z.string().min(1).max(128),
  date: CivilDateSchema,
  type: CashLedgerEntryTypeSchema,
  amount: PositiveDecimalStringSchema,
  sessionId: z.string().min(1).max(128).optional(),
  orderId: z.string().min(1).max(128).optional(),
  dividendId: z.string().min(1).max(128).optional(),
  piggyBankId: z.string().min(1).max(128).optional(),
  linkedTransferId: z.string().min(1).max(128).optional(),
  note: z.string().max(500).optional(),
});

export const ContributionSessionSchema = z.strictObject({
  id: z.string().min(1).max(128),
  date: CivilDateSchema,
  newCashInjected: NonNegativeDecimalStringSchema,
  cashDelta: DecimalStringSchema,
  sourceLabel: z.string().max(120).optional(),
  orderIds: z.array(z.string().min(1).max(128)),
  challengeCellIds: z.array(z.number().int().min(1)),
  note: z.string().max(500).optional(),
});

export const OrderSchema = z.strictObject({
  id: z.string().min(1).max(128),
  assetId: AssetIdSchema,
  sessionId: z.string().min(1).max(128).optional(),
  date: CivilDateSchema,
  side: OrderSideSchema,
  qty: PositiveDecimalStringSchema,
  unitPrice: PositiveDecimalStringSchema,
  fees: NonNegativeDecimalStringSchema,
  isEstimatedPrice: z.boolean(),
  fundedBy: OrderFundingSourceSchema,
  currency: AssetCurrencySchema.optional(),
  fxRateToBrl: PositiveDecimalStringSchema.optional(),
  foreignWithholdingTax: NonNegativeDecimalStringSchema.optional(),
  sequence: z.number().int().min(0).optional(),
  note: z.string().max(500).optional(),
});

export const CorporateActionSchema = z.strictObject({
  id: z.string().min(1).max(128),
  assetId: AssetIdSchema,
  date: CivilDateSchema,
  type: CorporateActionTypeSchema,
  factor: PositiveDecimalStringSchema,
  attributedUnitCost: NonNegativeDecimalStringSchema.optional(),
  cashAmount: NonNegativeDecimalStringSchema.optional(),
  unitCashAmount: NonNegativeDecimalStringSchema.optional(),
  newTicker: TickerSymbolSchema.optional(),
  sequence: z.number().int().min(0).optional(),
  note: z.string().max(500).optional(),
});

export const DividendEventSchema = z.strictObject({
  id: z.string().min(1).max(128),
  assetId: AssetIdSchema,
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
  fxRateToBrl: PositiveDecimalStringSchema.optional(),
  foreignWithholdingTax: NonNegativeDecimalStringSchema.optional(),
  note: z.string().max(500).optional(),
});

export const ChallengeCellSchema = z.strictObject({
  id: z.number().int().min(1),
  nominalValue: PositiveDecimalStringSchema,
  status: ChallengeCellStatusSchema,
  actualAmount: NonNegativeDecimalStringSchema.optional(),
  completedDate: CivilDateSchema.optional(),
  sessionId: z.string().min(1).max(128).optional(),
});

export const SavingsChallengeSchema = z.strictObject({
  enabled: z.boolean(),
  preset: ChallengePresetSchema,
  cycleNumber: z.number().int().min(1),
  enforceFloorRule: z.boolean(),
  cells: z.array(ChallengeCellSchema),
});

export const AppliedPatchRecordSchema = z.strictObject({
  patchId: z.string().min(1).max(128),
  appliedAt: IsoTimestampSchema,
  authorAgent: z.string().min(1).max(120),
  summary: z.string().min(1).max(500),
  operationCount: z.number().int().min(1),
  appliedOperationIndexes: z.array(z.number().int().min(0)),
});

export const PortfolioStateSchema = z.strictObject({
  portfolio: PortfolioSchema,
  assets: z.array(AssetConfigSchema),
  cashLedger: z.array(CashLedgerEntrySchema),
  contributionSessions: z.array(ContributionSessionSchema),
  orders: z.array(OrderSchema),
  corporateActions: z.array(CorporateActionSchema),
  dividends: z.array(DividendEventSchema),
  challenge: SavingsChallengeSchema,
  customGoals: z.array(CustomGoalSchema),
  piggyBanks: z.array(PiggyBankSchema),
  custodyPools: z.array(CustodyPoolSchema),
  piggyBankEntries: z.array(PiggyBankEntrySchema),
  monthlyPlanning: MonthlyPlanningStateSchema,
  appliedPatches: z.array(AppliedPatchRecordSchema),
});

export const BackupEnvelopeSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  app: z.literal(APP_NAME),
  exportedAt: IsoTimestampSchema,
  checksumSha256: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Expected a 64-char SHA-256 hex digest'),
  payload: PortfolioStateSchema,
});
