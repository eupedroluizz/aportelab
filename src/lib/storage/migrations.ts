/**
 * Versioned migration, validation and corruption-quarantine pipeline.
 *
 * Rules:
 *  1. A `pre_migration_vN` safety snapshot is written before any upgrade.
 *  2. Any payload failing `PortfolioStateSchema` is moved to the `quarantine`
 *     store (raw JSON preserved for download) and never silently discarded.
 *  3. A payload from a newer schema version is quarantined instead of being
 *     partially interpreted.
 */

import { z } from 'zod';
import {
  DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID,
  SCHEMA_VERSION,
} from '@/lib/domain/constants';
import { PortfolioStateSchema } from '@/lib/domain/schemas';
import type {
  MonthlyPlanningState,
  PiggyBank,
  PortfolioState,
} from '@/lib/domain/types';
import type {
  AporteLabDatabase,
  QuarantineRecord,
  QuarantineSource,
  StorageMode,
} from './db';
import { CURRENT_SNAPSHOT_KEY, META_KEYS } from './storage-keys';

/** Current persisted `PortfolioState` schema version. */
export const STORAGE_SCHEMA_VERSION = SCHEMA_VERSION;

export interface MigrationStep {
  from: number;
  to: number;
  description: string;
  migrate: (raw: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * v0 → v1: early local prototypes stored assets without `tickerHistory`,
 * a challenge block or the `appliedPatches` audit log.
 */
const migrationV0ToV1: MigrationStep = {
  from: 0,
  to: 1,
  description: 'Backfill tickerHistory, challenge and appliedPatches fields',
  migrate: (raw) => {
    const next = cloneRecord(raw);
    if (!Array.isArray(next.appliedPatches)) next.appliedPatches = [];
    if (!next.challenge || typeof next.challenge !== 'object') {
      next.challenge = {
        enabled: false,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: [],
      };
    }
    if (Array.isArray(next.assets)) {
      next.assets = next.assets.map((asset) => {
        if (!asset || typeof asset !== 'object') return asset;
        const record = asset as Record<string, unknown>;
        if (!Array.isArray(record.tickerHistory)) {
          return { ...record, tickerHistory: [] };
        }
        return record;
      });
    }
    return next;
  },
};

/**
 * v1 → v2: v1 backups and IndexedDB snapshots did not have `customGoals`.
 */
const migrationV1ToV2: MigrationStep = {
  from: 1,
  to: 2,
  description: 'Backfill customGoals array for schema v2',
  migrate: (raw) => {
    const next = cloneRecord(raw);
    if (!Array.isArray(next.customGoals)) {
      next.customGoals = [];
    }
    return next;
  },
};

/**
 * Creates the canonical default INVESTMENT_CASH piggy bank ("Saldo p/ Aporte").
 */
export function createDefaultInvestmentCashPiggyBank(): PiggyBank {
  return {
    id: DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID,
    name: 'Saldo p/ Aporte',
    scope: 'INVESTMENT_CASH',
    category: 'INVESTMENT_RESERVE',
    isDefaultInvestmentCash: true,
    allowTemporaryOverdraft: false,
    archived: false,
  };
}

/**
 * Resolves the canonical active default `INVESTMENT_CASH` piggy bank ID.
 * Falls back to `DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID` when none is found.
 */
export function resolveDefaultInvestmentCashId(
  piggyBanks?: ReadonlyArray<
    | Pick<PiggyBank, 'id' | 'scope' | 'isDefaultInvestmentCash' | 'archived'>
    | Record<string, unknown>
  >,
): string {
  if (Array.isArray(piggyBanks)) {
    const match = piggyBanks.find(
      (pb) =>
        pb &&
        typeof pb === 'object' &&
        pb.scope === 'INVESTMENT_CASH' &&
        pb.isDefaultInvestmentCash === true &&
        !pb.archived &&
        typeof pb.id === 'string' &&
        pb.id.length > 0,
    );
    if (match && typeof match.id === 'string') {
      return match.id;
    }
  }
  return DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID;
}

/**
 * v2 → v3: introduces isolated piggyBanks, custodyPools and piggyBankEntries,
 * creates the default INVESTMENT_CASH piggy bank ("Saldo p/ Aporte") and
 * associates existing cashLedger entries without data loss.
 */
const migrationV2ToV3: MigrationStep = {
  from: 2,
  to: 3,
  description:
    'Create default INVESTMENT_CASH piggy bank, backfill cashLedger piggyBankId and initialize custodyPools/piggyBankEntries for schema v3',
  migrate: (raw) => {
    const next = cloneRecord(raw);
    const existingPiggyBanks = Array.isArray(next.piggyBanks)
      ? (next.piggyBanks as Record<string, unknown>[])
      : [];

    const hasDefaultInvestmentCash = existingPiggyBanks.some(
      (pb) =>
        pb &&
        typeof pb === 'object' &&
        (pb.id === DEFAULT_INVESTMENT_CASH_PIGGY_BANK_ID ||
          (pb.scope === 'INVESTMENT_CASH' &&
            pb.isDefaultInvestmentCash === true &&
            !pb.archived)),
    );

    const nextPiggyBanks = hasDefaultInvestmentCash
      ? existingPiggyBanks
      : [createDefaultInvestmentCashPiggyBank(), ...existingPiggyBanks];
    next.piggyBanks = nextPiggyBanks;

    const defaultInvestmentCashId = resolveDefaultInvestmentCashId(nextPiggyBanks);

    if (Array.isArray(next.cashLedger)) {
      next.cashLedger = next.cashLedger.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        const record = entry as Record<string, unknown>;
        if (typeof record.piggyBankId !== 'string' || record.piggyBankId.length === 0) {
          return {
            ...record,
            piggyBankId: defaultInvestmentCashId,
          };
        }
        return record;
      });
    }

    if (!Array.isArray(next.custodyPools)) {
      next.custodyPools = [];
    }
    if (!Array.isArray(next.piggyBankEntries)) {
      next.piggyBankEntries = [];
    }

    return next;
  },
};

