# AGENTS.md — AporteLab Engineering Context

Open-source (MIT), Local-First, AI-Agent-Native Brazilian portfolio tracker (`schemaVersion: 4`, zero-cost Vercel Hobby + GitHub Actions ETL).

## Stack & Toolchain
- **Runtime:** Node.js `>=22.0.0` (required by `yahoo-finance2` v4).
- **App:** Next.js 16 (App Router), React 19, TypeScript (`strict`, `noUncheckedIndexedAccess`), Tailwind CSS v4, shadcn/ui, Recharts v3, **TradingView Lightweight Charts v5** (`addSeries(AreaSeries/LineSeries)`, `createSeriesMarkers`, `next/dynamic({ ssr: false })`).
- **Domain & Storage:** `decimal.js` (precision `20`, `ROUND_HALF_UP`), `dexie` (IndexedDB), `zod` v4 (`z.strictObject`, native `z.toJSONSchema()`).
- **Ecosystem:** Local `stdio` MCP server (`packages/aportelab-mcp`, isolated `tsconfig.json`, bundled via `esbuild`, **never `console.log`**) + Obsidian sync CLI (`scripts/sync_obsidian.py`, `v1–v4`).

## Exact Commands
```bash
npm run check:invariants   # Fast (<2s) architectural & zero-gap guardrails
npm run typecheck          # tsc --noEmit
npm run lint               # eslint . (jsx-a11y + finance domain boundaries)
npm run test               # vitest run (workers: pass target file + --reporter=dot)
npm run test:coverage      # vitest run --coverage (>=90% gate in src/lib/finance/**)
npm run e2e                # playwright test (desktop 1440x900 + mobile 375x812)
npm run schemas:generate   # Regenerate public/schemas/aportelab*-v4.schema.json
npm run build              # next build
```

## Non-Negotiable Invariants (Landmines)
1. **Frozen Schemas:** NEVER edit `public/schemas/aportelab-v{1,2,3}.schema.json` or `aportelab-patch-v{1,2,3}.schema.json`. Validate backup SHA-256 on the **original** payload before running `applyMigrationPipeline` (`v1/v2/v3 -> v4`).
2. **Pure Finance Engine (`src/lib/finance/**`):** Enforced by ESLint — zero React/Dexie/Next imports, zero `float64` money, zero `new Date(arg)` (use `CivilDate` helpers in `decimal.ts`).
3. **PiggyBank Isolation:** `PERSONAL_GOAL` entries live exclusively in `piggyBankEntries` and must NEVER alter `evaluator.ts` (`totalEquity`, `TWR`/`MWR`, Simulator, Challenge). Cross-scope transfers pair via `linkedTransferId`. Clamp `CustodyPool` real balance via `applyPoolReportedBalanceDelta`.
4. **IRPF 2026 Multi-Class Segregation (`tax.ts`):** Keep 4 domains strictly isolated — `B3_DARF_6015` (Swing 15% / Day Trade 20% / FII 20%), `WITHHELD_SOURCE` (Fixed Income & Funds, never in 6015), `CRYPTO_BR_4600` (R$ 35k/mo exemption), `OFFSHORE_ANNUAL_15` (Law 14.754/2023). JCP IRRF: `15%` <= 2025, `17.5%` >= 2026 (`getJcpTaxRate`).
5. **Valuation Guards:** Check `lpa <= 0 || vpa <= 0` *before* Graham multiplication; return `null` on `vp <= 0`; Magic Number never returns `Infinity`/`NaN`; Challenge invariant `sum(markedCells) <= newCashInjected`.
6. **Zen Mode & CVM Res. 19/20:** Render all `R$` figures and quantities via `<MoneyValue />` (no DOM leak, no `R$` in toasts when Zen is active, disable Bens e Direitos copy in Zen). Neutral mathematical copy only — never *"COMPRE/VENDA"* or return guarantees.
7. **Security, Demo & Privacy:** Zero scraping (ADR-002), `BRAPI_TOKEN` server-only, `z.strictObject` everywhere, `<user_data_untrusted>` wrapping in `AI Context Pack` (`24` closed `Action Patch` ops). Demo mode (`/?demo=1`) makes **zero** `/api/market/*` calls. Never commit local paths, secrets, or personal data.

## On-Demand Reference
- Rules: `.agents/rules/finance-domain.md`, `.agents/rules/security.md`
- Specs & ADRs: `.agents/specs/*.md`, `docs/adr/ADR-001..013.md`, `public/llms.txt`
