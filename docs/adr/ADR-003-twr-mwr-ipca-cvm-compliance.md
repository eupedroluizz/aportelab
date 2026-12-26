# ADR-003: TWR vs. MWR (XIRR Brent), Real Return (IPCA Fisher) & CVM Res. 19/20 Compliance

- **Status:** Accepted
- **Date:** 2026-12-23
- **Deciders:** AporteLab Architecture

## Context

Small, actively funded retail portfolios experience large percentage cash inflows (for example, adding R$ 50 to a R$ 10 balance). Naïve return formulas fail dramatically in these conditions:
- Simple `(Equity - Contributions) / Contributions` distorts performance when large deposits happen right before or after market moves.
- Naïve Newton-Raphson XIRR implementations frequently diverge, oscillate, or produce `NaN` on alternating cash flows or short horizons (e.g., annualizing a 5-day +2% move into an absurd multi-thousand-percent rate).
- Comparing nominal BRL returns without inflation context misleads long-term investors, while monthly IPCA is released by IBGE with a ~10-day lag after month-end.
- In Brazil, **CVM Resolutions nº 19/2020 and nº 20/2021** strictly regulate securities consultancy and investment analysis. Presenting valuation formulas as buy/sell recommendations ("COMPRE", "Barato", "Oportunidade") crosses regulatory boundaries for an open-source tool.

## Decision

1. **Separate Time-Weighted Return (TWR) from Money-Weighted Return (MWR / XIRR) (`src/lib/finance/returns.ts`):**
   - **TWR (`computeTWR`):** Implement the **Quota Method** (start-of-day external cash flow convention):
     `r_t = (V_t - V_{t-1} - CF_t) / (V_{t-1} + CF_t)`, updating `quota_t = quota_{t-1} * (1 + r_t)` starting at Base 100. If `V_{t-1} + CF_t <= 0` (zeroed portfolio), freeze `r_t = 0` to prevent division by zero or `NaN`.
   - **MWR / XIRR (`computeXIRR`):** Solve `sum(CF_i / (1 + r)^((d_i - d_0)/365)) = 0` in exact `decimal.js` arithmetic using a deterministic **bracket search across `[-0.9999, 100.0]`** followed by **Brent's method** (`tolerance = 1e-7`, `maxIterations = 100`).
   - **Minimum 30-day horizon guard (`MIN_XIRR_HORIZON_DAYS = 30`):** When `horizonDays < 30`, suppress `annualizedRate` (`null`, `reason: 'HORIZON_UNDER_30_DAYS'`) and return `simpleReturn` instead, preventing misleading annualized extrapolations.
2. **Real Return (Fisher Equation) & Benchmark Normalization:**
   - Compute real return strictly via **Fisher's equation** (`computeRealReturnFisher`): `(1 + r_nominal) / (1 + ipca_accumulated) - 1` (never simplistic subtraction `r_nominal - ipca`).
   - Compound monthly IPCA (`BCB SGS 433`) geometrically (`accumulateIpcaSeries`). When `asOfDate` falls in a month not yet published by IBGE, freeze at the last official month and return `isCurrentMonthFrozen: true` with `officialUntilLabel` (`MM/YYYY`).
   - Compound daily CDI (`BCB SGS 12`, `% per business day`) geometrically into a Base 100 curve (`computeCdiBase100`) starting on the first business day after the initial contribution.
3. **Zero Double-Counting Accounting Identity:**
   - Track `netExternalCashFlow` strictly from `DEPOSIT` minus `WITHDRAWAL` (reinvested dividends transit `DIVIDEND_CREDIT -> BUY_DEBIT` without inflating external capital). Global return is always `(totalMarketValue + cashBalance) - netExternalCashFlow`.
4. **CVM Res. 19/2020 & 20/2021 Compliance by Design:**
   - All valuation rules (Bazin, Graham, P/VP, P/L, Manual Ceiling, DCA) compare market prices strictly against **user-configured criteria** (`BELOW_CEILING`, `NEAR_CEILING`, `ABOVE_CEILING`, `DCA_NEUTRAL`, `INSUFFICIENT_DATA`).
   - Prohibit imperative or editorial copy (*"COMPRE"*, *"VENDA"*, *"Barato"*, *"Caro"*, *"Recomendado"*) across UI, docs, and AI prompts.
   - Render a permanent discreet educational disclaimer (`<CvmFooter />`) on every page and in `public/llms.txt`.

## Consequences

### Positive
- TWR isolates portfolio selection performance from deposit timing, while XIRR accurately measures investor-experienced return over >= 30-day horizons without Newton-Raphson divergence.
- Real return math is exact and transparent about IBGE publication lag.
- Clear regulatory separation: the software is unambiguously an educational, self-configured calculation tool rather than a regulated advisory service.

### Negative / Trade-offs
- Brent's method in `decimal.js` is more code than a float64 Newton-Raphson loop, but runs in milliseconds and guarantees convergence inside any sign-changing bracket.
- Users with portfolios younger than 30 days see simple period return instead of annualized XIRR (intentional guardrail).

## Implementation Notes
- `src/lib/finance/returns.ts`: `computeTWR`, `computeXIRR`, `computeRealReturnFisher`, `accumulateIpcaSeries`, `computeCdiBase100`, `computePortfolioGlobalReturn`.
- `src/lib/finance/valuation.ts`: neutral `ValuationStatus` enum and `evaluateAssetValuation`.
- `src/components/layout/CvmFooter.tsx`: permanent CVM Res. 19/2020 & 20/2021 footer.
- `src/lib/finance/__tests__/performance.test.ts`: covers TWR large-inflow invariance, zero-balance freeze, XIRR < 30d suppression, Brent convergence, Fisher real return, frozen IPCA month, CDI Base 100, and zero dividend double-counting.
