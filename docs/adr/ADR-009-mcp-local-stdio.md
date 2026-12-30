# ADR-009: Local stdio MCP Server (`packages/aportelab-mcp`)

## Status
Accepted

## Context
AporteLab v1.1c introduces a local Model-Context-Protocol (MCP) server exposed via `stdio`, packaged at `packages/aportelab-mcp`. This decision replaces any remote/cloud-based MCP transport with a local, zero-exposure alternative that keeps all data on the user's device.

### Reasons for local stdio MCP:

1. **Privacy & Local-First guarantee** — All portfolio data resides in the user's browser (IndexedDB). A remote MCP server would introduce a network hop and potential data leakage. The stdio interface ensures the agent process runs in the same OS process as the CLI, with no external exposure.

2. **`console.log` forbidden on stdio** — The MCP protocol's standard I/O channel must carry only the structured JSON messages defined by the protocol. `console.log` calls that write to `stdout` would corrupt the message framing and break the client's ability to parse operations. All debug/log output must go to `stderr` or the process's secondary output stream.

3. **Reuse of `src/lib/finance/` and `src/lib/ai/patch-engine.ts`** — The MCP server is strictly **read-only over a local backup JSON file** and reuses the existing decimal.js-based finance engine and `patch-engine.ts` with dry-run simulation only (`dryRun: false` is rejected with `APPLY_NOT_SUPPORTED_IN_MCP`). This means:
   - No duplicate calculation logic.
   - The same invariants (Decimal precision, Civil Dates, JCP 17.5% guard, Graham double-negative guard) apply.
   - Every proposed patch is simulated in an immutable clone and returned as a dry-run diff report; the MCP server never writes to disk or IndexedDB — the user reviews and applies any approved patch in the web app.

4. **Zen Mode support** — The MCP stdio interface forwards the `zenMode` flag so that the agent only receives relative percentages/counts, omitting all absolute `R$` values and owned quantities (never leaking real monetary figures through the protocol). *(Note: `R\$` backslash escaping is a separate Obsidian MathJax concern handled exclusively by `scripts/sync_obsidian.py` in full mode, not by Zen Mode.)*

5. **Zero cloud/remote exposure (Local-First privacy)** — The server binds to `stdio` only; there is no HTTP endpoint, no WebSocket, and no port binding. The process is spawned by the agent (e.g., via `npx` or a shell helper) and terminates when the session ends. This aligns with the project's ADR-004 (Local-First dexie PWA) and ADR-006 (zero-cost ETL edge WAF) philosophies.

## Decision

Provide a local `stdio`-only MCP server at `packages/aportelab-mcp` with the following contract:

