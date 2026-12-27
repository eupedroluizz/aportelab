/**
 * Local-First persistence layer — Dexie.js database definitions.
 *
 * Two completely isolated databases are used so the fictional demo portfolio
 * can never contaminate the real user portfolio:
 *   - `aportelab_user_db` (`DB_NAMES.USER`)
 *   - `aportelab_demo_db` (`DB_NAMES.DEMO`)
 *
 * Tables:
 *   - `meta`           key/value metadata (schema version, backup counters)
 *   - `stateSnapshots` versioned `PortfolioState` snapshots (`current` + safety copies)
 *   - `quarantine`     raw corrupt payloads kept for download before any reset
 *   - `fileHandles`    optional Chromium `FileSystemFileHandle` persistence
 */

import Dexie, { type Table } from 'dexie';
import { DB_NAMES } from '@/lib/domain/constants';

export type StorageMode = 'user' | 'demo';

export type QuarantineSource = 'indexeddb' | 'import' | 'local_file' | 'unknown';

export interface MetaRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface StateSnapshotRecord {
  /** Primary key. `current` holds the live state; safety copies use descriptive keys. */
  key: string;
  label: string;
  mode: StorageMode;
  schemaVersion: number;
  /** Raw, not-yet-validated payload. Validated with Zod when read. */
  state: unknown;
  createdAt: string;
}

export interface QuarantineRecord {
  id?: number;
  source: QuarantineSource;
  reason: string;
  rawJson: string;
  issues: string[];
  createdAt: string;
}

export interface FileHandleRecord {
  key: string;
  handle: unknown;
  updatedAt: string;
}

/**
 * Well-known `meta` keys. Kept in one place so repository, backup and
 * local-file-sync never drift apart.
 */
export const META_KEYS = {
  SCHEMA_VERSION: 'schemaVersion',
  LAST_EXPORTED_AT: 'lastExportedAt',
  UNEXPORTED_MUTATIONS: 'unexportedMutations',
  LAST_MUTATION_AT: 'lastMutationAt',
  LOCAL_FILE_HASH: 'localFileHash',
  LOCAL_FILE_NAME: 'localFileName',
} as const;

/** Primary key used by the live `PortfolioState` snapshot. */
export const CURRENT_SNAPSHOT_KEY = 'current';

/** Primary key used by the optional local `FileSystemFileHandle`. */
export const LOCAL_FILE_HANDLE_KEY = 'local_file';

/**
 * Dexie database with a typed schema. Instances are always created through
 * `getDatabase(mode)` so user and demo data live in separate databases.
 */
export class AporteLabDatabase extends Dexie {
  declare meta: Table<MetaRecord, string>;
  declare stateSnapshots: Table<StateSnapshotRecord, string>;
  declare quarantine: Table<QuarantineRecord, number>;
  declare fileHandles: Table<FileHandleRecord, string>;

  readonly mode: StorageMode;

  constructor(name: string, mode: StorageMode) {
    super(name);
    this.mode = mode;
    this.version(1).stores({
      meta: '&key',
      stateSnapshots: '&key, label, createdAt',
      quarantine: '++id, createdAt, source',
      fileHandles: '&key',
    });
  }
}

const instances: Partial<Record<StorageMode, AporteLabDatabase>> = {};

/**
 * Returns the singleton database for a storage mode. Creating a Dexie
 * instance is side-effect free; the connection opens lazily on first query.
 */
export function getDatabase(mode: StorageMode): AporteLabDatabase {
  const existing = instances[mode];
  if (existing) return existing;
  const name = mode === 'demo' ? DB_NAMES.DEMO : DB_NAMES.USER;
  const created = new AporteLabDatabase(name, mode);
  instances[mode] = created;
  return created;
}

export function getDatabaseName(mode: StorageMode): string {
  return mode === 'demo' ? DB_NAMES.DEMO : DB_NAMES.USER;
}

/** Guard for SSR/Node environments where IndexedDB does not exist. */
export function isIndexedDbAvailable(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

/**
 * Closes open database connections. Safe to call in tests or on unmount.
 */
export async function closeDatabases(): Promise<void> {
  for (const mode of ['user', 'demo'] as const) {
    const db = instances[mode];
    if (!db) continue;
    try {
      db.close();
    } catch {
      // Ignore close errors — the connection may already be closed.
    }
  }
}

/**
 * Deletes both databases and forgets cached instances. Intended for tests and
 * for the explicit "reset everything" recovery flow.
 */
export async function deleteDatabases(): Promise<void> {
  await closeDatabases();
  for (const mode of ['user', 'demo'] as const) {
    try {
      await Dexie.delete(getDatabaseName(mode));
    } catch {
      // Ignore missing databases.
    }
    delete instances[mode];
  }
}

/** Test helper: forget cached instances without deleting the underlying data. */
export function resetDatabaseInstances(): void {
  for (const mode of ['user', 'demo'] as const) {
    delete instances[mode];
  }
}
