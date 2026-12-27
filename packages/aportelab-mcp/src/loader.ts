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
    } catch {
      // Fall through to demo on any file/parse error
    }
  }

  return {
    state: createDemoPortfolioState(),
    zenMode,
    source: 'demo',
  };
}
