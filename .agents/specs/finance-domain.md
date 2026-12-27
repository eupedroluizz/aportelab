# Spec: Finance Domain & Calculation Engine

Reference specification for `src/lib/domain/` and `src/lib/finance/`.

## 1. Numeric Precision & Civil Dates
- **Engine:** `decimal.js` configured globally in `src/lib/finance/decimal.ts` with `precision: 20` and `rounding: Decimal.ROUND_HALF_UP`.
- **Wire / Storage Format:** Branded `DecimalString` (`"12.80"`, `"0.02352941"`). Rounding to 2 decimals happens only at UI formatting, cash order settlement, and DARF output.
- **Civil Dates:** Branded `CivilDate` (`"YYYY-MM-DD"`), parsed and manipulated via Howard Hinnant's integer epoch-day algorithm (`civilDateToEpochDay`, `epochDayToCivilDate`) with `America/Sao_Paulo` reference (`getTodayCivilDateSaoPaulo`).

## 2. Agnostic Domain Model (`src/lib/domain/schemas.ts`)
- **`Portfolio`**: `id`, `name`, `goalMode` (`'fixed_cycle' | 'percentage'`), `cycleTargetAmount?`, `toleranceBandPct` (default `'3'`), `currency: 'BRL'`.
- **`AssetConfig`**: stable `id` (`AssetId`), `ticker`, `tickerHistory[]`, `assetClass` (`STOCK`, `FII`, `ETF`, `BDR`, `FIXED_INCOME`, `INTERNATIONAL`, `CRYPTO`), `status` (`'portfolio' | 'watchlist'`), `valuationProfile`, `valuationRule`, `targetWeightPct`, `targetFixedAmount?`, `priorityOrder?`, `phaseGroup?`, `manualOverrides?`, `thesisNotes?`.
- **`CashLedgerEntry`**: `DEPOSIT`, `DIVIDEND_CREDIT`, `BUY_DEBIT`, `SELL_CREDIT`, `WITHDRAWAL`.
- **`ContributionSession`**: links `newCashInjected`, `cashDelta`, `orderIds[]` (`0..N`), and `challengeCellIds[]` (`0..N`) cleanly without double-counting Caixinha balances.
- **`Order`**: `BUY`, `SELL`, `SUBSCRIPTION`, with `qty`, `unitPrice`, `fees`, `isEstimatedPrice`, `fundedBy` (`NEW_CASH`, `CASH_BALANCE`, `MIXED`).
- **`CorporateAction`**: `SPLIT`, `REVERSE_SPLIT`, `BONUS`, `AMORTIZATION`, `TICKER_CHANGE`.
- **`DividendEvent`**: `DIVIDEND`, `JCP`, `FII_YIELD`, separating `grossAmount`, `withholdingTax`, `netAmount`, `taxRate`.
- **`SavingsChallenge`**: optional module (`60_aportes`, `52_semanas`, `custom`) with `enforceFloorRule` and cell states (`OPEN` / `COMPLETED`).

## 3. Chronological Position State Machine (`src/lib/finance/position.ts`)
Deterministic ordering per `assetId`: `(date, EVENT_PRIORITY, sequence)` where `CORPORATE_ACTION=1`, `BUY/SUBSCRIPTION=2`, `SELL=3`, `DIVIDEND/AMORTIZATION=4`.
- **Buy / Subscription:** `qty' = qty + q`, `cost' = cost + (q * p + fees)`, `pm' = cost' / qty'`.
- **Partial Sell:** validates `q <= qty`; `costOut = q * pm`, `realizedPnL += (q * p - fees) - costOut`, `qty' = qty - q`, `cost' = cost - costOut`, `pm` unchanged.
- **Full Exit (`q === qty`):** `qty' = 0`, `cost' = 0`, `pm' = 0`.
- **Split (`factor > 1`):** `qty' = qty * factor`, `cost` unchanged, `pm' = pm / factor`.
- **Reverse Split (`factor < 1`):** integer `qty' = floor(qty * factor)`; fractional cost `cost * (frac / theoreticalQty)` is carved out for auction reconciliation.
- **Bonus:** `bonusQty = floor(qty * factor)`, adds `bonusQty * attributedUnitCost` to `fiscalCostBasis` only (not `netExternalCashFlow`).
- **Amortization:** reduces `fiscalCostBasis` up to zero; excess above cost is tracked as 20% taxable gain. Never counted in DY/YoC/Magic Number.
- **Ticker Change:** preserves `assetId`, `qty`, and `fiscalCostBasis` under `tickerHistory`.

