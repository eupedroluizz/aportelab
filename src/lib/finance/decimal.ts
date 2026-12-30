/**
 * Exact decimal arithmetic & timezone-safe Civil Date utilities.
 * Zero IEEE 754 float64 arithmetic for financial values.
 */

import Decimal from 'decimal.js';
import { CIVIL_DATE_REGEX } from '@/lib/domain/constants';
import {
  asCivilDate,
  asDecimalString,
  type CivilDate,
  type DecimalString,
} from '@/lib/domain/types';

Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export { Decimal };

export type DecimalInput = Decimal | string | number;

/** Branded monetary amount in Brazilian Reais (BRL). */
export type BrlAmount = DecimalString & { readonly __currency: 'BRL' };

/** Branded monetary amount in US Dollars (USD). */
export type UsdAmount = DecimalString & { readonly __currency: 'USD' };

export function asBrlAmount(value: string): BrlAmount {
  return asDecimalString(value) as BrlAmount;
}

export function asUsdAmount(value: string): UsdAmount {
  return asDecimalString(value) as UsdAmount;
}

/**
 * Pure USD -> BRL currency conversion using Decimal arithmetic.
 * Rejects non-positive exchange rates (`fxRateToBrl <= 0`).
 */
export function convertUsdToBrl(
  usd: UsdAmount,
  fxRateToBrl: DecimalInput,
): BrlAmount {
  const fx = D(fxRateToBrl);
  if (fx.lte(ZERO)) {
    throw new RangeError(`Invalid FX rate to BRL (must be > 0): ${fx.toString()}`);
  }
  return toDecimalString(D(usd).mul(fx)) as BrlAmount;
}

/**
 * Converts a Decimal, decimal string, or number into a configured Decimal instance.
 * Throws if the value is NaN or non-finite.
 */
export function D(value: DecimalInput): Decimal {
  const result = value instanceof Decimal ? value : new Decimal(value);
  if (!result.isFinite()) {
    throw new RangeError(`Invalid non-finite decimal value: ${String(value)}`);
  }
  return result;
}

export const ZERO: Decimal = D(0);
export const ONE: Decimal = D(1);
export const HUNDRED: Decimal = D(100);

/**
 * Serializes a Decimal into a branded DecimalString without scientific notation.
 * Normalizes negative zero ("-0") to "0".
 */
export function toDecimalString(d: Decimal, decimals?: number): DecimalString {
  if (!d.isFinite()) {
    throw new RangeError(`Cannot serialize non-finite Decimal: ${d.toString()}`);
  }
  if (decimals !== undefined) {
    const rounded = d.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
    if (rounded.isZero()) {
      return asDecimalString(ZERO.toFixed(decimals));
    }
    return asDecimalString(rounded.toFixed(decimals));
  }
  if (d.isZero()) {
    return asDecimalString('0');
  }
  return asDecimalString(d.toFixed());
}

/**
 * Rounds a monetary Decimal to 2 decimal places using ROUND_HALF_UP.
 */
export function roundMoney(d: Decimal): DecimalString {
  return toDecimalString(d, 2);
}

/**
 * Rounds a Decimal to the requested number of decimal places using ROUND_HALF_UP.
 */
export function roundDecimal(d: Decimal, decimals: number): Decimal {
  const rounded = d.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  return rounded.isZero() ? ZERO : rounded;
}

export function maxDecimal(a: Decimal, b: Decimal): Decimal {
  return a.gte(b) ? a : b;
}

export function minDecimal(a: Decimal, b: Decimal): Decimal {
  return a.lte(b) ? a : b;
}

export function clampMinZero(d: Decimal): Decimal {
  return d.isNegative() ? ZERO : d;
}

