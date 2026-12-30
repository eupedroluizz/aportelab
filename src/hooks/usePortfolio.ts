'use client';

/**
 * React hook that binds the local-first repository, Undo stack, backup status
 * and the Action Patch engine to a component.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActionPatch, PatchDiffReport } from '@/lib/ai/patch-schema';
import {
  applyPatchToRepository,
  simulatePatch,
  type ApplyPatchOptions,
  type CommitPatchResult,
} from '@/lib/ai/patch-engine';
import type { PortfolioEvaluator } from '@/lib/finance/contracts';
import type { PortfolioState } from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import {
  exportBackup,
  importBackup,
  type BackupImportOutcome,
  type BackupStatus,
  type ExportedBackup,
} from '@/lib/storage/backup';
import type { StorageMode } from '@/lib/storage/db';
import type { QuarantineResult } from '@/lib/storage/migrations';
import {
  PortfolioRepository,
  createEmptyPortfolioState,
} from '@/lib/storage/repository';

export interface UsePortfolioOptions {
  initialMode?: StorageMode;
}

export interface UsePortfolioApi {
  mode: StorageMode;
  isDemoMode: boolean;
  isLoading: boolean;
  state: PortfolioState | null;
  quarantineError: QuarantineResult | null;
  backupStatus: BackupStatus | null;
  canUndo: boolean;
  saveState: (next: PortfolioState) => Promise<PortfolioState | null>;
  updatePortfolio: (
    mutator: (current: PortfolioState) => PortfolioState,
  ) => Promise<PortfolioState | null>;
  undo: () => Promise<PortfolioState | null>;
  simulatePatch: (
    patch: ActionPatch,
    evaluator: PortfolioEvaluator,
    options?: { selectedIndexes?: number[]; market?: MarketContext },
  ) => PatchDiffReport | null;
  applyPatch: (
    patch: ActionPatch,
    evaluator: PortfolioEvaluator,
    options?: ApplyPatchOptions,
  ) => Promise<CommitPatchResult | null>;
  exportBackup: () => Promise<ExportedBackup | null>;
  markBackupExported: () => Promise<void>;
  importBackup: (input: string | unknown) => Promise<BackupImportOutcome | null>;
  switchMode: (next: StorageMode) => void;
  toggleDemoMode: () => void;
  resetPortfolio: (name?: string) => Promise<PortfolioState | null>;
  resetDemo: () => Promise<PortfolioState | null>;
  refreshBackupStatus: () => Promise<BackupStatus | null>;
  dismissQuarantine: () => Promise<void>;
}

export function usePortfolio(options: UsePortfolioOptions = {}): UsePortfolioApi {
  const [mode, setMode] = useState<StorageMode>(options.initialMode ?? 'user');
  const [state, setState] = useState<PortfolioState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [quarantineError, setQuarantineError] = useState<QuarantineResult | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [canUndo, setCanUndo] = useState(false);

  const repositoriesRef = useRef<Map<StorageMode, PortfolioRepository>>(new Map());

  const getRepository = useCallback((target: StorageMode): PortfolioRepository => {
    const existing = repositoriesRef.current.get(target);
    if (existing) return existing;
    const created = new PortfolioRepository({ mode: target });
    repositoriesRef.current.set(target, created);
    return created;
  }, []);

  const refreshBackupStatus = useCallback(async (): Promise<BackupStatus | null> => {
    const repository = getRepository(mode);
    const status = await repository.getBackupStatus();
    setBackupStatus(status);
    return status;
  }, [getRepository, mode]);

  useEffect(() => {
    let cancelled = false;
    const repository = getRepository(mode);

    const unsubscribe = repository.subscribe((next) => {
      if (cancelled) return;
      setState(next);
      setCanUndo(repository.canUndo);
    });

    const load = async (): Promise<void> => {
      try {
        const result = await repository.load();
        if (cancelled) return;
        if (result.status === 'quarantined') {
          setQuarantineError(result.recovery);
          setState(null);
        } else {
          setState(result.state);
        }
        setCanUndo(repository.canUndo);
        setBackupStatus(await repository.getBackupStatus());
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [getRepository, mode]);

  useEffect(() => {
    const repositories = repositoriesRef.current;
    return () => {
      for (const repository of repositories.values()) repository.dispose();
      repositories.clear();
    };
  }, []);

  const saveState = useCallback(
    async (next: PortfolioState): Promise<PortfolioState | null> => {
      const repository = getRepository(mode);
      const saved = await repository.save(next, { recordUndo: true });
      setState(saved);
      setCanUndo(repository.canUndo);
      await refreshBackupStatus();
      return saved;
    },
    [getRepository, mode, refreshBackupStatus],
  );

  const updatePortfolio = useCallback(
    async (
      mutator: (current: PortfolioState) => PortfolioState,
    ): Promise<PortfolioState | null> => {
      if (!state) return null;
      return saveState(mutator(state));
    },
    [saveState, state],
  );

  const undo = useCallback(async (): Promise<PortfolioState | null> => {
    const repository = getRepository(mode);
    const restored = await repository.undo();
    if (restored) {
      setState(restored);
      setCanUndo(repository.canUndo);
      await refreshBackupStatus();
    }
    return restored;
  }, [getRepository, mode, refreshBackupStatus]);

  const simulate = useCallback(
    (
      patch: ActionPatch,
      evaluator: PortfolioEvaluator,
      simulationOptions: { selectedIndexes?: number[]; market?: MarketContext } = {},
    ): PatchDiffReport | null => {
      if (!state) return null;
      return simulatePatch(
        state,
        patch,
        evaluator,
        simulationOptions.market,
        simulationOptions.selectedIndexes,
      );
    },
    [state],
  );

  const apply = useCallback(
    async (
      patch: ActionPatch,
      evaluator: PortfolioEvaluator,
      patchOptions: ApplyPatchOptions = {},
    ): Promise<CommitPatchResult | null> => {
      if (!state) return null;
      const repository = getRepository(mode);
      const result = await applyPatchToRepository(
        repository,
        state,
        patch,
        evaluator,
        patchOptions,
      );
      if (result.persisted) {
        setState(result.nextState);
        setCanUndo(repository.canUndo);
        await refreshBackupStatus();
      }
      return result;
    },
    [getRepository, mode, refreshBackupStatus, state],
  );

  const exportPortfolio = useCallback(async (): Promise<ExportedBackup | null> => {
    if (!state) return null;
    const repository = getRepository(mode);
    const exported = await exportBackup(state);
    await repository.markExported();
    await refreshBackupStatus();
    return exported;
  }, [getRepository, mode, refreshBackupStatus, state]);

  const markBackupExported = useCallback(async (): Promise<void> => {
    const repository = getRepository(mode);
    await repository.markExported();
    await refreshBackupStatus();
  }, [getRepository, mode, refreshBackupStatus]);

  const importPortfolio = useCallback(
    async (input: string | unknown): Promise<BackupImportOutcome | null> => {
      const repository = getRepository(mode);
      const outcome = await importBackup(input, { db: repository.database });
      if (outcome.status === 'ok') {
        const saved = await repository.save(outcome.state, { recordUndo: true });
        setState(saved);
        setCanUndo(repository.canUndo);
        setQuarantineError(null);
        await refreshBackupStatus();
      } else if (outcome.recovery) {
        setQuarantineError(outcome.recovery);
      }
      return outcome;
    },
    [getRepository, mode, refreshBackupStatus],
  );

  const switchMode = useCallback(
    (next: StorageMode): void => {
      if (next === mode) return;
      setIsLoading(true);
      setQuarantineError(null);
      setMode(next);
    },
    [mode],
  );

  const toggleDemoMode = useCallback((): void => {
    const next: StorageMode = mode === 'demo' ? 'user' : 'demo';
    setIsLoading(true);
    setQuarantineError(null);
    setMode(next);
  }, [mode]);

  const resetPortfolio = useCallback(
    async (name?: string): Promise<PortfolioState | null> => {
      const repository = getRepository(mode);
      await repository.clearState();
      const empty = createEmptyPortfolioState(name);
      const saved = await repository.save(empty, {
        recordUndo: false,
        markMutation: false,
      });
      setState(saved);
      setCanUndo(repository.canUndo);
      setQuarantineError(null);
      await refreshBackupStatus();
      return saved;
    },
    [getRepository, mode, refreshBackupStatus],
  );

  const resetDemo = useCallback(async (): Promise<PortfolioState | null> => {
    if (mode !== 'demo') return null;
    const repository = getRepository('demo');
    const restored = await repository.resetDemo();
    setState(restored);
    setCanUndo(repository.canUndo);
    setQuarantineError(null);
    await refreshBackupStatus();
    return restored;
  }, [getRepository, mode, refreshBackupStatus]);

  const dismissQuarantine = useCallback(async (): Promise<void> => {
    if (!quarantineError) return;
    const repository = getRepository(mode);
    await repository.dismissQuarantine(quarantineError.quarantineId);
    setQuarantineError(null);
  }, [getRepository, mode, quarantineError]);

  return useMemo(
    () => ({
      mode,
      isDemoMode: mode === 'demo',
      isLoading,
      state,
      quarantineError,
      backupStatus,
      canUndo,
      saveState,
      updatePortfolio,
      undo,
      simulatePatch: simulate,
      applyPatch: apply,
      exportBackup: exportPortfolio,
      markBackupExported,
      importBackup: importPortfolio,
      switchMode,
      toggleDemoMode,
      resetPortfolio,
      resetDemo,
      refreshBackupStatus,
      dismissQuarantine,
    }),
    [
      apply,
      backupStatus,
      canUndo,
      dismissQuarantine,
      exportPortfolio,
      importPortfolio,
      isLoading,
      markBackupExported,
      mode,
      quarantineError,
      refreshBackupStatus,
      resetDemo,
      resetPortfolio,
      saveState,
      simulate,
      state,
      switchMode,
      toggleDemoMode,
      undo,
      updatePortfolio,
    ],
  );
}
