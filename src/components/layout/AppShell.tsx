'use client';

import * as React from 'react';

import type { MacroSnapshot, MarketQuotesMap } from '@/lib/market/contracts';
import { useZenMode } from '@/hooks/useZenMode';
import { cn } from '@/lib/utils';
import { BottomNav } from './BottomNav';
import { CvmFooter } from './CvmFooter';
import { DemoBanner } from './DemoBanner';
import { Header, type BackupStatus } from './Header';
import { Sidebar, useSidebarExpanded } from './Sidebar';
import { TickerBar } from './TickerBar';
import { LocalLockGate } from '@/components/onboarding/LocalLockGate';
import { CommandPalette } from '@/components/shared/CommandPalette';

export interface AppShellProps {
  children: React.ReactNode;
  /** Mirrors IndexedDB hydration into `data-loading` for browser agents. */
  loading?: boolean;
  demoMode?: boolean;
  onExitDemo?: () => void;
  isExitingDemo?: boolean;
  onResetDemo?: () => void;
  isResettingDemo?: boolean;
  macro?: MacroSnapshot | null;
  macroLoading?: boolean;
  quotes?: MarketQuotesMap;
  backupStatus?: BackupStatus;
  headerActions?: React.ReactNode;
  className?: string;
}

/**
 * Application shell: desktop icon rail, sticky header, demo banner, macro
 * ticker, main content (with `data-loading` / `data-zen-mode`), CVM footer and
 * mobile bottom navigation.
 */
export function AppShell({
  children,
  loading = false,
  demoMode = false,
  onExitDemo,
  isExitingDemo = false,
  onResetDemo,
  isResettingDemo = false,
  macro = null,
  macroLoading = false,
  quotes = {},
  backupStatus = 'never',
  headerActions,
  className,
}: AppShellProps) {
  const { zenMode } = useZenMode();
  const [sidebarExpanded] = useSidebarExpanded();

  return (
    <LocalLockGate demoMode={demoMode}>
      <div className={cn('min-h-screen overflow-x-clip bg-canvas text-foreground', className)}>
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Pular para o conteúdo
      </a>

      <Sidebar />

      <div
        className={cn(
          'flex min-h-screen min-w-0 flex-col transition-[padding] duration-200',
          sidebarExpanded ? 'md:pl-[240px]' : 'md:pl-[68px]',
        )}
      >
        <Header backupStatus={backupStatus} actions={headerActions} demoMode={demoMode} />

        {demoMode ? (
          <DemoBanner
            onExit={onExitDemo}
            isExiting={isExitingDemo}
            onReset={onResetDemo}
            isResetting={isResettingDemo}
          />
        ) : null}

        <TickerBar macro={macro} loading={macroLoading} quotes={quotes ?? {}} />

        <main
          id="conteudo-principal"
          data-loading={loading ? 'true' : 'false'}
          data-zen-mode={zenMode ? 'true' : 'false'}
          className="min-w-0 flex-1 px-3 pt-3 pb-24 md:px-5 md:pt-4 md:pb-6"
        >
          {children}
        </main>

        <CvmFooter />
      </div>

      <BottomNav />
      <CommandPalette />
      </div>
    </LocalLockGate>
  );
}
