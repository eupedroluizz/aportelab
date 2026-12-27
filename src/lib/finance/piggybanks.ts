/**
 * Pure Cofrinhos (piggy banks) & CustodyPool engine.
 *
 * - Zero React, Dexie, fetch or float64 monetary math.
 * - `INVESTMENT_CASH` balances are derived from `cashLedger` (entries without
 *   `piggyBankId` belong to the default investment cash piggy bank).
 * - `PERSONAL_GOAL` balances are derived from `piggyBankEntries`.
 * - Personal piggy banks never touch portfolio performance calculations.
 */

import { DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID } from '@/lib/domain/constants';
import type {
  CashLedgerEntry,
  CivilDate,
  CustodyPool,
  CustodyPoolStatus,
  DecimalString,
  IncomeOriginKind,
  PiggyBank,
  PiggyBankCategory,
  PiggyBankEntry,
  PiggyBankEntryType,
  PiggyBankScope,
  PortfolioState,
} from '@/lib/domain/types';
import {
  D,
  HUNDRED,
  ZERO,
  addDaysToCivilDate,
  clampMinZero,
  compareCivilDates,
  daysBetweenCivilDates,
  getTodayCivilDateSaoPaulo,
  isValidCivilDate,
  maxDecimal,
  minDecimal,
  roundDecimal,
  toDecimalString,
  type Decimal,
  type DecimalInput,
} from './decimal';

export type PiggyBankStatus = 'META_BATIDA' | 'A_REPOR' | 'EM_ANDAMENTO';

export const PIGGY_BANK_SCOPE_LABELS: Record<PiggyBankScope, string> = {
  INVESTMENT_CASH: 'Caixa de Investimentos',
  PERSONAL_GOAL: 'Cofrinho Pessoal',
};

export const PIGGY_BANK_CATEGORY_LABELS: Record<PiggyBankCategory, string> = {
  INVESTMENT_RESERVE: 'Reserva de investimentos',
  DEBT_OBLIGATION: 'Obrigação / dívida',
  RECURRING_EXPENSE: 'Despesa recorrente',
  LIVING_PERIOD: 'Período de vida',
  EMERGENCY_BUFFER: 'Reserva de emergência',
  PERSONAL_OBJECTIVE: 'Objetivo pessoal',
  EXTRA_RESERVE: 'Reserva extra',
};

export const PIGGY_BANK_ENTRY_TYPE_LABELS: Record<PiggyBankEntryType, string> =
  {
    DEPOSIT: 'Depósito',
    WITHDRAWAL: 'Saque',
    TRANSFER_IN: 'Transferência recebida',
    TRANSFER_OUT: 'Transferência enviada',
    YIELD_CREDIT: 'Rendimento creditado',
    REIMBURSEMENT: 'Reembolso',
  };

export const INCOME_ORIGIN_LABELS: Record<IncomeOriginKind, string> = {
  FIXED_RECURRING: 'Recorrente fixo',
  EXTRA_VARIABLE: 'Extra variável',
  YIELD: 'Rendimento',
  TRANSFER: 'Transferência',
};

export const PIGGY_BANK_STATUS_LABELS: Record<PiggyBankStatus, string> = {
  META_BATIDA: 'Meta batida',
  A_REPOR: 'A repor',
  EM_ANDAMENTO: 'Em andamento',
};

export const CUSTODY_POOL_STATUS_LABELS: Record<CustodyPoolStatus, string> = {
  ACTIVE: 'Ativo',
  DISBANDED: 'Desmembrado',
};

export interface PiggyBankEvaluation {
  piggyBank: PiggyBank;
  scope: PiggyBankScope;
  balance: Decimal;
  balanceDecimalString: DecimalString;
  overdraftAmountToReplenish: Decimal;
  overdraftAmountDecimalString: DecimalString;
  targetAmount: Decimal | null;
  targetAmountDecimalString: DecimalString | null;
  targetDate: CivilDate | null;
  remainingAmount: Decimal;
  remainingAmountDecimalString: DecimalString;
  progressPct: Decimal;
  progressPctDecimalString: DecimalString;
  status: PiggyBankStatus;
  custodyPoolId: string | null;
  archived: boolean;
}

