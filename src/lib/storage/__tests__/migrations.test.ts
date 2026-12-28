import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import { CURRENT_SNAPSHOT_KEY, deleteDatabases, getDatabase } from '@/lib/storage/db';
import {
  MigrationPathError,
  applyMigrationPipeline,
  loadAndRecoverState,
  resolveDefaultInvestmentCashId,
  validatePortfolioState,
} from '@/lib/storage/migrations';

describe('migration and quarantine pipeline', () => {
  beforeEach(async () => {
    await deleteDatabases();
  });

  afterEach(async () => {
    await deleteDatabases();
  });

  it('writes a pre_migration_v0 safety snapshot before upgrading legacy data', async () => {
    const db = getDatabase('user');
    const legacy = JSON.parse(JSON.stringify(createDemoPortfolioState())) as Record<
      string,
      unknown
    >;
    delete legacy.appliedPatches;
    delete legacy.challenge;
    delete legacy.customGoals;
    const assets = legacy.assets as Array<Record<string, unknown>>;
    for (const asset of assets) delete asset.tickerHistory;

    await db.stateSnapshots.put({
      key: CURRENT_SNAPSHOT_KEY,
      label: CURRENT_SNAPSHOT_KEY,
      mode: 'user',
      schemaVersion: 0,
      state: legacy,
      createdAt: '2025-01-01T00:00:00Z',
    });

    const result = await loadAndRecoverState(db, 'user');
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.migrated).toBe(true);
      expect(result.fromVersion).toBe(0);
      expect(result.state.appliedPatches).toEqual([]);
      expect(result.state.customGoals).toEqual([]);
      expect(result.state.challenge.cells).toHaveLength(0);
      expect(result.state.assets.every((asset) => Array.isArray(asset.tickerHistory))).toBe(
        true,
      );
    }

    const snapshot = await db.stateSnapshots.get('pre_migration_v0');
    expect(snapshot).toBeDefined();
    expect(snapshot?.schemaVersion).toBe(0);
    const snapshotState = snapshot?.state as Record<string, unknown>;
    expect(snapshotState.challenge).toBeUndefined();
    expect(snapshotState.appliedPatches).toBeUndefined();
  });

  it('stores corrupt states in quarantine and preserves raw JSON for download', async () => {
    const db = getDatabase('user');
    const demo = createDemoPortfolioState();
    const corrupt = {
      ...demo,
      portfolio: { ...demo.portfolio, toleranceBandPct: 'not-a-decimal' },
    };

    await db.stateSnapshots.put({
      key: CURRENT_SNAPSHOT_KEY,
      label: CURRENT_SNAPSHOT_KEY,
      mode: 'user',
      schemaVersion: 1,
      state: corrupt,
      createdAt: '2026-01-01T00:00:00Z',
    });

    const result = await loadAndRecoverState(db, 'user');
    expect(result.status).toBe('quarantined');
    if (result.status === 'quarantined') {
      expect(result.recovery.reason).toBe('ZOD_VALIDATION_FAILED');
      expect(result.recovery.source).toBe('indexeddb');
      expect(result.recovery.issues.length).toBeGreaterThan(0);
      expect(result.recovery.rawJson).toContain('not-a-decimal');
    }

    const records = await db.quarantine.toArray();
    expect(records).toHaveLength(1);
    expect(records[0]?.rawJson).toContain('not-a-decimal');
    expect(JSON.parse(records[0]?.rawJson ?? '{}')).toMatchObject({
      portfolio: { toleranceBandPct: 'not-a-decimal' },
    });

    // The invalid live pointer is removed so the app can start cleanly.
    expect(await db.stateSnapshots.get(CURRENT_SNAPSHOT_KEY)).toBeUndefined();
  });

  it('resolves custom active default INVESTMENT_CASH id and quarantines original pre-migration state on validation failure', async () => {
    expect(
      resolveDefaultInvestmentCashId([
        {
          id: 'archived-default',
          scope: 'INVESTMENT_CASH',
          isDefaultInvestmentCash: true,
          archived: true,
        },
        {
          id: 'custom-cash-pb',
          scope: 'INVESTMENT_CASH',
          isDefaultInvestmentCash: true,
          archived: false,
        },
      ]),
    ).toBe('custom-cash-pb');
    expect(resolveDefaultInvestmentCashId([])).toBe('default-investment-cash');

    const db = getDatabase('user');
    const v2Corrupt = JSON.parse(JSON.stringify(createDemoPortfolioState())) as Record<
      string,
      unknown
    >;
    delete v2Corrupt.piggyBanks;
    delete v2Corrupt.custodyPools;
    delete v2Corrupt.piggyBankEntries;
    (v2Corrupt.portfolio as Record<string, unknown>).toleranceBandPct = 'bad';

    await db.stateSnapshots.put({
      key: CURRENT_SNAPSHOT_KEY,
      label: CURRENT_SNAPSHOT_KEY,
      mode: 'user',
      schemaVersion: 2,
      state: v2Corrupt,
      createdAt: '2026-01-01T00:00:00Z',
    });

    const result = await loadAndRecoverState(db, 'user');
    expect(result.status).toBe('quarantined');
    if (result.status === 'quarantined') {
      const quarantined = JSON.parse(result.recovery.rawJson) as Record<string, unknown>;
      expect(quarantined.piggyBanks).toBeUndefined();
    }
  });

  it('migrates v3 snapshots idempotently to v4 with opt-in monthlyPlanning disabled by default', async () => {
    const db = getDatabase('user');
    const v3State = JSON.parse(JSON.stringify(createDemoPortfolioState())) as Record<
      string,
      unknown
    >;
    delete v3State.monthlyPlanning;

    await db.stateSnapshots.put({
      key: CURRENT_SNAPSHOT_KEY,
      label: CURRENT_SNAPSHOT_KEY,
      mode: 'user',
      schemaVersion: 3,
      state: v3State,
      createdAt: '2026-10-01T00:00:00Z',
    });

    const result = await loadAndRecoverState(db, 'user');
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.migrated).toBe(true);
      expect(result.fromVersion).toBe(3);
      expect(result.state.monthlyPlanning).toEqual({
        enabled: false,
        defaultWithdrawalDay: 1,
        incomeSources: [],
        waterfalls: [],
        expenseRules: [],
        planTemplates: [],
        executions: [],
      });
    }

    const preMigration = await db.stateSnapshots.get('pre_migration_v3');
    expect(preMigration).toBeDefined();
    expect(preMigration?.schemaVersion).toBe(3);

    // Running migration step again on an already-migrated state is idempotent.
    const idempotent = applyMigrationPipeline(
      result.status === 'ok'
        ? (result.state as unknown as Record<string, unknown>)
        : {},
      3,
      4,
    );
    expect((idempotent.raw as { monthlyPlanning: unknown }).monthlyPlanning).toEqual({
      enabled: false,
      defaultWithdrawalDay: 1,
      incomeSources: [],
      waterfalls: [],
      expenseRules: [],
      planTemplates: [],
      executions: [],
    });
  });

  it('quarantines payloads from a future schema version', async () => {
    const db = getDatabase('demo');
    await db.stateSnapshots.put({
      key: CURRENT_SNAPSHOT_KEY,
      label: CURRENT_SNAPSHOT_KEY,
      mode: 'demo',
      schemaVersion: 99,
      state: createDemoPortfolioState(),
      createdAt: '2026-12-23T00:00:00Z',
    });

    const result = await loadAndRecoverState(db, 'demo');
    expect(result.status).toBe('quarantined');
    if (result.status === 'quarantined') {
      expect(result.recovery.reason).toBe('FUTURE_SCHEMA_VERSION');
    }
    expect(await db.quarantine.count()).toBe(1);
  });

  it('returns empty when no snapshot exists', async () => {
    const db = getDatabase('user');
    const result = await loadAndRecoverState(db, 'user');
    expect(result.status).toBe('empty');
  });

  it('throws when no migration path exists', () => {
    expect(() => applyMigrationPipeline({}, -1, 1)).toThrow(MigrationPathError);
  });

  it('validates a state with Zod without mutating it', () => {
    const state = createDemoPortfolioState();
    const result = validatePortfolioState(state);
    expect(result.success).toBe(true);
    const invalid = validatePortfolioState({ ...state, orders: 'nope' });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.issues.join(' ')).toContain('orders');
    }
  });
});
