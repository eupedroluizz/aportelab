'use client';

import * as React from 'react';
import { ThemeProvider, useTheme } from 'next-themes';
import { Toaster } from 'sonner';

import { TooltipProvider } from '@/components/ui/tooltip';
import { ZenModeProvider } from '@/hooks/useZenMode';
import { LOCAL_STORAGE_KEYS } from '@/lib/domain/constants';

function ThemedToaster() {
  const { resolvedTheme } = useTheme();

  return (
    <Toaster
      theme={resolvedTheme === 'light' ? 'light' : 'dark'}
      position="bottom-right"
      offset={{ bottom: 20, right: 16 }}
      mobileOffset={{ bottom: 88, left: 16, right: 16 }}
      richColors
      closeButton
      toastOptions={{ className: 'tabular-nums' }}
    />
  );
}

/**
 * Client providers for the App Router: next-themes (Dark Fintech default),
 * Zen Mode, Radix tooltips, and Sonner toasts.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      storageKey={LOCAL_STORAGE_KEYS.THEME}
      disableTransitionOnChange
    >
      <ZenModeProvider>
        <TooltipProvider delayDuration={200}>
          {children}
          <ThemedToaster />
        </TooltipProvider>
      </ZenModeProvider>
    </ThemeProvider>
  );
}
