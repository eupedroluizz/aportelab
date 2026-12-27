# ADR-009: Local stdio MCP Server (`packages/aportelab-mcp`)

## Status
Accepted

## Context
AporteLab v1.1c introduces a local Model-Context-Protocol (MCP) server exposed via `stdio`, packaged at `packages/aportelab-mcp`. This decision replaces any remote/cloud-based MCP transport with a local, zero-exposure alternative that keeps all data on the user's device.

### Reasons for local stdio MCP:

1. **Privacy & Local-First guarantee** — All portfolio data resides in the user's browser (IndexedDB). A remote MCP server would introduce a network hop and potential data leakage. The stdio interface ensures the agent process runs in the same OS process as the CLI, with no external exposure.

2. **`console.log` forbidden on stdio** — The MCP protocol's standard I/O channel must carry only the structured JSON messages defined by the protocol. `console.log` calls that write to `stdout` would corrupt the message framing and break the client's ability to parse operations. All debug/log output must go to `stderr` or the process's secondary output stream.

3. **Reuse of `src/lib/finance/` and `src/lib/ai/patch-engine.ts`** — The MCP server reuses the existing decimal.js-based finance engine and the patch-engine with `dryRun: true` as default. This means:
   - No duplicate calculation logic.
   - The same invariants (Decimal precision, Civil Dates, JCP 17.5% guard, Graham double-negative guard) apply.
   - `dryRun: true` default ensures that every operation is first simulated in an immutable clone, with a diff shown to the user before anything is committed to IndexedDB.

4. **Zen Mode support** — The MCP stdio interface forwards the `zenMode` flag so that the agent only receives relative percentages/counts, never absolute `R$` values. This prevents accidental leakage of real monetary figures through the protocol.

5. **Zero cloud/remote exposure (Local-First privacy)** — The server binds to `stdio` only; there is no HTTP endpoint, no WebSocket, and no port binding. The process is spawned by the agent (e.g., via `npx` or a shell helper) and terminates when the session ends. This aligns with the project's ADR-004 (Local-First dexie PWA) and ADR-006 (zero-cost ETL edge WAF) philosophies.

## Decision
Provide a local `stdio`-only MCP server at `packages/aportelab-mcp` with the following contract:

- **Transport**: `stdio` (JSON lines over stdin/stdout)
- **Messages**: `{ type: "request" | "response", id?: string, method?: string, params?: any, result?: any, error?: { code: number, message: string } }`
- **`console.log` forbidden on `stdout`**: all logging must use `stderr` or a dedicated file handle.
- **`dryRun: true` default**: every patch operation is first simulated via `simulatePatch()` using the pure `src/lib/finance/` engine and `src/lib/ai/patch-engine.ts`; the resulting diff is returned to the agent for human review.
- **Zen Mode flag**: agents may pass `zenMode: true` to receive only relative percentages/counts, with absolute `R$` values stripped (replaced by `R\$` escaping).
- **Reuse of frozen contracts**: `src/lib/finance/` types and `src/lib/ai/patch-engine.ts` are the sole sources of truth for calculation and patch simulation; the MCP layer is strictly a transport shim.

## Consequences
- **Positive**: Zero network exposure, deterministic behavior, full compatibility with existing finance and patch engines, aligns with Local-First privacy guarantees.
- **Negative**: Agent must be co-located with the process (no remote agents over HTTP); requires spawning a local subprocess for each AI session.
- **Neutral**: No changes to the web interface; the `ContextPackPanel.tsx` `packScope` selector and `zenMode` flow are unchanged.

---

### Backward Compatibility
`v1` and `v2` schemas and patch protocols remain frozen for backward compatibility (see ADR-008). The local stdio MCP server is a `v1.1c` addition only; agents using `schemaVersion: 1` or `schemaVersion: 2` continue to work without modification.