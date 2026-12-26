'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';
import { isNavItemActive, NAV_ITEMS } from './nav-items';

/**
 * Thin desktop icon rail (`hidden md:flex`). Owns the canonical
 * `nav-link-*` data-testid contract for browser agents.
 */
export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Navegação principal"
      className="fixed inset-y-0 left-0 z-40 hidden w-[68px] flex-col items-center border-r border-sidebar-border bg-sidebar md:flex"
    >
      <Link
        href="/"
        aria-label="AporteLab — Visão Geral"
        className="flex h-14 w-full items-center justify-center border-b border-sidebar-border outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50"
      >
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
          AL
        </span>
      </Link>

      <nav className="flex flex-1 flex-col items-center gap-1 overflow-y-auto py-3">
        {NAV_ITEMS.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.id}
              href={item.href}
              data-testid={item.testId}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              className={cn(
                'group relative flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
                active &&
                  'bg-sidebar-accent text-sidebar-primary ring-1 ring-sidebar-border',
              )}
            >
              <Icon aria-hidden="true" className="size-5" />
              <span className="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-col items-center gap-1 pb-3">
        <span className="text-[10px] font-medium text-muted-foreground">v1.0</span>
      </div>
    </aside>
  );
}
