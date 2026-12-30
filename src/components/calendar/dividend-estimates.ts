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
  civilDateToEpochDay,
  getTodayCivilDateSaoPaulo,
  isValidCivilDate,
  parseCivilDateParts,
} from '@/lib/finance/decimal';
import type { AssetClass, DividendEvent } from '@/lib/domain/types';

export type DividendEntryStatus = 'Confirmado' | 'Projetado';

export interface DividendCalendarEntry {
  /** Civil date "YYYY-MM-DD" of the payment (or projected payment). */
  date: string;
  /**
   * Optional ex-dividend civil date ("data-com" is the day before the ex-date;
   * the ex-date is the canonical date used by the "Por Data-Com" view).
   */
  exDate?: string;
  status: DividendEntryStatus;
  assetId: string;
  ticker: string;
  /** Asset class used by the calendar class filter (Todos / FIIs / Ações). */
  assetClass?: AssetClass;
  /** Decimal string of the amount (net for confirmed, estimate for projected). */
  amount: string;
  /** Currency of the amount: 'BRL' (default) or 'USD'. */
  currency?: 'BRL' | 'USD';
  /** Optional exchange rate to convert USD to BRL. */
  fxRateToBrl?: string;
}

/** Sunday-first weekday header with all 7 columns (DOM–SÁB). */
export const WEEKDAY_LABELS = [
  'DOM',
  'SEG',
  'TER',
  'QUA',
  'QUI',
  'SEX',
  'SÁB',
] as const;

export type WeekdayLabel = (typeof WEEKDAY_LABELS)[number];

export interface CalendarMonthGrid {
  /** Civil month key "YYYY-MM". */
  monthKey: string;
  year: number;
  /** 1..12 */
  month: number;
  daysInMonth: number;
  /** Sunday-first column index (0..6) of day 1; equals number of leading blanks. */
  leadingBlanks: number;
  firstWeekdayIndex: number;
  firstWeekdayLabel: WeekdayLabel;
  weekdayLabels: readonly WeekdayLabel[];
}

/**
 * Pure civil-calendar grid descriptor for a "YYYY-MM" month key.
 *
 * Uses integer epoch-day arithmetic only (never `new Date("YYYY-MM-DD")`):
 * 1970-01-01 was a Thursday (Sunday-first column 4), so the weekday column
 * of any civil date is `((civilDateToEpochDay(date) + 4) % 7 + 7) % 7`.
 */
export function getCalendarMonthGrid(
  monthKey: string,
): CalendarMonthGrid | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || month < 1 || month > 12) return null;
  const firstDate = `${monthKey}-01`;
  if (!isValidCivilDate(firstDate)) return null;

  const firstEpochDay = civilDateToEpochDay(firstDate);
  const leadingBlanks = (((firstEpochDay + 4) % 7) + 7) % 7;
  const nextMonthFirst = addMonthsToCivilDate(firstDate, 1);
  const daysInMonth = civilDateToEpochDay(nextMonthFirst) - firstEpochDay;
  const firstWeekdayLabel = WEEKDAY_LABELS[leadingBlanks] ?? 'DOM';

  return {
    monthKey,
    year,
    month,
    daysInMonth,
    leadingBlanks,
    firstWeekdayIndex: leadingBlanks,
    firstWeekdayLabel,
    weekdayLabels: WEEKDAY_LABELS,
  };
}

/** Sunday-first column (0..6) of a valid civil date. */
export function civilDateWeekdayColumn(date: string): number | null {
  if (!isValidCivilDate(date)) return null;
  return (((civilDateToEpochDay(date) + 4) % 7) + 7) % 7;
}

export type CalendarDateMode = 'payment' | 'exDate';
export type CalendarClassFilter = 'all' | 'fii' | 'stock';

export interface CalendarFilterOptions {
  /** "payment" groups by pay date; "exDate" groups by ex-date (data-com base). */
  mode?: CalendarDateMode;
  /** "all" (Todos) | "fii" (FIIs) | "stock" (Ações). */
  classFilter?: CalendarClassFilter;
}

/**
 * Effective date of an entry for the selected calendar mode. In "exDate"
 * mode entries without a valid ex-date fall back to the payment date so no
 * recorded payable is silently dropped.
 */
export function entryEffectiveDate(
  entry: DividendCalendarEntry,
  mode: CalendarDateMode = 'payment',
): string {
  if (mode === 'exDate' && entry.exDate && isValidCivilDate(entry.exDate)) {
    return entry.exDate;
  }
  return entry.date;
}

