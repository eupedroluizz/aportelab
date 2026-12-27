/**
 * FROZEN CONTRACT (Wave 0) — Only the Coordinator may modify this file.
 * Domain constants, B3/BCB allowlists, fiscal rules (2026), and validation patterns.
 */

export const APP_NAME = 'aportelab' as const;
export const SCHEMA_VERSION = 4 as const;
export const SUPPORTED_SCHEMA_VERSIONS = [1, 2, 3, 4] as const;
export const PATCH_KIND = 'aportelab.patch' as const;
export const DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID = 'default-investment-cash' as const;

export const MAX_PATCH_OPERATIONS = 100 as const;
export const MAX_BATCH_QUOTES_TICKERS = 15 as const;

export const MARKET_FETCH_TIMEOUT_MS = 5000 as const;
export const BCB_MAX_WINDOW_YEARS = 10 as const;
export const MIN_XIRR_HORIZON_DAYS = 30 as const;

export const DEFAULT_TOLERANCE_BAND_PCT = '3' as const;
export const DEFAULT_PROXIMITY_BAND_PCT = '5' as const;
export const DEFAULT_FEE_BUFFER_PCT = '0.0005' as const;

export const EXTRAORDINARY_DIVIDEND_RATIO = '1.5' as const;
export const SPLIT_SANITY_CHECK_TOLERANCE = '0.15' as const;

/**
 * Fiscal constants — Brazilian tax rules (updated for 2026: LC nº 224/2025 & Lei nº 15.270/2025).
 */
export const JCP_TAX_RATE_PRE_2026 = '0.15' as const;
export const JCP_TAX_RATE_2026_ONWARD = '0.175' as const;
export const JCP_NEW_RATE_EFFECTIVE_DATE = '2026-01-01' as const;

export const TAX_RATE_STOCK_SWING = '0.15' as const;
export const TAX_RATE_DAY_TRADE = '0.20' as const;
export const TAX_RATE_FII = '0.20' as const;
export const TAX_RATE_ETF_SWING = '0.15' as const;

export const STOCK_SWING_EXEMPTION_MONTHLY_BRL = '20000.00' as const;
export const DIVIDEND_MONTHLY_EXEMPTION_PER_COMPANY_BRL = '50000.00' as const;
export const DIVIDEND_EXCESS_WITHHOLDING_RATE = '0.10' as const;
export const DARF_CODE = '6015' as const;
export const DARF_CRYPTO_CODE = '4600' as const;
export const DARF_MIN_AMOUNT = '10.00' as const;
export const CRYPTO_BR_EXEMPTION_MONTHLY_BRL = '35000' as const;
export const TAX_RATE_CRYPTO_BR = '0.15' as const;
export const OFFSHORE_ANNUAL_TAX_RATE = '0.15' as const;

/**
 * Returns the legal IRRF rate for JCP based on Civil Date ("YYYY-MM-DD").
 * LC nº 224/2025: 15% up to 2025-12-31; 17.5% from 2026-01-01 onward.
 */
export function getJcpTaxRate(civilDate: string): '0.15' | '0.175' {
  return civilDate >= JCP_NEW_RATE_EFFECTIVE_DATE
    ? JCP_TAX_RATE_2026_ONWARD
    : JCP_TAX_RATE_PRE_2026;
}

/**
 * Validation regular expressions.
 */
export const B3_TICKER_REGEX = /^[A-Z][A-Z0-9]{3}(3|4|5|6|11|31|32|33|34|35|39)F?$/;
export const GLOBAL_TICKER_REGEX = /^[A-Z0-9][A-Z0-9.-]{0,14}$/;
export const SAFE_ENTITY_ID_REGEX = /^[a-zA-Z0-9._-]+$/;
export const CIVIL_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const YEAR_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DECIMAL_STRING_REGEX = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
export const NON_NEGATIVE_DECIMAL_STRING_REGEX = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
export const POSITIVE_DECIMAL_STRING_REGEX = /^(?:0*[1-9]\d*(?:\.\d+)?|0*\.0*[1-9]\d*)$/;
export const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Closed allowlists for external API routes (anti-SSRF & canonical caching).
 */
export const BCB_ALLOWED_SERIES = ['432', '4389', '12', '433', '1'] as const;
export type BcbAllowedSeries = (typeof BCB_ALLOWED_SERIES)[number];

export const MACRO_ALLOWED_INDICES = ['IBOV', 'IFIX', 'SP500', 'USDBRL'] as const;
export type MacroAllowedIndex = (typeof MACRO_ALLOWED_INDICES)[number];

/**
 * Deterministic event processing priority within the same Civil Date.
 * Spec: CORPORATE_ACTION -> BUY/SUBSCRIPTION -> SELL -> DIVIDEND/AMORTIZATION
 */
export const EVENT_PRIORITY = {
  CORPORATE_ACTION: 1,
  BUY: 2,
  SUBSCRIPTION: 2,
  SELL: 3,
  DIVIDEND: 4,
  AMORTIZATION: 4,
} as const;

/**
 * Local-First persistence & cross-tab sync identifiers.
 */
export const DB_NAMES = {
  USER: 'aportelab_user_db',
  DEMO: 'aportelab_demo_db',
} as const;

export const LOCAL_STORAGE_KEYS = {
  THEME: 'aportelab-theme',
  ZEN_MODE: 'aportelab-zen-mode',
  FILTERS: 'aportelab-ui-filters',
} as const;

export const BROADCAST_CHANNEL_NAME = 'aportelab-sync' as const;

export const BACKUP_REMINDER_THRESHOLDS = {
  MAX_UNEXPORTED_MUTATIONS: 3,
  MAX_DAYS_WITHOUT_BACKUP: 14,
} as const;

/**
 * Normalizes a ticker to uppercase, trimming whitespace and stripping the
 * trailing B3 fractional market suffix ("F") when applicable (e.g. ITSA4F -> ITSA4).
 */
export function normalizeB3Ticker(raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  if (B3_TICKER_REGEX.test(cleaned) && cleaned.endsWith('F')) {
    return cleaned.slice(0, -1);
  }
  return cleaned;
}
