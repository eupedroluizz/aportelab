/**
 * Versioned backup envelope (`BackupEnvelope`) export/import with real
 * SHA-256 checksums, tamper detection and backup-reminder bookkeeping.
 *
 * The checksum is computed over a canonical (key-sorted) JSON serialization of
 * `payload`, so export → import round-trips are deterministic across browsers.
 */

import { z } from 'zod';
import { APP_NAME, BACKUP_REMINDER_THRESHOLDS, SCHEMA_VERSION } from '@/lib/domain/constants';
import { IsoTimestampSchema, PortfolioStateSchema } from '@/lib/domain/schemas';
import type { BackupEnvelope, PortfolioState } from '@/lib/domain/types';
import {
  applyMigrationPipeline,
  quarantineRawData,
  type QuarantineResult,
} from './migrations';
import type { AporteLabDatabase, QuarantineSource } from './db';

const RawBackupEnvelopeSchema = z.strictObject({
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  app: z.literal(APP_NAME),
  exportedAt: IsoTimestampSchema,
  checksumSha256: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, 'Expected a 64-char SHA-256 hex digest'),
  payload: z.record(z.string(), z.unknown()),
});

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Recursively sorts object keys so the same logical payload always produces
 * the same string (and therefore the same SHA-256 digest).
 */
export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortValue(record[key]);
    }
    return sorted;
  }
  return value;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes a SHA-256 hex digest with Web Crypto when available and a pure-JS
 * fallback for Node/jsdom environments without `crypto.subtle`.
 */
export async function computeSha256Hex(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256HexFallback(input);
}

/**
 * Validates a portfolio state and wraps it in a signed `BackupEnvelope`.
 */
