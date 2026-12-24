/**
 * Shared normalization helpers for market data providers.
 * Keeps all monetary/rate values as canonical DecimalString and all dates as CivilDate.
 */

import {
  asCivilDate,
  asDecimalString,
  type CivilDate,
  type DecimalString,
} from '@/lib/domain/types';

export const SAO_PAULO_TIMEZONE = 'America/Sao_Paulo';

/**
 * Formats a finite number as a canonical DecimalString without trailing zeros.
 * Returns null for null/undefined/NaN/Infinity.
 */
export function formatDecimal(
  value: number | null | undefined,
  maxDecimals = 6,
): DecimalString | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  let formatted = value.toFixed(maxDecimals);
  if (formatted.includes('.')) {
    formatted = formatted.replace(/0+$/, '').replace(/\.$/, '');
  }
  if (formatted === '-0' || formatted === '') {
    formatted = '0';
  }
  return asDecimalString(formatted);
}

/**
 * Formats a number that must produce a valid DecimalString, defaulting to "0".
 */
export function formatDecimalRequired(
  value: number | null | undefined,
  maxDecimals = 6,
): DecimalString {
  return formatDecimal(value, maxDecimals) ?? asDecimalString('0');
}

/**
 * Parses an upstream numeric string (dot or comma decimal separator) into DecimalString.
 */
export function parseDecimalInput(
  raw: unknown,
  maxDecimals = 6,
): DecimalString | null {
  if (typeof raw === 'number') {
    return formatDecimal(raw, maxDecimals);
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim().replace(',', '.');
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return null;
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  return formatDecimal(numeric, maxDecimals);
}

/**
 * Parses an upstream numeric string that must be present and valid.
 */
export function requireDecimalInput(
  raw: unknown,
  fieldName: string,
  maxDecimals = 6,
): DecimalString {
  const parsed = parseDecimalInput(raw, maxDecimals);
  if (parsed === null) {
    throw new Error(`Invalid decimal value for ${fieldName}`);
  }
  return parsed;
}

/**
 * Converts an instant to a CivilDate in America/Sao_Paulo (project canonical timezone).
 */
export function toCivilDate(
  date: Date,
  timeZone: string = SAO_PAULO_TIMEZONE,
): CivilDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error('Unable to resolve CivilDate');
  }
  return asCivilDate(`${year}-${month}-${day}`);
}

export function todayCivilDate(now: Date = new Date()): CivilDate {
  return toCivilDate(now);
}

export function isCivilDate(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value);
}

function parseCivilDateUtc(civilDate: string): Date {
  if (!isCivilDate(civilDate)) {
    throw new Error(`Invalid CivilDate: ${civilDate}`);
  }
  const [year, month, day] = civilDate.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(Date.UTC(year, month - 1, day));
}

function formatUtcDate(date: Date): CivilDate {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return asCivilDate(`${year}-${month}-${day}`);
}

export function shiftCivilDate(civilDate: string, days: number): CivilDate {
  const date = parseCivilDateUtc(civilDate);
  date.setUTCDate(date.getUTCDate() + days);
  return formatUtcDate(date);
}

/**
 * Adds whole years, clamping Feb 29 to Feb 28 on non-leap target years.
 */
export function addCivilYears(civilDate: string, years: number): CivilDate {
  const date = parseCivilDateUtc(civilDate);
  const originalMonth = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + years);
  if (date.getUTCMonth() !== originalMonth) {
    date.setUTCDate(0);
  }
  return formatUtcDate(date);
}

/**
 * Parses BCB SGS `dd/MM/yyyy` dates into canonical CivilDate `YYYY-MM-DD`.
 */
export function parseBcbDate(raw: string): CivilDate {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid BCB date: ${raw}`);
  }
  const [, day, month, year] = match as unknown as [string, string, string, string];
  const iso = `${year}-${month}-${day}`;
  const yearNum = Number(year);
  const monthNum = Number(month);
  const dayNum = Number(day);
  const check = new Date(Date.UTC(yearNum, monthNum - 1, dayNum));
  if (
    !isCivilDate(iso) ||
    check.getUTCFullYear() !== yearNum ||
    check.getUTCMonth() !== monthNum - 1 ||
    check.getUTCDate() !== dayNum
  ) {
    throw new Error(`Invalid BCB date: ${raw}`);
  }
  return asCivilDate(iso);
}

/**
 * Formats canonical CivilDate `YYYY-MM-DD` into BCB SGS `dd/MM/yyyy`.
 */
export function formatBcbDate(civilDate: string): string {
  if (!isCivilDate(civilDate)) {
    throw new Error(`Invalid CivilDate: ${civilDate}`);
  }
  const [year, month, day] = civilDate.split('-') as [string, string, string];
  return `${day}/${month}/${year}`;
}
