import { DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID } from './constants';
import type { PiggyBank } from './types';

/**
 * Resolves the canonical active default `INVESTMENT_CASH` piggy bank ID.
 * Falls back to `DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID` when none is found.
 */
export function resolveDefaultInvestmentCashId(
  piggyBanks?: ReadonlyArray<
    | Pick<PiggyBank, 'id' | 'scope' | 'isDefaultInvestmentCash' | 'archived'>
    | Record<string, unknown>
  >,
): string {
  if (Array.isArray(piggyBanks)) {
    const match = piggyBanks.find(
      (pb) =>
        pb &&
        typeof pb === 'object' &&
        pb.scope === 'INVESTMENT_CASH' &&
        pb.isDefaultInvestmentCash === true &&
        !pb.archived &&
        typeof pb.id === 'string' &&
        pb.id.length > 0,
    );
    if (match && typeof match.id === 'string') {
      return match.id;
    }
  }
  return DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID;
}