export async function createBackupEnvelope(
  state: PortfolioState,
  options: { exportedAt?: string } = {},
): Promise<BackupEnvelope> {
  const parsed = PortfolioStateSchema.safeParse(state);
  if (!parsed.success) {
    throw new Error(
      `Cannot export an invalid portfolio state: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  const payload = parsed.data as PortfolioState;
  const checksumSha256 = await computeSha256Hex(canonicalJsonStringify(payload));
  return {
    schemaVersion: SCHEMA_VERSION,
    app: APP_NAME,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    checksumSha256,
    payload,
  };
}

export interface ExportedBackup {
  envelope: BackupEnvelope;
  json: string;
}

/** Builds the envelope plus the pretty-printed JSON the user downloads. */
export async function exportBackup(
  state: PortfolioState,
  options: { exportedAt?: string } = {},
): Promise<ExportedBackup> {
  const envelope = await createBackupEnvelope(state, options);
  return { envelope, json: JSON.stringify(envelope, null, 2) };
}

/** Recomputes the payload digest and compares it to the stored checksum. */
export async function verifyBackupChecksum(envelope: BackupEnvelope): Promise<boolean> {
  const expected = await computeSha256Hex(canonicalJsonStringify(envelope.payload));
  return expected.toLowerCase() === envelope.checksumSha256.toLowerCase();
}

export type BackupImportFailureReason =
  | 'INVALID_JSON'
  | 'SCHEMA_INVALID'
  | 'CHECKSUM_MISMATCH';

export type BackupImportResult =
  | {
      status: 'ok';
      envelope: BackupEnvelope;
      state: PortfolioState;
      rawJson: string;
      checksumVerified: true;
      migratedFromVersion?: number;
    }
  | {
      status: 'invalid';
      reason: BackupImportFailureReason;
      message: string;
      issues: string[];
      rawJson: string;
    };

/**
 * Parses, checksum-verifies (on the original payload BEFORE migrating),
 * migrates v1 → v2 when needed, and validates (Zod) a backup payload without
 * touching any database. Pure enough to unit-test in isolation.
 */
export async function parseBackupJson(input: string | unknown): Promise<BackupImportResult> {
  let raw: unknown = input;
  let rawJson: string;

  if (typeof input === 'string') {
    rawJson = input;
    try {
      raw = JSON.parse(input);
    } catch {
      return {
        status: 'invalid',
        reason: 'INVALID_JSON',
        message: 'The provided file is not valid JSON.',
        issues: ['(root): invalid JSON'],
        rawJson,
      };
    }
  } else {
    rawJson = safeStringify(input);
  }

  const envelopeHeader = RawBackupEnvelopeSchema.safeParse(raw);
  if (!envelopeHeader.success) {
    return {
      status: 'invalid',
      reason: 'SCHEMA_INVALID',
      message: 'The backup envelope does not match BackupEnvelopeSchema.',
      issues: envelopeHeader.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
        return `${path}: ${issue.message}`;
      }),
      rawJson,
    };
  }

  const {
    schemaVersion,
    app,
    exportedAt,
    checksumSha256,
    payload: originalPayload,
  } = envelopeHeader.data;

  // Verify SHA-256 over the ORIGINAL payload BEFORE applying any v1 -> v2 migration.
  const computedDigest = await computeSha256Hex(canonicalJsonStringify(originalPayload));
  if (computedDigest.toLowerCase() !== checksumSha256.toLowerCase()) {
    return {
      status: 'invalid',
      reason: 'CHECKSUM_MISMATCH',
      message:
        'SHA-256 checksum mismatch. The backup was modified or corrupted after export.',
      issues: ['checksumSha256: computed digest does not match the envelope'],
      rawJson,
    };
  }

  let migratedPayload: Record<string, unknown> = originalPayload;
  let migratedFromVersion: number | undefined;

  if (schemaVersion < SCHEMA_VERSION) {
    const migration = applyMigrationPipeline(
      originalPayload,
      schemaVersion,
      SCHEMA_VERSION,
    );
    migratedPayload = migration.raw;
    migratedFromVersion = schemaVersion;
  }

  const parsedPayload = PortfolioStateSchema.safeParse(migratedPayload);
  if (!parsedPayload.success) {
    return {
      status: 'invalid',
      reason: 'SCHEMA_INVALID',
      message: 'The backup payload does not match PortfolioStateSchema.',
      issues: parsedPayload.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? `payload.${issue.path.join('.')}` : 'payload';
        return `${path}: ${issue.message}`;
      }),
      rawJson,
    };
  }

  const state = parsedPayload.data as PortfolioState;
  const normalizedChecksum =
    migratedFromVersion !== undefined
      ? await computeSha256Hex(canonicalJsonStringify(state))
      : checksumSha256;

  const envelope: BackupEnvelope = {
    schemaVersion: SCHEMA_VERSION,
    app,
    exportedAt,
    checksumSha256: normalizedChecksum,
    payload: state,
  };

  return {
    status: 'ok',
    envelope,
    state,
    rawJson,
    checksumVerified: true,
    ...(migratedFromVersion !== undefined ? { migratedFromVersion } : {}),
  };
}

export type BackupImportOutcome = BackupImportResult & {
  recovery?: QuarantineResult;
};

/**
 * Import pipeline with quarantine: invalid or tampered backups are preserved
 * raw so the UI can offer a download before any reset.
 */
export async function importBackup(
  input: string | unknown,
  options: { db?: AporteLabDatabase; source?: QuarantineSource; now?: Date } = {},
): Promise<BackupImportOutcome> {
  const result = await parseBackupJson(input);
  if (result.status === 'ok' || !options.db) return result;

  const rawValue = typeof input === 'string' ? tryParseJson(input) ?? input : input;
  const recovery = await quarantineRawData(options.db, {
    source: options.source ?? 'import',
    raw: rawValue,
    issues: result.issues,
    reason: result.reason,
    now: options.now,
  });
  return { ...result, recovery };
}

export type BackupReminderReason =
  | 'NEVER_EXPORTED'
  | 'UNEXPORTED_MUTATIONS'
  | 'DAYS_WITHOUT_BACKUP';

export interface BackupStatus {
  unexportedMutations: number;
  lastExportedAt: string | null;
  daysSinceLastExport: number | null;
  isReminderDue: boolean;
  reasons: BackupReminderReason[];
}

export interface BackupTrackingInput {
  unexportedMutations?: number;
  lastExportedAt?: string | null;
}

/**
 * Computes the backup reminder badge state: reminder is due when the user has
 * 3+ unexported mutations, has not exported for more than 14 days, or has
 * never exported at all.
 */
export function computeBackupStatus(
  input: BackupTrackingInput,
  now: Date = new Date(),
): BackupStatus {
  const unexportedMutations = Math.max(0, Math.trunc(input.unexportedMutations ?? 0));
  const lastExportedAt = input.lastExportedAt ?? null;
  const daysSinceLastExport = computeDaysSince(lastExportedAt, now);

  const reasons: BackupReminderReason[] = [];
  if (!lastExportedAt) {
    reasons.push('NEVER_EXPORTED');
  }
  if (unexportedMutations >= BACKUP_REMINDER_THRESHOLDS.MAX_UNEXPORTED_MUTATIONS) {
    reasons.push('UNEXPORTED_MUTATIONS');
  }
  if (
    daysSinceLastExport !== null &&
    daysSinceLastExport > BACKUP_REMINDER_THRESHOLDS.MAX_DAYS_WITHOUT_BACKUP
  ) {
    reasons.push('DAYS_WITHOUT_BACKUP');
  }

  return {
    unexportedMutations,
    lastExportedAt,
    daysSinceLastExport,
    isReminderDue: reasons.length > 0,
    reasons,
  };
}

function computeDaysSince(isoDate: string | null, now: Date): number | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return null;
  return Math.floor((now.getTime() - parsed) / MS_PER_DAY);
}

function tryParseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Pure-JS SHA-256 (FIPS 180-4) used only when `crypto.subtle` is unavailable.
 */
export function sha256HexFallback(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        rotr(w[i - 15] ?? 0, 7) ^ rotr(w[i - 15] ?? 0, 18) ^ ((w[i - 15] ?? 0) >>> 3);
      const s1 =
        rotr(w[i - 2] ?? 0, 17) ^ rotr(w[i - 2] ?? 0, 19) ^ ((w[i - 2] ?? 0) >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
    }

    let a = h[0] ?? 0;
    let b = h[1] ?? 0;
    let c = h[2] ?? 0;
    let d = h[3] ?? 0;
    let e = h[4] ?? 0;
    let f = h[5] ?? 0;
    let g = h[6] ?? 0;
    let hh = h[7] ?? 0;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = ((h[0] ?? 0) + a) >>> 0;
    h[1] = ((h[1] ?? 0) + b) >>> 0;
    h[2] = ((h[2] ?? 0) + c) >>> 0;
    h[3] = ((h[3] ?? 0) + d) >>> 0;
    h[4] = ((h[4] ?? 0) + e) >>> 0;
    h[5] = ((h[5] ?? 0) + f) >>> 0;
    h[6] = ((h[6] ?? 0) + g) >>> 0;
    h[7] = ((h[7] ?? 0) + hh) >>> 0;
  }

  let hex = '';
  for (const word of h) {
    hex += word.toString(16).padStart(8, '0');
  }
  return hex;
}

function rotr(value: number, shift: number): number {
  return ((value >>> shift) | (value << (32 - shift))) >>> 0;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
