'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';

import { cn } from '@/lib/utils';
import { BOTTOM_NAV_ITEMS, isNavItemActive, type NavItem } from './nav-items';

function BottomNavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      data-testid={`bottom-nav-${item.id}`}
      aria-label={item.label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex min-h-12 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
      <span>{item.shortLabel}</span>
    </Link>
  );
}

/**
 * Mobile bottom navigation: four primary tabs plus the central `+ Aporte`
 * call to action. Every target is at least 44x44 px.
 */
export function BottomNav() {
  const pathname = usePathname();
  const leading = BOTTOM_NAV_ITEMS.slice(0, 2);
  const trailing = BOTTOM_NAV_ITEMS.slice(2);

  return (
    <nav
      aria-label="Navegação inferior"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-1">
        {leading.map((item) => (
          <BottomNavLink
            key={item.id}
            item={item}
            active={isNavItemActive(pathname, item.href)}
          />
        ))}

        <Link
          href="/lancamentos?novo=1"
          data-testid="bottom-nav-add-aporte"
          aria-label="Registrar novo aporte"
          className="mx-auto flex min-h-12 min-w-12 -translate-y-3 flex-col items-center justify-center gap-0.5 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
            <Plus aria-hidden="true" className="size-6" />
          </span>
          <span className="text-[10px] font-semibold text-primary">Aporte</span>
        </Link>

        {trailing.map((item) => (
          <BottomNavLink
            key={item.id}
            item={item}
            active={isNavItemActive(pathname, item.href)}
          />
        ))}
      </div>
    </nav>
  );
}
