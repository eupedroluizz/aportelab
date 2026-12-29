'use client';

import * as React from 'react';
import { toast } from 'sonner';

import { AppShell } from '@/components/layout/AppShell';
import type { BackupStatus as HeaderBackupStatus } from '@/components/layout/Header';
import { BackupModal } from '@/components/shared/BackupModal';
import { useMarketData, type UseMarketDataResult } from '@/hooks/useMarketData';
import { usePortfolio, type UsePortfolioApi } from '@/hooks/usePortfolio';
import { portfolioEvaluator } from '@/lib/finance';
import type { PortfolioEvaluation } from '@/lib/finance/contracts';
import { getTodayCivilDateSaoPaulo } from '@/lib/finance/decimal';
import { createDemoMarketContext } from '@/lib/storage/demo-fixtures';

export const ONBOARDING_DONE_KEY = 'aportelab_onboarding_done';
export const DEMO_SESSION_KEY = 'aportelab_demo_session';
const ONBOARDING_DONE_EVENT = 'aportelab:onboarding-done-change';

let fallbackOnboardingDone: boolean | null = null;

function readOnboardingDone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ONBOARDING_DONE_KEY) === 'true';
  } catch {
    return fallbackOnboardingDone === true;
  }
}

function subscribeOnboardingDone(callback: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== ONBOARDING_DONE_KEY) return;
    callback();
  };

  window.addEventListener(ONBOARDING_DONE_EVENT, callback);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(ONBOARDING_DONE_EVENT, callback);
    window.removeEventListener('storage', handleStorage);
  };
}

function getOnboardingServerSnapshot(): boolean {
  return false;
}

export interface AppWorkspaceContextValue {
  portfolio: UsePortfolioApi;
  market: UseMarketDataResult;
  evaluation: PortfolioEvaluation | null;
  onboardingDone: boolean;
  markOnboardingDone: () => void;
  clearOnboardingDone: () => void;
  isBackupModalOpen: boolean;
  openBackupModal: () => void;
  closeBackupModal: () => void;
  activateDemoMode: () => void;
  exitDemoMode: () => void;
  /** Zen Mode state - persists across route changes via localStorage + sessionStorage */
  zenMode: boolean;
  setZenMode: (enabled: boolean) => void;
  toggleZenMode: () => void;
}

const AppWorkspaceContext =
  React.createContext<AppWorkspaceContextValue | null>(null);

function resolveHeaderBackupStatus(
  status: UsePortfolioApi['backupStatus'],
): HeaderBackupStatus {
  if (!status || !status.lastExportedAt) return 'never';
  if (status.isReminderDue) return 'pending';
  return 'ok';
}

function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * Shared reactive workspace provider wiring `usePortfolio`, `useMarketData`,
 * `portfolioEvaluator`, `AppShell` (TickerBar, DemoBanner, data-loading),
 * and `BackupModal` once at the root layout level.
 */
