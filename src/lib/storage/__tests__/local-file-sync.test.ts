import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import { exportBackup } from '@/lib/storage/backup';
import { deleteDatabases, getDatabase } from '@/lib/storage/db';
import {
  LocalFileSyncError,
  clearStoredFileHandle,
  detectExternalChanges,
  isFileSystemAccessSupported,
  loadStoredFileHandle,
  readLastKnownFileHash,
  recordLastKnownFile,
  storeFileHandle,
  verifyPermission,
  writeBackupEnvelopeToFile,
  type FileSystemFileHandleLike,
} from '@/lib/storage/local-file-sync';

interface FakeHandle {
  handle: FileSystemFileHandleLike;
  getContent: () => string;
  setContent: (value: string) => void;
  setPermission: (value: PermissionState, requestResult?: PermissionState) => void;
}

function createFakeHandle(initialContent: string): FakeHandle {
  let content = initialContent;
  let permission: PermissionState = 'granted';
  let requestResult: PermissionState = 'granted';

  const handle: FileSystemFileHandleLike = {
    kind: 'file',
    name: 'carteira.aportelab.json',
    async getFile() {
      return { text: async () => content } as unknown as File;
    },
    async createWritable() {
      return {
        async write(data: string) {
          content = data;
        },
        async close() {
          // no-op
        },
      };
    },
    async queryPermission() {
      return permission;
    },
    async requestPermission() {
      return requestResult;
    },
  };

  return {
    handle,
    getContent: () => content,
    setContent: (value: string) => {
      content = value;
    },
    setPermission: (value: PermissionState, requested: PermissionState = 'granted') => {
      permission = value;
      requestResult = requested;
    },
  };
}

describe('optional File System Access API bridge', () => {
  beforeEach(async () => {
    await deleteDatabases();
  });

  afterEach(async () => {
    await deleteDatabases();
  });

  it('detects support via the showOpenFilePicker feature check', () => {
    // jsdom does not implement File System Access; must degrade gracefully.
    expect(isFileSystemAccessSupported()).toBe(false);
  });

  it('verifies and requests readwrite permission', async () => {
    const fake = createFakeHandle('{}');
    expect(await verifyPermission(fake.handle, 'readwrite', false)).toBe(true);

    fake.setPermission('prompt', 'granted');
    expect(await verifyPermission(fake.handle, 'readwrite', false)).toBe(false);
    expect(await verifyPermission(fake.handle, 'readwrite', true)).toBe(true);

    fake.setPermission('denied', 'denied');
    expect(await verifyPermission(fake.handle, 'readwrite', true)).toBe(false);
  });

  it('writes a validated backup envelope and detects external changes via SHA-256', async () => {
    const fake = createFakeHandle('');
    const state = createDemoPortfolioState();
    const exported = await exportBackup(state, {
      exportedAt: '2026-12-23T21:30:00Z',
    });

    const writeResult = await writeBackupEnvelopeToFile(fake.handle, exported.json);
    expect(writeResult.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(fake.getContent()).toContain('checksumSha256');

    // Same hash → unchanged.
    const unchanged = await detectExternalChanges(fake.handle, writeResult.hash);
    expect(unchanged.status).toBe('unchanged');

    // A local agent edits the file: must surface a candidate, never overwrite.
    const changedState = {
      ...state,
      portfolio: { ...state.portfolio, name: 'Edited by local agent' },
    };
    const changedEnvelope = await exportBackup(changedState, {
      exportedAt: '2026-12-23T22:00:00Z',
    });
    fake.setContent(changedEnvelope.json);
    const before = fake.getContent();

    const changed = await detectExternalChanges(fake.handle, writeResult.hash);
    expect(changed.status).toBe('changed');
    expect(fake.getContent()).toBe(before);
    if (changed.status === 'changed') {
      expect(changed.state.portfolio.name).toBe('Edited by local agent');
      expect(changed.hash).not.toBe(writeResult.hash);
    }
  });

  it('returns invalid candidates for tampered or malformed files', async () => {
    const fake = createFakeHandle('{broken json');
    const malformed = await detectExternalChanges(fake.handle, 'abc');
    expect(malformed.status).toBe('invalid');
    if (malformed.status === 'invalid') {
      expect(malformed.reason).toBe('INVALID_JSON');
    }

    const exported = await exportBackup(createDemoPortfolioState());
    const tampered = JSON.parse(exported.json) as Record<string, unknown>;
    (tampered.payload as Record<string, unknown>).portfolio = {
      ...((tampered.payload as Record<string, unknown>).portfolio as Record<string, unknown>),
      name: 'Tampered',
    };
    fake.setContent(JSON.stringify(tampered));

    const badChecksum = await detectExternalChanges(fake.handle, 'abc');
    expect(badChecksum.status).toBe('invalid');
    if (badChecksum.status === 'invalid') {
      expect(badChecksum.reason).toBe('CHECKSUM_MISMATCH');
    }
  });

  it('refuses to write an invalid envelope', async () => {
    const fake = createFakeHandle('original');
    await expect(
      writeBackupEnvelopeToFile(fake.handle, '{"schemaVersion":1}'),
    ).rejects.toBeInstanceOf(LocalFileSyncError);
    expect(fake.getContent()).toBe('original');
  });

  it('persists and clears the file handle and last known hash in IndexedDB', async () => {
    const db = getDatabase('user');
    // Real FileSystemFileHandle instances are structured-cloneable; the fake
    // handle's methods are not, so use a cloneable stand-in for this test.
    const handle = { kind: 'file', name: 'carteira.aportelab.json' } as FileSystemFileHandleLike;

    expect(await loadStoredFileHandle(db)).toBeNull();
    await storeFileHandle(db, handle);
    const loaded = await loadStoredFileHandle(db);
    expect(loaded?.name).toBe('carteira.aportelab.json');

    await recordLastKnownFile(db, { hash: 'a'.repeat(64), name: 'carteira.aportelab.json' });
    expect(await readLastKnownFileHash(db)).toBe('a'.repeat(64));

    await clearStoredFileHandle(db);
    expect(await loadStoredFileHandle(db)).toBeNull();
    expect(await readLastKnownFileHash(db)).toBeNull();
  });
});
