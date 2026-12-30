# Security, Privacy & Anti-Abuse Rules (`.agents/rules/security.md`)

Enforceable security and privacy rules for all code, scripts, and documentation in AporteLab.

## 1. Zero Personal Data & Zero Secrets in Git
- **NEVER** commit personal names, local filesystem paths, real personal portfolios/balances, tax IDs, API tokens, or `.env` secrets.
- Demo fixtures and tests must use strictly fictional tickers (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`, `GROW3`, `TECH11`) and synthetic values.
- Server-only secrets (`BRAPI_TOKEN`, `COINGECKO_DEMO_API_KEY`, `APORTELAB_DATA_CDN_BASE_URL`) must **NEVER** use the `NEXT_PUBLIC_` prefix and must **NEVER** be logged.

## 2. Strict Validation & Anti-SSRF
- Validate all external payloads (API params, backup envelopes, Action Patches) with Zod (`z.strictObject` — reject unknown keys silently slipping through).
- Enforce closed allowlists for upstream parameters:
  - B3 tickers: `B3_TICKER_REGEX` (`/^[A-Z][A-Z0-9]{3}(3|4|5|6|11|31|32|33|34|35|39)F?$/`, strips fractional `F` before querying upstream).
  - BCB series: `BCB_ALLOWED_SERIES` (`['432', '4389', '12', '433', '1']`), max window `<= 10` years per request.
  - Macro indices: `MACRO_ALLOWED_INDICES` (`['IBOV', 'IFIX', 'SP500', 'USDBRL']`).
  - Batch quotes: max `15` deduplicated, sorted tickers per request.
- Always build upstream URLs with `new URL()` + `encodeURIComponent()` and apply `AbortSignal.timeout(5000)`.
- Emit canonical cache headers (`Vercel-CDN-Cache-Control`) on `/api/market/*` and avoid arbitrary query-string cache-busting.

## 3. Zero Scraping Policy (ADR-002)
- **NEVER** scrape brokers, banks, or financial portals protected by WAF/Cloudflare Turnstile or ToS restrictions.
- Rely exclusively on official/public APIs, BCB/IBGE/CVM open data, ETL snapshots, or user-entered manual overrides.

## 4. AI Interoperability & Anti-Prompt Injection
- Wrap every user-controlled free-text field (`portfolio.name`, `name`, `thesisNotes`, `sourceLabel`, `note`) in `<user_data_untrusted>...</user_data_untrusted>` when exporting an `AI Context Pack`, stripping any embedded closing tag first.
- Enforce **Human-in-the-Loop** approval for all mutations: every `Action Patch` (`aportelab-patch-v4.schema.json`) must be validated with `ActionPatchSchema` (24 closed operations, max `100` ops), simulated on an immutable clone, and presented in the visual Diff Modal before touching IndexedDB.
- Local MCP server (`packages/aportelab-mcp`) must never call `console.log()` (corrupts `stdio` JSON-RPC), defaults to `dryRun: true`, and enforces monotonic Zen Mode.
- Obsidian sync CLI (`scripts/sync_obsidian.py`) must validate SHA-256 for `schemaVersion` `1..4`, enforce `Path.is_relative_to()` vault jail, and keep `--dry-run` safe.
- File System Access API sync must compare SHA-256 digests and surface external edits in the Diff Modal — **never** silently overwrite local state.

## 5. Local-First Integrity, Zen Mode & HTTP Security
- Keep user (`aportelab_user_db`) and demo (`aportelab_demo_db`) databases physically isolated; Demo mode must make **zero** network calls to `/api/market/*`.
- Sign backups with SHA-256 over canonical (key-sorted) JSON; quarantine invalid or tampered payloads so raw JSON can be downloaded before reset.
- Render sensitive `R$` values and owned quantities through `<MoneyValue />` so Zen Mode removes real values from the DOM (never CSS blur or `opacity: 0`).
- Preserve security headers in `next.config.ts` (`CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`).
- Structured API logs must record only operational telemetry (`status`, `durationMs`, `ticker`, `errorCode`) — never user portfolio contents.
