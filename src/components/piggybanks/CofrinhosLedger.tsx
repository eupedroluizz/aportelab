'use client';

import * as React from 'react';

import { formatCivilDateShort } from '@/components/charts/chart-format';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Trash2 } from 'lucide-react';
import {
  addDaysToCivilDate,
  compareCivilDates,
  D,
  PIGGY_BANK_CATEGORY_LABELS,
  PIGGY_BANK_SCOPE_LABELS,
} from '@/lib/finance';
import type {
  CivilDate,
  PiggyBank,
  PiggyBankScope,
  PortfolioState,
} from '@/lib/domain/types';

type LedgerPeriod = 'week' | 'month' | 'year' | 'all';
type LedgerScope = 'all' | PiggyBankScope;

type UnifiedEntryType =
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'YIELD_CREDIT'
  | 'REIMBURSEMENT'
  | 'BUY_DEBIT'
  | 'DIVIDEND_CREDIT'
  | 'SELL_CREDIT';

const ENTRY_TYPE_LABELS: Record<UnifiedEntryType, string> = {
  DEPOSIT: 'Depósito',
  WITHDRAWAL: 'Saque',
  TRANSFER_IN: 'Transferência recebida',
  TRANSFER_OUT: 'Transferência enviada',
  YIELD_CREDIT: 'Rendimento creditado',
  REIMBURSEMENT: 'Reembolso',
  BUY_DEBIT: 'Débito compra de ativo',
  DIVIDEND_CREDIT: 'Crédito de provento',
  SELL_CREDIT: 'Crédito venda de ativo',
};

const PERIOD_OPTIONS: readonly { id: LedgerPeriod; label: string }[] = [
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mês' },
  { id: 'year', label: 'Ano' },
  { id: 'all', label: 'Tudo' },
];

const SIGNED_POSITIVE = new Set<UnifiedEntryType>([
  'DEPOSIT',
  'TRANSFER_IN',
  'YIELD_CREDIT',
  'REIMBURSEMENT',
  'DIVIDEND_CREDIT',
  'SELL_CREDIT',
]);

interface LedgerRow {
  id: string;
  rawId: string;
  date: CivilDate;
  type: UnifiedEntryType;
  amount: string;
  signed: string;
  bankId: string;
  bankName: string;
  scope: PiggyBankScope | null;
  categoryLabel: string | null;
  note?: string;
  linkedTransferId?: string;
  source: 'cash' | 'piggy';
}

export interface CofrinhosLedgerDeleteTarget {
  source: 'cash' | 'piggy';
  id: string;
  linkedTransferId?: string;
}

export interface CofrinhosLedgerProps {
  state: PortfolioState;
  today: CivilDate;
  onDeleteEntry?: (target: CofrinhosLedgerDeleteTarget) => void | Promise<void>;
}

function defaultLedgerBanks(state: PortfolioState): Map<string, PiggyBank> {
  return new Map(state.piggyBanks.map((bank) => [bank.id, bank]));
}

