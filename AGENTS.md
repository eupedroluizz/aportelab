# AGENTS.md — AporteLab Engineering Context

Open-source (MIT), Local-First, AI-Agent-Native Brazilian portfolio tracker and valuation criteria comparator built for zero-cost serverless deployment (Vercel Hobby + GitHub Actions ETL).

## Stack & Runtime
- **Runtime:** Node.js `>=22.0.0` (LTS — required by `yahoo-finance2` v4).
- **Framework:** Next.js 16 (App Router), React 19, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`).
- **UI:** Tailwind CSS v4 (`@theme inline`), shadcn/ui (Radix), `next-themes` (Dark default + Light WCAG 2.1 AA), Recharts v3.
- **Data & Precision:** `decimal.js` (precision `20`, `ROUND_HALF_UP`), `dexie` (IndexedDB), `zod` v4 (`z.strictObject`, native `z.toJSONSchema()`).
- **Tests:** Vitest + `fast-check` (>= 90% coverage in `src/lib/finance/**`), Playwright (4 mocked E2E suites).

## Commands
```bash
npm ci                     # Install exact lockfile dependencies
npm run dev                # Local dev server (http://localhost:3000)
npm run typecheck          # tsc --noEmit
npm run lint               # eslint . (includes jsx-a11y)
npm run test               # vitest run
npm run test:coverage      # vitest run --coverage (>=90% finance gate)
npm run e2e                # playwright test
npm run schemas:generate   # Regenerate public/schemas/*.json via Zod v4
npm run build              # next build
```

## Architecture Boundaries
- `src/lib/domain/`: Frozen contracts (`constants.ts`, `types.ts`, `schemas.ts`). All monetary fields are branded `DecimalString`; all business dates are `CivilDate` (`YYYY-MM-DD`).
- `src/lib/finance/`: Pure calculation engine (no React, no Dexie, no `fetch`, no `float64` money).
- `src/lib/storage/`: Local-First Dexie DBs (`aportelab_user_db` and isolated `aportelab_demo_db`), versioned migrations (`pre_migration_vN`), SHA-256 backup envelope, corruption quarantine, optional Chromium File System Access API sync.
- `src/lib/market/` & `src/app/api/market/`: Plan A/B/C cascade (`ETL snapshot -> live providers -> stale cache`), canonical routes, `AbortSignal.timeout(5000)`, `Vercel-CDN-Cache-Control`.
- `src/lib/ai/`: `AI Context Pack` (`full` vs `relative_only`/Zen, `<user_data_untrusted>` wrapping) and `Action Patch` (`aportelab.patch.v1.json`, 13 closed ops, max 100 ops, dry-run diff + Undo).
- `scripts/etl/`: Offline GitHub Actions ETL publishing `macro-br.json`, `fii-cvm.json`, `market-snapshot.json` to branch `data`.

## Non-Negotiable Invariants
1. **Exact Decimal & Civil Dates:** Never use IEEE 754 `number` for monetary calculations in `src/lib/finance/**`. Never use `new Date("YYYY-MM-DD")` for business date grouping (use `src/lib/finance/decimal.ts` helpers).
2. **Brazilian Fiscal & Valuation Rules:**
   - JCP IRRF (LC 224/2025): `15%` up to `2025-12-31`, `17.5%` from `2026-01-01` (`getJcpTaxRate`).
   - Graham double-negative guard: check `lpa <= 0 || vpa <= 0` *before* multiplying.
   - P/VP guard: return `null` if `vp <= 0`. Magic Number: never return `Infinity` or `NaN`.
   - Challenge anti-duplication invariant: `sum(markedCells) <= newCashInjected`.
3. **Zero Scraping Policy (ADR-002):** Never scrape brokers or protected portals. Use only official/public APIs, BCB/IBGE/CVM open data, or manual overrides.
4. **CVM Res. 19/20 Compliance:** Neutral mathematical copy only (*"Abaixo do seu teto"*, *"Modo DCA"*). Never output buy/sell advice, *"COMPRE/VENDA"*, or return guarantees.
5. **Security & Privacy:** Never commit personal data, local paths, real portfolios, or secrets. Keep `BRAPI_TOKEN` strictly server-side. Validate all external inputs with `z.strictObject` and closed allowlists. Demo mode (`/?demo=1`) must make zero `/api/market/*` calls and use only fictional tickers (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`, `GROW3`, `TECH11`).
6. **Zen Mode:** Render sensitive `R$` values and owned quantities through `<MoneyValue />` so Zen Mode removes real figures from the DOM (never CSS blur).

## Reference Specs, Rules & ADRs
- Rules: `.agents/rules/finance-domain.md`, `.agents/rules/security.md`
- Specs: `.agents/specs/finance-domain.md`, `.agents/specs/ai-protocol.md`, `.agents/specs/market-apis.md`, `.agents/specs/ux-compliance.md`
- ADRs: `docs/adr/ADR-001..007.md`
- Agent discovery: `public/llms.txt` and `public/schemas/*.json`
