/**
 * Pure dividend estimation helpers for the Renda Clara calendar.
 *
 * CVM Res. 19/20 compliance: every projection is a neutral mathematical
 * estimate ("Estimativa matemática com base no histórico recente") and never
 * a recommendation or a guarantee of future income.
 */

import Decimal from 'decimal.js';

import {
  addMonthsToCivilDate,
  getTodayCivilDateSaoPaulo,
  isValidCivilDate,
  parseCivilDateParts,
} from '@/lib/finance/decimal';
import type { DividendEvent } from '@/lib/domain/types';

export type DividendEntryStatus = 'Confirmado' | 'Projetado';

export interface DividendCalendarEntry {
  /** Civil date "YYYY-MM-DD" of the payment (or projected payment). */
  date: string;
  status: DividendEntryStatus;
  assetId: string;
  ticker: string;
  /** Decimal string of the amount (net for confirmed, estimate for projected). */
  amount: string;
}

/**
 * Per-unit amount of a recorded dividend: `perUnitGross` when available,
 * otherwise `netAmount / qtyAtExDate`. Returns null when not derivable.
 */
export function dividendPerUnit(dividend: DividendEvent): Decimal | null {
  try {
    if (dividend.perUnitGross) {
      const perUnit = new Decimal(dividend.perUnitGross);
      if (perUnit.isFinite() && perUnit.gt(0)) return perUnit;
    }
    if (dividend.qtyAtExDate) {
      const qty = new Decimal(dividend.qtyAtExDate);
      if (qty.gt(0)) {
        const perUnit = new Decimal(dividend.netAmount).div(qty);
        if (perUnit.isFinite() && perUnit.gt(0)) return perUnit;
      }
    }
  } catch {
    // Malformed records are ignored; repository validation prevents them.
  }
  return null;
}

function medianDecimal(sorted: readonly Decimal[]): Decimal | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (!left || !right) return null;
  return left.plus(right).div(2);
}

/**
 * Median per-unit amount of dividends paid in the trailing 12-month window
 * ending at `asOf` (civil-date safe, exact decimal arithmetic).
 */
export function medianPerUnitLast12m(
  dividends: ReadonlyArray<DividendEvent>,
  asOf: string = getTodayCivilDateSaoPaulo(),
  months = 12,
): Decimal | null {
  if (!isValidCivilDate(asOf)) return null;
  const cutoff = addMonthsToCivilDate(asOf, -months);
  const values = dividends
    .filter((dividend) => dividend.payDate >= cutoff && dividend.payDate <= asOf)
    .map(dividendPerUnit)
    .filter((value): value is Decimal => value !== null)
    .sort((a, b) => a.comparedTo(b));
  return medianDecimal(values);
}

function medianDay(days: readonly number[]): number | null {
  if (days.length === 0) return null;
  const sorted = [...days].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return Math.round((left + right) / 2);
}

/**
 * Typical payment day-of-month derived from the most recent payment dates
 * (median of the last `limit` events). Integer calendar math only.
 */
export function typicalPayDay(
  dividends: ReadonlyArray<DividendEvent>,
  limit = 12,
): number | null {
  const recent = [...dividends]
    .sort((a, b) => b.payDate.localeCompare(a.payDate))
    .slice(0, limit);
  const days = recent
    .map((dividend) => parseCivilDateParts(dividend.payDate)?.day)
    .filter((day): day is number => typeof day === 'number');
  return medianDay(days);
}

/** Builds a valid civil date clamping `day` to the target month's length. */
function civilDateClamped(year: number, month: number, day: number): string {
  const monthPart = String(month).padStart(2, '0');
  const yearPart = String(year).padStart(4, '0');
  for (let candidate = Math.min(day, 31); candidate >= 1; candidate -= 1) {
    const date = `${yearPart}-${monthPart}-${String(candidate).padStart(2, '0')}`;
    if (isValidCivilDate(date)) return date;
  }
  return `${yearPart}-${monthPart}-01`;
}

