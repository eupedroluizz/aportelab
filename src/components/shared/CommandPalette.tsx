'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Wallet,
  TrendingUp,
  LineChart,
  PiggyBank,
  Receipt,
  ReceiptText,
  Sparkles,
  BookOpen,
  Plus,
  Eye,
  Sun,
  Target,
} from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { NAV_ITEMS, SECONDARY_NAV_ITEMS } from '@/components/layout/nav-items';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useZenMode } from '@/hooks/useZenMode';
import { useTheme } from 'next-themes';

export function CommandPalette() {
  const router = useRouter();
  const { portfolio } = useAppWorkspace();
  const { toggleZenMode } = useZenMode();
  const { setTheme, resolvedTheme } = useTheme();

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleOpenChange = React.useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setQuery('');
  }, []);

  React.useEffect(() => {
    if (open) {
      const id = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [open]);

  const state = portfolio.state;
  const assets = state?.assets ?? [];
  const hiddenNavIds = state?.portfolio.uiPreferences?.hiddenNavIds ?? [];
  const isNavVisible = (id: string, href: string) =>
    href === '/' ||
    href === '/lancamentos' ||
    (!hiddenNavIds.includes(id) && !hiddenNavIds.includes(href));

  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();

  const staticNavActions = [
    { id: 'visao-geral', label: 'Visão Geral (Home)', href: '/', icon: LayoutDashboard },
    { id: 'carteira', label: 'Minha Carteira', href: '/carteira', icon: Wallet },
    { id: 'mercado', label: 'Mercado', href: '/mercado', icon: TrendingUp },
    { id: 'evolucao', label: 'Evolução Patrimonial', href: '/evolucao', icon: LineChart },
    { id: 'metas', label: 'Metas & Alocações', href: '/metas', icon: Target },
    { id: 'cofrinhos', label: 'Cofrinhos & Pools CDI', href: '/cofrinhos', icon: PiggyBank },
    { id: 'impostos', label: 'Impostos', href: '/impostos', icon: Receipt },
    { id: 'lancamentos', label: 'Lançamentos & Aportes', href: '/lancamentos', icon: ReceiptText },
    { id: 'ia', label: 'Central de IA', href: '/ia', icon: Sparkles },
    { id: 'configuracoes', label: 'Configurações', href: '/lancamentos#configuracoes', icon: BookOpen },
    ...NAV_ITEMS.map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href,
      icon: item.icon,
    })),
    ...SECONDARY_NAV_ITEMS.map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href,
      icon: item.icon,
    })),
  ].filter((item) => isNavVisible(item.id, item.href));

  // Deduplicate by href
  const uniqueNavs = Array.from(
    new Map(staticNavActions.map((item) => [item.href, item])).values(),
  );

  const matchedNavs = uniqueNavs.filter((nav) =>
    nav.label.toLowerCase().includes(normalizedQuery),
  );

  const assetResults = assets
    .filter(
      (asset) =>
        asset.ticker.toLowerCase().includes(normalizedQuery) ||
        (asset.name && asset.name.toLowerCase().includes(normalizedQuery)),
    )
    .slice(0, 8);

  const quickActions = [
    {
      id: 'novo-aporte',
      label: 'Novo Aporte (+ Novo Aporte)',
      icon: Plus,
      action: () => {
        router.push('/lancamentos?novo=1');
        handleOpenChange(false);
      },
    },
    {
      id: 'toggle-zen',
      label: 'Alternar Modo Zen',
      icon: Eye,
      action: () => {
        toggleZenMode();
        handleOpenChange(false);
      },
    },
    {
      id: 'toggle-theme',
      label: 'Alternar Tema Claro / Escuro',
      icon: Sun,
      action: () => {
        setTheme(resolvedTheme === 'light' ? 'dark' : 'light');
        handleOpenChange(false);
      },
    },
  ].filter((act) => act.label.toLowerCase().includes(normalizedQuery));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden" data-testid="command-palette">
        <DialogHeader className="sr-only">
          <DialogTitle>Paleta de Comandos</DialogTitle>
          <DialogDescription>
            Busque telas, ativos ou execute ações rápidas no AporteLab.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center border-b border-border px-3 py-2.5">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Digite para buscar telas, ativos ou ações (Ctrl+K)..."
            data-testid="command-palette-input"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>

        <div className="max-h-[360px] overflow-y-auto p-2 space-y-3">
          {quickActions.length > 0 ? (
            <div>
              <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Ações Rápidas
              </div>
              <div className="space-y-0.5">
                {quickActions.map((qa) => {
                  const Icon = qa.icon;
                  return (
                    <button
                      key={qa.id}
                      type="button"
                      onClick={qa.action}
                      data-testid={`command-action-${qa.id}`}
                      className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-foreground text-left transition-colors hover:bg-accent hover:text-accent-foreground outline-none"
                    >
                      <Icon className="size-4 text-primary shrink-0" />
                      <span className="flex-1 truncate">{qa.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {matchedNavs.length > 0 ? (
            <div>
              <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Navegação
              </div>
              <div className="space-y-0.5">
                {matchedNavs.map((nav) => {
                  const Icon = nav.icon;
                  return (
                    <button
                      key={nav.href}
                      type="button"
                      onClick={() => {
                        router.push(nav.href);
                        handleOpenChange(false);
                      }}
                      data-testid={`command-nav-${nav.href}`}
                      className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-foreground text-left transition-colors hover:bg-accent hover:text-accent-foreground outline-none"
                    >
                      <Icon className="size-4 text-muted-foreground shrink-0" />
                      <span className="flex-1 truncate">{nav.label}</span>
                      <span className="text-xs text-muted-foreground">{nav.href}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {assetResults.length > 0 ? (
            <div>
              <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Ativos na Carteira / Radar
              </div>
              <div className="space-y-0.5">
                {assetResults.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => {
                      router.push(`/ativos/${encodeURIComponent(asset.ticker)}`);
                      handleOpenChange(false);
                    }}
                    data-testid={`command-asset-${asset.ticker}`}
                    className="w-full flex items-center justify-between rounded-md px-2.5 py-2 text-sm text-foreground text-left transition-colors hover:bg-accent hover:text-accent-foreground outline-none"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-semibold text-primary">{asset.ticker}</span>
                      <span className="truncate text-muted-foreground text-xs">
                        {asset.name ?? asset.sector ?? asset.assetClass}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {asset.status === 'portfolio' ? 'Carteira' : 'Radar'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {matchedNavs.length === 0 && assetResults.length === 0 && quickActions.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Nenhum resultado encontrado para &ldquo;{query}&rdquo;.
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
