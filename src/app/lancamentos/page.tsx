'use client';

import * as React from 'react';
import { ArrowLeftRight, Plus, ReceiptText, Settings2, Wallet } from 'lucide-react';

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

type PageTab = 'transactions' | 'corporate' | 'settings';

export default function LancamentosPage() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;

  const [tab, setTab] = React.useState<PageTab>('transactions');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<TransactionEditTarget | null>(null);
  const [initialKind, setInitialKind] = React.useState<TransactionKind>('order');

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const applyLocation = () => {
      const hash = window.location.hash;
      if (hash === '#backup' || hash === '#configuracoes') {
        setTab('settings');
      }
      if (hash === '#eventos-corporativos') {
        setTab('corporate');
      }
      const params = new URLSearchParams(window.location.search);
      if (params.get('novo') === '1') {
        setEditTarget(null);
        setInitialKind('order');
        setFormOpen(true);
        setTab('transactions');
      }
    };

    applyLocation();
    window.addEventListener('hashchange', applyLocation);
    window.addEventListener('popstate', applyLocation);
    return () => {
      window.removeEventListener('hashchange', applyLocation);
      window.removeEventListener('popstate', applyLocation);
    };
  }, []);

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

      <div
        role="tablist"
        aria-label="Seções da tela de lançamentos"
        className="inline-flex w-full gap-1 rounded-lg border border-border-subtle bg-surface p-1 sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          id="tab-lancamentos"
          aria-selected={tab === 'transactions'}
          aria-controls="panel-lancamentos"
          data-testid="tab-lancamentos"
          onClick={() => setTab('transactions')}
          className={
            tab === 'transactions'
              ? 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:flex-none'
              : 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground sm:flex-none'
          }
        >
          <ReceiptText aria-hidden="true" className="size-4" />
          Lançamentos
        </button>
        <button
          type="button"
          role="tab"
          id="tab-corporate"
          aria-selected={tab === 'corporate'}
          aria-controls="panel-corporate"
          data-testid="tab-corporate"
          onClick={() => setTab('corporate')}
          className={
            tab === 'corporate'
              ? 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:flex-none'
              : 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground sm:flex-none'
          }
        >
          <ArrowLeftRight aria-hidden="true" className="size-4" />
          Eventos Corporativos
        </button>
        <button
          type="button"
          role="tab"
          id="tab-configuracoes"
          aria-selected={tab === 'settings'}
          aria-controls="panel-configuracoes"
          data-testid="tab-settings"
          onClick={() => setTab('settings')}
          className={
            tab === 'settings'
              ? 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:flex-none'
              : 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground sm:flex-none'
          }
        >
          <Settings2 aria-hidden="true" className="size-4" />
          Configurações &amp; Backup
        </button>
      </div>

      {tab === 'transactions' ? (
        <div
          role="tabpanel"
          id="panel-lancamentos"
          aria-labelledby="tab-lancamentos"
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
      ) : tab === 'corporate' ? (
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
      ) : (
        <div
          role="tabpanel"
          id="panel-configuracoes"
          aria-labelledby="tab-configuracoes"
          data-testid="panel-configuracoes"
        >
          <SettingsPanel />
        </div>
      )}
    </div>
  );
}
