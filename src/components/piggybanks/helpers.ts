import { D, Decimal, isValidCivilDate, roundDecimal, toDecimalString } from '@/lib/finance';
import {
  asCivilDate,
  asDecimalString,
  type CivilDate,
  type DecimalString,
} from '@/lib/domain/types';

/** Parses a pt-BR or dot-decimal user amount into a finite Decimal. */
export function parseMoneyInput(raw: string): Decimal | null {
  const trimmed = raw.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!trimmed) return null;
  let normalized: string;
  if (trimmed.includes(',') && trimmed.includes('.')) {
    normalized = trimmed.replace(/\./g, '').replace(',', '.');
  } else if (trimmed.includes(',')) {
    normalized = trimmed.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    normalized = trimmed.replace(/\./g, '');
  } else {
    normalized = trimmed;
  }
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  try {
    const value = D(normalized);
    return value.isFinite() ? value : null;
  } catch {
    return null;
  }
}

export function toMoneyDecimalString(value: Decimal): DecimalString {
  return toDecimalString(roundDecimal(value, 2), 2);
}

export function generateId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${randomPart}`.slice(0, 120);
}

export function parseCivilDateInput(raw: string): CivilDate | null {
  const trimmed = raw.trim();
  if (!isValidCivilDate(trimmed)) return null;
  return asCivilDate(trimmed);
}

export function positiveDecimalStringOrNull(raw: string): DecimalString | null {
  const parsed = parseMoneyInput(raw);
  if (parsed === null || parsed.lte(0)) return null;
  return toMoneyDecimalString(parsed);
}

export function nonNegativeDecimalStringOrNull(raw: string): DecimalString | null {
  const parsed = parseMoneyInput(raw);
  if (parsed === null || parsed.lt(0)) return null;
  return toMoneyDecimalString(parsed);
}

export { asDecimalString };
