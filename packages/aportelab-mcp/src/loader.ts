import { readFile } from 'node:fs/promises';
import { parseBackupJson } from '@/lib/storage/backup';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import type { PortfolioState } from '@/lib/domain/types';

export interface LoaderOptions {
  file?: string;
  demo?: boolean;
  zen?: boolean;
}

export interface LoaderResult {
  state: PortfolioState;
  zenMode: boolean;
  source: 'file' | 'demo';
}

export async function loadPortfolioState(options: LoaderOptions): Promise<LoaderResult> {
  const zenMode = options.zen === true || process.env.APORTELAB_ZEN_MODE === '1';

  if (options.demo === true) {
    return {
      state: createDemoPortfolioState(),
      zenMode,
      source: 'demo',
    };
  }

  const filePath = options.file ?? process.env.APORTELAB_BACKUP_FILE;
  if (filePath) {
    try {
      const raw = await readFile(filePath, 'utf-8');
      const result = await parseBackupJson(raw);
      if (result.status === 'ok' && result.state) {
        return {
          state: result.state,
          zenMode,
          source: 'file',
        };
      }
      // Explicit error for invalid/mismatched/checksum backups — never silently fall into demo
      const reason = (result as { reason?: string }).reason || 'unknown error';
      const message = (result as { message?: string }).message || 'Arquivo de backup inválido ou corrompido.';
      console.error(`Erro ao carregar backup: ${reason}`);
      console.error(message);
      process.exit(1);
    } catch (err: any) {
      console.error('Erro ao ler arquivo de backup:', err.message);
      process.exit(1);
    }
  }

  // If no file path provided and no demo flag, show error and exit
  if (!options.demo) {
    console.error('Erro: Nenhum arquivo de backup especificado (use --file ou APORTELAB_BACKUP_FILE) e modo demo não ativado.');
    process.exit(1);
  }

  return {
    state: createDemoPortfolioState(),
    zenMode,
    source: 'demo',
  };
}