export function matchesClassFilter(
  entry: DividendCalendarEntry,
  classFilter: CalendarClassFilter,
): boolean {
  if (classFilter === 'all') return true;
  if (classFilter === 'fii') return entry.assetClass === 'FII';
  if (classFilter === 'stock') return entry.assetClass === 'STOCK';
  return true;
}

/** Filters entries by asset class only (date mode is applied when grouping). */
export function filterCalendarEntries(
  entries: ReadonlyArray<DividendCalendarEntry>,
  options: CalendarFilterOptions = {},
): DividendCalendarEntry[] {
  const classFilter = options.classFilter ?? 'all';
  return entries.filter((entry) => matchesClassFilter(entry, classFilter));
}

/**
 * Entries belonging to `monthKey` for the selected mode and class filter,
 * chronologically sorted by effective date then ticker.
 */
export function filterEntriesForMonth(
  entries: ReadonlyArray<DividendCalendarEntry>,
  monthKey: string,
  options: CalendarFilterOptions = {},
): DividendCalendarEntry[] {
  const mode = options.mode ?? 'payment';
  return filterCalendarEntries(entries, options)
    .filter((entry) => entryEffectiveDate(entry, mode).slice(0, 7) === monthKey)
    .slice()
    .sort((a, b) => {
      const byDate = entryEffectiveDate(a, mode).localeCompare(
        entryEffectiveDate(b, mode),
      );
      if (byDate !== 0) return byDate;
      return a.ticker.localeCompare(b.ticker);
    });
}

export interface CalendarTotals {
  confirmed: string;
  projected: string;
  total: string;
  count: number;
}

function safeAmount(value: string): Decimal | null {
  try {
    const amount = new Decimal(value);
    return amount.isFinite() ? amount : null;
  } catch {
    return null;
  }
}