export interface CivilDateParts {
  year: number;
  month: number;
  day: number;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Parses a YYYY-MM-DD Civil Date string into numeric components without touching JS Date.
 */
export function parseCivilDateParts(date: string): CivilDateParts | null {
  if (!CIVIL_DATE_REGEX.test(date)) {
    return null;
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return { year, month, day };
}

/**
 * Validates whether a string is a real Gregorian Civil Date ("YYYY-MM-DD").
 */
export function isValidCivilDate(date: string): date is CivilDate {
  return parseCivilDateParts(date) !== null;
}

/**
 * Converts a Gregorian Civil Date into days since 1970-01-01 using pure integer calendar math
 * (Howard Hinnant's algorithm). Immune to UTC/local timezone shifts.
 */
export function civilDateToEpochDay(date: CivilDate | string): number {
  const parts = parseCivilDateParts(date);
  if (!parts) {
    throw new RangeError(`Invalid CivilDate: "${date}"`);
  }
  const y = parts.year - (parts.month <= 2 ? 1 : 0);
  const era = Math.floor(y >= 0 ? y / 400 : (y - 399) / 400);
  const yoe = y - era * 400; // [0, 399]
  const mp = parts.month + (parts.month > 2 ? -3 : 9); // [0, 11]
  const doy = Math.floor((153 * mp + 2) / 5) + parts.day - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; // [0, 146096]
  return era * 146097 + doe - 719468;
}

/**
 * Converts days since 1970-01-01 back into a YYYY-MM-DD Civil Date string.
 */
export function epochDayToCivilDate(epochDay: number): CivilDate {
  const z = epochDay + 719468;
  const era = Math.floor(z >= 0 ? z / 146097 : (z - 146096) / 146097);
  const doe = z - era * 146097; // [0, 146096]
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  const year = y + (month <= 2 ? 1 : 0);
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return asCivilDate(`${yyyy}-${mm}-${dd}`);
}

/**
 * Returns the exact number of calendar days between two Civil Dates (`end - start`).
 */
export function daysBetweenCivilDates(
  start: CivilDate | string,
  end: CivilDate | string,
): number {
  return civilDateToEpochDay(end) - civilDateToEpochDay(start);
}

/**
 * Adds a signed integer number of days to a Civil Date.
 */
export function addDaysToCivilDate(
  date: CivilDate | string,
  deltaDays: number,
): CivilDate {
  return epochDayToCivilDate(civilDateToEpochDay(date) + deltaDays);
}

/**
 * Adds a signed integer number of calendar months to a Civil Date,
 * clamping the day to the target month's length (e.g. 2024-02-29 - 12m -> 2023-02-28).
 */
export function addMonthsToCivilDate(
  date: CivilDate | string,
  deltaMonths: number,
): CivilDate {
  const parts = parseCivilDateParts(date);
  if (!parts) {
    throw new RangeError(`Invalid CivilDate: "${date}"`);
  }
  const totalMonths = parts.year * 12 + (parts.month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths - targetYear * 12 + 1;
  const targetDay = Math.min(parts.day, daysInMonth(targetYear, targetMonth));
  const yyyy = String(targetYear).padStart(4, '0');
  const mm = String(targetMonth).padStart(2, '0');
  const dd = String(targetDay).padStart(2, '0');
  return asCivilDate(`${yyyy}-${mm}-${dd}`);
}

/**
 * Lexicographically compares two Civil Dates ("YYYY-MM-DD").
 */
export function compareCivilDates(
  a: CivilDate | string,
  b: CivilDate | string,
): -1 | 0 | 1 {
  if (!isValidCivilDate(a)) {
    throw new RangeError(`Invalid CivilDate: "${a}"`);
  }
  if (!isValidCivilDate(b)) {
    throw new RangeError(`Invalid CivilDate: "${b}"`);
  }
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Extracts "YYYY-MM" from a Civil Date string.
 */
export function getCivilDateMonth(date: CivilDate | string): string {
  if (!isValidCivilDate(date)) {
    throw new RangeError(`Invalid CivilDate: "${date}"`);
  }
  return date.slice(0, 7);
}

/**
 * Returns today's Civil Date in America/Sao_Paulo timezone.
 */
export function getTodayCivilDateSaoPaulo(nowMs: number = Date.now()): CivilDate {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return asCivilDate(formatter.format(new Date(nowMs)));
}
