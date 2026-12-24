# ADR-006: Zero-Cost ETL, Vercel Edge CDN Caching & WAF Rate Limiting

- **Status:** Accepted
- **Date:** 2026-12-23
- **Deciders:** AporteLab Architecture

## Context

AporteLab targets **R$ 0/month** operational cost on **Vercel Hobby** without sacrificing resilience or exposing public `/api/market/*` routes to quota exhaustion. Designing for Vercel Hobby + Next.js 16 requires respecting hard platform constraints:

1. **Serverless ephemerality:** Local SQLite files and in-memory Node caches do not persist reliably across serverless cold starts or multiple regions.
2. **Next.js 15/16 default caching semantics:** `fetch()` and `GET` Route Handlers default to `no-store`. Without explicit CDN headers, every browser request invokes a serverless function and hits upstream APIs directly.
3. **Vercel Hobby Cron limits:** Hobby projects allow at most **1 cron invocation/day** (sub-daily schedules fail deployment) and enforce hard monthly limits (100 GB Fast Data Transfer, 1M invocations, 4 CPU-hours).
4. **Heavy upstream downloads:** CVM's `inf_mensal_fii_YYYY.zip` (~1.5 MB compressed, thousands of CSV rows) and multi-series BCB SGS requests are wasteful to run inside user-facing serverless functions.
5. **Public endpoint abuse:** Unprotected proxy routes can be hammered with arbitrary tickers or cache-busting query strings, burning upstream rate limits and Vercel bandwidth.

## Decision

Combine **GitHub Actions offline ETL**, **Vercel Edge CDN caching**, and **Vercel Firewall WAF** into a zero-cost architecture:

1. **GitHub Actions Scheduled ETL (`.github/workflows/etl.yml`):**
   - Run on Node.js 22 with off-peak cron **`23 15,18,22 * * 1-5`** (UTC — non-zero minute avoids GitHub Actions top-of-hour queue spikes; Monday–Friday tracks B3 trading sessions) plus `workflow_dispatch`.
   - Execute `fetch-macro-bcb.ts`, `fetch-fii-cvm.ts`, and `fetch-market-snapshot.ts`, then force-publish clean static JSON files (`macro-br.json`, `fii-cvm.json`, `market-snapshot.json`) onto an orphan **`data`** branch (keeping `main` git history clean and compact).
   - Serverless routes read those static snapshots via `APORTELAB_DATA_CDN_BASE_URL` (server-side env var).
2. **Explicit Vercel Edge CDN Headers (`src/app/api/market/http.ts`):**
   - Every successful `GET /api/market/*` response emits `Vercel-CDN-Cache-Control`:
     - Macro (`/api/market/macro`): `public, s-maxage=3600, stale-while-revalidate=86400`
     - Quote & batch quotes (`/api/market/quote/[ticker]`, `/api/market/quotes`): `public, s-maxage=900, stale-while-revalidate=3600`
     - History (`/api/market/history/[ticker]`): `public, s-maxage=3600, stale-while-revalidate=86400`
     - FII CVM (`/api/market/fii-cvm`): `public, s-maxage=86400, stale-while-revalidate=604800`
   - Error responses (`400`, `502`, `503`) emit `Cache-Control: no-store` so transient failures are never cached at the edge.
3. **Canonical Routes & Anti-Abuse Protections:**
   - Use canonical path segments (`/api/market/quote/[ticker]`, `/api/market/history/[ticker]`) and normalize/deduplicate/alphabetically sort batch requests (`/api/market/quotes`, max `15` tickers) to maximize CDN cache hit ratio and defeat query-string cache-busting.
   - Enforce `AbortSignal.timeout(5000)` on all live upstream calls, Zod allowlists, and structured operational logging (zero portfolio data).
   - Pair with Vercel's free-tier **Firewall WAF Rate Limiting** (recommended rule: `30 req / 60s` per IP on `/api/market/*`), where mitigated traffic does not consume Vercel Hobby usage quotas.
   - Set strict HTTP security headers in `next.config.ts` (`CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`).

## Consequences

### Positive
- Runs sustainably at **R$ 0/month** on public GitHub + Vercel Hobby.
- Heavy ZIP/CSV parsing (CVM) and multi-provider macro aggregation happen asynchronously in GitHub Actions, keeping API response latencies low.
- High CDN cache hit rates protect both Vercel function invocations and `yahoo-finance2` / `brapi.dev` rate limits.
- Optional future scale path: Upstash Redis Free Tier can be added behind `src/lib/market/service.ts` without changing route contracts.

### Negative / Trade-offs
- Quotes can be up to 15 minutes cached at the edge (`s-maxage=900`), which is ideal for long-term portfolio tracking and valuation comparison, though not suited for high-frequency day trading.
- GitHub Actions scheduled workflows can pause after 60 days of repository inactivity (mitigated by `workflow_dispatch` and active commits/refreshes).

## Implementation Notes
- `.github/workflows/etl.yml`: scheduled ETL publishing to orphan `data` branch.
- `src/app/api/market/http.ts`: `CDN_CACHE_MACRO`, `CDN_CACHE_QUOTE`, `CDN_CACHE_HISTORY`, `CDN_CACHE_FII_CVM`, `jsonResponse`, `handleRouteError`.
- `src/lib/market/providers/snapshot-cdn.ts`: reads `APORTELAB_DATA_CDN_BASE_URL` with `AbortSignal.timeout(5000)`.
- `next.config.ts`: global security headers and CSP directives.
