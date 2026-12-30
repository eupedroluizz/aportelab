/**
 * Client-side encrypted backup engine (`.aportelab.enc`).
 *
 * AES-256-GCM over a PBKDF2-SHA-256 derived key (600,000 iterations,
 * 16-byte salt, 12-byte IV). Zero external dependencies — Web Crypto API.
 */

import type { BackupEnvelope, PortfolioState } from '@/lib/domain/types';
import { getTodayCivilDateSaoPaulo } from '@/lib/finance/decimal';
import {
  createBackupEnvelope,
  parseBackupJson,
  verifyBackupChecksum,
} from '@/lib/storage/backup';
import {
  EncryptedBackupError,
  ENCRYPTED_BACKUP_FORMAT,
  ENCRYPTED_BACKUP_IV_BYTES,
  ENCRYPTED_BACKUP_SALT_BYTES,
  ENCRYPTED_BACKUP_VERSION,
  MIN_PASSPHRASE_LENGTH,
  PBKDF2_ITERATIONS,
  type EncryptedBackupEnvelope,
} from './backup-crypto-contracts';
import { z } from 'zod';

export interface EncryptedPortfolioBackupResult {
  envelope: EncryptedBackupEnvelope;
  json: string;
  filename: string;
}

const BASE64_REGEX = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c?.subtle || !c.getRandomValues) {
    throw new EncryptedBackupError(
      'CRYPTO_UNAVAILABLE',
      'Web Crypto API (crypto.subtle, crypto.getRandomValues) is not available.',
    );
  }
  return c;
}

function base64ToBytes(s: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64_REGEX.test(s)) return null;
  try {
    const binary = atob(s);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array<ArrayBuffer>): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  getCrypto().getRandomValues(bytes);
  return bytes;
}

async function importPassphraseKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function isEncryptedBackupJson(raw: string): boolean {
  if (!raw) return false;
  try {
    const obj: unknown = JSON.parse(raw);
    return (
      typeof obj === 'object' &&
      obj !== null &&
      (obj as { format?: unknown }).format === ENCRYPTED_BACKUP_FORMAT
    );
  } catch {
    return false;
  }
}

export async function encryptBackupEnvelope(
  envelope: BackupEnvelope,
  passphrase: string,
): Promise<EncryptedBackupEnvelope> {
  if (passphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
    throw new EncryptedBackupError(
      'WEAK_PASSPHRASE',
      `passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`,
    );
  }
  const c = getCrypto();
  const salt = randomBytes(ENCRYPTED_BACKUP_SALT_BYTES);
  const iv = randomBytes(ENCRYPTED_BACKUP_IV_BYTES);
  const key = await importPassphraseKey(passphrase, salt, PBKDF2_ITERATIONS);

  const plaintext = new Uint8Array(new TextEncoder().encode(JSON.stringify(envelope)));
  let ciphertext: ArrayBuffer;
  try {
    ciphertext = await c.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plaintext,
    );
  } catch {
    throw new EncryptedBackupError(
      'CRYPTO_UNAVAILABLE',
      'AES-GCM encryption failed.',
    );
  }

  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    kdf: {
      algorithm: 'PBKDF2',
      hash: 'SHA-256',
      iterations: PBKDF2_ITERATIONS,
      saltBase64: bytesToBase64(salt),
    },
    cipher: {
      algorithm: 'AES-256-GCM',
      ivBase64: bytesToBase64(iv),
    },
    ciphertextBase64: bytesToBase64(new Uint8Array(ciphertext)),
    createdAt: new Date().toISOString(),
  };
}

export async function encryptPortfolioBackup(
  state: PortfolioState,
  passphrase: string,
  options: { exportedAt?: string } = {},
): Promise<EncryptedPortfolioBackupResult> {
  const backupEnvelope = await createBackupEnvelope(state, options);
  const encrypted = await encryptBackupEnvelope(backupEnvelope, passphrase);
  const today = options.exportedAt?.slice(0, 10) ?? getTodayCivilDateSaoPaulo();
  return {
    envelope: encrypted,
    json: JSON.stringify(encrypted, null, 2),
    filename: `aportelab-backup-${today}.aportelab.enc`,
  };
}

const StrictEncryptedEnvelopeSchema = z.strictObject({
  format: z.literal(ENCRYPTED_BACKUP_FORMAT),
  version: z.literal(ENCRYPTED_BACKUP_VERSION),
  kdf: z.strictObject({
    algorithm: z.literal('PBKDF2'),
    hash: z.literal('SHA-256'),
    iterations: z.number().int().min(PBKDF2_ITERATIONS).max(2_000_000),
    saltBase64: z.string().regex(BASE64_REGEX),
  }),
  cipher: z.strictObject({
    algorithm: z.literal('AES-256-GCM'),
    ivBase64: z.string().regex(BASE64_REGEX),
  }),
  ciphertextBase64: z.string().min(1).regex(BASE64_REGEX),
  createdAt: z.string().min(1),
});

export async function decryptBackupEnvelope(
  rawJsonOrObj: string | unknown,
  passphrase: string,
): Promise<BackupEnvelope> {
  const c = getCrypto();

  let obj: unknown;
  if (typeof rawJsonOrObj === 'string') {
    try {
      obj = JSON.parse(rawJsonOrObj);
    } catch {
      throw new EncryptedBackupError('INVALID_ENVELOPE', 'Encrypted backup is not valid JSON.');
    }
  } else {
    obj = rawJsonOrObj;
  }

  const format = (obj as { format?: unknown } | null)?.format;
  const version = (obj as { version?: unknown } | null)?.version;
  if (format === ENCRYPTED_BACKUP_FORMAT && version !== ENCRYPTED_BACKUP_VERSION) {
    throw new EncryptedBackupError(
      'UNSUPPORTED_VERSION',
      `Unsupported encrypted backup version: ${String(version)}.`,
    );
  }

  const parsed = StrictEncryptedEnvelopeSchema.safeParse(obj);
  if (!parsed.success) {
    throw new EncryptedBackupError(
      'INVALID_ENVELOPE',
      `Invalid encrypted backup envelope: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ')}`,
    );
  }

  const salt = base64ToBytes(parsed.data.kdf.saltBase64);
  const iv = base64ToBytes(parsed.data.cipher.ivBase64);
  const ciphertext = base64ToBytes(parsed.data.ciphertextBase64);
  if (
    !salt ||
    salt.length !== ENCRYPTED_BACKUP_SALT_BYTES ||
    !iv ||
    iv.length !== ENCRYPTED_BACKUP_IV_BYTES ||
    !ciphertext ||
    ciphertext.length === 0
  ) {
    throw new EncryptedBackupError('INVALID_ENVELOPE', 'Encrypted backup has invalid salt/IV/ciphertext.');
  }

  const key = await importPassphraseKey(passphrase, salt, parsed.data.kdf.iterations);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await c.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext,
    );
  } catch {
    throw new EncryptedBackupError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Failed to decrypt the encrypted backup (wrong passphrase or corrupted data).',
    );
  }

  const plaintextJson = new TextDecoder().decode(plaintext);
  const importResult = await parseBackupJson(plaintextJson);
  if (importResult.status !== 'ok') {
    throw new EncryptedBackupError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Decrypted backup failed schema or checksum validation.',
    );
  }
  if (!(await verifyBackupChecksum(importResult.envelope))) {
    throw new EncryptedBackupError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Decrypted backup checksum verification failed.',
    );
  }
  return importResult.envelope;
}