/**
 * Creates the canonical default `MonthlyPlanningState` (opt-in disabled by default).
 */
export function createDefaultMonthlyPlanningState(): MonthlyPlanningState {
  return {
    enabled: false,
    defaultWithdrawalDay: 1,
    incomeSources: [],
    waterfalls: [],
    expenseRules: [],
    planTemplates: [],
    executions: [],
  };
}

/**
 * v3 → v4: introduces opt-in monthly planning (`monthlyPlanning`) without
 * altering any v1/v2/v3 portfolio, cash ledger, or piggy bank records.
 */
const migrationV3ToV4: MigrationStep = {
  from: 3,
  to: 4,
  description: 'Initialize opt-in monthlyPlanning state for schema v4',
  migrate: (raw) => {
    const next = cloneRecord(raw);
    if (!next.monthlyPlanning || typeof next.monthlyPlanning !== 'object' || Array.isArray(next.monthlyPlanning)) {
      next.monthlyPlanning = createDefaultMonthlyPlanningState();
    } else {
      const mp = next.monthlyPlanning as Record<string, unknown>;
      next.monthlyPlanning = {
        enabled: typeof mp.enabled === 'boolean' ? mp.enabled : false,
        defaultWithdrawalDay:
          typeof mp.defaultWithdrawalDay === 'number' &&
          Number.isInteger(mp.defaultWithdrawalDay) &&
          mp.defaultWithdrawalDay >= 1 &&
          mp.defaultWithdrawalDay <= 31
            ? mp.defaultWithdrawalDay
            : 1,
        incomeSources: Array.isArray(mp.incomeSources) ? mp.incomeSources : [],
        waterfalls: Array.isArray(mp.waterfalls) ? mp.waterfalls : [],
        expenseRules: Array.isArray(mp.expenseRules) ? mp.expenseRules : [],
        planTemplates: Array.isArray(mp.planTemplates) ? mp.planTemplates : [],
        executions: Array.isArray(mp.executions) ? mp.executions : [],
      };
    }
    return next;
  },
};

/** Ordered registry of available migration steps. */
export const MIGRATIONS: readonly MigrationStep[] = [
  migrationV0ToV1,
  migrationV1ToV2,
  migrationV2ToV3,
  migrationV3ToV4,
];

export class MigrationPathError extends Error {
  readonly fromVersion: number;

  constructor(fromVersion: number, toVersion: number) {
    super(`No migration path from schema version ${fromVersion} to ${toVersion}`);
    this.name = 'MigrationPathError';
    this.fromVersion = fromVersion;
  }
}

export interface MigrationPipelineResult {
  raw: Record<string, unknown>;
  fromVersion: number;
  toVersion: number;
  applied: string[];
}

/**
 * Pure migration pipeline: walks the registry from `fromVersion` up to the
 * current version. Throws `MigrationPathError` when a step is missing.
 */
export function applyMigrationPipeline(
  raw: Record<string, unknown>,
  fromVersion: number,
  toVersion: number = STORAGE_SCHEMA_VERSION,
): MigrationPipelineResult {
  let current = cloneRecord(raw);
  let version = fromVersion;
  const applied: string[] = [];

  while (version < toVersion) {
    const step = MIGRATIONS.find((candidate) => candidate.from === version);
    if (!step || step.to > toVersion) {
      throw new MigrationPathError(version, toVersion);
    }
    current = step.migrate(current);
    applied.push(`v${step.from}->v${step.to}: ${step.description}`);
    version = step.to;
  }

  return { raw: current, fromVersion, toVersion, applied };
}

export type ValidationResult =
  | { success: true; state: PortfolioState }
  | { success: false; issues: string[] };

/** Formats Zod issues into stable, human-readable strings. */
export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
}

/** Validates an unknown payload against `PortfolioStateSchema`. */
export function validatePortfolioState(raw: unknown): ValidationResult {
  const parsed = PortfolioStateSchema.safeParse(raw);
  if (parsed.success) {
    return { success: true, state: parsed.data as PortfolioState };
  }
  return { success: false, issues: formatZodIssues(parsed.error) };
}

export interface QuarantineInput {
  source: QuarantineSource;
  raw: unknown;
  issues: string[];
  reason: string;
  now?: Date;
}

