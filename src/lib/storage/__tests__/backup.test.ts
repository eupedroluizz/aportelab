import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import {
  canonicalJsonStringify,
  computeBackupStatus,
  computeSha256Hex,
  createBackupEnvelope,
  exportBackup,
  importBackup,
  parseBackupJson,
  sha256HexFallback,
  verifyBackupChecksum,
} from '@/lib/storage/backup';
import { deleteDatabases, getDatabase } from '@/lib/storage/db';

describe('versioned backup envelope and SHA-256 checksums', () => {
  beforeEach(async () => {
    await deleteDatabases();
  });

  afterEach(async () => {
    await deleteDatabases();
  });

  it('computes the real SHA-256 digest of a known vector', async () => {
    expect(await computeSha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('matches the pure-JS fallback against Web Crypto including FIPS 180-4 boundary lengths (54, 55, 56, 119)', async () => {
    const input = 'AporteLab backup checksum — fictional demo data';
    expect(sha256HexFallback(input)).toBe(await computeSha256Hex(input));
    expect(sha256HexFallback('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    for (const len of [54, 55, 56, 119]) {
      const msg = 'a'.repeat(len);
      expect(sha256HexFallback(msg)).toBe(await computeSha256Hex(msg));
    }
  });

  it('produces a deterministic canonical JSON across key orderings', () => {
    const a = canonicalJsonStringify({ b: 1, a: { d: 2, c: 3 } });
    const b = canonicalJsonStringify({ a: { c: 3, d: 2 }, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it('exports a schema-valid envelope with a 64-char checksum and imports it back', async () => {
    const state = createDemoPortfolioState();
    const exported = await exportBackup(state, {
      exportedAt: '2026-12-23T21:30:00Z',
    });

    expect(exported.envelope.schemaVersion).toBe(4);
    expect(exported.envelope.app).toBe('aportelab');
    expect(exported.envelope.exportedAt).toBe('2026-12-23T21:30:00Z');
    expect(exported.envelope.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(await verifyBackupChecksum(exported.envelope)).toBe(true);

    const imported = await parseBackupJson(exported.json);
    expect(imported.status).toBe('ok');
    if (imported.status === 'ok') {
      expect(imported.checksumVerified).toBe(true);
      expect(imported.state).toEqual(state);
    }
  });

  it('imports v1, v2 and v3 backups by verifying SHA-256 on the original payload BEFORE migrating to v4', async () => {
    const v4State = createDemoPortfolioState();
    const v1Payload = JSON.parse(JSON.stringify(v4State)) as Record<string, unknown>;
    delete v1Payload.customGoals;
    delete v1Payload.piggyBanks;
    delete v1Payload.custodyPools;
    delete v1Payload.piggyBankEntries;
    delete v1Payload.monthlyPlanning;

    const checksumSha256 = await computeSha256Hex(canonicalJsonStringify(v1Payload));
    const v1Envelope = {
      schemaVersion: 1,
      app: 'aportelab',
      exportedAt: '2025-12-31T23:59:59Z',
      checksumSha256,
      payload: v1Payload,
    };

    const imported = await parseBackupJson(JSON.stringify(v1Envelope));
    expect(imported.status).toBe('ok');
    if (imported.status === 'ok') {
      expect(imported.checksumVerified).toBe(true);
      expect(imported.migratedFromVersion).toBe(1);
      expect(imported.envelope.schemaVersion).toBe(4);
      expect(imported.state.customGoals).toEqual([]);
      expect(imported.state.piggyBanks.some((pb) => pb.id === 'default-investment-cash')).toBe(true);
      expect(imported.state.custodyPools).toEqual([]);
      expect(imported.state.piggyBankEntries).toEqual([]);
      expect(imported.state.monthlyPlanning.enabled).toBe(false);
      expect(imported.state.monthlyPlanning.defaultWithdrawalDay).toBe(1);
      expect(imported.state.cashLedger.every((e) => e.piggyBankId === 'default-investment-cash')).toBe(true);
      expect(imported.state.portfolio.name).toBe(v4State.portfolio.name);
    }

    // Also verifies v2 -> v4 backup import with SHA-256 verified before migration.
    const v2Payload = JSON.parse(JSON.stringify(v4State)) as Record<string, unknown>;
    delete v2Payload.piggyBanks;
    delete v2Payload.custodyPools;
    delete v2Payload.piggyBankEntries;
    delete v2Payload.monthlyPlanning;
    const v2Checksum = await computeSha256Hex(canonicalJsonStringify(v2Payload));
    const v2Envelope = {
      schemaVersion: 2,
      app: 'aportelab',
      exportedAt: '2026-06-01T12:00:00Z',
      checksumSha256: v2Checksum,
      payload: v2Payload,
    };
    const importedV2 = await parseBackupJson(JSON.stringify(v2Envelope));
    expect(importedV2.status).toBe('ok');
    if (importedV2.status === 'ok') {
      expect(importedV2.checksumVerified).toBe(true);
      expect(importedV2.migratedFromVersion).toBe(2);
      expect(importedV2.envelope.schemaVersion).toBe(4);
      expect(importedV2.state.piggyBanks).toHaveLength(1);
      expect(importedV2.state.piggyBanks[0]?.id).toBe('default-investment-cash');
      expect(importedV2.state.monthlyPlanning.enabled).toBe(false);
    }

    // Also verifies v3 -> v4 backup import with SHA-256 verified before migration.
    const v3Payload = JSON.parse(JSON.stringify(v4State)) as Record<string, unknown>;
    delete v3Payload.monthlyPlanning;
    const v3Checksum = await computeSha256Hex(canonicalJsonStringify(v3Payload));
    const v3Envelope = {
      schemaVersion: 3,
      app: 'aportelab',
      exportedAt: '2026-10-01T12:00:00Z',
      checksumSha256: v3Checksum,
      payload: v3Payload,
    };
    const importedV3 = await parseBackupJson(JSON.stringify(v3Envelope));
    expect(importedV3.status).toBe('ok');
    if (importedV3.status === 'ok') {
      expect(importedV3.checksumVerified).toBe(true);
      expect(importedV3.migratedFromVersion).toBe(3);
      expect(importedV3.envelope.schemaVersion).toBe(4);
      expect(importedV3.state.piggyBanks).toHaveLength(v4State.piggyBanks.length);
      expect(importedV3.state.monthlyPlanning.enabled).toBe(false);
      expect(importedV3.state.monthlyPlanning.incomeSources).toEqual([]);
    }

    // Tampering with the v1 payload must fail CHECKSUM_MISMATCH before migration.
    const tamperedV1 = {
      ...v1Envelope,
      payload: {
        ...v1Payload,
        portfolio: {
          ...(v1Payload.portfolio as Record<string, unknown>),
          name: 'Tampered v1',
        },
      },
    };
    const rejected = await parseBackupJson(JSON.stringify(tamperedV1));
    expect(rejected.status).toBe('invalid');
    if (rejected.status === 'invalid') {
      expect(rejected.reason).toBe('CHECKSUM_MISMATCH');
    }
  });

  it('rejects a tampered payload with CHECKSUM_MISMATCH', async () => {
    const state = createDemoPortfolioState();
    const exported = await exportBackup(state, {
      exportedAt: '2026-12-23T21:30:00Z',
    });
    const envelope = JSON.parse(exported.json) as Record<string, unknown>;
    const payload = envelope.payload as Record<string, unknown>;
    payload.portfolio = {
      ...(payload.portfolio as Record<string, unknown>),
      name: 'Tampered portfolio',
    };

    const result = await parseBackupJson(JSON.stringify(envelope));
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.reason).toBe('CHECKSUM_MISMATCH');
    }
  });

  it('rejects invalid JSON and schema-invalid envelopes', async () => {
    const badJson = await parseBackupJson('{not json');
    expect(badJson.status).toBe('invalid');
    if (badJson.status === 'invalid') expect(badJson.reason).toBe('INVALID_JSON');

    const badSchema = await parseBackupJson(
      JSON.stringify({ schemaVersion: 1, app: 'other-app' }),
    );
    expect(badSchema.status).toBe('invalid');
    if (badSchema.status === 'invalid') expect(badSchema.reason).toBe('SCHEMA_INVALID');
  });

  it('moves rejected imports into quarantine when a database is provided', async () => {
    const db = getDatabase('user');
    const state = createDemoPortfolioState();
    const exported = await exportBackup(state);
    const tampered = JSON.parse(exported.json) as Record<string, unknown>;
    (tampered.payload as Record<string, unknown>).portfolio = {
      ...((tampered.payload as Record<string, unknown>).portfolio as Record<string, unknown>),
      name: 'Tampered',
    };

    const outcome = await importBackup(JSON.stringify(tampered), { db });
    expect(outcome.status).toBe('invalid');
    expect(outcome.recovery).toBeDefined();
    expect(await db.quarantine.count()).toBe(1);
    const record = await db.quarantine.toCollection().first();
    expect(record?.source).toBe('import');
    expect(record?.reason).toBe('CHECKSUM_MISMATCH');
    expect(record?.rawJson).toContain('Tampered');
  });

  it('creates envelopes with a custom timestamp and rejects invalid state', async () => {
    const state = createDemoPortfolioState();
    const envelope = await createBackupEnvelope(state, {
      exportedAt: '2026-01-02T03:04:05Z',
    });
    expect(envelope.exportedAt).toBe('2026-01-02T03:04:05Z');
    await expect(createBackupEnvelope({} as never)).rejects.toThrow();
  });

  it('flags backup reminders after 3 mutations or more than 14 days', () => {
    const now = new Date('2026-12-23T12:00:00Z');

    const fresh = computeBackupStatus(
      { unexportedMutations: 1, lastExportedAt: '2026-12-20T12:00:00Z' },
      now,
    );
    expect(fresh.isReminderDue).toBe(false);
    expect(fresh.daysSinceLastExport).toBe(3);

    const manyMutations = computeBackupStatus(
      { unexportedMutations: 3, lastExportedAt: '2026-12-20T12:00:00Z' },
      now,
    );
    expect(manyMutations.isReminderDue).toBe(true);
    expect(manyMutations.reasons).toContain('UNEXPORTED_MUTATIONS');

    const oldBackup = computeBackupStatus(
      { unexportedMutations: 0, lastExportedAt: '2026-12-01T12:00:00Z' },
      now,
    );
    expect(oldBackup.daysSinceLastExport).toBe(22);
    expect(oldBackup.isReminderDue).toBe(true);
    expect(oldBackup.reasons).toContain('DAYS_WITHOUT_BACKUP');

    const never = computeBackupStatus({ unexportedMutations: 0 }, now);
    expect(never.isReminderDue).toBe(true);
    expect(never.reasons).toContain('NEVER_EXPORTED');
    expect(never.daysSinceLastExport).toBeNull();
  });
});
