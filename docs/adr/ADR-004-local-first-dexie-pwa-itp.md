# ADR-004: Local-First Persistence (`Dexie.js`), PWA Safari ITP Mitigation & SHA-256 Backup Quarantine

- **Status:** Accepted
- **Date:** 2026-12-23
- **Deciders:** AporteLab Architecture

## Context

AporteLab is designed to be usable immediately by anyone via a public Vercel URL with **zero accounts, zero server-side portfolio database, and R$ 0/month infrastructure cost**. Storing personal financial records entirely on the client introduces four real-world browser engineering hazards:

1. **`localStorage` limitations:** Synchronous string-only storage (~5 MB), no transactions, no binary/handle persistence, and poor ergonomics for structured state snapshots and quarantine logs.
2. **Demo contamination:** Users testing the app in Demo Mode must never overwrite, merge with, or leak into their real portfolio.
3. **Safari / iOS WebKit ITP 7-day eviction:** Safari's Intelligent Tracking Prevention deletes script-writable storage (`IndexedDB` and `localStorage`) for origins that the user has not interacted with for 7 consecutive days — unless installed as a Home Screen PWA.
4. **Silent corruption & schema drift:** A malformed JSON import, interrupted write, or incompatible future schema version must never produce a white screen or silently wipe user history.

## Decision

1. **Dual Isolated `IndexedDB` Databases via `Dexie.js` (`src/lib/storage/db.ts`):**
   - Separate storage into two physically distinct databases: `aportelab_user_db` (`DB_NAMES.USER`) and `aportelab_demo_db` (`DB_NAMES.DEMO`).
   - Keep `localStorage` strictly for lightweight UI preferences (`aportelab-theme`, `aportelab-zen-mode`, `aportelab-ui-filters`) to avoid hydration flicker.
   - Define four typed tables per DB: `meta`, `stateSnapshots` (`current` + safety snapshots), `quarantine`, and `fileHandles` (for optional Chromium File System Access API handles).
   - Synchronize open tabs via `BroadcastChannel('aportelab-sync')`.
2. **PWA Manifest for Safari/iOS ITP Mitigation (`src/app/manifest.ts`):**
   - Ship a native Next.js App Router Web App Manifest (`display: 'standalone'`, icons `192x192`, `512x512`, `512x512-maskable`) so iOS/Safari users can add AporteLab to the Home Screen and become exempt from 7-day ITP eviction.
   - Complement with proactive backup reminders (`computeBackupStatus`: reminder due when never exported, `>= 3` unexported mutations, or `> 14` days since last export).
3. **Versioned SHA-256 Backup Envelope & Quarantine Pipeline (`src/lib/storage/backup.ts`, `migrations.ts`):**
   - Export/import uses `BackupEnvelopeSchema` (`schemaVersion: 1`, `app: 'aportelab'`, `exportedAt`, `checksumSha256`, `payload`).
   - Compute `checksumSha256` over **canonical (recursively key-sorted) JSON** (`canonicalJsonStringify`) using Web Crypto `crypto.subtle` (with a pure-JS FIPS 180-4 fallback for test/Node environments).
   - Before running any schema migration (`fromVersion < STORAGE_SCHEMA_VERSION`), persist an untouched `pre_migration_vN` safety snapshot in `stateSnapshots`.
   - On any Zod validation failure, checksum mismatch, missing migration path, or future schema version (`fromVersion > STORAGE_SCHEMA_VERSION`), move the raw payload into the `quarantine` table (`quarantineRawData`) and present a recovery UI allowing the user to download the raw JSON before resetting.

## Consequences

### Positive
- Total privacy: portfolio balances, orders, and thesis notes never leave the user's device.
- Zero risk of demo fixtures contaminating real user records.
- Tampering or partial file corruption is caught deterministically via SHA-256 before touching IndexedDB.
- Graceful corruption recovery eliminates unrecoverable white screens.

### Negative / Trade-offs
- No automatic multi-device cloud sync (deliberate privacy/zero-cost trade-off; users transfer state via signed `.json` backups or the optional Chromium local file sync).
- Browser storage eviction remains possible if a user clears site data without exporting — mitigated by persistent backup reminders (`MAX_UNEXPORTED_MUTATIONS = 3`, `MAX_DAYS_WITHOUT_BACKUP = 14`) and PWA installation guidance.

## Implementation Notes
- `src/lib/storage/db.ts`: `AporteLabDatabase`, `getDatabase('user' | 'demo')`.
- `src/lib/storage/backup.ts`: `canonicalJsonStringify`, `computeSha256Hex`, `createBackupEnvelope`, `parseBackupJson`, `importBackup`, `computeBackupStatus`.
- `src/lib/storage/migrations.ts`: `MIGRATIONS` (`v0 -> v1`), `applyMigrationPipeline`, `loadAndRecoverState`, `quarantineRawData`.
- `src/lib/storage/demo-fixtures.ts`: 100% offline fictional dataset (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`, `GROW3`, `TECH11`).
- `src/app/manifest.ts`: Next.js PWA manifest.