/**
 * Next probable payment date based on the typical payment day of the recorded
 * history. Returns null when there is no usable history (caller should show a
 * neutral notice instead of a date).
 */
export function nextProbablePayDate(
  dividends: ReadonlyArray<DividendEvent>,
  asOf: string = getTodayCivilDateSaoPaulo(),
): string | null {
  if (!isValidCivilDate(asOf)) return null;
  const day = typicalPayDay(dividends);
  if (day === null) return null;
  const parts = parseCivilDateParts(asOf);
  if (!parts) return null;

  const currentMonthDate = civilDateClamped(parts.year, parts.month, day);
  if (currentMonthDate >= asOf) return currentMonthDate;

  const nextMonthFirst = addMonthsToCivilDate(
    `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-01`,
    1,
  );
  const nextParts = parseCivilDateParts(nextMonthFirst);
  if (!nextParts) return currentMonthDate;
  return civilDateClamped(nextParts.year, nextParts.month, day);
}

/** Maps recorded dividends onto confirmed calendar entries (net amounts). */
export function buildConfirmedEntries(
  dividends: ReadonlyArray<DividendEvent>,
  tickerOf: (assetId: string) => string,
): DividendCalendarEntry[] {
  return dividends.map((dividend) => ({
    date: dividend.payDate,
    status: 'Confirmado' as const,
    assetId: dividend.assetId,
    ticker: tickerOf(dividend.assetId),
    amount: dividend.netAmount,
  }));
}

export interface ProjectedAssetInput {
  assetId: string;
  ticker: string;
  /** Current held quantity as a decimal string. */
  qty: string;
  dividends: ReadonlyArray<DividendEvent>;
}

/**
 * Projects future monthly payments for each asset with dividend history:
 * `qty × median 12m per-unit`, placed on the typical payment day of each
 * future month (clamped to month length). Months with a confirmed payment
 * for the same asset are skipped, and dates before `asOf` are never emitted.
 */
export function buildProjectedEntries(
  inputs: ReadonlyArray<ProjectedAssetInput>,
  confirmed: ReadonlyArray<DividendCalendarEntry>,
  asOf: string = getTodayCivilDateSaoPaulo(),
  monthsAhead = 12,
): DividendCalendarEntry[] {
  if (!isValidCivilDate(asOf)) return [];
  const confirmedMonths = new Set(
    confirmed.map((entry) => `${entry.assetId}:${entry.date.slice(0, 7)}`),
  );
  const asOfParts = parseCivilDateParts(asOf);
  if (!asOfParts) return [];

  const projected: DividendCalendarEntry[] = [];

  for (const input of inputs) {
    const medianPerUnit = medianPerUnitLast12m(input.dividends, asOf);
    const typicalDay = typicalPayDay(input.dividends);
    if (!medianPerUnit || typicalDay === null) continue;

    let qty: Decimal;
    try {
      qty = new Decimal(input.qty);
    } catch {
      continue;
    }
    if (!qty.isFinite() || !qty.gt(0)) continue;

    const amount = qty
      .times(medianPerUnit)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!amount.gt(0)) continue;

    for (let offset = 0; offset < monthsAhead; offset += 1) {
      const totalMonths = asOfParts.year * 12 + (asOfParts.month - 1) + offset;
      const year = Math.floor(totalMonths / 12);
      const month = totalMonths - year * 12 + 1;
      const monthKey = `${year}-${String(month).padStart(2, '0')}`;
      if (confirmedMonths.has(`${input.assetId}:${monthKey}`)) continue;

      const date = civilDateClamped(year, month, typicalDay);
      if (date < asOf) continue;

      projected.push({
        date,
        status: 'Projetado',
        assetId: input.assetId,
        ticker: input.ticker,
        amount: amount.toFixed(2),
      });
    }
  }

  return projected;
}