export interface QuarantineResult {
  quarantineId: number;
  source: QuarantineSource;
  reason: string;
  issues: string[];
  rawJson: string;
  createdAt: string;
}

/**
 * Moves a corrupt payload into the quarantine store, preserving the exact raw
 * JSON so the UI can offer a download before any reset.
 */
export async function quarantineRawData(
  db: AporteLabDatabase,
  input: QuarantineInput,
): Promise<QuarantineResult> {
  const createdAt = (input.now ?? new Date()).toISOString();
  const rawJson = safeStringify(input.raw);
  const record: QuarantineRecord = {
    source: input.source,
    reason: input.reason,
    rawJson,
    issues: input.issues,
    createdAt,
  };
  const quarantineId = await db.quarantine.add(record);
  return {
    quarantineId: Number(quarantineId),
    source: input.source,
    reason: input.reason,
    issues: input.issues,
    rawJson,
    createdAt,
  };
}

export type StateRecoveryResult =
  | { status: 'empty' }
  | {
      status: 'ok';
      state: PortfolioState;
      migrated: boolean;
      fromVersion: number;
      appliedMigrations: string[];
    }
  | { status: 'quarantined'; recovery: QuarantineResult };

/**
 * Reads the live `current` snapshot, runs the migration pipeline and validates
 * the result. Corrupt data is quarantined and the live pointer is removed so
 * the UI can offer a recovery modal instead of a white screen.
 */
export async function loadAndRecoverState(
  db: AporteLabDatabase,
  mode: StorageMode,
  options: { now?: Date } = {},
): Promise<StateRecoveryResult> {
  const record = await db.stateSnapshots.get(CURRENT_SNAPSHOT_KEY);
  if (!record) return { status: 'empty' };

  const fromVersion =
    typeof record.schemaVersion === 'number' ? record.schemaVersion : 0;

  if (fromVersion > STORAGE_SCHEMA_VERSION) {
    const recovery = await quarantineRawData(db, {
      source: 'indexeddb',
      raw: record.state,
      issues: [
        `Stored schema version ${fromVersion} is newer than supported version ${STORAGE_SCHEMA_VERSION}`,
      ],
      reason: 'FUTURE_SCHEMA_VERSION',
      now: options.now,
    });
    await db.stateSnapshots.delete(CURRENT_SNAPSHOT_KEY);
    return { status: 'quarantined', recovery };
  }

  let raw: unknown = record.state;
  let migrated = false;
  let appliedMigrations: string[] = [];

  if (fromVersion < STORAGE_SCHEMA_VERSION) {
    // Safety snapshot BEFORE touching the payload.
    await db.stateSnapshots.put({
      key: `pre_migration_v${fromVersion}`,
      label: `pre_migration_v${fromVersion}`,
      mode,
      schemaVersion: fromVersion,
      state: record.state,
      createdAt: (options.now ?? new Date()).toISOString(),
    });

    try {
      const result = applyMigrationPipeline(
        asRecord(record.state),
        fromVersion,
        STORAGE_SCHEMA_VERSION,
      );
      raw = result.raw;
      migrated = true;
      appliedMigrations = result.applied;
    } catch (error) {
      const recovery = await quarantineRawData(db, {
        source: 'indexeddb',
        raw: record.state,
        issues: [
          error instanceof Error ? error.message : 'Unknown migration failure',
        ],
        reason: 'MIGRATION_PATH_MISSING',
        now: options.now,
      });
      await db.stateSnapshots.delete(CURRENT_SNAPSHOT_KEY);
      return { status: 'quarantined', recovery };
    }
  }

  const validation = validatePortfolioState(raw);
  if (!validation.success) {
    const recovery = await quarantineRawData(db, {
      source: 'indexeddb',
      raw: record.state,
      issues: validation.issues,
      reason: 'ZOD_VALIDATION_FAILED',
      now: options.now,
    });
    await db.stateSnapshots.delete(CURRENT_SNAPSHOT_KEY);
    return { status: 'quarantined', recovery };
  }

  if (migrated) {
    await db.stateSnapshots.put({
      key: CURRENT_SNAPSHOT_KEY,
      label: CURRENT_SNAPSHOT_KEY,
      mode,
      schemaVersion: STORAGE_SCHEMA_VERSION,
      state: validation.state,
      createdAt: (options.now ?? new Date()).toISOString(),
    });
    await db.meta.put({
      key: META_KEYS.SCHEMA_VERSION,
      value: STORAGE_SCHEMA_VERSION,
      updatedAt: (options.now ?? new Date()).toISOString(),
    });
  }

  return {
    status: 'ok',
    state: validation.state,
    migrated,
    fromVersion,
    appliedMigrations,
  };
}

/** Persists the current schema version metadata after a successful write. */
export async function recordSchemaVersion(
  db: AporteLabDatabase,
  now: Date = new Date(),
): Promise<void> {
  await db.meta.put({
    key: META_KEYS.SCHEMA_VERSION,
    value: STORAGE_SCHEMA_VERSION,
    updatedAt: now.toISOString(),
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function cloneRecord(record: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(record)) as Record<string, unknown>;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}
