'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  AlertTriangle,
  BookmarkPlus,
  Eye,
  EyeOff,
  Menu,
  Moon,
  Plus,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { AddAssetDialog } from '@/components/market/AddAssetDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useZenMode } from '@/hooks/useZenMode';
import { cn } from '@/lib/utils';
import { useOptionalAppWorkspace } from './AppWorkspaceProvider';
import { isNavItemActive, NAV_ITEMS, SECONDARY_NAV_ITEMS } from './nav-items';

export type BackupStatus = 'ok' | 'pending' | 'never';

export interface HeaderProps {
  backupStatus?: BackupStatus;
  portfolioName?: string;
  actions?: React.ReactNode;
  demoMode?: boolean;
}

const BACKUP_STATUS_CONFIG: Record<
  BackupStatus,
  { label: string; className: string; icon: typeof ShieldCheck }
> = {
  ok: {
    label: 'Backup em dia',
    className: 'border-positive/30 bg-positive-bg text-positive',
    icon: ShieldCheck,
  },
  pending: {
    label: 'Backup pendente',
    className: 'border-warning/30 bg-warning-bg text-warning',
    icon: AlertTriangle,
  },
  never: {
    label: 'Sem backup',
    className: 'border-border bg-muted text-muted-foreground',
    icon: AlertTriangle,
  },
};

function useMounted(): boolean {
  // Hydration-safe mounted flag without an effect-driven state update.
  return React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function Header({
  backupStatus = 'never',
  portfolioName,
  actions,
  demoMode = false,
}: HeaderProps) {
  const mounted = useMounted();
  const pathname = usePathname() ?? '/';
  const { resolvedTheme, setTheme } = useTheme();
  const { zenMode, toggleZenMode } = useZenMode();
  const workspace = useOptionalAppWorkspace();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);

  const hiddenNavIds =
    workspace?.portfolio.state?.portfolio.uiPreferences?.hiddenNavIds ?? [];
  const isNavVisible = (id: string, href: string) =>
    href === '/' ||
    href === '/lancamentos' ||
    (!hiddenNavIds.includes(id) && !hiddenNavIds.includes(href));

  const isDark = mounted ? resolvedTheme !== 'light' : true;
  const backup = BACKUP_STATUS_CONFIG[backupStatus];
  const BackupIcon = backup.icon;
  const displayPortfolioName = (
    portfolioName ??
    workspace?.portfolio.state?.portfolio.name ??
    ''
  ).trim();

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-1 border-b border-border bg-surface/95 px-2 backdrop-blur supports-[backdrop-filter]:bg-surface/80 md:px-4">
      <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            className="md:hidden"
            aria-label="Abrir menu de navegação"
            data-testid="mobile-menu-toggle"
          >
            <Menu aria-hidden="true" className="size-5" />
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Navegação</DialogTitle>
            <DialogDescription>
              Acesse todas as áreas do AporteLab.
            </DialogDescription>
          </DialogHeader>
          <nav aria-label="Navegação móvel" className="flex flex-col gap-1">
            {NAV_ITEMS.filter((item) => isNavVisible(item.id, item.href)).map((item) => {
              const Icon = item.icon;
              const isActive = isNavItemActive(pathname, item.href);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  data-testid={`mobile-nav-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setMobileNavOpen(false)}
                  className={cn(
                    'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    isActive ? 'bg-accent text-primary' : 'text-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                  {item.label}
                </Link>
              );
            })}
            <div className="my-1 h-px bg-border" aria-hidden="true" />
            {SECONDARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = isNavItemActive(pathname, item.href);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  data-testid={`mobile-nav-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setMobileNavOpen(false)}
                  className={cn(
                    'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    isActive ? 'bg-accent text-primary' : 'text-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </DialogContent>
      </Dialog>

      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-md px-1 py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:hidden"
          aria-label="AporteLab — Visão Geral"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-[10px] font-bold text-primary-foreground">
            AL
          </span>
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">
            AporteLab
          </span>
        </Link>

        <span className="hidden shrink-0 text-sm font-semibold tracking-tight text-foreground md:inline">
          AporteLab
        </span>

        {displayPortfolioName ? (
          <span
            data-testid="portfolio-name-badge"
            title={displayPortfolioName}
            className="inline-flex min-w-0 shrink max-w-[76px] items-center overflow-hidden rounded-full border border-border-subtle bg-muted/70 px-2 py-0.5 text-xs font-medium text-foreground min-[420px]:max-w-[110px] sm:max-w-[200px] md:max-w-[260px]"
          >
            <span className="truncate">{displayPortfolioName}</span>
          </span>
        ) : null}

        <span className="hidden truncate text-xs text-muted-foreground xl:inline">
          Controle patrimonial e critérios de aporte
        </span>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-0.5 md:gap-1">
        {actions}

        <AddAssetDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="header-add-asset-btn"
              aria-label="Adicionar Ativo"
              title="Adicionar ativo ao Radar ou Carteira-Alvo (apenas cadastro, sem lançar compra)"
              className="gap-1 px-2.5 text-primary hover:bg-primary/10 hover:text-primary"
            >
              <BookmarkPlus aria-hidden="true" className="size-4 shrink-0" />
              <span className="hidden sm:inline">Adicionar Ativo</span>
            </Button>
          }
        />

        <Link
          href="/lancamentos?novo=1"
          data-testid="header-new-contribution-link"
          aria-label="Novo Aporte"
          title="Registrar novo aporte (lançamento de compra com quantidade e preço)"
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-primary transition-colors outline-none hover:bg-primary/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Plus aria-hidden="true" className="size-5" />
          <span className="hidden xl:inline">Novo Aporte</span>
        </Link>

        <Link
          href="/ia"
          data-testid="header-ai-link"
          aria-label="Abrir Central de IA"
          title="Central de IA"
          className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Sparkles aria-hidden="true" className="size-5" />
        </Link>

        <div className="hidden items-center gap-1 sm:flex">
          {demoMode ? null : (
            <>
              <Link
                href="/lancamentos#backup"
                data-testid="backup-status-badge"
                aria-label={`Status de backup: ${backup.label}`}
                title={backup.label}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
                  backup.className,
                )}
              >
                <BackupIcon aria-hidden="true" className="size-3" />
                <span className="hidden lg:inline">{backup.label}</span>
              </Link>
              <GlossaryHelp termKey="sem_backup" side="bottom" align="end" />
            </>
          )}
        </div>

        <Button
          type="button"
          variant={zenMode ? 'secondary' : 'ghost'}
          size="icon-lg"
          data-testid="zen-mode-toggle"
          aria-pressed={zenMode}
          aria-label={zenMode ? 'Desativar Modo Zen' : 'Ativar Modo Zen'}
          title={zenMode ? 'Desativar Modo Zen' : 'Ativar Modo Zen'}
          onClick={toggleZenMode}
        >
          {zenMode ? (
            <EyeOff aria-hidden="true" className="size-5" />
          ) : (
            <Eye aria-hidden="true" className="size-5" />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          data-testid="theme-toggle"
          aria-label={isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
          title={isDark ? 'Tema claro' : 'Tema escuro'}
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
        >
          {isDark ? (
            <Sun aria-hidden="true" className="size-5" />
          ) : (
            <Moon aria-hidden="true" className="size-5" />
          )}
        </Button>
      </div>
    </header>
  );
}