export function CofrinhosLedger({ state, today, onDeleteEntry }: CofrinhosLedgerProps) {
  const [period, setPeriod] = React.useState<LedgerPeriod>('all');
  const [scope, setScope] = React.useState<LedgerScope>('all');
  const [bankFilter, setBankFilter] = React.useState<string>('all');
  const [typeFilter, setTypeFilter] = React.useState<'all' | UnifiedEntryType>('all');

  const bankMap = React.useMemo(() => defaultLedgerBanks(state), [state]);

  const allRows = React.useMemo<LedgerRow[]>(() => {
    const rows: LedgerRow[] = [];
    for (const entry of state.cashLedger) {
      const bankId = entry.piggyBankId ?? 'default-investment-cash';
      const bank = bankMap.get(bankId) ?? null;
      const type = entry.type as UnifiedEntryType;
      const amount = D(entry.amount);
      const signed = SIGNED_POSITIVE.has(type) ? amount : amount.neg();
      rows.push({
        id: `cash:${entry.id}`,
        rawId: entry.id,
        date: entry.date,
        type,
        amount: entry.amount,
        signed: signed.toFixed(2),
        bankId,
        bankName: bank?.name ?? 'Caixa de investimentos',
        scope: bank?.scope ?? 'INVESTMENT_CASH',
        categoryLabel: bank
          ? PIGGY_BANK_CATEGORY_LABELS[bank.category]
          : null,
        ...(entry.note ? { note: entry.note } : {}),
        ...(entry.linkedTransferId ? { linkedTransferId: entry.linkedTransferId } : {}),
        source: 'cash',
      });
    }
    for (const entry of state.piggyBankEntries) {
      const bank = bankMap.get(entry.piggyBankId) ?? null;
      const type = entry.type as UnifiedEntryType;
      const amount = D(entry.amount);
      const signed = SIGNED_POSITIVE.has(type) ? amount : amount.neg();
      rows.push({
        id: `piggy:${entry.id}`,
        rawId: entry.id,
        date: entry.date,
        type,
        amount: entry.amount,
        signed: signed.toFixed(2),
        bankId: entry.piggyBankId,
        bankName: bank?.name ?? 'Cofrinho',
        scope: bank?.scope ?? null,
        categoryLabel: bank
          ? PIGGY_BANK_CATEGORY_LABELS[bank.category]
          : null,
        ...(entry.note ? { note: entry.note } : {}),
        ...(entry.linkedTransferId ? { linkedTransferId: entry.linkedTransferId } : {}),
        source: 'piggy',
      });
    }
    return rows.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.id.localeCompare(a.id);
    });
  }, [state.cashLedger, state.piggyBankEntries, bankMap]);

  const filtered = React.useMemo(() => {
    const weekStart = addDaysToCivilDate(today, -6);
    return allRows.filter((row) => {
      if (period === 'week' && compareCivilDates(row.date, weekStart) < 0) {
        return false;
      }
      if (period === 'month' && row.date.slice(0, 7) !== today.slice(0, 7)) {
        return false;
      }
      if (period === 'year' && row.date.slice(0, 4) !== today.slice(0, 4)) {
        return false;
      }
      if (scope !== 'all') {
        if (row.scope !== null && row.scope !== scope) return false;
        const bank = bankMap.get(row.bankId);
        if (bank && bank.scope !== scope) return false;
      }
      if (bankFilter !== 'all' && row.bankId !== bankFilter) return false;
      if (typeFilter !== 'all' && row.type !== typeFilter) return false;
      return true;
    });
  }, [allRows, period, scope, bankFilter, typeFilter, today, bankMap]);

  const bankOptions = React.useMemo(
    () =>
      state.piggyBanks.filter(
        (bank) =>
          (scope === 'all' || bank.scope === scope) && !bank.archived,
      ),
    [state.piggyBanks, scope],
  );

  return (
    <section
      data-testid="cofrinhos-ledger"
      aria-label="Livro-caixa dos cofrinhos"
      className="rounded-xl border border-border bg-surface p-4"
    >
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-foreground">
          Livro-caixa dos cofrinhos
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Todos os lançamentos do caixa de investimentos e dos cofrinhos
          pessoais, com filtros combináveis de período, escopo, cofrinho e tipo.
        </p>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <label
            htmlFor="cofrinhos-ledger-period"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Período
          </label>
          <select
            id="cofrinhos-ledger-period"
            data-testid="cofrinhos-ledger-period"
            value={period}
            onChange={(event) => setPeriod(event.target.value as LedgerPeriod)}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {PERIOD_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label
            htmlFor="cofrinhos-ledger-scope"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Escopo
          </label>
          <select
            id="cofrinhos-ledger-scope"
            data-testid="cofrinhos-ledger-scope"
            value={scope}
            onChange={(event) => {
              const next = event.target.value as LedgerScope;
              setScope(next);
              setBankFilter('all');
            }}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <option value="all">Todos os escopos</option>
            <option value="PERSONAL_GOAL">
              {PIGGY_BANK_SCOPE_LABELS.PERSONAL_GOAL}
            </option>
            <option value="INVESTMENT_CASH">
              {PIGGY_BANK_SCOPE_LABELS.INVESTMENT_CASH}
            </option>
          </select>
        </div>
        <div className="space-y-1">
          <label
            htmlFor="cofrinhos-ledger-bank"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Cofrinho
          </label>
          <select
            id="cofrinhos-ledger-bank"
            data-testid="cofrinhos-ledger-bank"
            value={bankFilter}
            onChange={(event) => setBankFilter(event.target.value)}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <option value="all">Todos os cofrinhos</option>
            {bankOptions.map((bank) => (
              <option key={bank.id} value={bank.id}>
                {bank.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label
            htmlFor="cofrinhos-ledger-type"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Tipo de lançamento
          </label>
          <select
            id="cofrinhos-ledger-type"
            data-testid="cofrinhos-ledger-type"
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(event.target.value as 'all' | UnifiedEntryType)
            }
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <option value="all">Todos os tipos</option>
            {(Object.keys(ENTRY_TYPE_LABELS) as UnifiedEntryType[]).map((type) => (
              <option key={type} value={type}>
                {ENTRY_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          Nenhum lançamento encontrado com os filtros selecionados.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Data
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Cofrinho
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Escopo
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Tipo
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Valor
                </th>
                {onDeleteEntry ? (
                  <th scope="col" className="py-2 pl-2 text-right font-medium">
                    Ações
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id} className="border-b border-border/60 last:border-b-0">
                  <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                    {formatCivilDateShort(row.date)}
                  </td>
                  <td className="py-2 pr-3">
                    <div className="font-medium">{row.bankName}</div>
                    {row.note ? (
                      <div className="text-[11px] text-muted-foreground">
                        {row.note}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 text-xs text-muted-foreground">
                    {row.scope ? PIGGY_BANK_SCOPE_LABELS[row.scope] : '—'}
                    {row.categoryLabel ? ` · ${row.categoryLabel}` : ''}
                  </td>
                  <td className="py-2 pr-3 text-xs">{ENTRY_TYPE_LABELS[row.type]}</td>
                  <td className="py-2 pr-3 text-right font-medium whitespace-nowrap tabular-nums">
                    <MoneyValue value={row.signed} kind="currency" showSign />
                  </td>
                  {onDeleteEntry ? (
                    <td className="py-2 pl-2 text-right">
                      {row.source === 'piggy' ? (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          data-testid={`cofrinhos-ledger-delete-${row.rawId}`}
                          aria-label={
                            row.linkedTransferId
                              ? `Excluir transferência vinculada de ${row.bankName}`
                              : `Excluir lançamento de ${row.bankName}`
                          }
                          title={
                            row.linkedTransferId
                              ? 'Excluir transferência (remove ambos os lados)'
                              : 'Excluir lançamento'
                          }
                          onClick={() =>
                            void onDeleteEntry({
                              source: row.source,
                              id: row.rawId,
                              ...(row.linkedTransferId
                                ? { linkedTransferId: row.linkedTransferId }
                                : {}),
                            })
                          }
                        >
                          <Trash2 aria-hidden="true" className="size-3.5 text-negative" />
                        </Button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