export function AppWorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const portfolio = usePortfolio();
  const [isBackupModalOpen, setIsBackupModalOpen] = React.useState(false);
  const demoMarketContext = React.useMemo(() => createDemoMarketContext(), []);

  // Read Zen Mode state from multiple sources, prioritizing localStorage
  const readZenMode = React.useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      // Priority 1: explicit data-zen-mode attribute set by blocking script
      const attribute = document.documentElement.dataset.zenMode;
      if (attribute === 'true') return true;
      if (attribute === 'false') return false;
      // Priority 2: localStorage
      const stored = window.localStorage.getItem('aportelab-zen-mode');
      if (stored === 'true' || stored === 'false') return stored === 'true';
      // Priority 3: sessionStorage (per-tab state)
      const sessionStored = window.sessionStorage.getItem('aportelab-zen-mode');
      if (sessionStored === 'true' || sessionStored === 'false') return sessionStored === 'true';
      return false;
    } catch {
      return false;
    }
  }, []);

  // Sync Zen Mode state to localStorage and sessionStorage
  const setZenMode = React.useCallback((enabled: boolean) => {
    try {
      window.localStorage.setItem('aportelab-zen-mode', enabled ? 'true' : 'false');
      window.sessionStorage.setItem('aportelab-zen-mode', enabled ? 'true' : 'false');
    } catch {
      // Ignore storage restrictions.
    }
    document.documentElement.dataset.zenMode = enabled ? 'true' : 'false';
  }, []);

  const toggleZenMode = React.useCallback(() => {
    setZenMode(!readZenMode);
  }, [setZenMode, readZenMode]);

  const onboardingDone = React.useSyncExternalStore(
    subscribeOnboardingDone,
    readOnboardingDone,
    getOnboardingServerSnapshot,
  );

  const markOnboardingDone = React.useCallback(() => {
    try {
      window.localStorage.setItem(ONBOARDING_DONE_KEY, 'true');
      fallbackOnboardingDone = null;
    } catch {
      fallbackOnboardingDone = true;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(ONBOARDING_DONE_EVENT));
    }
  }, []);

  const clearOnboardingDone = React.useCallback(() => {
    try {
      window.localStorage.removeItem(ONBOARDING_DONE_KEY);
      fallbackOnboardingDone = null;
    } catch {
      fallbackOnboardingDone = false;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(ONBOARDING_DONE_EVENT));
    }
  }, []);

  const wrappedPortfolio = React.useMemo<UsePortfolioApi>(
    () => ({
      ...portfolio,
      resetPortfolio: async (name?: string) => {
        const result = await portfolio.resetPortfolio(name);
        if (result) {
          clearOnboardingDone();
        }
        return result;
      },
    }),
    [portfolio, clearOnboardingDone],
  );

  // Support `/?demo=1` deep-link activation and persist Demo Mode across
  // tab navigations/reloads via sessionStorage until the user exits Demo Mode.
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const hasDemoParam = params.get('demo') === '1';
    let hasDemoSession = false;
    try {
      if (hasDemoParam) {
        window.sessionStorage.setItem(DEMO_SESSION_KEY, '1');
      }
      hasDemoSession = window.sessionStorage.getItem(DEMO_SESSION_KEY) === '1';
    } catch {
      hasDemoSession = hasDemoParam;
    }
    if ((hasDemoParam || hasDemoSession) && !portfolio.isDemoMode) {
      portfolio.switchMode('demo');
    }
  }, [portfolio]);

  const tickers = React.useMemo(
    () => (portfolio.state?.assets ?? []).map((asset) => asset.ticker),
    [portfolio.state?.assets],
  );

  const market = useMarketData({
    tickers,
    isDemoMode: portfolio.isDemoMode,
    demoMarketContext,
    includeMacro: true,
    includeFiiCvm: true,
    enabled: !portfolio.isLoading,
  });

  const evaluation = React.useMemo<PortfolioEvaluation | null>(() => {
    if (!portfolio.state) return null;
    try {
      return portfolioEvaluator.evaluate(
        portfolio.state,
        market.context,
        getTodayCivilDateSaoPaulo(),
      );
    } catch {
      return null;
    }
  }, [portfolio.state, market.context]);

  const openBackupModal = React.useCallback(() => {
    setIsBackupModalOpen(true);
  }, []);

  const closeBackupModal = React.useCallback(() => {
    setIsBackupModalOpen(false);
  }, []);

  const activateDemoMode = React.useCallback(() => {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(DEMO_SESSION_KEY, '1');
      } catch {
        // Ignore sessionStorage restrictions.
      }
    }
    portfolio.switchMode('demo');
  }, [portfolio]);

  const [isResettingDemo, setIsResettingDemo] = React.useState(false);
  const isResettingDemoRef = React.useRef(false);

  const exitDemoMode = React.useCallback(() => {
    isResettingDemoRef.current = false;
    setIsResettingDemo(false);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(DEMO_SESSION_KEY);
      } catch {
        // Ignore sessionStorage restrictions.
      }
      const url = new URL(window.location.href);
      if (url.searchParams.has('demo')) {
        url.searchParams.delete('demo');
        window.history.replaceState({}, '', url.toString());
      }
    }
    portfolio.switchMode('user');
  }, [portfolio]);

  const handleResetDemo = React.useCallback(async () => {
    if (!portfolio.isDemoMode || isResettingDemoRef.current) return;
    isResettingDemoRef.current = true;
    setIsResettingDemo(true);
    try {
      const restored = await portfolio.resetDemo();
      if (restored) {
        toast.success('Dados do Modo Demo restaurados para o estado inicial.');
      } else {
        toast.error('Não foi possível resetar os dados do Modo Demo.');
      }
    } catch {
      toast.error('Não foi possível resetar os dados do Modo Demo.');
    } finally {
      isResettingDemoRef.current = false;
      setIsResettingDemo(false);
    }
  }, [portfolio]);

  const handleExportBackup = React.useCallback(async () => {
    const exported = await portfolio.exportBackup();
    if (!exported) {
      toast.error('Não foi possível exportar o backup da carteira.');
      return;
    }
    const dateStamp = exported.envelope.exportedAt.slice(0, 10);
    triggerJsonDownload(
      `aportelab-backup-${dateStamp}.aportelab.json`,
      exported.json,
    );
    toast.success('Backup JSON exportado com sucesso.');
  }, [portfolio]);

  const handleImportBackup = React.useCallback(
    async (file: File) => {
      const text = await file.text();
      const outcome = await portfolio.importBackup(text);
      if (!outcome || outcome.status !== 'ok') {
        const message =
          outcome && outcome.status === 'invalid'
            ? outcome.message
            : 'Arquivo de backup inválido.';
        toast.error(message);
        return;
      }
      markOnboardingDone();
      toast.success('Backup importado e validado com sucesso.');
    },
    [markOnboardingDone, portfolio],
  );

  const value = React.useMemo<AppWorkspaceContextValue>(
    () => ({
      portfolio: wrappedPortfolio,
      market,
      evaluation,
      onboardingDone,
      markOnboardingDone,
      clearOnboardingDone,
      isBackupModalOpen,
      openBackupModal,
      closeBackupModal,
      activateDemoMode,
      exitDemoMode,
      zenMode: readZenMode,
      setZenMode,
      toggleZenMode,
    }),
    [
      wrappedPortfolio,
      market,
      evaluation,
      onboardingDone,
      markOnboardingDone,
      clearOnboardingDone,
      isBackupModalOpen,
      openBackupModal,
      closeBackupModal,
      activateDemoMode,
      exitDemoMode,
      readZenMode,
      setZenMode,
      toggleZenMode,
    ],
  );

  const shellBackupStatus = resolveHeaderBackupStatus(portfolio.backupStatus);

  return (
    <AppWorkspaceContext.Provider value={value}>
      <AppShell
        loading={portfolio.isLoading}
        demoMode={portfolio.isDemoMode}
        onExitDemo={exitDemoMode}
        onResetDemo={() => void handleResetDemo()}
        isResettingDemo={portfolio.isDemoMode && isResettingDemo}
        macro={market.macro}
        macroLoading={market.isLoading}
        quotes={market.context?.quotes}
        backupStatus={shellBackupStatus}
      >
        {children}
      </AppShell>

      <BackupModal
        open={isBackupModalOpen}
        onOpenChange={setIsBackupModalOpen}
        onExport={handleExportBackup}
        onImport={handleImportBackup}
        lastBackupAt={portfolio.backupStatus?.lastExportedAt ?? null}
        pendingMutations={portfolio.backupStatus?.unexportedMutations ?? 0}
      />
    </AppWorkspaceContext.Provider>
  );
}

/**
 * Accesses the shared AporteLab workspace state (`portfolio`, `market`,
 * `evaluation`, backup modal and Demo mode controls).
 */
export function useAppWorkspace(): AppWorkspaceContextValue {
  const context = React.useContext(AppWorkspaceContext);
  if (!context) {
    throw new Error(
      'useAppWorkspace must be used within an AppWorkspaceProvider',
    );
  }
  return context;
}

/**
 * Optional workspace accessor for shell chrome components that may also be
 * rendered standalone in tests.
 */
export function useOptionalAppWorkspace(): AppWorkspaceContextValue | null {
  return React.useContext(AppWorkspaceContext);
}
