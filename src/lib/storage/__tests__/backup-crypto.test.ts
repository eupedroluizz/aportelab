import { describe, expect, it } from 'vitest';
import {
  ENCRYPTED_BACKUP_FORMAT,
  ENCRYPTED_BACKUP_VERSION,
  type EncryptedBackupEnvelope,
} from '@/lib/storage/backup-crypto-contracts';
import {
  decryptBackupEnvelope,
  encryptBackupEnvelope,
  encryptPortfolioBackup,
  isEncryptedBackupJson,
} from '@/lib/storage/backup-crypto';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import { exportBackup } from '@/lib/storage/backup';

const STRONG_PASSPHRASE = 'correct horse battery staple';

async function encryptDemo(passphrase = STRONG_PASSPHRASE, exportedAt?: string) {
  const state = createDemoPortfolioState();
  const result = await encryptPortfolioBackup(state, passphrase, { exportedAt });
  return { state, result };
}

function flipByteInBase64(b64: string): string {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const idx = Math.floor(bytes.length / 2);
  bytes[idx] = (bytes[idx] ?? 0) ^ 0xff;
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

describe('backup-crypto encryption', () => {
  it('round-trips a demo portfolio through encrypt/decrypt keeping checksum, assets and orders intact', async () => {
    const { state, result } = await encryptDemo(STRONG_PASSPHRASE, '2026-12-23T21:30:00Z');

    expect(result.filename).toMatch(/^aportelab-backup-\d{4}-\d{2}-\d{2}\.aportelab\.enc$/);
    expect(result.envelope.format).toBe(ENCRYPTED_BACKUP_FORMAT);
    expect(result.envelope.version).toBe(ENCRYPTED_BACKUP_VERSION);
    expect(result.envelope.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const decrypted = await decryptBackupEnvelope(result.json, STRONG_PASSPHRASE);
    const { verifyBackupChecksum } = await import('@/lib/storage/backup');
    expect(await verifyBackupChecksum(decrypted)).toBe(true);
    expect(decrypted.payload.assets).toEqual(state.assets);
    expect(decrypted.payload.orders).toEqual(state.orders);
  });

  it('uses the exportedAt date for the filename when provided', async () => {
    const { result } = await encryptDemo(STRONG_PASSPHRASE, '2026-12-23T21:30:00Z');
    expect(result.filename).toBe('aportelab-backup-2026-12-23.aportelab.enc');
  });

  it('rejects a wrong passphrase with WRONG_PASSPHRASE_OR_CORRUPTED', async () => {
    const { result } = await encryptDemo();
    await expect(decryptBackupEnvelope(result.json, 'wrong password!')).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
    });
  });

  it.each(['salt', 'iv', 'ciphertext'] as const)('rejects a tampered %s with WRONG_PASSPHRASE_OR_CORRUPTED', async (kind) => {
    const { result } = await encryptDemo();
    const obj = JSON.parse(result.json) as EncryptedBackupEnvelope;
    if (kind === 'salt') obj.kdf.saltBase64 = flipByteInBase64(obj.kdf.saltBase64);
    if (kind === 'iv') obj.cipher.ivBase64 = flipByteInBase64(obj.cipher.ivBase64);
    if (kind === 'ciphertext') obj.ciphertextBase64 = flipByteInBase64(obj.ciphertextBase64);
    await expect(
      decryptBackupEnvelope(JSON.stringify(obj), STRONG_PASSPHRASE),
    ).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
    });
  });

  it('produces different salt, iv and ciphertext across two encryptions of the same state', async () => {
    const { result: r1 } = await encryptDemo();
    const { result: r2 } = await encryptDemo();
    expect(r1.envelope.kdf.saltBase64).not.toBe(r2.envelope.kdf.saltBase64);
    expect(r1.envelope.cipher.ivBase64).not.toBe(r2.envelope.cipher.ivBase64);
    expect(r1.envelope.ciphertextBase64).not.toBe(r2.envelope.ciphertextBase64);
  });

  it.each(['1234567', '        ', ' short '])('rejects weak passphrase %j with WEAK_PASSPHRASE', async (weak) => {
    const state = createDemoPortfolioState();
    await expect(encryptPortfolioBackup(state, weak)).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'WEAK_PASSPHRASE',
    });
    await expect(encryptBackupEnvelope({} as never, weak)).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'WEAK_PASSPHRASE',
    });
  });

  it('rejects malformed JSON and non-encrypted envelopes with INVALID_ENVELOPE', async () => {
    await expect(decryptBackupEnvelope('not json at all', STRONG_PASSPHRASE)).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'INVALID_ENVELOPE',
    });
    await expect(
      decryptBackupEnvelope(JSON.stringify({ format: 'some-other.format', version: 1 }), STRONG_PASSPHRASE),
    ).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'INVALID_ENVELOPE',
    });
    await expect(decryptBackupEnvelope('42', STRONG_PASSPHRASE)).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'INVALID_ENVELOPE',
    });
  });

  it('rejects a future version (version: 2) with UNSUPPORTED_VERSION', async () => {
    const { result } = await encryptDemo();
    const obj = JSON.parse(result.json) as EncryptedBackupEnvelope;
    obj.version = 2 as never;
    await expect(decryptBackupEnvelope(JSON.stringify(obj), STRONG_PASSPHRASE)).rejects.toMatchObject({
      name: 'EncryptedBackupError',
      code: 'UNSUPPORTED_VERSION',
    });
  });

  it('isEncryptedBackupJson detects encrypted envelopes and rejects normal/garbage text', async () => {
    const { result } = await encryptDemo();
    expect(isEncryptedBackupJson(result.json)).toBe(true);

    const normal = await exportBackup(createDemoPortfolioState());
    expect(isEncryptedBackupJson(normal.json)).toBe(false);
    expect(isEncryptedBackupJson('not json')).toBe(false);
    expect(isEncryptedBackupJson('')).toBe(false);
    expect(isEncryptedBackupJson('42')).toBe(false);
    expect(isEncryptedBackupJson(JSON.stringify({ format: 'other.format', version: 1 }))).toBe(false);
  });

  it('encrypts an arbitrary already-signed BackupEnvelope without re-creating it', async () => {
    const state = createDemoPortfolioState();
    const normal = await exportBackup(state, { exportedAt: '2026-12-23T21:30:00Z' });
    const envelope = await encryptBackupEnvelope(normal.envelope, STRONG_PASSPHRASE);
    expect(envelope.format).toBe(ENCRYPTED_BACKUP_FORMAT);
    expect(envelope.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const decrypted = await decryptBackupEnvelope(JSON.stringify(envelope), STRONG_PASSPHRASE);
    expect(decrypted.checksumSha256).toBe(normal.envelope.checksumSha256);
    expect(decrypted.payload).toEqual(normal.envelope.payload);
  });
});
