# ADR-007: Open AI-Agent Interoperability Protocol (4 Layers, Action Patch & Human-in-the-Loop)

- **Status:** Accepted
- **Date:** 2026-12-23
- **Deciders:** AporteLab Architecture

## Context

Users increasingly want to combine visual financial dashboards with AI assistants (ChatGPT, Gemini, Claude, coding agents, browser agents, or local CLIs) to log contributions, audit goal drift, or update valuation criteria. However, embedding a server-hosted LLM inside a free open-source web app creates major drawbacks:
- Requires server-side API keys and per-token billing (breaking the **R$ 0/month** constraint).
- Forces sensitive financial data through third-party backends (breaking the **Local-First** privacy guarantee).
- Letting an LLM directly mutate financial records risks hallucinations, invalid dates, floating-point errors, or prompt-injection attacks hidden inside free-text notes.

## Decision

Architect AI interoperability as an **open, zero-cost, 4-layer protocol** where external agents operate on the user's Local-First portfolio exclusively through strict schemas and mandatory **Human-in-the-Loop** approval:

### Layer 1 (`v1.0` — Shipped): `AI Context Pack` + `Action Patch`
1. **`AI Context Pack` (`src/lib/ai/context-pack.ts`):**
   - Exported from `/ia` in `markdown` or `json` (`protocol: "aportelab.context-pack.v1"`).
   - Supports two privacy modes: `full` (absolute `R$` values and share counts) and **`relative_only`** (Zen Mode default — exports only tickers, actual vs. target weights `%`, deviations `p.p.`, P/VP, margin to ceiling `%`, goal progress `%`, and relative criteria; omits all absolute `R$` amounts, manual ceilings, and quantities).
   - **Anti-Prompt-Injection:** Every user free-text field (`portfolio.name`, `name`, `thesisNotes`, `sourceLabel`, `note`) is stripped of closing-tag attempts and wrapped inside `<user_data_untrusted>...</user_data_untrusted>` with an explicit security directive.
2. **Strict `Action Patch` Envelope (`src/lib/ai/patch-schema.ts`):**
   - Validated via `z.strictObject` (`schemaVersion: 1`, `kind: "aportelab.patch"`, `patchId`, `createdAt`, `authorAgent`, `summary`, `operations` with `1..100` items).
   - **13 closed discriminated operations:** `UPSERT_ASSET`, `SET_ASSET_STATUS`, `ADD_CONTRIBUTION_SESSION`, `ADD_ORDER`, `UPDATE_ORDER`, `DELETE_ORDER`, `ADD_DIVIDEND`, `ADD_CASH_ENTRY`, `ADD_CORPORATE_ACTION`, `UPDATE_PORTFOLIO_GOALS`, `CONFIGURE_CHALLENGE`, `TOGGLE_CHALLENGE_CELL`, `SET_MANUAL_OVERRIDES`.
3. **Dry-Run Simulation, Visual Diff Modal & Undo (`src/lib/ai/patch-engine.ts`, `PatchDiffModal`):**
   - `simulatePatch()` executes operations against an immutable clone, validates domain invariants (real Civil Dates, non-negative Caixinha balance, no overselling, challenge floor rule, `forceIfHasPosition` guard), and computes before/after portfolio metrics (`PatchDiffReport`).
   - Users review every operation in `PatchDiffModal`, may uncheck individual operations for partial application, commit atomically to Dexie, retain immediate **Undo**, and record an entry in `appliedPatches`.

### Layer 2 (`v1.0` — Shipped): Open Discovery, Schemas & Local File Bridge
- **`public/llms.txt`:** Machine-readable documentation of routes, `data-testid` hooks (`data-loading`, `data-zen-mode`, `ai-patch-*`, `asset-row-*`, `challenge-cell-*`), backup format, and minimal valid patch examples.
- **Public JSON Schemas (`scripts/generate-schemas.ts`):** Uses **Zod v4's native `z.toJSONSchema(schema, { target: 'draft-2020-12' })`** to generate `public/schemas/aportelab-v1.schema.json` and `public/schemas/aportelab-patch-v1.schema.json` directly from the frozen Zod contracts.
- **Chromium File System Access API (`src/lib/storage/local-file-sync.ts`):** Optional local `carteira.aportelab.json` link (feature-detected via `'showOpenFilePicker' in window`), persisting the handle in Dexie `fileHandles`, re-validating envelopes before write (with rollback on error), and comparing SHA-256 hashes on external updates so changes always open the Diff Modal rather than overwriting silently.

### Layer 3 (`v1.1` — Planned): Local MCP Server (`stdio`) & CLI
- `packages/aportelab-mcp/` importing `src/lib/finance/` and `src/lib/ai/patch-engine.ts` directly (zero formula duplication), exposing read-only portfolio tools, `dryRun: true` proposal tools, `confirm: true` atomic patch application, and `aportelab://` resources.

### Layer 4 (`v1.2+` — Planned, Opt-in): BYOK / Local Ollama Chat
- Optional client-side chat using user-supplied API keys (memory/session only) or local Ollama (`localhost:11434`), constrained strictly to emitting `Action Patch` envelopes through the same Diff Modal.

## Consequences

### Positive
- Works today with **any** LLM or agent platform at **R$ 0 server cost** and zero vendor lock-in.
- Single source of truth for validation: TypeScript types, Zod runtime validators, and published Draft 2020-12 JSON Schemas stay in lockstep via `npm run schemas:generate`.
- Users retain 100% sovereignty and auditability over every AI-proposed mutation, with Zen Mode privacy preserved even when sharing portfolio context with external chats.

### Negative / Trade-offs
- Layer 1 requires a copy/paste (or file-link) step rather than automatic background mutations — an intentional safety trade-off for financial data integrity.
- File System Access API is currently supported only on Chromium browsers (Firefox/Safari gracefully fall back to manual Export/Import).

## Implementation Notes
- `src/lib/ai/patch-schema.ts`: `ActionPatchSchema`, `PatchOperationSchema` (13 ops), `PatchDiffReport`.
- `src/lib/ai/context-pack.ts`: `generateContextPack`, `wrapUntrustedText`.
- `src/lib/ai/patch-engine.ts`: `simulatePatch`, `applyPatchToState`.
- `scripts/generate-schemas.ts`: Zod v4 native `z.toJSONSchema()` generator (`npm run schemas:generate`).
- `public/llms.txt` & `public/schemas/*.json`: public agent discovery artifacts.
- `src/lib/storage/local-file-sync.ts`: Chromium File System Access API bridge.
