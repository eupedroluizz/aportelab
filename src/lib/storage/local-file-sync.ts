/**
 * Optional Chromium File System Access API bridge.
 *
 * Allows the web app and a local agent to share the same `carteira.aportelab.json`
 * file. Every external change is surfaced as a candidate for the Diff Modal —
 * this module NEVER silently overwrites the user's state.
 */

import { computeSha256Hex, parseBackupJson, type BackupImportFailureReason } from './backup';
import type { BackupEnvelope, PortfolioState } from '@/lib/domain/types';
import {
  LOCAL_FILE_HANDLE_KEY,
  META_KEYS,
  type AporteLabDatabase,
} from './db';

export interface FileSystemWritableStreamLike {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  kind?: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(options?: { keepExistingData?: boolean }): Promise<FileSystemWritableStreamLike>;
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
}

interface PickerFileType {
  description?: string;
  accept: Record<string, string[]>;
}

interface PickerOptions {
  types?: PickerFileType[];
  excludeAcceptAllOption?: boolean;
  multiple?: boolean;
  suggestedName?: string;
}

type ShowOpenFilePicker = (options?: PickerOptions) => Promise<FileSystemFileHandleLike[]>;

export class LocalFileSyncError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = 'LocalFileSyncError';
    this.issues = issues;
  }
}

export class LocalFileSyncUnsupportedError extends LocalFileSyncError {
  constructor() {
    super('File System Access API is not supported in this browser.');
    this.name = 'LocalFileSyncUnsupportedError';
  }
}

/**
 * Feature detection exactly as specified: `'showOpenFilePicker' in window`.
 */
export function isFileSystemAccessSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'showOpenFilePicker' in window;
}

/** Opens the native picker and returns the chosen JSON file handle. */
export async function pickBackupFile(): Promise<FileSystemFileHandleLike> {
  if (!isFileSystemAccessSupported()) throw new LocalFileSyncUnsupportedError();
  const picker = (window as unknown as { showOpenFilePicker?: ShowOpenFilePicker })
    .showOpenFilePicker;
  if (!picker) throw new LocalFileSyncUnsupportedError();

  const handles = await picker({
    multiple: false,
    excludeAcceptAllOption: false,
    types: [
      {
        description: 'AporteLab backup (.json)',
        accept: { 'application/json': ['.json'] },
      },
    ],
  });
  const handle = handles[0];
  if (!handle) throw new LocalFileSyncError('No file was selected.');
  return handle;
}

/**
 * Verifies (and optionally requests) a permission. Missing permission APIs are
 * treated as "cannot verify" rather than hard failures.
 */
export async function verifyPermission(
  handle: FileSystemFileHandleLike,
  mode: 'read' | 'readwrite' = 'readwrite',
  request = false,
): Promise<boolean> {
  const descriptor = { mode };

  if (handle.queryPermission) {
    const current = await handle.queryPermission(descriptor);
    if (current === 'granted') return true;
    if (current === 'denied') return false;
    if (!request) return false;
  } else if (!request) {
    return true;
  }

  if (!handle.requestPermission) return false;
  return (await handle.requestPermission(descriptor)) === 'granted';
}

export async function readFileText(handle: FileSystemFileHandleLike): Promise<string> {
  const file = await handle.getFile();
  return file.text();
}

/** Persists the chosen `FileSystemFileHandle` in IndexedDB. */
export async function storeFileHandle(
  db: AporteLabDatabase,
  handle: FileSystemFileHandleLike,
  now: Date = new Date(),
): Promise<void> {
  await db.fileHandles.put({
    key: LOCAL_FILE_HANDLE_KEY,
    handle,
    updatedAt: now.toISOString(),
  });
}

export async function loadStoredFileHandle(
  db: AporteLabDatabase,
): Promise<FileSystemFileHandleLike | null> {
  const record = await db.fileHandles.get(LOCAL_FILE_HANDLE_KEY);
  if (!record?.handle) return null;
  return record.handle as FileSystemFileHandleLike;
}

export async function clearStoredFileHandle(db: AporteLabDatabase): Promise<void> {
  await db.fileHandles.delete(LOCAL_FILE_HANDLE_KEY);
  await db.meta.delete(META_KEYS.LOCAL_FILE_HASH);
  await db.meta.delete(META_KEYS.LOCAL_FILE_NAME);
}

export interface FileReadResultOk {
  status: 'ok';
  rawJson: string;
  hash: string;
  envelope: BackupEnvelope;
  state: PortfolioState;
}

