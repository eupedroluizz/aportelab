/**
 * ACID repository for `PortfolioState` with mode isolation, in-memory Undo and
 * cross-tab sync through `BroadcastChannel('aportelab-sync')`.
 */

import { BROADCAST_CHANNEL_NAME } from '@/lib/domain/constants';
import { PortfolioStateSchema } from '@/lib/domain/schemas';
import { asDecimalString, type PortfolioState } from '@/lib/domain/types';
import { computeBackupStatus, type BackupStatus } from './backup';
import {
  CURRENT_SNAPSHOT_KEY,
  LOCAL_FILE_HANDLE_KEY,
  META_KEYS,
  getDatabase,
  isIndexedDbAvailable,
  type AporteLabDatabase,
  type FileHandleRecord,
  type QuarantineRecord,
  type StorageMode,
} from './db';
import { createDemoPortfolioState } from './demo-fixtures';
import { CURRENT_DEMO_FIXTURE_VERSION } from './storage-keys';
import {
  STORAGE_SCHEMA_VERSION,
  createDefaultInvestmentCashPiggyBank,
  createDefaultMonthlyPlanningState,
  loadAndRecoverState,
  recordSchemaVersion,
  validatePortfolioState,
  type QuarantineResult,
} from './migrations';

export const DEFAULT_UNDO_DEPTH = 20;

