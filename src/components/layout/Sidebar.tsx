'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen, ChevronRight, ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useOptionalAppWorkspace } from './AppWorkspaceProvider';
import {
  isNavItemActive,
  isSubItemActiveByPathname,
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

interface SubItem {
  id: string;
  label: string;
  href: string;
}

interface SidebarSubItemLinkProps {
  subItem: SubItem;
  isActive: boolean;
  expanded: boolean;
}

function SidebarSubItemLink({
  subItem,
  isActive,
  expanded,
}: SidebarSubItemLinkProps) {
  return (
    <Link
      href={subItem.href}
      data-testid={`nav-link-${subItem.id}`}
      aria-label={subItem.label}
      aria-current={isActive ? 'page' : undefined}
      title={subItem.label}
      className={cn(
        'group flex h-10 items-center rounded-lg pl-11 text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
        isActive &&
          'bg-sidebar-accent text-sidebar-primary ring-1 ring-sidebar-border',
        !expanded &&
          'pointer-events-none opacity-60',
      )}
    >
      <span className="truncate text-sm">{subItem.label}</span>
    </Link>
  );
}

/**
 * Extract the search string (query + hash) from a pathname.
 * usePathname returns the path without search params, but we can
 * construct the full URL using window.location during client-side rendering.
 */
function getFullUrl(pathname: string): string {
  if (typeof window === 'undefined') {
    // During SSR, return just the pathname
    return pathname;
  }
  // During client-side, combine pathname with search params
  return pathname + window.location.search;
}

/**
 * Desktop navigation sidebar with expandable sub-items. Collapsed by default as a
 * 68px icon rail and expandable to 220px with icon + label, persisting the
 * preference in `localStorage`.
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

  // Track expanded sub-items locally (persisted in localStorage)
  const [expandedSubItems, setExpandedSubItems] = React.useState<Record<string, boolean>>(
    {},
  );

  // Save expanded state to localStorage
  React.useEffect(() => {
    try {
      localStorage.setItem('aportelab:expanded-subitems', JSON.stringify(expandedSubItems));
    } catch {
      // Storage unavailable
    }
  }, [expandedSubItems]);

  // Load expanded state from localStorage
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem('aportelab:expanded-subitems');
      if (saved) {
        setExpandedSubItems(JSON.parse(saved));
      }
    } catch {
      // No saved state
    }
  }, []);

  const toggleSubItem = (id: string) => {
    setExpandedSubItems((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // Get full URL including search params for active detection
  const fullUrl = React.useMemo(() => getFullUrl(pathname), [pathname]);

  // Check if main navigation item is active
  const isMainActive = (item: NavItem): boolean => {
    // For items with subItems, check if current URL matches the base path
    // or if a sub-item is active
    if (item.subItems) {
      // Check if any sub-item is active by comparing full URL
      const hasActiveSubItem = item.subItems.some((subItem) => {
        const basePath = subItem.href.split('?')[0] || subItem.href;
        return fullUrl.includes(basePath) && 
          (subItem.href.includes('?') ? fullUrl === subItem.href : fullUrl.startsWith(basePath));
      });
      if (hasActiveSubItem) {
        return true;
      }
      // No active sub-item, check if we're on the main route (without sub-tab)
      return pathname === item.href;
    }
    return isNavItemActive(pathname, item.href);
  };

  // Auto-expand parent when a sub-item is active
  React.useEffect(() => {
    filteredNavItems.forEach((item) => {
      if (item.subItems) {
        // Check if URL contains a tab param that matches a subItem
        const tabMatch = fullUrl.match(/[?&]tab=([^&]+)/);
        if (tabMatch) {
          const tabValue = tabMatch[1];
          const isSubItemActive = item.subItems.some(
            (subItem) => subItem.href.includes(`tab=${tabValue}`),
          );
          if (isSubItemActive) {
            setExpandedSubItems((prev) => ({
              ...prev,
              [item.id]: true,
            }));
          }
        }
      }
    });
  }, [fullUrl, filteredNavItems]);

  const activeSubItemMap = React.useMemo(() => {
    const map = new Map<string, boolean>();
    filteredNavItems.forEach((item) => {
      if (item.subItems) {
        item.subItems.forEach((subItem) => {
          // Check if the current URL exactly matches the subItem href
          map.set(subItem.id, fullUrl === subItem.href);
        });
      }
    });
    return map;
  }, [fullUrl, filteredNavItems]);

  const isItemExpanded = (item: NavItem): boolean => {
    if (!item.subItems) return false;
    return expandedSubItems[item.id] ?? false;
  };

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
        {filteredNavItems.map((item) => {
          const isActive = isMainActive(item);
          const hasSubItems = !!item.subItems;
          const subExpanded = isItemExpanded(item);

          return (
            <React.Fragment key={item.id}>
              <div className="flex items-center">
                <Link
                  href={item.href}
                  data-testid={item.testId}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  title={item.label}
                  className={cn(
                    'group relative flex h-11 items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
                    expanded
                      ? 'w-full justify-start gap-3 px-3'
                      : 'size-11 justify-center',
                    isActive &&
                      'bg-sidebar-accent text-sidebar-primary ring-1 ring-sidebar-border',
                  )}
                >
                  <item.icon aria-hidden="true" className="size-5 shrink-0" />
                  {expanded ? (
                    <span className="truncate text-sm font-medium">{item.label}</span>
                  ) : (
                    <span className="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block">
                      {item.label}
                    </span>
                  )}
                </Link>
                {hasSubItems ? (
                  <button
                    type="button"
                    aria-expanded={subExpanded}
                    aria-label={
                      subExpanded
                        ? `Recolher sub-abas de ${item.label}`
                        : `Expandir sub-abas de ${item.label}`
                    }
                    onClick={() => toggleSubItem(item.id)}
                    className={cn(
                      'flex size-9 items-center justify-center rounded-md transition-colors',
                      expanded
                        ? 'ml-[-4px] mr-2 hidden size-9 rounded-full hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50'
                        : 'hidden',
                    )}
                  >
                    {subExpanded ? (
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                    ) : (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                    )}
                  </button>
                ) : null}
              </div>
              {hasSubItems && subExpanded && expanded ? (
                <div className="flex flex-col pl-4">
                  {item.subItems!.map((subItem) => (
                    <SidebarSubItemLink
                      key={subItem.id}
                      subItem={subItem}
                      isActive={activeSubItemMap.get(subItem.id) ?? false}
                      expanded={expanded}
                    />
                  ))}
                </div>
              ) : null}
            </React.Fragment>
          );
        })}
      </nav>

      <div
        className={cn(
          'flex w-full flex-col gap-1 border-t border-sidebar-border pt-2 pb-2',
          expanded ? 'items-stretch px-2' : 'items-center',
        )}
      >
        {SECONDARY_NAV_ITEMS.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            data-testid={item.testId}
            aria-label={item.label}
            aria-current={isNavItemActive(pathname, item.href) ? 'page' : undefined}
            title={item.label}
            className={cn(
              'group relative flex h-11 items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
              expanded ? 'w-full justify-start gap-3 px-3' : 'size-11 justify-center',
              isNavItemActive(pathname, item.href) &&
                'bg-sidebar-accent text-sidebar-primary ring-1 ring-sidebar-border',
            )}
          >
            <item.icon aria-hidden="true" className="size-5 shrink-0" />
            {expanded ? (
              <span className="truncate text-sm font-medium">{item.label}</span>
            ) : (
              <span className="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block">
                {item.label}
              </span>
            )}
          </Link>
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
          v1.2
        </span>
      </div>
    </aside>
  );
}