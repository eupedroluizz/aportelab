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
import { createDemoMarketContext } from '@/lib/storage/demo-fixtures';

export interface AppWorkspaceContextValue {
  portfolio: UsePortfolioApi;
  market: UseMarketDataResult;
  evaluation: PortfolioEvaluation | null;
  isBackupModalOpen: boolean;
  openBackupModal: () => void;
  closeBackupModal: () => void;
  activateDemoMode: () => void;
  exitDemoMode: () => void;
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

  // Support `/?demo=1` deep-link activation without requiring a Suspense boundary.
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1' && !portfolio.isDemoMode) {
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
      return portfolioEvaluator.evaluate(portfolio.state, market.context);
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
    portfolio.switchMode('demo');
  }, [portfolio]);

  const exitDemoMode = React.useCallback(() => {
    portfolio.switchMode('user');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('demo')) {
        url.searchParams.delete('demo');
        window.history.replaceState({}, '', url.toString());
      }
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
      toast.success('Backup importado e validado com sucesso.');
    },
    [portfolio],
  );

  const value = React.useMemo<AppWorkspaceContextValue>(
    () => ({
      portfolio,
      market,
      evaluation,
      isBackupModalOpen,
      openBackupModal,
      closeBackupModal,
      activateDemoMode,
      exitDemoMode,
    }),
    [
      portfolio,
      market,
      evaluation,
      isBackupModalOpen,
      openBackupModal,
      closeBackupModal,
      activateDemoMode,
      exitDemoMode,
    ],
  );

  const shellBackupStatus = resolveHeaderBackupStatus(portfolio.backupStatus);

  return (
    <AppWorkspaceContext.Provider value={value}>
      <AppShell
        loading={portfolio.isLoading}
        demoMode={portfolio.isDemoMode}
        onExitDemo={exitDemoMode}
        macro={market.macro}
        macroLoading={market.isLoading}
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