export class InvalidPortfolioStateError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid PortfolioState: ${issues.join('; ')}`);
    this.name = 'InvalidPortfolioStateError';
    this.issues = issues;
  }
}

export class StorageUnavailableError extends Error {
  constructor() {
    super('IndexedDB is not available in this environment.');
    this.name = 'StorageUnavailableError';
  }
}

/**
 * Creates a valid, empty `PortfolioState` used for first-run users and after an
 * explicit reset.
 */
export function createEmptyPortfolioState(
  name = 'Minha Carteira',
  now: Date = new Date(),
): PortfolioState {
  const timestamp = now.toISOString();
  return {
    portfolio: {
      id: 'portfolio-main',
      name,
      goalMode: 'percentage',
      toleranceBandPct: asDecimalString('3'),
      currency: 'BRL',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    assets: [],
    cashLedger: [],
    contributionSessions: [],
    orders: [],
    corporateActions: [],
    dividends: [],
    challenge: {
      enabled: false,
      preset: '60_aportes',
      cycleNumber: 1,
      enforceFloorRule: true,
      cells: [],
    },
    customGoals: [],
    piggyBanks: [createDefaultInvestmentCashPiggyBank()],
    custodyPools: [],
    piggyBankEntries: [],
    monthlyPlanning: createDefaultMonthlyPlanningState(),
    appliedPatches: [],
  };
}

export type RepositoryLoadResult =
  | {
      status: 'ok';
      state: PortfolioState;
      source: 'stored' | 'created' | 'migrated';
      migrated: boolean;
      fromVersion: number;
      appliedMigrations: string[];
    }
  | { status: 'quarantined'; recovery: QuarantineResult };

export interface SaveOptions {
  /** Push the previous state onto the Undo stack (default `true`). */
  recordUndo?: boolean;
  /** Increment the unexported-mutation counter (default `true`). */
  markMutation?: boolean;
  /** Notify other tabs (default `true`). */
  broadcast?: boolean;
}

export interface PortfolioRepositoryOptions {
  mode?: StorageMode;
  db?: AporteLabDatabase;
  now?: () => Date;
  /** Disable BroadcastChannel (useful in SSR/tests). Default `true`. */
  enableBroadcast?: boolean;
  undoDepth?: number;
}

interface SyncMessage {
  type: 'state-updated';
  mode: StorageMode;
  state: unknown;
  sourceId: string;
}

type StateListener = (state: PortfolioState) => void;

let sourceCounter = 0;

function nextSourceId(): string {
  sourceCounter += 1;
  return `repo-${sourceCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

function randomId(prefix: string): string {
  const uuid =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}

export class PortfolioRepository {
  readonly mode: StorageMode;

  private readonly db: AporteLabDatabase;
  private readonly now: () => Date;
  private readonly undoDepth: number;
  private readonly sourceId = nextSourceId();
  private readonly undoStack: PortfolioState[] = [];
  private readonly listeners = new Set<StateListener>();
  private readonly channel: BroadcastChannel | null = null;

  constructor(options: PortfolioRepositoryOptions = {}) {
    this.mode = options.mode ?? 'user';
    this.db = options.db ?? getDatabase(this.mode);
    this.now = options.now ?? (() => new Date());
    this.undoDepth = options.undoDepth ?? DEFAULT_UNDO_DEPTH;

    if (options.enableBroadcast !== false) {
      this.channel = createChannel((message) => this.handleSyncMessage(message));
    }
  }

  /** Underlying Dexie database (exposed for backup / local-file helpers). */
  get database(): AporteLabDatabase {
    return this.db;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  /**
   * Loads the current state, creating an empty portfolio on first run and
   * surfacing quarantined corruption instead of throwing.
   */
  async load(): Promise<RepositoryLoadResult> {
    this.assertAvailable();
    const result = await loadAndRecoverState(this.db, this.mode, {
      now: this.now(),
    });

    if (result.status === 'quarantined') {
      return { status: 'quarantined', recovery: result.recovery };
    }

    if (result.status === 'empty') {
      const state =
        this.mode === 'demo'
          ? createDemoPortfolioState()
          : createEmptyPortfolioState(undefined, this.now());
      await this.save(state, {
        recordUndo: false,
        markMutation: false,
        broadcast: false,
      });
      if (this.mode === 'demo') {
        await this.recordDemoFixtureVersion();
      }
      return {
        status: 'ok',
        state,
        source: 'created',
        migrated: false,
        fromVersion: 0,
        appliedMigrations: [],
      };
    }

    if (this.mode === 'demo') {
      const fixtureMeta = await this.db.meta.get(META_KEYS.DEMO_FIXTURE_VERSION);
      const storedVersion =
        typeof fixtureMeta?.value === 'number' ? fixtureMeta.value : 0;
      if (storedVersion < CURRENT_DEMO_FIXTURE_VERSION) {
        const freshDemo = await this.resetDemo();
        return {
          status: 'ok',
          state: freshDemo,
          source: 'created',
          migrated: false,
          fromVersion: result.fromVersion,
          appliedMigrations: [],
        };
      }
    }

    return {
      status: 'ok',
      state: result.state,
      source: result.migrated ? 'migrated' : 'stored',
      migrated: result.migrated,
      fromVersion: result.fromVersion,
      appliedMigrations: result.appliedMigrations,
    };
  }

  /**
   * Resets the isolated demo database back to the latest `createDemoPortfolioState()`
   * fixture and updates `DEMO_FIXTURE_VERSION` in metadata.
   */
  async resetDemo(): Promise<PortfolioState> {
    this.assertAvailable();
    this.undoStack.length = 0;
    const freshDemo = createDemoPortfolioState();
    const saved = await this.save(freshDemo, {
      recordUndo: false,
      markMutation: false,
      broadcast: false,
    });
    await this.recordDemoFixtureVersion();
    return saved;
  }

  private async recordDemoFixtureVersion(): Promise<void> {
    await this.db.meta.put({
      key: META_KEYS.DEMO_FIXTURE_VERSION,
      value: CURRENT_DEMO_FIXTURE_VERSION,
      updatedAt: this.now().toISOString(),
    });
  }

  /**
   * Validates and persists a complete state in a single Dexie transaction.
   * The previous state is pushed onto the in-memory Undo stack.
   */
  async save(state: PortfolioState, options: SaveOptions = {}): Promise<PortfolioState> {
    this.assertAvailable();

    const parsed = PortfolioStateSchema.safeParse(state);
    if (!parsed.success) {
      throw new InvalidPortfolioStateError(
        parsed.error.issues.map((issue) => {
          const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
          return `${path}: ${issue.message}`;
        }),
      );
    }

    const validated = parsed.data as PortfolioState;
    const now = this.now();
    const timestamp = now.toISOString();
    let previous: PortfolioState | null = null;

    await this.db.transaction(
      'rw',
      this.db.stateSnapshots,
      this.db.meta,
      async () => {
        if (options.recordUndo !== false) {
          const record = await this.db.stateSnapshots.get(CURRENT_SNAPSHOT_KEY);
          if (record) {
            const previousValidation = validatePortfolioState(record.state);
            if (previousValidation.success) previous = previousValidation.state;
          }
        }

        await this.db.stateSnapshots.put({
          key: CURRENT_SNAPSHOT_KEY,
          label: CURRENT_SNAPSHOT_KEY,
          mode: this.mode,
          schemaVersion: STORAGE_SCHEMA_VERSION,
          state: validated,
          createdAt: timestamp,
        });

        await this.db.meta.put({
          key: META_KEYS.SCHEMA_VERSION,
          value: STORAGE_SCHEMA_VERSION,
          updatedAt: timestamp,
        });

        if (options.markMutation !== false) {
          const counter = await this.db.meta.get(META_KEYS.UNEXPORTED_MUTATIONS);
          const currentCount =
            typeof counter?.value === 'number' && Number.isFinite(counter.value)
              ? counter.value
              : 0;
          await this.db.meta.put({
            key: META_KEYS.UNEXPORTED_MUTATIONS,
            value: currentCount + 1,
            updatedAt: timestamp,
          });
          await this.db.meta.put({
            key: META_KEYS.LAST_MUTATION_AT,
            value: timestamp,
            updatedAt: timestamp,
          });
        }
      },
    );

    if (previous) this.pushUndo(previous);
    if (options.broadcast !== false) this.broadcast(validated);
    return validated;
  }

  /** Alias used by the patch engine: commit a computed next state with Undo. */
  async commitState(
    nextState: PortfolioState,
    options: SaveOptions = { recordUndo: true },
  ): Promise<PortfolioState> {
    return this.save(nextState, options);
  }

  /**
   * Restores the most recent pre-mutation snapshot. Returns `null` when the
   * stack is empty.
   */
  async undo(): Promise<PortfolioState | null> {
    const previous = this.undoStack.pop();
    if (!previous) return null;
    const restored = await this.save(previous, {
      recordUndo: false,
      markMutation: false,
    });
    return restored;
  }

  clearUndo(): void {
    this.undoStack.length = 0;
  }

  /** Subscribes to state updates coming from other tabs (and Undo). */
  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async getBackupStatus(now: Date = this.now()): Promise<BackupStatus> {
    const mutations = await this.getMetaValue(META_KEYS.UNEXPORTED_MUTATIONS);
    const lastExportedAt = await this.getMetaValue(META_KEYS.LAST_EXPORTED_AT);
    return computeBackupStatus(
      {
        unexportedMutations:
          typeof mutations === 'number' ? mutations : 0,
        lastExportedAt:
          typeof lastExportedAt === 'string' ? lastExportedAt : null,
      },
      now,
    );
  }

  /** Resets the mutation counter after a successful export. */
  async markExported(now: Date = this.now()): Promise<void> {
    const timestamp = now.toISOString();
    await this.db.meta.bulkPut([
      { key: META_KEYS.LAST_EXPORTED_AT, value: timestamp, updatedAt: timestamp },
      { key: META_KEYS.UNEXPORTED_MUTATIONS, value: 0, updatedAt: timestamp },
    ]);
  }

  async getQuarantine(): Promise<QuarantineRecord[]> {
    return this.db.quarantine.orderBy('createdAt').reverse().toArray();
  }

  /** Removes a quarantine record after the user has downloaded/reset. */
  async dismissQuarantine(id: number): Promise<void> {
    await this.db.quarantine.delete(id);
  }

  /** Clears the live state and Undo stack, keeping quarantine for download. */
  async clearState(): Promise<void> {
    this.clearUndo();
    await this.db.transaction(
      'rw',
      this.db.stateSnapshots,
      this.db.meta,
      async () => {
        await this.db.stateSnapshots.delete(CURRENT_SNAPSHOT_KEY);
        await this.db.meta.put({
          key: META_KEYS.SCHEMA_VERSION,
          value: STORAGE_SCHEMA_VERSION,
          updatedAt: this.now().toISOString(),
        });
      },
    );
  }

  /** Persists an optional Chromium file handle in the dedicated store. */
  async saveFileHandle(handle: unknown): Promise<void> {
    const record: FileHandleRecord = {
      key: LOCAL_FILE_HANDLE_KEY,
      handle,
      updatedAt: this.now().toISOString(),
    };
    await this.db.fileHandles.put(record);
  }

  async getFileHandle(): Promise<unknown | null> {
    const record = await this.db.fileHandles.get(LOCAL_FILE_HANDLE_KEY);
    return record?.handle ?? null;
  }

  async clearFileHandle(): Promise<void> {
    await this.db.fileHandles.delete(LOCAL_FILE_HANDLE_KEY);
  }

  async getMetaValue(key: string): Promise<unknown> {
    const record = await this.db.meta.get(key);
    return record?.value;
  }

  async setMetaValue(key: string, value: unknown): Promise<void> {
    await this.db.meta.put({
      key,
      value,
      updatedAt: this.now().toISOString(),
    });
  }

  /** Writes the schema-version metadata (used after migrations). */
  async syncSchemaVersion(): Promise<void> {
    await recordSchemaVersion(this.db, this.now());
  }

  dispose(): void {
    this.listeners.clear();
    this.clearUndo();
    try {
      this.channel?.close();
    } catch {
      // Ignore channel close errors.
    }
  }

  private pushUndo(state: PortfolioState): void {
    this.undoStack.push(cloneState(state));
    while (this.undoStack.length > this.undoDepth) {
      this.undoStack.shift();
    }
  }

  private broadcast(state: PortfolioState): void {
    if (!this.channel) return;
    const message: SyncMessage = {
      type: 'state-updated',
      mode: this.mode,
      state,
      sourceId: this.sourceId,
    };
    try {
      this.channel.postMessage(message);
    } catch {
      // Cross-tab sync is best-effort and must never break a save.
    }
  }

  private handleSyncMessage(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const message = data as Partial<SyncMessage>;
    if (
      message.type !== 'state-updated' ||
      message.mode !== this.mode ||
      message.sourceId === this.sourceId
    ) {
      return;
    }
    const validation = validatePortfolioState(message.state);
    if (!validation.success) return;
    for (const listener of this.listeners) {
      try {
        listener(validation.state);
      } catch {
        // A broken listener must not break the others.
      }
    }
  }

  private assertAvailable(): void {
    if (!isIndexedDbAvailable()) throw new StorageUnavailableError();
  }
}

/**
 * BroadcastChannel is not available in every environment (older browsers,
 * some Node test runners). Sync is optional, so failures degrade gracefully.
 */
function createChannel(onMessage: (data: unknown) => void): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<unknown>) => onMessage(event.data);
    return channel;
  } catch {
    return null;
  }
}

function cloneState(state: PortfolioState): PortfolioState {
  return JSON.parse(JSON.stringify(state)) as PortfolioState;
}

export function createRepository(
  mode: StorageMode = 'user',
  options: Omit<PortfolioRepositoryOptions, 'mode'> = {},
): PortfolioRepository {
  return new PortfolioRepository({ mode, ...options });
}

/** Generates a repository-scoped unique id (used by the patch engine). */
export function createEntityId(prefix: string): string {
  return randomId(prefix);
}
