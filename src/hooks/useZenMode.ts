'use client';

import * as React from 'react';

import { LOCAL_STORAGE_KEYS } from '@/lib/domain/constants';

const ZEN_MODE_EVENT = 'aportelab:zen-mode-change';

export interface ZenModeContextValue {
  /** Whether Zen Mode (privacy masking) is active. */
  zenMode: boolean;
  /** Alias kept for readability in chart/tooltip consumers. */
  isZenMode: boolean;
  setZenMode: (enabled: boolean) => void;
  toggleZenMode: () => void;
}

const ZenModeContext = React.createContext<ZenModeContextValue | null>(null);

function readStoredZenMode(): boolean {
  if (typeof window === 'undefined') return false;

  // The blocking inline script in the root layout writes the attribute before
  // hydration; it is the source of truth during the first client render.
  const attribute = document.documentElement.dataset.zenMode;
  if (attribute === 'true') return true;
  if (attribute === 'false') return false;

  try {
    return window.localStorage.getItem(LOCAL_STORAGE_KEYS.ZEN_MODE) === 'true';
  } catch {
    return false;
  }
}

function subscribe(callback: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== LOCAL_STORAGE_KEYS.ZEN_MODE) {
      return;
    }

    try {
      const stored = window.localStorage.getItem(LOCAL_STORAGE_KEYS.ZEN_MODE);
      document.documentElement.dataset.zenMode =
        stored === 'true' ? 'true' : 'false';
    } catch {
      // Storage disabled in private browsing: keep existing dataset attribute.
    }

    callback();
  };

  window.addEventListener(ZEN_MODE_EVENT, callback);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(ZEN_MODE_EVENT, callback);
    window.removeEventListener('storage', handleStorage);
  };
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * Zen Mode provider.
 *
 * Persisted in `localStorage` under `aportelab-zen-mode` and mirrored to
 * `data-zen-mode` on `<html>` so the blocking inline script in the root layout
 * can restore it before hydration (zero FOUC).
 */
export function ZenModeProvider({ children }: { children: React.ReactNode }) {
  const zenMode = React.useSyncExternalStore(
    subscribe,
    readStoredZenMode,
    getServerSnapshot,
  );

  const setZenMode = React.useCallback((enabled: boolean) => {
    try {
      window.localStorage.setItem(
        LOCAL_STORAGE_KEYS.ZEN_MODE,
        enabled ? 'true' : 'false',
      );
    } catch {
      // Private browsing / storage disabled: keep the in-memory attribute only.
    }

    document.documentElement.setAttribute(
      'data-zen-mode',
      enabled ? 'true' : 'false',
    );
    window.dispatchEvent(new Event(ZEN_MODE_EVENT));
  }, []);

  const toggleZenMode = React.useCallback(() => {
    setZenMode(readStoredZenMode() === false);
  }, [setZenMode]);

  const value = React.useMemo<ZenModeContextValue>(
    () => ({
      zenMode,
      isZenMode: zenMode,
      setZenMode,
      toggleZenMode,
    }),
    [zenMode, setZenMode, toggleZenMode],
  );

  return React.createElement(ZenModeContext.Provider, { value }, children);
}

/**
 * Reads the current Zen Mode state. Must be used below `ZenModeProvider`.
 */
export function useZenMode(): ZenModeContextValue {
  const context = React.useContext(ZenModeContext);

  if (!context) {
    throw new Error('useZenMode must be used within a ZenModeProvider');
  }

  return context;
}