export interface FileReadResultInvalid {
  status: 'invalid';
  rawJson: string;
  hash: string;
  reason: BackupImportFailureReason;
  issues: string[];
}

export type FileReadResult = FileReadResultOk | FileReadResultInvalid;

/**
 * Reads and validates a linked file without writing anything.
 */
export async function readEnvelopeFromFile(
  handle: FileSystemFileHandleLike,
): Promise<FileReadResult> {
  const rawJson = await readFileText(handle);
  const hash = await computeSha256Hex(rawJson);
  const parsed = await parseBackupJson(rawJson);
  if (parsed.status !== 'ok') {
    return {
      status: 'invalid',
      rawJson,
      hash,
      reason: parsed.reason,
      issues: parsed.issues,
    };
  }
  return {
    status: 'ok',
    rawJson,
    hash,
    envelope: parsed.envelope,
    state: parsed.state,
  };
}

export interface WriteFileResult {
  hash: string;
  bytes: number;
}

/**
 * Safely writes a backup envelope to the linked file:
 *  1. the envelope is re-validated before touching the file;
 *  2. the previous content is kept in memory for rollback;
 *  3. the full string is written and the stream is closed.
 */
export async function writeBackupEnvelopeToFile(
  handle: FileSystemFileHandleLike,
  envelopeJson: string,
): Promise<WriteFileResult> {
  const validation = await parseBackupJson(envelopeJson);
  if (validation.status !== 'ok') {
    throw new LocalFileSyncError(
      'Refusing to write an invalid AporteLab backup envelope.',
      validation.issues,
    );
  }

  const contents = envelopeJson.endsWith('\n') ? envelopeJson : `${envelopeJson}\n`;

  let previous: string | null = null;
  try {
    previous = await readFileText(handle);
  } catch {
    previous = null;
  }

  try {
    const writable = await handle.createWritable({ keepExistingData: false });
    await writable.write(contents);
    await writable.close();
  } catch (error) {
    if (previous !== null && previous.length > 0) {
      try {
        const rollback = await handle.createWritable({ keepExistingData: false });
        await rollback.write(previous);
        await rollback.close();
      } catch {
        // Rollback is best-effort; the original error is more important.
      }
    }
    throw error;
  }

  return {
    hash: await computeSha256Hex(contents),
    bytes: new TextEncoder().encode(contents).length,
  };
}

export type ExternalChangeResult =
  | { status: 'unchanged'; hash: string }
  | {
      status: 'changed';
      hash: string;
      rawJson: string;
      envelope: BackupEnvelope;
      state: PortfolioState;
    }
  | {
      status: 'invalid';
      hash: string;
      rawJson: string;
      reason: BackupImportFailureReason;
      issues: string[];
    };

/**
 * Compares the current file hash against the last known hash. A changed file is
 * returned as a candidate for the Diff Modal; nothing is applied automatically.
 */
export async function detectExternalChanges(
  handle: FileSystemFileHandleLike,
  lastKnownHash: string | null,
): Promise<ExternalChangeResult> {
  const result = await readEnvelopeFromFile(handle);

  if (result.status === 'invalid') {
    return {
      status: 'invalid',
      hash: result.hash,
      rawJson: result.rawJson,
      reason: result.reason,
      issues: result.issues,
    };
  }

  if (lastKnownHash && lastKnownHash.toLowerCase() === result.hash.toLowerCase()) {
    return { status: 'unchanged', hash: result.hash };
  }

  return {
    status: 'changed',
    hash: result.hash,
    rawJson: result.rawJson,
    envelope: result.envelope,
    state: result.state,
  };
}

export async function readLastKnownFileHash(
  db: AporteLabDatabase,
): Promise<string | null> {
  const record = await db.meta.get(META_KEYS.LOCAL_FILE_HASH);
  return typeof record?.value === 'string' ? record.value : null;
}

export async function recordLastKnownFile(
  db: AporteLabDatabase,
  input: { hash: string; name?: string },
  now: Date = new Date(),
): Promise<void> {
  const timestamp = now.toISOString();
  await db.meta.bulkPut([
    { key: META_KEYS.LOCAL_FILE_HASH, value: input.hash, updatedAt: timestamp },
    {
      key: META_KEYS.LOCAL_FILE_NAME,
      value: input.name ?? null,
      updatedAt: timestamp,
    },
  ]);
}