export interface CustodyPoolEvaluation {
  pool: CustodyPool;
  status: CustodyPoolStatus;
  linkedPiggyBankIds: string[];
  subBanks: PiggyBankEvaluation[];
  virtualSum: Decimal;
  virtualSumDecimalString: DecimalString;
  reportedRealBalance: Decimal;
  reportedRealBalanceDecimalString: DecimalString;
  hasReportedRealBalance: boolean;
  unallocatedYield: Decimal;
  unallocatedYieldDecimalString: DecimalString;
  hasNegativeDivergence: boolean;
  requiresReconciliation: boolean;
  daysUntilPromoEnd: number | null;
  promoExpired: boolean;
}

export interface PiggyBanksEvaluation {
  asOfDate: CivilDate;
  piggyBanks: PiggyBankEvaluation[];
  activePiggyBanks: PiggyBankEvaluation[];
  custodyPools: CustodyPoolEvaluation[];
  totalPersonalBalance: Decimal;
  totalPersonalBalanceDecimalString: DecimalString;
  totalInvestmentCashBalance: Decimal;
  totalInvestmentCashBalanceDecimalString: DecimalString;
  totalOverdraftToReplenish: Decimal;
  totalOverdraftToReplenishDecimalString: DecimalString;
  totalUnallocatedPoolYield: Decimal;
  totalUnallocatedPoolYieldDecimalString: DecimalString;
  globalConsolidatedBalance: Decimal;
  globalConsolidatedBalanceDecimalString: DecimalString;
}

/**
 * Computes the exact balance of a piggy bank as of `asOfDate` (inclusive).
 * - INVESTMENT_CASH: signed sum of `cashLedger` entries attributed to the bank
 *   (entries without `piggyBankId` belong to the default investment cash bank).
 * - PERSONAL_GOAL: signed sum of `piggyBankEntries` for the bank.
 */
export function computePiggyBankBalance(
  state: PortfolioState,
  piggyBankId: string,
  asOfDate?: CivilDate,
): Decimal {
  const bank = state.piggyBanks.find((item) => item.id === piggyBankId);
  if (!bank) {
    throw new RangeError(`Cofrinho não encontrado: "${piggyBankId}".`);
  }

  let balance = ZERO;

  if (bank.scope === 'INVESTMENT_CASH') {
    for (const entry of state.cashLedger) {
      if (asOfDate && compareCivilDates(entry.date, asOfDate) > 0) continue;
      const attributedTo =
        entry.piggyBankId ?? DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID;
      if (attributedTo !== piggyBankId) continue;
      const amount = D(entry.amount);
      switch (entry.type) {
        case 'DEPOSIT':
        case 'DIVIDEND_CREDIT':
        case 'SELL_CREDIT':
          balance = balance.plus(amount);
          break;
        case 'BUY_DEBIT':
        case 'WITHDRAWAL':
          balance = balance.minus(amount);
          break;
      }
    }
    return balance;
  }

  for (const entry of state.piggyBankEntries) {
    if (entry.piggyBankId !== piggyBankId) continue;
    if (asOfDate && compareCivilDates(entry.date, asOfDate) > 0) continue;
    const amount = D(entry.amount);
    switch (entry.type) {
      case 'DEPOSIT':
      case 'TRANSFER_IN':
      case 'YIELD_CREDIT':
      case 'REIMBURSEMENT':
        balance = balance.plus(amount);
        break;
      case 'WITHDRAWAL':
      case 'TRANSFER_OUT':
        balance = balance.minus(amount);
        break;
    }
  }

  return balance;
}

function evaluatePiggyBank(
  state: PortfolioState,
  bank: PiggyBank,
  asOfDate: CivilDate,
): PiggyBankEvaluation {
  const balance = computePiggyBankBalance(state, bank.id, asOfDate);
  const targetAmount =
    bank.targetAmount !== undefined ? D(bank.targetAmount) : null;
  const overdraft = clampMinZero(balance.neg());
  const remaining =
    targetAmount !== null ? clampMinZero(targetAmount.minus(balance)) : ZERO;

  let progress = ZERO;
  if (targetAmount !== null && targetAmount.gt(ZERO)) {
    progress = minDecimal(
      HUNDRED,
      maxDecimal(ZERO, balance.div(targetAmount).times(HUNDRED)),
    );
  }
  const progressPct = roundDecimal(progress, 2);

  let status: PiggyBankStatus = 'EM_ANDAMENTO';
  if (balance.lt(ZERO)) {
    status = 'A_REPOR';
  } else if (targetAmount !== null && targetAmount.gt(ZERO) && balance.gte(targetAmount)) {
    status = 'META_BATIDA';
  }

  return {
    piggyBank: bank,
    scope: bank.scope,
    balance,
    balanceDecimalString: toDecimalString(balance, 2),
    overdraftAmountToReplenish: overdraft,
    overdraftAmountDecimalString: toDecimalString(overdraft, 2),
    targetAmount,
    targetAmountDecimalString:
      targetAmount !== null ? toDecimalString(targetAmount, 2) : null,
    targetDate: bank.targetDate ?? null,
    remainingAmount: remaining,
    remainingAmountDecimalString: toDecimalString(remaining, 2),
    progressPct,
    progressPctDecimalString: toDecimalString(progressPct, 2),
    status,
    custodyPoolId: bank.custodyPoolId ?? null,
    archived: bank.archived,
  };
}

