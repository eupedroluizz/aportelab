# Finance Domain Rules (`.agents/rules/finance-domain.md`)

Enforceable engineering rules for all code touching `src/lib/domain/**`, `src/lib/finance/**`, `src/lib/ai/**`, and portfolio UI components.

## 1. Exact Decimal Arithmetic
- **NEVER** use native JS `number` (IEEE 754 `float64`) for monetary arithmetic, share quantities, unit prices, fees, dividends, taxes, or average prices in `src/lib/finance/**`.
- Always use `decimal.js` via `src/lib/finance/decimal.ts` (`precision: 20`, `rounding: Decimal.ROUND_HALF_UP`).
- Persist and serialize all monetary values as branded `DecimalString` (`"12.80"`, `"0.02352941"`). Round to 2 decimal places (`ROUND_HALF_UP`) only for UI display, cash order settlement, and DARF computation.

## 2. Civil Dates (Timezone Safety)
- Store all business dates (orders, dividends, corporate actions, macro/history series) as ISO Civil Date strings `"YYYY-MM-DD"` (`CivilDate`).
- **NEVER** call `new Date("YYYY-MM-DD")` for grouping, day subtraction, or month slicing (causes UTC off-by-one shifts on Vercel servers). Always use `src/lib/finance/decimal.ts` helpers (`parseCivilDateParts`, `daysBetweenCivilDates`, `addDaysToCivilDate`, `addMonthsToCivilDate`, `getTodayCivilDateSaoPaulo`).

## 3. Position State Machine & Accounting Identities
- Process events per `assetId` strictly sorted by `(date, EVENT_PRIORITY, sequence)`:
  `CORPORATE_ACTION (1) -> BUY/SUBSCRIPTION (2) -> SELL (3) -> DIVIDEND/AMORTIZATION (4)`.
- Partial sales keep `averagePrice` unchanged; fees reduce `realizedPnL` and never alter remaining cost basis.
- Full exit (`qty === 0`) resets `fiscalCostBasis = 0` and `averagePrice = 0` cleanly.
- Bonuses (`BONUS`) add `attributedUnitCost` to `fiscalCostBasis` without inflating `netExternalCashFlow`.
- FII amortizations (`AMORTIZATION`) reduce `fiscalCostBasis` (excess above cost is 20% taxable gain) and are **excluded** from DY, YoC, and Magic Number.
- Global portfolio return must avoid double-counting reinvested dividends: `totalReturn = (totalMarketValue + cashBalance) - netExternalCashFlow`.

## 4. Valuation & Fiscal Guards (2026 Rules)
- **JCP Withholding Tax (LC nº 224/2025):** Always use `getJcpTaxRate(civilDate)`: `0.15` (15%) up to `2025-12-31`, `0.175` (17.5%) from `2026-01-01` onward.
- **Graham Double-Negative Guard:** Check `lpa <= 0 || vpa <= 0` individually **before** multiplying `22.5 * lpa * vpa`. Never allow two negative inputs to yield a positive ceiling.
- **P/VP Guard:** If `vp <= 0`, return `{ value: null, reason: 'NON_POSITIVE_VP' }`. Never classify negative P/VP as below cap.
- **Magic Number Guard:** Return `null` (`NOT_APPLICABLE`) for accumulation ETFs, growth profiles, or non-positive income — never `Infinity` or `NaN`. Use 12-month median for FIIs (when >= 6 months available) and monthly equivalent (`netDpa12m / 12`) for dividend stocks.
- **Split Sanity Check:** Flag `splitDistortionWarning` when `|(price / lpa) / trailingPE - 1| > 0.15`.
- **XIRR Guard:** Use bracketing in `[-0.9999, 100.0]` + Brent's method (`tolerance 1e-7`, `maxIterations 100`). Suppress annualized rate when `horizonDays < 30`.

## 5. Rebalance Simulator, Savings Challenge, PiggyBanks & Monthly Planning (`v3`/`v4`)
- **Zero empty suggestions:** Never emit a suggested order with `qty === 0`.
- **Budget ceiling:** `sum(qty * price) + feeBuffer <= effectiveBudget`.
- **Anti-duplication invariant:** `sum(markedChallengeCells) <= newCashInjected` when `enforceFloorRule` is enabled.
- **PiggyBank isolation (`PERSONAL_GOAL` vs `INVESTMENT_CASH`):** `PERSONAL_GOAL` entries live in `piggyBankEntries` and must NEVER affect `evaluator.ts` (`totalEquity`, `TWR`/`MWR`, Simulator, Challenge). Cross-scope transfers pair atomically via `linkedTransferId`. `CustodyPool` real balance deltas must clamp to `>= 0` via `applyPoolReportedBalanceDelta`.
- **Monthly Planning (`monthly-planner.ts`):** Waterfall allocation must satisfy `totalAllocated + unallocatedRemainder === receivedAmount` (`decimal.js`); audit messages must never embed raw `R$` amounts (Zen Mode safe).
- **IRPF 2026 Multi-Class Segregation (`tax.ts`):** Segregate `B3_DARF_6015`, `WITHHELD_SOURCE` (`FIXED_INCOME`/`FUND`), `CRYPTO_BR_4600` (R$ 35k/mo exemption), and `OFFSHORE_ANNUAL_15` (Law 14.754/2023) without cross-contaminating loss pools. `COME_COTAS` reduces quota count without realizing taxable B3 RV gain.

## 6. CVM Res. 19/20 Compliance & Testing Gate
- Keep all copy mathematically neutral (*"Abaixo do seu teto"*, *"Acima do seu limite"*, *"Modo DCA"*). **NEVER** output *"COMPRE"*, *"VENDA"*, *"Barato"*, *"Caro"*, or return guarantees.
- Maintain **>= 90%** Vitest coverage (`lines`, `functions`, `branches`, `statements`) across `src/lib/finance/**`.