- **Transport**: `stdio` (JSON-RPC 2.0 over stdin/stdout via `@modelcontextprotocol/sdk`)
- **Read-only over backup JSON**: loads an exported AporteLab backup JSON file and never mutates disk or IndexedDB.
- **`console.log` forbidden on `stdout`**: all logging must use `stderr` or a dedicated file handle.
- **`dryRun: true` only**: every patch operation is simulated via `simulatePatch()` using the pure `src/lib/finance/` engine and `src/lib/ai/patch-engine.ts`; passing `dryRun: false` is explicitly rejected (`APPLY_NOT_SUPPORTED_IN_MCP`). The user reviews and applies any approved patch in the web app.
- **Zen Mode flag**: agents may pass `zenMode: true` to receive only relative percentages/counts, with all absolute `R$` values and owned quantities completely omitted (unrelated to Obsidian's `R\$` MathJax escaping in `scripts/sync_obsidian.py`).
- **Reuse of frozen contracts**: `src/lib/finance/` types and `src/lib/ai/patch-engine.ts` are the sole sources of truth for calculation and patch simulation; the MCP layer is strictly a read-only transport shim.

## Consequences

- **Positive**: Zero network exposure, deterministic behavior, full compatibility with existing finance and patch engines, aligns with Local-First privacy guarantees.
- **Negative**: Agent must be co-located with the process (no remote agents over HTTP); requires spawning a local subprocess for each AI session.
- **Neutral**: No changes to the web interface; the `ContextPackPanel.tsx` `packScope` selector and `zenMode` flow are unchanged.

---

### JSON-RPC 2.0 contract

The MCP stdio interface uses JSON-RPC 2.0 style messages:
- Request: `{ method: string, params: any, id?: string }`
- Response: `{ result: any, error: { code: number, message: string }, id?: string }`
- All logging must go to `stderr`; `console.log` on `stdout` is forbidden and corrupts message framing.

---

### Operating 20 Action Patch operations

The complete list of 20 operations supported in schema version 3:

1. `UPSERT_ASSET` - Cadastrar ou atualizar ativo (carteira ou watchlist)
2. `SET_ASSET_STATUS` - Promover watchlist para carteira ou pausar um ativo
3. `ADD_CONTRIBUTION_SESSION` - Registrar sessão de aporte com ordens e casas do desafio
4. `ADD_ORDER` - Adicionar compra, venda ou subscrição avulsa
5. `UPDATE_ORDER` - Corrigir preço, taxa ou data de uma ordem existente
6. `DELETE_ORDER` - Excluir uma ordem específica
7. `ADD_DIVIDEND` - Registrar dividendo, JCP ou rendimento de FII
8. `ADD_CASH_ENTRY` - Depósito, resgate ou ajuste na Caixinha
9. `ADD_CORPORATE_ACTION` - Bonificação, split, inplit, amortização ou troca de ticker
10. `UPDATE_PORTFOLIO_GOALS` - Alterar modo de meta, valor do ciclo e banda de tolerância
11. `CONFIGURE_CHALLENGE` - Ativar/desativar o Desafio de Aportes ou mudar preset e ciclo
12. `TOGGLE_CHALLENGE_CELL` - Marcar ou desmarcar uma casa do Desafio
13. `SET_MANUAL_OVERRIDES` - Atualizar VP de referência, LPA, VPA, DPA, teto ou P/VP
14. `UPSERT_CUSTOM_GOAL` - Criar ou atualizar meta livre (patrimônio total, por classe ou renda passiva mensal)
15. `DELETE_CUSTOM_GOAL` - Remover uma meta livre existente por ID
16. `UPSERT_PIGGY_BANK` - Criar ou atualizar cofrinho (INVESTMENT_CASH ou PERSONAL_GOAL)
17. `UPSERT_CUSTODY_POOL` - Criar, atualizar ou desmembrar um CustodyPool (Cofre Único Virtual CDI)
18. `ADD_PIGGY_BANK_ENTRY` - Registrar entrada, saque, rendimento ou reposição em cofrinho PERSONAL_GOAL
19. `TRANSFER_PIGGY_BANK` - Transferir valor entre dois cofrinhos (mesmo escopo ou PERSONAL_GOAL <-> INVESTMENT_CASH)
20. `RECONCILE_CUSTODY_POOL` - Informar saldo real do pool e opcionalmente alocar rendimento CDI livre

---

### Backward Compatibility

`v1` and `v2` schemas and patch protocols remain frozen for backward compatibility (see ADR-008). The local stdio MCP server is a `v1.1c` addition only; agents using `schemaVersion: 1` or `schemaVersion: 2` continue to work without modification.

### Related ADRs (subsequent)

This local `stdio` MCP server is complemented by the following ADRs:

- [ADR-010](./ADR-010-schema-v4-monthly-tax.md) — Schema v4, Planejamento Mensal e Blindagem Fiscal IRPF 2026 (ativo o `schemaVersion: 4` no MCP e no Context Pack).
- [ADR-012](./ADR-012-crypto-international-mcp-ecosystem.md) — Cripto & Internacional: CoinGecko + Yahoo, `?market=B3|US|CRYPTO`, 8 casas decimais, conversão USD→BRL, IRPF segregado e MCP `--market` (o snapshot offline consumido por `--market`/`APORTELAB_MARKET_FILE`).
- [ADR-013](./ADR-013-layer0-guardrails-modularization.md) — Guardrails determinísticos da Camada 0 (`npm run check:invariants`, orçamento de linhas `<= 600`, anti-compactação `<= 260` chars, isolamento ESLint em `src/lib/finance/**`, `SENSITIVE_FALSE_ALLOWLIST` por caminho relativo e modularização incremental).

