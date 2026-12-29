import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import { deleteDatabases, getDatabase, getDatabaseName } from '@/lib/storage/db';
import {
  InvalidPortfolioStateError,
  PortfolioRepository,
  createEmptyPortfolioState,
} from '@/lib/storage/repository';
import { PortfolioStateSchema } from '@/lib/domain/schemas';

describe('local-first repository (Dexie)', () => {
  beforeEach(async () => {
    await deleteDatabases();
  });

  afterEach(async () => {
    await deleteDatabases();
  });

  it('uses two fully isolated databases for user and demo modes', async () => {
    expect(getDatabaseName('user')).toBe('aportelab_user_db');
    expect(getDatabaseName('demo')).toBe('aportelab_demo_db');
    expect(getDatabaseName('user')).not.toBe(getDatabaseName('demo'));

    const userRepo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const demoRepo = new PortfolioRepository({ mode: 'demo', enableBroadcast: false });

    const demoState = createDemoPortfolioState();
    await demoRepo.save(demoState, { recordUndo: false });

    const loadedUser = await userRepo.load();
    const loadedDemo = await demoRepo.load();

    expect(loadedUser.status).toBe('ok');
    expect(loadedDemo.status).toBe('ok');
    if (loadedUser.status === 'ok') {
      // The user database started empty and never saw the demo fixtures.
      expect(loadedUser.state.assets).toHaveLength(0);
      expect(loadedUser.source).toBe('created');
    }
    if (loadedDemo.status === 'ok') {
      expect(loadedDemo.state.assets).toHaveLength(11);
      expect(loadedDemo.state.portfolio.name).toBe(demoState.portfolio.name);
    }

    userRepo.dispose();
    demoRepo.dispose();
  });

  it('saves and loads a complete PortfolioState in an ACID transaction', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const state = createDemoPortfolioState();

    await repo.save(state, { recordUndo: false });

    const freshRepo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const loaded = await freshRepo.load();
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.state).toEqual(state);
      expect(loaded.source).toBe('stored');
    }

    const db = getDatabase('user');
    const meta = await db.meta.get('schemaVersion');
    expect(meta?.value).toBe(4);

    repo.dispose();
    freshRepo.dispose();
  });

  it('creates a valid empty state on first run', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const loaded = await repo.load();
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.source).toBe('created');
      expect(PortfolioStateSchema.safeParse(loaded.state).success).toBe(true);
    }
    expect(PortfolioStateSchema.safeParse(createEmptyPortfolioState()).success).toBe(true);
    repo.dispose();
  });

  it('rejects invalid states without touching IndexedDB', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const demo = createDemoPortfolioState();
    const corrupt = {
      ...demo,
      portfolio: { ...demo.portfolio, toleranceBandPct: 'not-a-number' },
    };

    await expect(repo.save(corrupt as never)).rejects.toBeInstanceOf(
      InvalidPortfolioStateError,
    );
    const loaded = await repo.load();
    if (loaded.status === 'ok') {
      expect(loaded.source).toBe('created');
    }
    repo.dispose();
  });

  it('keeps an in-memory Undo stack of pre-mutation snapshots', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    await repo.load();

    const first = createDemoPortfolioState();
    await repo.save(first);
    const second = {
      ...first,
      portfolio: { ...first.portfolio, name: 'Second snapshot' },
    };
    await repo.save(second);

    expect(repo.canUndo).toBe(true);
    expect(repo.undoCount).toBeGreaterThan(0);

    const restored = await repo.undo();
    expect(restored?.portfolio.name).toBe(first.portfolio.name);
    expect(repo.canUndo).toBe(true); // the initial empty state is still below

    // Restored state is persisted, not just held in memory.
    const freshRepo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    const loaded = await freshRepo.load();
    if (loaded.status === 'ok') {
      expect(loaded.state.portfolio.name).toBe(first.portfolio.name);
    }
    freshRepo.dispose();
    repo.dispose();
  });

  it('returns null when undo is requested with an empty stack', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    await repo.load();
    expect(await repo.undo()).toBeNull();
    repo.dispose();
  });

  it('tracks unexported mutations and backup reminder status', async () => {
    const repo = new PortfolioRepository({ mode: 'user', enableBroadcast: false });
    await repo.load();
    const state = createDemoPortfolioState();

    await repo.save(state);
    await repo.save(state);
    await repo.save(state);

    const status = await repo.getBackupStatus();
    expect(status.unexportedMutations).toBe(3);
    expect(status.isReminderDue).toBe(true);
    expect(status.reasons).toContain('UNEXPORTED_MUTATIONS');
    expect(status.reasons).toContain('NEVER_EXPORTED');

    await repo.markExported();
    const afterExport = await repo.getBackupStatus();
    expect(afterExport.unexportedMutations).toBe(0);
    expect(afterExport.lastExportedAt).not.toBeNull();
    expect(afterExport.reasons).not.toContain('UNEXPORTED_MUTATIONS');
    repo.dispose();
  });

  it('handles BroadcastChannel gracefully when enabled', async () => {
    const repo = new PortfolioRepository({ mode: 'demo', enableBroadcast: true });
    await repo.load();
    await expect(repo.save(createDemoPortfolioState())).resolves.toBeDefined();
    repo.dispose();
  });

  it('auto-seeds offline demo fixtures when demo database starts empty', async () => {
    const demoRepo = new PortfolioRepository({ mode: 'demo', enableBroadcast: false });
    const loaded = await demoRepo.load();
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.source).toBe('created');
      expect(loaded.state.assets).toHaveLength(11);
      expect(loaded.state.orders.length).toBeGreaterThan(0);
    }
    demoRepo.dispose();
  });

  it('auto-upgrades stale demo database from older fixture version and supports manual resetDemo()', async () => {
    const demoRepo = new PortfolioRepository({ mode: 'demo', enableBroadcast: false });
    await demoRepo.load();

    // Simulate a legacy v1.0 demo database persisted without CustodyPools and without DEMO_FIXTURE_VERSION meta.
    const legacyDemo = {
      ...createDemoPortfolioState(),
      custodyPools: [],
      piggyBankEntries: [],
    };
    await demoRepo.save(legacyDemo, { recordUndo: false, markMutation: false });
    await demoRepo.database.meta.delete('demoFixtureVersion');
    demoRepo.dispose();

    const upgradedRepo = new PortfolioRepository({ mode: 'demo', enableBroadcast: false });
    const reloaded = await upgradedRepo.load();
    expect(reloaded.status).toBe('ok');
    if (reloaded.status === 'ok') {
      expect(reloaded.source).toBe('created');
      expect(reloaded.state.custodyPools.length).toBeGreaterThan(0);
      expect(reloaded.state.piggyBankEntries.length).toBeGreaterThan(0);
    }

    // Mutate demo and verify manual resetDemo() restores initial fixtures cleanly.
    await upgradedRepo.save({ ...createDemoPortfolioState(), custodyPools: [] });
    expect(upgradedRepo.canUndo).toBe(true);
    const restored = await upgradedRepo.resetDemo();
    expect(restored.custodyPools.length).toBeGreaterThan(0);
    expect(upgradedRepo.canUndo).toBe(false);
    upgradedRepo.dispose();
  });
});
