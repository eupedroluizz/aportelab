/**
 * Frozen v1.2d contracts for client-side encrypted backups (`.aportelab.enc`).
 *
 * Zero external dependencies — built strictly on the native Web Crypto API
 * (PBKDF2-SHA256 >= 600,000 iterations + AES-256-GCM with 16-byte random salt
 * and 12-byte random IV).
 */

export const ENCRYPTED_BACKUP_FORMAT = 'aportelab.encrypted-backup' as const;
export const ENCRYPTED_BACKUP_VERSION = 1 as const;
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 8;
export const ENCRYPTED_BACKUP_SALT_BYTES = 16;
export const ENCRYPTED_BACKUP_IV_BYTES = 12;

export interface EncryptedBackupKdfParams {
  algorithm: 'PBKDF2';
  hash: 'SHA-256';
  iterations: number;
  saltBase64: string;
}

export interface EncryptedBackupCipherParams {
  algorithm: 'AES-256-GCM';
  ivBase64: string;
}

export interface EncryptedBackupEnvelope {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: typeof ENCRYPTED_BACKUP_VERSION;
  kdf: EncryptedBackupKdfParams;
  cipher: EncryptedBackupCipherParams;
  ciphertextBase64: string;
  createdAt: string;
}

export type EncryptedBackupErrorCode =
  | 'INVALID_ENVELOPE'
  | 'WRONG_PASSPHRASE_OR_CORRUPTED'
  | 'WEAK_PASSPHRASE'
  | 'UNSUPPORTED_VERSION'
  | 'CRYPTO_UNAVAILABLE';

export class EncryptedBackupError extends Error {
  readonly code: EncryptedBackupErrorCode;

  constructor(code: EncryptedBackupErrorCode, message: string) {
    super(message);
    this.name = 'EncryptedBackupError';
    this.code = code;
  }
}
