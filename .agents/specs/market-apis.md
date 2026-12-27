# Spec: Market Data APIs, ETL & Caching Cascade

Reference specification for `src/lib/market/`, `src/app/api/market/`, and `scripts/etl/`.

## 1. Plan A -> B -> C Cascade (`src/lib/market/service.ts`)
All market data follows an explicit resilience cascade with `AbortSignal.timeout(5000)` and freshness metadata (`DataFreshnessMeta` with `source`, `fetchedAt`, `referenceDate`, `isStale`, `label?`):

| Endpoint | Plan A | Plan B | Plan C | Edge Cache Header |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/market/macro` | `macro-br.json` from `APORTELAB_DATA_CDN_BASE_URL` | Parallel live: AwesomeAPI (`USD-BRL`) + BCB SGS (`432`, `4389`/`12`, `433`) + BrasilAPI + IBGE SIDRA `1737` + Yahoo (`^BVSP`, `^GSPC`, `XFIX11.SA`) | Last cached snapshot / degraded placeholder (`isStale: true`) | `s-maxage=3600, stale-while-revalidate=86400` |
| `GET /api/market/quote/[ticker]` | `yahoo-finance2` v4 (`new YahooFinance()` + `chart()`) | `brapi.dev` (`concurrency=1` queue + circuit breaker) | `market-snapshot.json` (ETL) -> stale cache | `s-maxage=900, stale-while-revalidate=3600` |
| `GET /api/market/quotes` | Same per ticker (`<= 15` deduplicated, sorted tickers) | Same | Same | `s-maxage=900, stale-while-revalidate=3600` |
| `GET /api/market/history/[ticker]` | Yahoo `chart()` daily (`1mo\|3mo\|6mo\|1y\|2y\|5y`) | `brapi.dev` (only `1mo` or `3mo`) | Last cached series (`isStale: true`) | `s-maxage=3600, stale-while-revalidate=86400` |
| `GET /api/market/fii-cvm` | `fii-cvm.json` from `APORTELAB_DATA_CDN_BASE_URL` | Last cached dataset | Empty dataset (`records: {}`) | `s-maxage=86400, stale-while-revalidate=604800` |

## 2. Upstream Quirks & Mitigations
- **B3 Ticker Regex (`B3_TICKER_REGEX`):** `/^[A-Z][A-Z0-9]{3}(3|4|5|6|11|32|33|34|35|39)F?$/` — supports alphanumeric roots such as `B3SA3` and strips fractional suffix `F` before querying upstream.
- **`yahoo-finance2` v4:** Must instantiate `new YahooFinance()` (never legacy default singleton) and query via `chart()`.
  - Keep `close` (split-adjusted) strictly separate from `adjClose` (dividend-adjusted); never substitute `adjClose` when `close` is missing.
  - Compute 12m DPA/DY from actual `events.dividends`, flagging `isGrossDividendEstimate: true`, instead of relying on Yahoo's distorted `summaryDetail.dividendYield`.
  - **IFIX Proxy:** Never use `^IFIX` or `IFIX.SA` (broken history). Always query `XFIX11.SA` and label explicitly as `IFIX (via ETF XFIX11)` with `isProxy: true`.
- **BCB SGS (`src/lib/market/providers/bcb-sgs.ts`):**
  - Closed series allowlist: `432` (Selic Meta), `4389` (CDI annual), `12` (CDI daily `%`, annualized over 252 business days), `433` (IPCA monthly `%`), `1` (PTAX).
  - Automatically chunks date ranges into windows `<= 10` years (avoids post-March 2025 HTTP 406).
  - Parses `dd/MM/yyyy` to `CivilDate`, deduplicates, sorts ascending (series `4389` arrives unsorted), and drops future dates for series `432`.
- **`brapi.dev` (`src/lib/market/providers/brapi.ts`):**
  - Serializes requests via an in-process promise queue (`concurrency = 1`) and trips a 60s circuit breaker after 3 consecutive `429`/`5xx` failures.
  - `BRAPI_TOKEN` is optional and read strictly server-side from `process.env.BRAPI_TOKEN`.
- **CVM Open Data ETL (`scripts/etl/fetch-fii-cvm.ts`):**
  - Downloads `inf_mensal_fii_YYYY.zip` only in GitHub Actions (never on-demand in Vercel Functions).
  - Uses a built-in zero-dependency ZIP central-directory reader (`node:zlib` `inflateRawSync`), parses `latin-1` semicolon-delimited CSVs, and maps `CNPJ -> Ticker` via `scripts/etl/fii-cnpj-map.json`.

## 3. GitHub Actions Zero-Cost ETL (`.github/workflows/etl.yml`)
- Runs on Node 22 with off-peak cron `23 15,18,22 * * 1-5` (UTC) plus `workflow_dispatch`.
- Executes `fetch-macro-bcb.ts`, `fetch-fii-cvm.ts`, and `fetch-market-snapshot.ts`, then force-publishes clean JSON snapshots (`macro-br.json`, `fii-cvm.json`, `market-snapshot.json`) to orphan branch `data`.
