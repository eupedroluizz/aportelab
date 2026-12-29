import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAporteLabMcpServer } from './server';
import { loadPortfolioState } from './loader';
import { createDemoMarketContext } from '@/lib/storage/demo-fixtures';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

export interface CliArgs {
  file?: string;
  marketFile?: string;
  demo: boolean;
  zen: boolean;
  help: boolean;
}

const HELP_TEXT = `aportelab-mcp - Local stdio MCP server

Usage:aportelab-mcp [options]

Options:
  --file <path>   Load PortfolioState from a backup JSON file (v1/v2/v3/v4)
  --market <path> Load offline MarketContext snapshot JSON (object with a "quotes" record)
  --demo          Use offline demo portfolio state (fictional tickers)
  --zen           Enable Zen Mode (relative_only privacy, omits R$ and US$ values)
  --help, -h      Show this help

Environment:
  APORTELAB_BACKUP_FILE  Backup JSON file path
  APORTELAB_MARKET_FILE  MarketContext snapshot JSON file path (same as --market)
  APORTELAB_ZEN_MODE=1   Enable Zen Mode`;

/**
 * Pure argv parser (exported for tests). Throws a clear Error when a value
 * flag such as `--market`/`--file` is missing its value or receives another
 * flag as its value (a leading `-` is never accepted as a path).
 */
export function parseCliArgs(args: readonly string[]): CliArgs {
  const parsed: CliArgs = { demo: false, zen: false, help: false };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--help' || arg === '-h') {
      parsed.help = true;
      return parsed;
    }
    if (arg === '--file' || arg === '--market') {
      const next = args[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error(
          `Erro: ${arg} requer um caminho de arquivo. Próximo argumento não pode ser uma flag.`,
        );
      }
      if (arg === '--file') {
        parsed.file = next;
      } else {
        parsed.marketFile = next;
      }
      i += 1;
    } else if (arg === '--demo') {
      parsed.demo = true;
    } else if (arg === '--zen') {
      parsed.zen = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return parsed;
}

async function main() {
  let args: CliArgs;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }

  if (args.help) {
    console.error(HELP_TEXT);
    process.exit(0);
  }

  const result = await loadPortfolioState({
    file: args.file,
    demo: args.demo,
    zen: args.zen,
    marketFile: args.marketFile,
  });
  // An explicit --market snapshot always wins; without one, --demo keeps its
  // offline fixture market and --file mode evaluates from the backup alone.
  const market = result.market ?? (result.source === 'demo' ? createDemoMarketContext() : undefined);

  const { server } = createAporteLabMcpServer({
    state: result.state,
    market,
    zenMode: result.zenMode,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`aportelab-mcp started (source: ${result.source}, zenMode: ${result.zenMode})`);
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return pathToFileURL(resolve(entry)).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main().catch((err) => {
    console.error('aportelab-mcp failed to start:', err);
    process.exit(1);
  });
}