## 4. Valuation Criteria (`src/lib/finance/valuation.ts`)
- **Bazin:** `netDpaBase / (targetDyPct / 100)`. JCP net factor uses LC 224/2025 (`0.85` up to `2025-12-31`, `0.825` from `2026-01-01`). Default basis `AVG_5Y` with fallback to `TTM_12M`; flags `extraordinaryDividendWarning` when `TTM_12M > 1.5 * AVG_5Y`. Disabled for `STOCK_GROWTH`, `ETF_ACCUMULATION`, `GENERIC_DCA`.
- **Graham:** `sqrt(22.5 * lpa * vpa)` for `STOCK_DIVIDEND` stocks only. Mandatory pre-check `lpa <= 0 || vpa <= 0 -> NON_POSITIVE_FUNDAMENTALS`. Flags `splitDistortionWarning` if `|(price/lpa)/trailingPE - 1| > 0.15` and `bankHoldingCaveat` for financial/holding sectors.
- **Dynamic P/VP:** prioritizes manual `vpReference`, then CVM `vpPerShare` (with `dataBaseVP`), then `vpa`/`bookValue`. Rejects `vp <= 0` (`NON_POSITIVE_VP`).
- **Magic Number:** FIIs use 12-month median monthly yield (when >= 6 months; average fallback otherwise, excluding amortizations); dividend stocks use `netDpa12m / 12` (labeled monthly equivalent); accumulation ETFs / growth stocks / non-positive yields return `null`.
- **Status vs. User Criteria:** `BELOW_CEILING`, `NEAR_CEILING` (default 5% proximity band), `ABOVE_CEILING`, `DCA_NEUTRAL`, `INSUFFICIENT_DATA`.

## 5. Returns, Benchmarks, Simulator & Tax (2026)
- **TWR (`computeTWR`):** start-of-day cash flow quota method; freezes daily return to `0` when `prevEndValue + cf <= 0`.
- **MWR / XIRR (`computeXIRR`):** bracket search in `[-0.9999, 100.0]` + Brent's method (`1e-7`, 100 iterations); enforces `horizonDays >= 30`.
- **Real Return & Benchmarks (`src/lib/finance/returns.ts`):** Fisher equation `(1 + r_nom) / (1 + ipca) - 1` with frozen-month flag for unpublished current-month IPCA; CDI Base 100 compounding BCB SGS `12` (`1 + dailyPct / 100`).
- **Rebalance Simulator (`src/lib/finance/simulator.ts`):** greedy allocation respecting `phaseGroup`, `priorityOrder`, user valuation limits (`PAUSED_BY_USER_LIMIT`), fee buffer (`0.0005`), non-zero share counts, and challenge floor rule (`sum(cells) <= newCashInjected`).
- **Tax Rules (`src/lib/finance/tax.ts`):** 2026 Brazilian brackets — stock swing `<= R$ 20,000/mo` exempt without consuming accumulated losses (Bucket 1 shared with ETFs); Day Trade `20%` (Bucket 2 isolated); FIIs `20%` (Bucket 3 isolated); DARF code `6015` minimum `R$ 10.00` carry-forward; dividends `> R$ 50,000/mo` per company `10%` withholding (Lei nº 15.270/2025); JCP `17.5%` (LC nº 224/2025).
