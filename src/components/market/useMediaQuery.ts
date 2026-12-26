'use client';

import * as React from 'react';

/**
 * SSR-safe `window.matchMedia` subscription used to render either dense
 * tables (desktop) or collapsible accordion cards (mobile) without duplicate
 * DOM nodes / duplicate `data-testid`s.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = React.useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) {
        return () => undefined;
      }
      const media = window.matchMedia(query);
      const listener = () => onStoreChange();
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
    [query],
  );

  const getSnapshot = React.useCallback(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  }, [query]);

  const getServerSnapshot = React.useCallback(() => false, []);

  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** True for viewports below Tailwind's `md` breakpoint (< 768px). */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 767px)');
}
