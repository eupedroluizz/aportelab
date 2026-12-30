# `aportelab-mcp` — Local stdio MCP Server

Read-only Model Context Protocol (MCP) server for AporteLab, exposed via **stdio only** (JSON-RPC 2.0). It evaluates a local AporteLab backup JSON file without ever mutating disk or IndexedDB, reusing the pure `src/lib/finance/` engine and `src/lib/ai/patch-engine.ts`.

> **Transport:** `stdio` — no HTTP endpoint, no WebSocket, no port binding. All logging goes to `stderr`; `console.log()` on `stdout` is forbidden because it corrupts JSON-RPC framing.

## Build

Requires Node.js `>= 22.0.0`.

```bash
# From the package directory
cd packages/aportelab-mcp
npm ci
npm run build        # esbuild -> dist/cli.js (bundled ESM, #!/usr/bin/env node)
npm run typecheck    # tsc --noEmit
npm run test         # vitest run
npm run dev          # tsx --tsconfig tsconfig.json src/cli.ts
```

The built binary is `dist/cli.js` and is exposed via the `aportelab-mcp` bin entry.

## Usage with Claude Desktop

Add to your Claude Desktop config (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "aportelab": {
      "command": "node",
      "args": ["/abs/path/to/aportelab/packages/aportelab-mcp/dist/cli.js", "--file", "/abs/path/to/carteira.aportelab.json"],
      "env": {
        "APORTELAB_MARKET_FILE": "/abs/path/to/market-snapshot.json",
        "APORTELAB_ZEN_MODE": "1"
      }
    }
  }
}
```

- `--file <backup.json>` (required unless `--demo` or `APORTELAB_BACKUP_FILE` is set): loads an exported AporteLab backup JSON (v1/v2/v3/v4 accepted).
- `--market <snapshot.json>`: optional offline `MarketContext` with a `quotes` record for evaluation/simulation with zero network calls.
- `--zen`: enables Zen Mode — omits all absolute `R$`/`US$` values and owned quantities, returning only relative percentages/counts.
- `--demo`: runs against the bundled offline demo fixtures (no `--file` needed).

## Usage with OpenCode

OpenCode can spawn the local MCP server over stdio:

```json
{
  "mcpServers": {
    "aportelab": {
      "command": "node",
      "args": ["./packages/aportelab-mcp/dist/cli.js", "--file", "./carteira.aportelab.json", "--market", "./market-snapshot.json", "--zen"]
    }
  }
}
```

Or run directly:

```bash
node packages/aportelab-mcp/dist/cli.js --file carteira.aportelab.json --market market-snapshot.json --zen
```

## CLI Flags

| Flag | Description |
| :--- | :--- |
| `--file <path>` | Path to the backup JSON file to evaluate (v1–v4 accepted). |
| `--market <path>` | Optional market snapshot JSON for offline quote context. |
| `--zen` | Zen Mode: redacts `R$`/`US$` amounts and owned quantities. |
| `--demo` | Use bundled offline demo fixtures (no `--file` required). |

## MCP Contract

- **Transport:** stdio, JSON-RPC 2.0.
- **Read-only:** never mutates disk or IndexedDB; the user reviews and applies approved patches in the web app.
- **`dryRun: true` only:** `propose_action_patch` rejects `dryRun: false` with `APPLY_NOT_SUPPORTED_IN_MCP`.
- **4 Resources:** `aportelab://summary`, `aportelab://positions`, `aportelab://goals`, `aportelab://context-pack`.
- **3 Tools:** `evaluate_portfolio`, `simulate_rebalance`, `propose_action_patch`.
- **Zen Mode:** monotonic across `CRYPTO`/`INTERNATIONAL` — `--zen` / `APORTELAB_ZEN_MODE=1` / per-tool `zenMode` redacts both `R$` and `US$`.

See [`ADR-009`](../../docs/adr/ADR-009-mcp-local-stdio.md) and [`ADR-013`](../../docs/adr/ADR-013-layer0-guardrails-modularization.md).
