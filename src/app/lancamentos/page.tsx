'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeftRight, Calendar, Plus, ReceiptText, Settings2, Wallet } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { SettingsPanel } from '@/components/transactions/SettingsPanel';
import {
  CorporateActionForm,
  CorporateActionList,
} from '@/components/transactions/CorporateActionForm';
import {
  TransactionForm,
  type TransactionEditTarget,
  type TransactionKind,
} from '@/components/transactions/TransactionForm';
import { TransactionList } from '@/components/transactions/TransactionList';
import { cashBalanceOfLedger } from '@/components/transactions/utils';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

type PageTab = 'transactions' | 'corporate' | 'settings';

function LancamentosContent() {
  const { portfolio } = useAppWorkspace();
  const searchParams = useSearchParams();
  const router = useRouter();
  const state = portfolio.state;

  const [tab, setTab] = React.useState<PageTab>('transactions');

  // Sync with URL ?tab=... on mount
  React.useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && ['transactions', 'corporate', 'settings'].includes(tabParam)) {
      setTab(tabParam as PageTab);
    }
  }, [searchParams]);

  // Handle URL sync when tab changes
  const handleTabChange = (newTab: PageTab) => {
    setTab(newTab);
    router.replace(`/lancamentos?tab=${newTab}`, { scroll: false });
  };

  const [formOpen, setFormOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<TransactionEditTarget | null>(null);
  const [initialKind, setInitialKind] = React.useState<TransactionKind>('order');

  const novoParam = searchParams.get('novo');
  const [handledNovoParam, setHandledNovoParam] = React.useState<string | null>(null);

  if (novoParam === '1' && handledNovoParam !== '1') {
    setHandledNovoParam('1');
    setEditTarget(null);
    setInitialKind('order');
    setFormOpen(true);
    setTab('transactions');
  } else if (novoParam !== '1' && handledNovoParam !== null) {
    setHandledNovoParam(null);
  }

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const applyHash = () => {
      const hash = window.location.hash;
      if (hash === '#backup' || hash === '#configuracoes') {
        handleTabChange('settings');
      }
      if (hash === '#eventos-corporativos') {
        handleTabChange('corporate');
      }
    };

    applyHash();
    window.addEventListener('hashchange', applyHash);
    window.addEventListener('popstate', applyHash);
    return () => {
      window.removeEventListener('hashchange', applyHash);
      window.removeEventListener('popstate', applyHash);
    };
  }, [searchParams]);

  const cashBalance = React.useMemo(
    () => (state ? cashBalanceOfLedger(state.cashLedger).toFixed(2) : '0.00'),
    [state],
  );

  if (portfolio.isLoading && !state) {
    return (
      <div
        data-testid="lancamentos-loading"
        className="mx-auto flex w-full max-w-5xl flex-col gap-4"
      >
        <div className="h-9 w-48 animate-pulse rounded-lg bg-muted" />
        <div className="h-40 animate-pulse rounded-xl border border-border-subtle bg-surface" />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <div
          role="alert"
          className="rounded-xl border border-negative/30 bg-negative-bg p-4 text-sm text-negative"
        >
          Não foi possível carregar a carteira neste dispositivo.
        </div>
      </div>
    );
  }

  function openNewForm() {
    setEditTarget(null);
    setInitialKind('order');
    setFormOpen(true);
  }

  function openEditForm(target: TransactionEditTarget) {
    setEditTarget(target);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditTarget(null);
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4" data-testid="lancamentos-page">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ReceiptText aria-hidden="true" className="size-5" />
            </span>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Lançamentos
            </h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Registre compras, vendas, subscrições, proventos, movimentos da
            Caixinha e eventos corporativos. Tudo fica salvo localmente e pode
            ser desfeito após salvar.
          </p>
        </div>
        <Button
          type="button"
          onClick={openNewForm}
          data-testid="new-transaction-btn"
        >
          <Plus aria-hidden="true" className="size-4" />
          Novo lançamento
        </Button>
      </header>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Wallet aria-hidden="true" className="size-3.5" />
            Saldo da Caixinha
          </p>
          <p className="mt-1 text-base font-semibold tabular-nums">
            <MoneyValue value={cashBalance} />
          </p>
        </div>
        <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2.5">
          <p className="text-xs text-muted-foreground">Ordens registradas</p>
          <p className="mt-1 text-base font-semibold tabular-nums">{state.orders.length}</p>
        </div>
        <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2.5">
          <p className="text-xs text-muted-foreground">Proventos registrados</p>
          <p className="mt-1 text-base font-semibold tabular-nums">{state.dividends.length}</p>
        </div>
        <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2.5">
          <p className="text-xs text-muted-foreground">Eventos corporativos</p>
          <p
            data-testid="lancamentos-corporate-count"
            className="mt-1 text-base font-semibold tabular-nums"
          >
            {state.corporateActions.length}
          </p>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => handleTabChange(value as PageTab)}
        className="w-full"
      >
        <TabsList className="mb-4">
          <TabsTrigger value="transactions" data-testid="tab-transactions">
            <ReceiptText className="mr-1.5 h-4 w-4" />
            Extrato &amp; Aportes
          </TabsTrigger>
          <TabsTrigger value="corporate" data-testid="tab-corporate">
            <ArrowLeftRight className="mr-1.5 h-4 w-4" />
            Eventos Corporativos
          </TabsTrigger>
          <TabsTrigger value="settings" data-testid="tab-settings">
            <Settings2 className="mr-1.5 h-4 w-4" />
            Configurações &amp; Backup
          </TabsTrigger>
        </TabsList>

        {tab === 'transactions' && (
          <div
            role="tabpanel"
            id="panel-lancamentos"
            aria-labelledby="tab-transactions"
            data-testid="panel-lancamentos"
            className="space-y-4"
          >
            {formOpen ? (
              <TransactionForm
                key={`${editTarget?.kind ?? initialKind}-${editTarget?.id ?? 'new'}`}
                open={formOpen}
                initialTarget={editTarget}
                initialKind={initialKind}
                onClose={closeForm}
              />
            ) : null}
            <TransactionList onEdit={openEditForm} onNew={openNewForm} />
          </div>
        )}

        {tab === 'corporate' && (
          <div
            role="tabpanel"
            id="panel-corporate"
            aria-labelledby="tab-corporate"
            data-testid="panel-corporate"
            className="space-y-4"
          >
            <CorporateActionForm />
            <section
              aria-label="Eventos corporativos registrados"
              className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
            >
              <h2 className="text-base font-semibold tracking-tight sm:text-lg">
                Eventos registrados
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ajustes de posição (split, bônus, amortização e mudança de
                ticker). Cada exclusão pode ser desfeita pelo aviso exibido.
              </p>
              <div className="mt-3">
                <CorporateActionList />
              </div>
            </section>
          </div>
        )}

        {tab === 'settings' && (
          <div
            role="tabpanel"
            id="panel-configuracoes"
            aria-labelledby="tab-settings"
            data-testid="panel-configuracoes"
          >
            <SettingsPanel />
          </div>
        )}
      </Tabs>
    </div>
  );
}

export default function LancamentosPage() {
  return (
    <React.Suspense
      fallback={
        <div
          data-testid="lancamentos-loading"
          className="mx-auto flex w-full max-w-5xl flex-col gap-4"
        >
          <div className="h-9 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-40 animate-pulse rounded-xl border border-border-subtle bg-surface" />
        </div>
      }
    >
      <LancamentosContent />
    </React.Suspense>
  );
}
