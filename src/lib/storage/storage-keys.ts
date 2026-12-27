/**
 * Pure storage key constants without any `dexie` runtime dependency so
 * Node/MCP packages can import migration helpers without pulling IndexedDB.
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
