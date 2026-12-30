/**
 * Pure (non-React, non-DOM) money and quantity redaction helpers for Zen Mode
 * surfaces and AI Context Pack privacy (`relative_only`).
 */

/** Literal DOM masks — never derived from the real value. */
export const ZEN_CURRENCY_MASK = 'R$ •••••';
export const ZEN_USD_MASK = 'US$ •••••';
export const ZEN_REDACTED_TOKEN = '[Zen]';

const MONEY_TEXT_PATTERN = /R\$\s*[+-]?\s*\d[\d.,]*/g;
const US_MONEY_TEXT_PATTERN = /US\$\s*[+-]?\s*\d[\d.,]*/g;
const QUANTITY_NOTE_PATTERN = /\b\d[\d.,]*\s*cotas?\b/gi;

export interface RedactMoneyTextOptions {
  /** Replacement for `R$ <amount>` matches. Defaults to `ZEN_CURRENCY_MASK`. */
  currencyMask?: string;
  /** Replacement for `US$ <amount>` matches. Defaults to `ZEN_USD_MASK`. */
  usdMask?: string;
  /** Replacement for `<qty> cotas` matches. Defaults to `ZEN_REDACTED_TOKEN`. */
  quantityMask?: string;
}

/**
 * Redacts `R$`, `US$` amounts and share quantities embedded in free-form text
 * (notes, patch summaries, change logs, AI Context Pack untrusted notes).
 */
export function redactMoneyText(
  text: string,
  options: RedactMoneyTextOptions = {},
): string {
  const {
    currencyMask = ZEN_CURRENCY_MASK,
    usdMask = ZEN_USD_MASK,
    quantityMask = ZEN_REDACTED_TOKEN,
  } = options;

  return text
    .replace(US_MONEY_TEXT_PATTERN, usdMask)
    .replace(MONEY_TEXT_PATTERN, currencyMask)
    .replace(QUANTITY_NOTE_PATTERN, quantityMask);
}
