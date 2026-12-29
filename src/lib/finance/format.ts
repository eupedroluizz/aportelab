/**
 * Pure decimal-based formatting helpers for financial quantities.
 * Zero float64 arithmetic; preserves up to 8 decimal places for CRYPTO assets.
 */

import type { AssetClass } from '@/lib/domain/types';
import { D, Decimal } from './decimal';

function formatIntegerWithDots(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Formats an asset quantity using exact Decimal arithmetic (pt-BR locale).
 * - For `CRYPTO`: preserves up to 8 decimal places, trimming superfluous
 *   trailing zeros (minimum 0 decimal places for whole numbers).
 * - For other asset classes: preserves up to 4 decimal places, trimming
 *   superfluous trailing zeros (minimum 0 decimal places for whole numbers).
 */
export function formatAssetQty(
  qty: string | Decimal,
  assetClass?: AssetClass,
): string {
  let dec: Decimal;
  try {
    dec = typeof qty === 'string' ? D(qty) : qty;
  } catch {
    return '0';
  }

  const maxDecimals = assetClass === 'CRYPTO' ? 8 : 4;
  const rounded = dec.toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP);
  if (rounded.isZero()) {
    return '0';
  }

  const isNegative = rounded.isNegative();
  const absFixed = rounded.abs().toFixed(maxDecimals);
  const [rawInt = '0', rawFrac = ''] = absFixed.split('.');
  const trimmedFrac = rawFrac.replace(/0+$/, '');
  const intFormatted = formatIntegerWithDots(rawInt);

  const formatted =
    trimmedFrac.length > 0 ? `${intFormatted},${trimmedFrac}` : intFormatted;
  return isNegative ? `−${formatted}` : formatted;
}
