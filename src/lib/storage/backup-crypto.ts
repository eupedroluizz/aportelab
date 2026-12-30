/**
 * Client-side encrypted backup engine (`.aportelab.enc`).
 * Phase 0 typed seam — full implementation and TDD suite owned by Worker 1.
 */

import type { BackupEnvelope, PortfolioState } from '@/lib/domain/types';
import {
  EncryptedBackupError,
  type EncryptedBackupEnvelope,
} from './backup-crypto-contracts';

export interface EncryptedPortfolioBackupResult {
  envelope: EncryptedBackupEnvelope;
  json: string;
  filename: string;
}

export function isEncryptedBackupJson(_raw: string): boolean {
  return false;
}

export async function encryptBackupEnvelope(
  _envelope: BackupEnvelope,
  _passphrase: string,
): Promise<EncryptedBackupEnvelope> {
  throw new EncryptedBackupError(
    'CRYPTO_UNAVAILABLE',
    'encryptBackupEnvelope not yet implemented.',
  );
}

export async function encryptPortfolioBackup(
  _state: PortfolioState,
  _passphrase: string,
  _options?: { exportedAt?: string },
): Promise<EncryptedPortfolioBackupResult> {
  throw new EncryptedBackupError(
    'CRYPTO_UNAVAILABLE',
    'encryptPortfolioBackup not yet implemented.',
  );
}

export async function decryptBackupEnvelope(
  _rawJsonOrObj: string | unknown,
  _passphrase: string,
): Promise<BackupEnvelope> {
  throw new EncryptedBackupError(
    'CRYPTO_UNAVAILABLE',
    'decryptBackupEnvelope not yet implemented.',
  );
}
