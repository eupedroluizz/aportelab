# Spec: AI Agent Interoperability Protocol

Reference specification for `src/lib/ai/`, `public/llms.txt`, `public/schemas/`, and `/ia`.

## 1. Four-Layer Progressive Architecture (R$ 0 Server Cost)
1. **Layer 1 (`v1.0` — Shipped):** `AI Context Pack` export + strict `Action Patch` (`aportelab.patch.v1.json`) with dry-run simulation, visual Diff Modal, partial operation selection, and immediate Undo.
2. **Layer 2 (`v1.0` — Shipped):** Open discovery via `/llms.txt`, Draft 2020-12 JSON Schemas generated from Zod v4 (`z.toJSONSchema()`), deterministic routes with stable `data-testid` hooks, and optional Chromium **File System Access API** local file bridge.
3. **Layer 3 (`v1.1` — Planned):** Local `stdio` MCP Server + CLI (`packages/aportelab-mcp/`) reusing `src/lib/finance/` and `src/lib/ai/patch-engine.ts` directly (`dryRun: true` default; `confirm: true` required for atomic file writes).
4. **Layer 4 (`v1.2+` — Planned, Opt-in):** Optional BYOK / local Ollama (`localhost:11434`) chat panel restricted to emitting `Action Patch` envelopes through the same Diff Modal.

## 2. AI Context Pack (`src/lib/ai/context-pack.ts`)
- **Formats:** `markdown` (chat-ready executive summary) and `json` (`protocol: "aportelab.context-pack.v1"`).
- **Privacy Modes:**
  - `full`: includes `R$` totals, average prices, market values, and owned quantities.
  - `relative_only` (default when Zen Mode is active): omits all absolute `R$` amounts, manual price ceilings, and owned quantities; exports only tickers, actual vs. target weights (`%`), deviations (`p.p.`), P/VP, margin to ceiling (`%`), goal progress (`%`), and relative criteria.
- **Anti-Prompt-Injection:** Every user free-text field (`portfolio.name`, `name`, `thesisNotes`, `sourceLabel`, `note`) is sanitized (neutralizing embedded closing tags) and wrapped inside `<user_data_untrusted>...</user_data_untrusted>`.
- **Embedded Patch Guide:** Includes schema URLs, the 13 allowed operations, and a privacy-appropriate valid JSON example.

## 3. Action Patch Envelope (`src/lib/ai/patch-schema.ts`)
- Strictly validated with `z.strictObject` (`schemaVersion: 1`, `kind: "aportelab.patch"`, `patchId`, `createdAt`, `authorAgent`, `summary`, `operations: 1..100`).
- **13 Closed Operations (discriminated union on `op`):**
  1. `UPSERT_ASSET`
  2. `SET_ASSET_STATUS`
  3. `ADD_CONTRIBUTION_SESSION`
  4. `ADD_ORDER`
  5. `UPDATE_ORDER`
  6. `DELETE_ORDER`
  7. `ADD_DIVIDEND`
  8. `ADD_CASH_ENTRY`
  9. `ADD_CORPORATE_ACTION`
  10. `UPDATE_PORTFOLIO_GOALS`
  11. `CONFIGURE_CHALLENGE`
  12. `TOGGLE_CHALLENGE_CELL`
  13. `SET_MANUAL_OVERRIDES`

## 4. Dry-Run Engine & Human-in-the-Loop (`src/lib/ai/patch-engine.ts`)
- `simulatePatch(state, patch, evaluator)` clones state immutably, validates business invariants per operation (real Gregorian Civil Dates, non-negative cash balance, no overselling, challenge floor rule, `forceIfHasPosition` guard when moving active holdings to watchlist), and evaluates `before` vs. `after` metrics (`PatchDiffReport`).
- UI presents every operation in `PatchDiffModal` (`data-testid="ai-patch-diff-modal"`), allowing the user to uncheck individual operations before committing atomically to Dexie, storing an in-memory pre-patch snapshot for immediate Undo, and appending an audit entry to `appliedPatches`.

## 5. Browser Agent & Local File Contracts
- Stable attributes: `nav-link-*`, `theme-toggle`, `zen-mode-toggle`, `ai-copy-context-btn`, `ai-patch-textarea`, `ai-patch-diff-modal`, `asset-row-[TICKER]`, `challenge-cell-[N]`, `data-loading`, `data-zen-mode`.
- Local file sync (`src/lib/storage/local-file-sync.ts`): feature-detected via `'showOpenFilePicker' in window`, stores handle in Dexie `fileHandles`, re-validates envelopes before writing (with rollback on stream failure), and compares SHA-256 digests on external change checks to open the Diff Modal rather than overwriting silently.
- Schema generation: `npm run schemas:generate` runs `scripts/generate-schemas.ts` using Zod v4's native `z.toJSONSchema(schema, { target: 'draft-2020-12' })` to emit `public/schemas/aportelab-v1.schema.json` and `public/schemas/aportelab-patch-v1.schema.json`.