/**
 * Evaluates every piggy bank, custody pool reconciliation and consolidated totals.
 * Archived piggy banks and dissolved pools do not contribute to totals.
 */
export function evaluatePiggyBanks(
  state: PortfolioState,
  asOfDate?: CivilDate,
): PiggyBanksEvaluation {
  const effectiveAsOfDate = asOfDate ?? getTodayCivilDateSaoPaulo();

  const sortedBanks = [...state.piggyBanks].sort((a, b) => {
    const pa = a.priorityOrder ?? Number.MAX_SAFE_INTEGER;
    const pb = b.priorityOrder ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  const piggyBanks = sortedBanks.map((bank) =>
    evaluatePiggyBank(state, bank, effectiveAsOfDate),
  );
  const activePiggyBanks = piggyBanks.filter((item) => !item.archived);


  let totalPersonalBalance = ZERO;
  let totalInvestmentCashBalance = ZERO;
  let totalOverdraftToReplenish = ZERO;

  for (const item of activePiggyBanks) {
    if (item.scope === 'PERSONAL_GOAL') {
      totalPersonalBalance = totalPersonalBalance.plus(item.balance);
    } else {
      totalInvestmentCashBalance = totalInvestmentCashBalance.plus(item.balance);
    }
    totalOverdraftToReplenish = totalOverdraftToReplenish.plus(
      item.overdraftAmountToReplenish,
    );
  }

  const custodyPools: CustodyPoolEvaluation[] = state.custodyPools.map(
    (pool) => {
      const subBanks = activePiggyBanks.filter(
        (item) => item.custodyPoolId === pool.id,
      );
      const linkedPiggyBankIds = subBanks.map((item) => item.piggyBank.id);
      const virtualSum = subBanks.reduce(
        (acc, item) => acc.plus(item.balance),
        ZERO,
      );
      const hasReportedRealBalance =
        pool.lastReportedRealBalance !== undefined;
      const reportedRealBalance = hasReportedRealBalance
        ? D(pool.lastReportedRealBalance!)
        : virtualSum;
      const unallocatedYield = reportedRealBalance.minus(virtualSum);
      const daysUntilPromoEnd = pool.promoEndDate
        ? daysBetweenCivilDates(effectiveAsOfDate, pool.promoEndDate)
        : null;

      return {
        pool,
        status: pool.status,
        linkedPiggyBankIds,
        subBanks,
        virtualSum,
        virtualSumDecimalString: toDecimalString(virtualSum, 2),
        reportedRealBalance,
        reportedRealBalanceDecimalString: toDecimalString(
          reportedRealBalance,
          2,
        ),
        hasReportedRealBalance,
        unallocatedYield,
        unallocatedYieldDecimalString: toDecimalString(
          unallocatedYield,
          2,
        ),
        hasNegativeDivergence: unallocatedYield.lt(ZERO),
        requiresReconciliation: !unallocatedYield.isZero(),
        daysUntilPromoEnd,
        promoExpired: daysUntilPromoEnd !== null && daysUntilPromoEnd < 0,
      };
    },
  );

  let totalUnallocatedPoolYield = ZERO;
  for (const pool of custodyPools) {
    if (pool.status !== 'ACTIVE') continue;
    totalUnallocatedPoolYield = totalUnallocatedPoolYield.plus(
      pool.unallocatedYield,
    );
  }

  const globalConsolidatedBalance = totalPersonalBalance
    .plus(totalInvestmentCashBalance)
    .plus(totalUnallocatedPoolYield);

  return {
    asOfDate: effectiveAsOfDate,
    piggyBanks,
    activePiggyBanks,
    custodyPools,
    totalPersonalBalance,
    totalPersonalBalanceDecimalString: toDecimalString(
      totalPersonalBalance,
      2,
    ),
    totalInvestmentCashBalance,
    totalInvestmentCashBalanceDecimalString: toDecimalString(
      totalInvestmentCashBalance,
      2,
    ),
    totalOverdraftToReplenish,
    totalOverdraftToReplenishDecimalString: toDecimalString(
      totalOverdraftToReplenish,
      2,
    ),
    totalUnallocatedPoolYield,
    totalUnallocatedPoolYieldDecimalString: toDecimalString(
      totalUnallocatedPoolYield,
      2,
    ),
    globalConsolidatedBalance,
    globalConsolidatedBalanceDecimalString: toDecimalString(
      globalConsolidatedBalance,
      2,
    ),
  };
}

export interface PiggyBankEntryDraft {
  piggyBankId: string;
  type: PiggyBankEntryType;
  amount: DecimalInput;
  date?: CivilDate;
  originKind?: IncomeOriginKind;
  linkedTransferId?: string;
  custodyPoolId?: string;
  note?: string;
}

export interface PiggyBankEntryValidationResult {
  valid: boolean;
  errors: string[];
  piggyBank: PiggyBank | null;
  currentBalance: Decimal | null;
  projectedBalance: Decimal | null;
}

function parsePositiveAmount(amount: DecimalInput): Decimal | null {
  try {
    const parsed = D(amount);
    if (!parsed.isFinite() || parsed.lte(ZERO)) return null;
    return roundDecimal(parsed, 2);
  } catch {
    return null;
  }
}

/**
 * Validates a prospective piggy bank entry:
 * - positive finite amount and known bank;
 * - negative resulting balances rejected unless `allowTemporaryOverdraft`;
 * - `allowedIncomeKinds` enforced for `DEPOSIT` entries.
 */
export function validatePiggyBankEntry(
  state: PortfolioState,
  draft: PiggyBankEntryDraft,
): PiggyBankEntryValidationResult {
  const bank =
    state.piggyBanks.find((item) => item.id === draft.piggyBankId) ?? null;
  const errors: string[] = [];

  if (!bank) {
    errors.push('Cofrinho não encontrado.');
  }

  const dateInvalid =
    draft.date !== undefined && !isValidCivilDate(draft.date);
  if (dateInvalid) {
    errors.push('Data inválida (use YYYY-MM-DD).');
  }

  const amount = parsePositiveAmount(draft.amount);
  if (amount === null) {
    errors.push('O valor deve ser um número positivo.');
  }

  if (bank) {
    if (
      draft.type === 'DEPOSIT' &&
      bank.allowedIncomeKinds &&
      bank.allowedIncomeKinds.length > 0
    ) {
      if (draft.originKind === undefined) {
        errors.push('Informe a origem do aporte permitida para este cofrinho.');
      } else if (!bank.allowedIncomeKinds.includes(draft.originKind)) {
        errors.push('Origem do aporte não permitida para este cofrinho.');
      }
    }
  }

  if (!bank || amount === null) {
    return {
      valid: false,
      errors,
      piggyBank: bank,
      currentBalance: null,
      projectedBalance: null,
    };
  }

  const currentBalance = computePiggyBankBalance(
    state,
    bank.id,
    dateInvalid ? undefined : draft.date,
  );
  let projectedBalance = currentBalance;
  if (draft.type === 'WITHDRAWAL' || draft.type === 'TRANSFER_OUT') {
    projectedBalance = currentBalance.minus(amount);
  } else {
    projectedBalance = currentBalance.plus(amount);
  }

  if (
    projectedBalance.lt(ZERO) &&
    !bank.allowTemporaryOverdraft
  ) {
    errors.push(
      'Saldo insuficiente neste cofrinho. Ative o adiantamento temporário ("A repor") para permitir saldo negativo.',
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    piggyBank: bank,
    currentBalance,
    projectedBalance,
  };
}

export interface BuildTransferParams {
  state: PortfolioState;
  sourcePiggyBankId: string;
  destinationPiggyBankId: string;
  amount: DecimalInput;
  date: CivilDate;
  linkedTransferId?: string;
  note?: string;
}

export interface BuiltTransferEntries {
  linkedTransferId: string;
  piggyBankEntries: PiggyBankEntry[];
  cashLedgerEntries: CashLedgerEntry[];
}

function safeIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
}

/**
 * Builds an ACID-paired transfer between piggy banks (same scope or cross-scope
 * `PERSONAL_GOAL <-> INVESTMENT_CASH`). Both sides share a single
 * `linkedTransferId`. Throws `RangeError` when the transfer is invalid or would
 * create a disallowed negative balance.
 */
export function buildTransferEntries(
  params: BuildTransferParams,
): BuiltTransferEntries {
  const {
    state,
    sourcePiggyBankId,
    destinationPiggyBankId,
    date,
    note,
  } = params;

  if (sourcePiggyBankId === destinationPiggyBankId) {
    throw new RangeError('Não é possível transferir para o mesmo cofrinho.');
  }

  const source = state.piggyBanks.find(
    (item) => item.id === sourcePiggyBankId,
  );
  if (!source) {
    throw new RangeError(`Cofrinho de origem não encontrado: "${sourcePiggyBankId}".`);
  }
  const destination = state.piggyBanks.find(
    (item) => item.id === destinationPiggyBankId,
  );
  if (!destination) {
    throw new RangeError(
      `Cofrinho de destino não encontrado: "${destinationPiggyBankId}".`,
    );
  }
  if (source.archived || destination.archived) {
    throw new RangeError('Não é possível transferir usando um cofrinho arquivado.');
  }

  const amount = parsePositiveAmount(params.amount);
  if (amount === null) {
    throw new RangeError('O valor da transferência deve ser maior que zero.');
  }

  if (!isValidCivilDate(date)) {
    throw new RangeError(`Data inválida para transferência: "${date}".`);
  }

  const sourceBalance = computePiggyBankBalance(state, source.id, date);
  const projectedSourceBalance = sourceBalance.minus(amount);
  if (projectedSourceBalance.lt(ZERO) && !source.allowTemporaryOverdraft) {
    throw new RangeError(
      'Saldo insuficiente no cofrinho de origem para esta transferência.',
    );
  }

  const amountString = toDecimalString(amount, 2);
  const linkedTransferId =
    params.linkedTransferId ??
    `trf-${safeIdPart(date)}-${safeIdPart(sourcePiggyBankId)}-${safeIdPart(destinationPiggyBankId)}-${safeIdPart(amountString)}`;

  const piggyBankEntries: PiggyBankEntry[] = [];
  const cashLedgerEntries: CashLedgerEntry[] = [];

  const baseNote = note !== undefined ? { note } : {};

  if (source.scope === 'PERSONAL_GOAL') {
    piggyBankEntries.push({
      id: `${linkedTransferId}-out`,
      piggyBankId: source.id,
      date,
      type: 'TRANSFER_OUT',
      amount: amountString,
      linkedTransferId,
      ...(source.custodyPoolId ? { custodyPoolId: source.custodyPoolId } : {}),
      ...baseNote,
    });
  } else {
    cashLedgerEntries.push({
      id: `${linkedTransferId}-out`,
      date,
      type: 'WITHDRAWAL',
      amount: amountString,
      piggyBankId: source.id,
      linkedTransferId,
      ...baseNote,
    });
  }

  if (destination.scope === 'PERSONAL_GOAL') {
    piggyBankEntries.push({
      id: `${linkedTransferId}-in`,
      piggyBankId: destination.id,
      date,
      type: 'TRANSFER_IN',
      amount: amountString,
      linkedTransferId,
      ...(destination.custodyPoolId
        ? { custodyPoolId: destination.custodyPoolId }
        : {}),
      ...baseNote,
    });
  } else {
    cashLedgerEntries.push({
      id: `${linkedTransferId}-in`,
      date,
      type: 'DEPOSIT',
      amount: amountString,
      piggyBankId: destination.id,
      linkedTransferId,
      ...baseNote,
    });
  }

  return { linkedTransferId, piggyBankEntries, cashLedgerEntries };
}

export interface PoolReconciliationAllocation {
  piggyBankId: string;
  amount: DecimalInput;
}

export interface BuildPoolReconciliationParams {
  state: PortfolioState;
  custodyPoolId: string;
  newReportedRealBalance: DecimalInput;
  date: CivilDate;
  allocations?: ReadonlyArray<PoolReconciliationAllocation>;
  note?: string;
  entryIdPrefix?: string;
}

export interface PoolReconciliationPlan {
  poolId: string;
  reportedRealBalance: Decimal;
  reportedRealBalanceDecimalString: DecimalString;
  virtualSum: Decimal;
  virtualSumDecimalString: DecimalString;
  totalAllocatedYield: Decimal;
  totalAllocatedYieldDecimalString: DecimalString;
  remainingUnallocatedYield: Decimal;
  remainingUnallocatedYieldDecimalString: DecimalString;
  hasNegativeDivergence: boolean;
  requiresReconciliation: boolean;
  entries: PiggyBankEntry[];
  nextCustodyPool: CustodyPool;
}

/**
 * Builds the reconciled CustodyPool update + optional YIELD_CREDIT allocation
 * entries for sub-piggy banks. Never mutates state. Throws `RangeError` on
 * invalid inputs or if allocations exceed the available unallocated yield.
 */
export function buildPoolReconciliationPlan(
  params: BuildPoolReconciliationParams,
): PoolReconciliationPlan {
  const { state, custodyPoolId, date } = params;
  const pool = state.custodyPools.find((item) => item.id === custodyPoolId);
  if (!pool) {
    throw new RangeError(`Pool de custódia não encontrado: "${custodyPoolId}".`);
  }
  if (pool.status !== 'ACTIVE') {
    throw new RangeError('Não é possível reconciliar um pool já desmembrado.');
  }
  if (!isValidCivilDate(date)) {
    throw new RangeError(`Data de reconciliação inválida: "${date}".`);
  }
  let reportedRealBalance: Decimal;
  try {
    reportedRealBalance = roundDecimal(D(params.newReportedRealBalance), 2);
  } catch {
    throw new RangeError('Saldo real informado é inválido.');
  }
  if (reportedRealBalance.lt(ZERO)) {
    throw new RangeError('O saldo real não pode ser negativo.');
  }

  const evaluation = evaluatePiggyBanks(state, date);
  const poolEvaluation = evaluation.custodyPools.find(
    (item) => item.pool.id === pool.id,
  );
  if (!poolEvaluation) {
    throw new RangeError(`Falha ao avaliar o pool: "${custodyPoolId}".`);
  }

  const allocations = params.allocations ?? [];
  const subBankById = new Map(
    poolEvaluation.subBanks.map((item) => [item.piggyBank.id, item]),
  );
  const entries: PiggyBankEntry[] = [];
  let totalAllocatedYield = ZERO;

  allocations.forEach((allocation, index) => {
    const amount = parsePositiveAmount(allocation.amount);
    if (amount === null) {
      throw new RangeError('Cada alocação de rendimento deve ser positiva.');
    }
    const subBank = subBankById.get(allocation.piggyBankId);
    if (!subBank) {
      throw new RangeError(
        'A alocação de rendimento só pode ir para um cofrinho vinculado ao pool.',
      );
    }
    totalAllocatedYield = totalAllocatedYield.plus(amount);
    const prefix =
      params.entryIdPrefix ??
      `${safeIdPart(pool.id)}-yield-${safeIdPart(date)}`;
    entries.push({
      id: safeIdPart(`${prefix}-${index + 1}`),
      piggyBankId: subBank.piggyBank.id,
      date,
      type: 'YIELD_CREDIT',
      amount: toDecimalString(amount, 2),
      originKind: 'YIELD',
      custodyPoolId: pool.id,
      ...(params.note !== undefined ? { note: params.note } : {}),
    });
  });

  const availableAfterReported = reportedRealBalance.minus(
    poolEvaluation.virtualSum,
  );
  const maxAllocatable = clampMinZero(availableAfterReported);
  if (totalAllocatedYield.gt(maxAllocatable)) {
    throw new RangeError(
      'As alocações de rendimento excedem o rendimento livre disponível.',
    );
  }

  const remainingUnallocatedYield = reportedRealBalance
    .minus(poolEvaluation.virtualSum)
    .minus(totalAllocatedYield);

  const previousAllocated = D(pool.allocatedYieldTotal);
  const nextCustodyPool: CustodyPool = {
    ...pool,
    lastReportedRealBalance: toDecimalString(reportedRealBalance, 2),
    lastReconciledAt: date,
    allocatedYieldTotal: toDecimalString(
      previousAllocated.plus(totalAllocatedYield),
      2,
    ),
  };

  return {
    poolId: pool.id,
    reportedRealBalance,
    reportedRealBalanceDecimalString: toDecimalString(reportedRealBalance, 2),
    virtualSum: poolEvaluation.virtualSum,
    virtualSumDecimalString: poolEvaluation.virtualSumDecimalString,
    totalAllocatedYield,
    totalAllocatedYieldDecimalString: toDecimalString(totalAllocatedYield, 2),
    remainingUnallocatedYield,
    remainingUnallocatedYieldDecimalString: toDecimalString(
      remainingUnallocatedYield,
      2,
    ),
    hasNegativeDivergence: remainingUnallocatedYield.lt(ZERO),
    requiresReconciliation: !remainingUnallocatedYield.isZero(),
    entries,
    nextCustodyPool,
  };
}

export interface DisbandPoolSubBankPlan {
  piggyBankId: string;
  name: string;
  balance: Decimal;
  balanceDecimalString: DecimalString;
  custodyPoolId: string;
}

export interface DisbandPoolPlan {
  pool: CustodyPool;
  subBanks: DisbandPoolSubBankPlan[];
  virtualSum: Decimal;
  virtualSumDecimalString: DecimalString;
  reportedRealBalance: Decimal;
  reportedRealBalanceDecimalString: DecimalString;
  unallocatedYield: Decimal;
  unallocatedYieldDecimalString: DecimalString;
  hasNegativeDivergence: boolean;
  requiresReconciliation: boolean;
  totalToDistribute: Decimal;
  totalToDistributeDecimalString: DecimalString;
}

/**
 * Builds the exact virtual-balance distribution plan for disbanding an active
 * CustodyPool. Never mutates state; the UI applies the confirmation.
 */
export function buildDisbandPoolPlan(
  state: PortfolioState,
  custodyPoolId: string,
  asOfDate?: CivilDate,
): DisbandPoolPlan {
  const pool = state.custodyPools.find((item) => item.id === custodyPoolId);
  if (!pool) {
    throw new RangeError(`Pool de custódia não encontrado: "${custodyPoolId}".`);
  }
  if (pool.status !== 'ACTIVE') {
    throw new RangeError('Este pool de custódia já foi desmembrado.');
  }

  const effectiveAsOfDate = asOfDate ?? getTodayCivilDateSaoPaulo();
  const evaluation = evaluatePiggyBanks(state, effectiveAsOfDate);
  const poolEvaluation = evaluation.custodyPools.find(
    (item) => item.pool.id === pool.id,
  );
  if (!poolEvaluation) {
    throw new RangeError(`Falha ao avaliar o pool: "${custodyPoolId}".`);
  }

  return {
    pool,
    subBanks: poolEvaluation.subBanks.map((item) => ({
      piggyBankId: item.piggyBank.id,
      name: item.piggyBank.name,
      balance: item.balance,
      balanceDecimalString: item.balanceDecimalString,
      custodyPoolId: pool.id,
    })),
    virtualSum: poolEvaluation.virtualSum,
    virtualSumDecimalString: poolEvaluation.virtualSumDecimalString,
    reportedRealBalance: poolEvaluation.reportedRealBalance,
    reportedRealBalanceDecimalString:
      poolEvaluation.reportedRealBalanceDecimalString,
    unallocatedYield: poolEvaluation.unallocatedYield,
    unallocatedYieldDecimalString: poolEvaluation.unallocatedYieldDecimalString,
    hasNegativeDivergence: poolEvaluation.hasNegativeDivergence,
    requiresReconciliation: poolEvaluation.requiresReconciliation,
    totalToDistribute: poolEvaluation.reportedRealBalance,
    totalToDistributeDecimalString:
      poolEvaluation.reportedRealBalanceDecimalString,
  };
}

export interface PiggyBankEvolutionPoint {
  date: CivilDate;
  personalBalance: Decimal;
  personalBalanceDecimalString: DecimalString;
  investmentCashBalance: Decimal;
  investmentCashBalanceDecimalString: DecimalString;
  poolUnallocatedYield: Decimal;
  poolUnallocatedYieldDecimalString: DecimalString;
  consolidatedBalance: Decimal;
  consolidatedBalanceDecimalString: DecimalString;
  byPiggyBank: Record<string, DecimalString>;
}

/**
 * Builds a chronological daily balance evolution series for `/cofrinhos`.
 * All days from the first event through `asOfDate` (inclusive) are emitted.
 */
export function buildPiggyBankEvolutionSeries(
  state: PortfolioState,
  asOfDate?: CivilDate,
): PiggyBankEvolutionPoint[] {
  const effectiveAsOfDate = asOfDate ?? getTodayCivilDateSaoPaulo();
  const activeBanks = state.piggyBanks.filter((bank) => !bank.archived);
  const activeById = new Map(activeBanks.map((bank) => [bank.id, bank]));
  const allById = new Map(state.piggyBanks.map((bank) => [bank.id, bank]));

  const deltasByDate = new Map<string, Map<string, Decimal>>();
  const dates = new Set<string>();

  const addDelta = (date: CivilDate, bankId: string, delta: Decimal) => {
    if (!activeById.has(bankId)) return;
    const dayMap = deltasByDate.get(date) ?? new Map<string, Decimal>();
    dayMap.set(bankId, (dayMap.get(bankId) ?? ZERO).plus(delta));
    deltasByDate.set(date, dayMap);
    dates.add(date);
  };

  for (const entry of state.cashLedger) {
    if (compareCivilDates(entry.date, effectiveAsOfDate) > 0) continue;
    const bankId = entry.piggyBankId ?? DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID;
    const bank = allById.get(bankId);
    if (!bank || bank.scope !== 'INVESTMENT_CASH') continue;
    const amount = D(entry.amount);
    switch (entry.type) {
      case 'DEPOSIT':
      case 'DIVIDEND_CREDIT':
      case 'SELL_CREDIT':
        addDelta(entry.date, bankId, amount);
        break;
      case 'BUY_DEBIT':
      case 'WITHDRAWAL':
        addDelta(entry.date, bankId, amount.neg());
        break;
    }
  }

  for (const entry of state.piggyBankEntries) {
    if (compareCivilDates(entry.date, effectiveAsOfDate) > 0) continue;
    const bank = allById.get(entry.piggyBankId);
    if (!bank || bank.scope !== 'PERSONAL_GOAL') continue;
    const amount = D(entry.amount);
    switch (entry.type) {
      case 'DEPOSIT':
      case 'TRANSFER_IN':
      case 'YIELD_CREDIT':
      case 'REIMBURSEMENT':
        addDelta(entry.date, entry.piggyBankId, amount);
        break;
      case 'WITHDRAWAL':
      case 'TRANSFER_OUT':
        addDelta(entry.date, entry.piggyBankId, amount.neg());
        break;
    }
  }

  const sortedDates = Array.from(dates).sort((a, b) => a.localeCompare(b));
  const firstDate = sortedDates[0] ?? effectiveAsOfDate;
  const latestEvaluation = evaluatePiggyBanks(state, effectiveAsOfDate);
  const poolUnallocatedYield = latestEvaluation.totalUnallocatedPoolYield;

  const balances = new Map<string, Decimal>(
    activeBanks.map((bank) => [bank.id, ZERO]),
  );
  const series: PiggyBankEvolutionPoint[] = [];
  const totalDays = Math.max(
    0,
    daysBetweenCivilDates(firstDate, effectiveAsOfDate),
  );

  for (let offset = 0; offset <= totalDays; offset++) {
    const currentDate = addDaysToCivilDate(firstDate, offset);
    const dayDeltas = deltasByDate.get(currentDate);
    if (dayDeltas) {
      for (const [bankId, delta] of dayDeltas.entries()) {
        balances.set(bankId, (balances.get(bankId) ?? ZERO).plus(delta));
      }
    }

    let personalBalance = ZERO;
    let investmentCashBalance = ZERO;
    const byPiggyBank: Record<string, DecimalString> = {};
    for (const bank of activeBanks) {
      const balance = balances.get(bank.id) ?? ZERO;
      byPiggyBank[bank.id] = toDecimalString(balance, 2);
      if (bank.scope === 'PERSONAL_GOAL') {
        personalBalance = personalBalance.plus(balance);
      } else {
        investmentCashBalance = investmentCashBalance.plus(balance);
      }
    }
    const consolidatedBalance = personalBalance
      .plus(investmentCashBalance)
      .plus(poolUnallocatedYield);

    series.push({
      date: currentDate,
      personalBalance,
      personalBalanceDecimalString: toDecimalString(personalBalance, 2),
      investmentCashBalance,
      investmentCashBalanceDecimalString: toDecimalString(
        investmentCashBalance,
        2,
      ),
      poolUnallocatedYield,
      poolUnallocatedYieldDecimalString: toDecimalString(
        poolUnallocatedYield,
        2,
      ),
      consolidatedBalance,
      consolidatedBalanceDecimalString: toDecimalString(
        consolidatedBalance,
        2,
      ),
      byPiggyBank,
    });
  }

  return series;
}
