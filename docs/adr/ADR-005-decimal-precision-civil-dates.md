# ADR-005: Exact Decimal Arithmetic (`decimal.js`), Civil Dates & 2026 Fiscal Rules (LC 224/2025)

- **Status:** Accepted
- **Date:** 2026-12-23
- **Deciders:** AporteLab Architecture

## Context

JavaScript's native `number` (IEEE 754 binary64) and `Date` types cause subtle, compounding defects in Brazilian portfolio accounting:

1. **Binary floating-point drift:** Operations like `0.1 + 0.2`, 6–8 decimal per-share dividend payouts (`R$ 0.02352941`), B3 fees (`~0.03%`), split/bonus cost allocations, and repeated partial exits accumulate rounding errors that leave non-zero residual cost basis (`fiscalCostBasis = 0.00000000000014`) after a full position exit.
2. **UTC off-by-one date bugs:** Constructing `new Date("2026-01-01")` interprets midnight UTC, which shifts to `2025-12-31 21:00` in `America/Sao_Paulo` (UTC-3). That shift misclassifies orders into the wrong tax month, breaks the R$ 20,000 monthly stock swing-trade exemption, and applies the wrong fiscal year tax rate on year boundaries.
3. **2026 Brazilian tax changes (LC nº 224/2025 & Lei nº 15.270/2025):**
   - Withholding tax (IRRF) on **JCP (*Juros sobre Capital Próprio*)** increased from **15%** (up to `2025-12-31`) to **17.5%** starting **`2026-01-01`** under Lei Complementar nº 224/2025.
   - Dividends above R$ 50,000/month per paying company became subject to 10% withholding under Lei nº 15.270/2025.

## Decision

1. **Zero `float64` in the finance engine (`src/lib/finance/decimal.ts`):**
   - Configure `decimal.js` globally with `precision: 20` and `rounding: Decimal.ROUND_HALF_UP`.
   - Represent all monetary values, quantities, prices, fees, and rates in schemas and JSON payloads as branded **`DecimalString`** (`DECIMAL_STRING_REGEX`), never JSON numbers.
   - Preserve full precision during intermediate state machine transitions; round to 2 decimal places (`roundMoney`, `ROUND_HALF_UP`) only for UI presentation, order cash settlement, and DARF tax summaries. Normalize `-0` to `"0"`.
2. **Pure Gregorian Civil Dates (`CivilDate` `"YYYY-MM-DD"`):**
   - Represent all business dates (orders, ex-dates, pay-dates, corporate actions, macro/history bars) as branded `"YYYY-MM-DD"` strings validated against actual Gregorian calendar lengths (rejecting impossible dates like `"2026-02-31"`).
   - Implement calendar arithmetic (`civilDateToEpochDay`, `epochDayToCivilDate`, `daysBetweenCivilDates`, `addDaysToCivilDate`, `addMonthsToCivilDate`) using **Howard Hinnant's pure integer algorithm** without touching `JS Date` timezones.
   - Resolve "today" explicitly in `America/Sao_Paulo` via `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })`.
3. **Date-Aware Fiscal Constants (`src/lib/domain/constants.ts`, `src/lib/finance/valuation.ts`, `tax.ts`):**
   - Implement `getJcpTaxRate(civilDate)`: returns `'0.15'` for dates `< '2026-01-01'` and `'0.175'` for dates `>= '2026-01-01'`.
   - Apply `getJcpTaxRate(payout.payDate)` inside Bazin net DPA computation (`computeNetPayoutPerUnit`) and dividend processing.
   - Encode 2026 tax constants (`STOCK_SWING_EXEMPTION_MONTHLY_BRL = '20000.00'`, `DIVIDEND_MONTHLY_EXEMPTION_PER_COMPANY_BRL = '50000.00'`, `DIVIDEND_EXCESS_WITHHOLDING_RATE = '0.10'`, `DARF_CODE = '6015'`, `DARF_MIN_AMOUNT = '10.00'`).

## Consequences

### Positive
- 100 fractional purchases followed by a full exit resolve to exact `fiscalCostBasis.equals(0)` (verified by unit and `fast-check` property-based tests).
- Identical calculation results whether executed in a browser in `America/Sao_Paulo`, a Vercel server in `UTC`, or a CI runner in any timezone.
- Historical 2025 JCP payouts and 2026+ JCP payouts coexist accurately in the same portfolio and 5-year Bazin average.

### Negative / Trade-offs
- Slightly higher verbosity (`D(a).plus(b)` instead of `a + b`) and string-based JSON schemas (`"12.80"` instead of `12.8`).
- Enforced cleanly by branded TypeScript types (`DecimalString`, `CivilDate`) and Zod regex schemas, preventing accidental regressions.

## Implementation Notes
- `src/lib/finance/decimal.ts`: `Decimal` configuration (`precision: 20`, `ROUND_HALF_UP`), `D()`, `toDecimalString()`, `roundMoney()`, `parseCivilDateParts()`, `civilDateToEpochDay()`, `daysBetweenCivilDates()`, `getTodayCivilDateSaoPaulo()`.
- `src/lib/domain/constants.ts`: `getJcpTaxRate()`, `JCP_TAX_RATE_PRE_2026 = '0.15'`, `JCP_TAX_RATE_2026_ONWARD = '0.175'`, `JCP_NEW_RATE_EFFECTIVE_DATE = '2026-01-01'`.
- `src/lib/finance/__tests__/position.test.ts`, `valuation.test.ts`, `tax.test.ts`: automated assertions covering exact decimal zeroing, leap years, UTC immunity, and the `2025-12-31` vs `2026-01-01` JCP boundary.
