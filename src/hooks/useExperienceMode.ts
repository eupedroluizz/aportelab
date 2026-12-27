'use client';

import * as React from 'react';

export type ExperienceMode = 'essential' | 'intermediate' | 'complete';

export const EXPERIENCE_MODE_STORAGE_KEY = 'aportelab_experience_mode';
export const DEFAULT_EXPERIENCE_MODE: ExperienceMode = 'intermediate';
const EXPERIENCE_MODE_EVENT = 'aportelab:experience-mode-change';

const VALID_MODES: ReadonlySet<string> = new Set<ExperienceMode>([
  'essential',
  'intermediate',
  'complete',
]);

function isExperienceMode(value: unknown): value is ExperienceMode {
  return typeof value === 'string' && VALID_MODES.has(value);
}

function readStoredExperienceMode(): ExperienceMode {
  if (typeof window === 'undefined') return DEFAULT_EXPERIENCE_MODE;
  try {
    const raw = window.localStorage.getItem(EXPERIENCE_MODE_STORAGE_KEY);
    return isExperienceMode(raw) ? raw : DEFAULT_EXPERIENCE_MODE;
  } catch {
    return DEFAULT_EXPERIENCE_MODE;
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== EXPERIENCE_MODE_STORAGE_KEY) {
      return;
    }
    callback();
  };

  window.addEventListener(EXPERIENCE_MODE_EVENT, callback);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(EXPERIENCE_MODE_EVENT, callback);
    window.removeEventListener('storage', handleStorage);
  };
}

function getServerSnapshot(): ExperienceMode {
  return DEFAULT_EXPERIENCE_MODE;
}

export function setStoredExperienceMode(nextMode: ExperienceMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPERIENCE_MODE_STORAGE_KEY, nextMode);
  } catch {
    // Private browsing or storage disabled: ignore persistence error.
  }
  window.dispatchEvent(new Event(EXPERIENCE_MODE_EVENT));
}

export interface UseExperienceModeResult {
  mode: ExperienceMode;
  setMode: (nextMode: ExperienceMode) => void;
  isEssential: boolean;
  isIntermediate: boolean;
  isComplete: boolean;
}

/**
 * Persists the user's interface density/complexity preference in `localStorage`
 * (`aportelab_experience_mode`) with cross-tab synchronization via `storage`
 * and same-tab updates via custom event. Zero IndexedDB schema changes.
 */
export function useExperienceMode(): UseExperienceModeResult {
  const mode = React.useSyncExternalStore(
    subscribe,
    readStoredExperienceMode,
    getServerSnapshot,
  );

  const setMode = React.useCallback((nextMode: ExperienceMode) => {
    setStoredExperienceMode(nextMode);
  }, []);

  return React.useMemo(
    () => ({
      mode,
      setMode,
      isEssential: mode === 'essential',
      isIntermediate: mode === 'intermediate',
      isComplete: mode === 'complete',
    }),
    [mode, setMode],
  );
}
