import { createAporteLabMcpServer } from './server';
import { loadPortfolioState } from './loader';
import { createDemoMarketContext } from '@/lib/storage/demo-fixtures';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

async function main() {
  const args = process.argv.slice(2);
  let file: string | undefined;
  let demo = false;
  let zen = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      console.error(`aportelab-mcp - Local stdio MCP server

Usage:aportelab-mcp [options]

Options:
  --file <path>   Load PortfolioState from a backup JSON file (v1/v2/v3)
  --demo          Use offline demo portfolio state (fictional tickers)
  --zen           Enable Zen Mode (relative_only privacy, omits R$ values)
  --help, -h      Show this help

Environment:
  APORTELAB_BACKUP_FILE  Backup JSON file path
  APORTELAB_ZEN_MODE=1   Enable Zen Mode`);
      process.exit(0);
    }
    if (arg === '--file') {
      if (i + 1 >= args.length || args[i + 1] == null || args[i + 1].startsWith('-')) {
        console.error('Erro: --file requer um caminho de arquivo. Próximo argumento não pode ser uma flag.');
        process.exit(1);
      }
      file = args[++i];
    } else if (arg === '--demo') {
      demo = true;
    } else if (arg === '--zen') {
      zen = true;
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  const result = await loadPortfolioState({ file, demo, zen });
  const market = result.source === 'demo' ? createDemoMarketContext() : undefined;

  const { server } = createAporteLabMcpServer({
    state: result.state,
    market,
    zenMode: result.zenMode,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`aportelab-mcp started (source: ${result.source}, zenMode: ${result.zenMode})`);
}

main().catch((err) => {
  console.error('aportelab-mcp failed to start:', err);
  process.exit(1);
});