function toMoneyString(value: Decimal): string {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/**
 * Calculates the display amount and currency for a dividend entry.
 * For USD entries with fxRateToBrl, returns the converted BRL amount.
 * For USD entries without fxRateToBrl, returns the original USD amount with USD flag.
 */
export function getDisplayAmount(
  entry: DividendCalendarEntry,
  defaultCurrency: 'BRL' | 'USD' = 'BRL',
): { amount: string; currency: 'BRL' | 'USD' } {
  const numeric = safeAmount(entry.amount);
  if (!numeric) {
    return { amount: '0.00', currency: defaultCurrency };
  }

  // If entry is in USD
  if (entry.currency === 'USD') {
    // If we have fxRateToBrl, convert to BRL
    if (entry.fxRateToBrl) {
      const fx = safeAmount(entry.fxRateToBrl);
      if (fx && fx.gt(0)) {
        return {
          amount: numeric.times(fx).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
          currency: 'BRL',
        };
      }
    }
    // No conversion rate available, display as USD
    return {
      amount: numeric.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      currency: 'USD',
    };
  }

  // Default to BRL
  return {
    amount: numeric.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    currency: 'BRL',
  };
}

/** Exact decimal totals for a set of entries (Confirmado + Projetado). */
export function summarizeEntries(
  entries: ReadonlyArray<DividendCalendarEntry>,
  targetCurrency?: 'BRL' | 'USD',
): CalendarTotals {
  let confirmed = new Decimal(0);
  let projected = new Decimal(0);

  const effectiveCurrency: 'BRL' | 'USD' =
    targetCurrency ??
    (entries.length > 0 && entries.every((e) => getDisplayAmount(e).currency === 'USD')
      ? 'USD'
      : 'BRL');

  for (const entry of entries) {
    const display = getDisplayAmount(entry);
    // Never sum raw USD into BRL totals when a USD entry lacks fxRateToBrl
    if (!targetCurrency && display.currency !== effectiveCurrency) continue;
    const amount = safeAmount(display.amount);
    if (!amount) continue;

    if (entry.status === 'Confirmado') confirmed = confirmed.plus(amount);
    else if (entry.status === 'Projetado') projected = projected.plus(amount);
  }

  return {
    confirmed: toMoneyString(confirmed),
    projected: toMoneyString(projected),
    total: toMoneyString(confirmed.plus(projected)),
    count: entries.length,
  };
}

export function summarizeMonth(
  entries: ReadonlyArray<DividendCalendarEntry>,
  monthKey: string,
  options: CalendarFilterOptions = {},
): CalendarTotals {
  return summarizeEntries(filterEntriesForMonth(entries, monthKey, options));
}

export interface CalendarMonthSummary extends CalendarTotals {
  monthKey: string;
  /** 1..12 */
  month: number;
}

/** 12 monthly summaries (jan..dez) for the selected year and filters. */
export function buildAnnualSummary(
  entries: ReadonlyArray<DividendCalendarEntry>,
  year: number,
  options: CalendarFilterOptions = {},
): CalendarMonthSummary[] {
  const rows: CalendarMonthSummary[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const monthKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    const totals = summarizeMonth(entries, monthKey, options);
    rows.push({ monthKey, month, ...totals });
  }
  return rows;
}

/** Sums the 12 monthly rows produced by `buildAnnualSummary`. */
export function summarizeAnnualRows(
  rows: ReadonlyArray<CalendarMonthSummary>,
): CalendarTotals {
  let confirmed = new Decimal(0);
  let projected = new Decimal(0);
  let count = 0;

  for (const row of rows) {
    confirmed = confirmed.plus(safeAmount(row.confirmed) ?? 0);
    projected = projected.plus(safeAmount(row.projected) ?? 0);
    count += row.count;
  }
  return {
    confirmed: toMoneyString(confirmed),
    projected: toMoneyString(projected),
    total: toMoneyString(confirmed.plus(projected)),
    count,
  };
}

/**
 * Monthly per-unit estimate derived from public 12-month dividend-per-share
 * data (`dpa12m / 12`). Used only as a fallback for FIIs without manually
 * recorded dividends in the last 12 months. Neutral mathematical reference.
 */
export function monthlyPerUnitFromPublicDpa(
  dpa12m: string | null | undefined,
): Decimal | null {
  if (!dpa12m) return null;
  const dpa = safeAmount(dpa12m);
  if (!dpa || !dpa.gt(0)) return null;
  return dpa.div(12);
}

/**
 * Exact monthly income estimate = quantity × per-unit monthly estimate,
 * rounded half-up to 2 decimal places. Returns null for invalid inputs.
 */
export function estimateMonthlyIncome(
  perUnitMonthly: Decimal | null | undefined,
  qty: string | number | null | undefined,
): Decimal | null {
  if (!perUnitMonthly || !perUnitMonthly.isFinite() || !perUnitMonthly.gt(0)) {
    return null;
  }
  if (qty === null || qty === undefined || qty === '') return null;
  try {
    const quantity = new Decimal(qty);
    if (!quantity.isFinite() || !quantity.gt(0)) return null;
    return quantity
      .times(perUnitMonthly)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  } catch {
    return null;
  }
}

/** Convenience wrapper: `qty × (dpa12m / 12)` with exact decimal math. */
export function estimateMonthlyIncomeFromPublicDpa(
  dpa12m: string | null | undefined,
  qty: string | number | null | undefined,
): Decimal | null {
  return estimateMonthlyIncome(monthlyPerUnitFromPublicDpa(dpa12m), qty);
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
  classOf?: (assetId: string) => AssetClass | undefined,
  currencyOf?: (assetId: string) => 'BRL' | 'USD' | undefined,
  fallbackUsdBrl?: string | null,
): DividendCalendarEntry[] {
  return dividends.map((dividend) => {
    const currency = dividend.currency ?? currencyOf?.(dividend.assetId);
    const fxRateToBrl =
      dividend.fxRateToBrl ?? (currency === 'USD' && fallbackUsdBrl ? fallbackUsdBrl : undefined);
    return {
      date: dividend.payDate,
      ...(dividend.exDate ? { exDate: dividend.exDate } : {}),
      status: 'Confirmado' as const,
      assetId: dividend.assetId,
      ticker: tickerOf(dividend.assetId),
      ...(classOf ? { assetClass: classOf(dividend.assetId) } : {}),
      amount: dividend.netAmount,
      ...(currency ? { currency } : {}),
      ...(fxRateToBrl ? { fxRateToBrl } : {}),
    };
  });
}

export interface ProjectedAssetInput {
  assetId: string;
  ticker: string;
  /** Current held quantity as a decimal string. */
  qty: string;
  dividends: ReadonlyArray<DividendEvent>;
  assetClass?: AssetClass;
  currency?: 'BRL' | 'USD';
  fxRateToBrl?: string;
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
        ...(input.assetClass ? { assetClass: input.assetClass } : {}),
        amount: amount.toFixed(2),
        ...(input.currency ? { currency: input.currency } : {}),
        ...(input.fxRateToBrl ? { fxRateToBrl: input.fxRateToBrl } : {}),
      });
    }
  }

  return projected;
}
