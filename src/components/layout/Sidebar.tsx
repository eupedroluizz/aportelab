'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useOptionalAppWorkspace } from './AppWorkspaceProvider';
import {
  isNavItemActive,
  NAV_ITEMS,
  SECONDARY_NAV_ITEMS,
  type NavItem,
} from './nav-items';

export const SIDEBAR_STORAGE_KEY = 'aportelab:sidebar-expanded';
export const SIDEBAR_COLLAPSED_WIDTH = 68;
export const SIDEBAR_EXPANDED_WIDTH = 220;
const SIDEBAR_EXPANDED_EVENT = 'aportelab:sidebar-expanded-change';

let fallbackSidebarExpanded = false;

function readSidebarExpanded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return fallbackSidebarExpanded;
  }
}

function subscribeSidebarExpanded(callback: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== SIDEBAR_STORAGE_KEY) return;
    callback();
  };

  window.addEventListener(SIDEBAR_EXPANDED_EVENT, callback);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(SIDEBAR_EXPANDED_EVENT, callback);
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * Persists the desktop sidebar expanded/collapsed state in `localStorage` and
 * keeps every consumer (Sidebar and AppShell content offset) in sync.
 */
export function useSidebarExpanded(): [boolean, () => void] {
  const expanded = React.useSyncExternalStore(
    subscribeSidebarExpanded,
    readSidebarExpanded,
    () => false,
  );

  const toggle = React.useCallback(() => {
    const next = !readSidebarExpanded();
    fallbackSidebarExpanded = next;
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
    } catch {
      // Storage unavailable: keep the in-memory fallback state.
    }
    window.dispatchEvent(new Event(SIDEBAR_EXPANDED_EVENT));
  }, []);

  return [expanded, toggle];
}

function SidebarLink({
  item,
  active,
  expanded,
}: {
  item: NavItem;
  active: boolean;
  expanded: boolean;
}) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      data-testid={item.testId}
      aria-label={item.label}
      aria-current={active ? 'page' : undefined}
      title={item.label}
      className={cn(
        'group relative flex h-11 items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
        expanded ? 'w-full justify-start gap-3 px-3' : 'size-11 justify-center',
        active &&
          'bg-sidebar-accent text-sidebar-primary ring-1 ring-sidebar-border',
      )}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      {expanded ? (
        <span className="truncate text-sm font-medium">{item.label}</span>
      ) : (
        <span className="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block">
          {item.label}
        </span>
      )}
    </Link>
  );
}

/**
 * Desktop navigation sidebar (`hidden md:flex`). Collapsed by default as a
 * 68px icon rail and expandable to 220px with icon + label, persisting the
 * preference in `localStorage`. Owns the canonical `nav-link-*` data-testid
 * contract for browser agents.
 */
export function Sidebar() {
  const pathname = usePathname();
  const [expanded, toggleExpanded] = useSidebarExpanded();
  const workspace = useOptionalAppWorkspace();
  const hiddenNavIds = workspace?.portfolio.state?.portfolio.uiPreferences?.hiddenNavIds ?? [];

  const filteredNavItems = NAV_ITEMS.filter((item) => {
    if (item.href === '/' || item.href === '/lancamentos') return true;
    return !hiddenNavIds.includes(item.id) && !hiddenNavIds.includes(item.href);
  });

  return (
    <aside
      aria-label="Navegação principal"
      data-expanded={expanded ? 'true' : 'false'}
      style={{
        width: expanded ? SIDEBAR_EXPANDED_WIDTH : SIDEBAR_COLLAPSED_WIDTH,
      }}
      className={cn(
        'fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex',
        expanded ? 'items-stretch' : 'items-center',
      )}
    >
      <div
        className={cn(
          'flex h-14 w-full shrink-0 items-center border-b border-sidebar-border outline-none',
          expanded ? 'justify-between px-3' : 'justify-center',
        )}
      >
        <Link
          href="/"
          aria-label="AporteLab — Visão Geral"
          className={cn(
            'flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
            !expanded && 'justify-center',
          )}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
            AL
          </span>
          {expanded ? (
            <span className="truncate text-sm font-semibold tracking-tight text-sidebar-foreground">
              AporteLab
            </span>
          ) : null}
        </Link>

        {expanded ? (
          <button
            type="button"
            data-testid="sidebar-toggle"
            aria-expanded={expanded}
            aria-label="Recolher menu lateral"
            title="Recolher menu lateral"
            onClick={toggleExpanded}
            className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50"
          >
            <PanelLeftClose aria-hidden="true" className="size-5 shrink-0" />
          </button>
        ) : null}
      </div>

      {!expanded ? (
        <div className="flex w-full justify-center pt-2">
          <button
            type="button"
            data-testid="sidebar-toggle"
            aria-expanded={expanded}
            aria-label="Expandir menu lateral"
            title="Expandir menu lateral"
            onClick={toggleExpanded}
            className="flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50"
          >
            <PanelLeftOpen aria-hidden="true" className="size-5 shrink-0" />
          </button>
        </div>
      ) : null}

      <nav
        aria-label="Seções principais"
        className={cn(
          'flex w-full min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden py-3',
          expanded ? 'items-stretch px-2' : 'items-center',
        )}
      >
        {filteredNavItems.map((item) => (
          <SidebarLink
            key={item.id}
            item={item}
            active={isNavItemActive(pathname, item.href)}
            expanded={expanded}
          />
        ))}
      </nav>

      <div
        className={cn(
          'flex w-full flex-col gap-1 border-t border-sidebar-border pt-2 pb-2',
          expanded ? 'items-stretch px-2' : 'items-center',
        )}
      >
        {SECONDARY_NAV_ITEMS.map((item) => (
          <SidebarLink
            key={item.id}
            item={item}
            active={isNavItemActive(pathname, item.href)}
            expanded={expanded}
          />
        ))}
      </div>

      <div
        className={cn(
          'flex w-full flex-col gap-1 pb-3',
          expanded ? 'items-stretch px-2' : 'items-center',
        )}
      >
        <span
          className={cn(
            'text-[10px] font-medium text-muted-foreground',
            expanded && 'px-3',
          )}
        >
          v1.1
        </span>
      </div>
    </aside>
  );
}
