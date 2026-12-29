'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { Pencil, Plus, ReceiptText, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue, redactMoneyText } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useZenMode } from '@/hooks/useZenMode';
import type { TransactionEditTarget } from '@/components/transactions/TransactionForm';
import { applyPoolReportedBalanceDelta } from '@/lib/finance/piggybanks';
import type {
  CashLedgerEntry,
  DividendEvent,
  Order,
} from '@/lib/domain/types';
import {
  CASH_TYPE_LABELS,
  DIVIDEND_TYPE_LABELS,
  FUNDING_LABELS,
  ORDER_SIDE_LABELS,
  cloneState,
  formatCivilDatePtBr,
  removeDividendCashEntry,
  removeOrderCashEntry,
  sortDateDescending,
} from './utils';

export interface TransactionListProps {
  onEdit: (target: TransactionEditTarget) => void;
  onNew?: () => void;
}

type FilterValue = 'all' | 'order' | 'dividend' | 'cash';

type ListItem =
  | {
      key: string;
      kind: 'order';
      id: string;
      date: string;
      searchText: string;
      order: Order;
    }
  | {
      key: string;
      kind: 'dividend';
      id: string;
      date: string;
      searchText: string;
      dividend: DividendEvent;
    }
  | {
      key: string;
      kind: 'cash';
      id: string;
      date: string;
      searchText: string;
      entry: CashLedgerEntry;
    };

type PendingDelete = {
  target: TransactionEditTarget;
  label: string;
  isManualCash: boolean;
  linkedTransferId?: string;
};

function rateToPercentString(rate: string): string {
  try {
    return new Decimal(rate).times(100).toDecimalPlaces(4).toFixed();
  } catch {
    return '0';
  }
}

function orderTotal(order: Order): string {
  try {
    const gross = new Decimal(order.qty).times(order.unitPrice);
    const total =
      order.side === 'SELL'
        ? gross.minus(order.fees)
        : gross.plus(order.fees);
    return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  } catch {
    return '0';
  }
}

export function TransactionList({ onEdit, onNew }: TransactionListProps) {
  const { portfolio } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const [filter, setFilter] = React.useState<FilterValue>('all');
  const [query, setQuery] = React.useState('');
  const [pendingDelete, setPendingDelete] = React.useState<PendingDelete | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);

  const displayText = React.useCallback(
    (value: string) => (zenMode ? redactMoneyText(value) : value),
    [zenMode],
  );

  const items = React.useMemo<ListItem[]>(() => {
    if (!state) return [];
    const assets = new Map<string, string>(
      state.assets.map((asset) => [asset.id, asset.ticker]),
    );

    const orderItems: ListItem[] = state.orders.map((order) => {
      const ticker = assets.get(order.assetId) ?? 'Ativo removido';
      return {
        key: `order-${order.id}`,
        kind: 'order',
        id: order.id,
        date: order.date,
        searchText: [
          'ordem',
          ORDER_SIDE_LABELS[order.side],
          ticker,
          order.date,
          FUNDING_LABELS[order.fundedBy],
          order.note ?? '',
        ]
          .join(' ')
          .toLowerCase(),
        order,
      };
    });

    const dividendItems: ListItem[] = state.dividends.map((dividend) => {
      const ticker = assets.get(dividend.assetId) ?? 'Ativo removido';
      return {
        key: `dividend-${dividend.id}`,
        kind: 'dividend',
        id: dividend.id,
        date: dividend.payDate,
        searchText: [
          'provento',
          'dividendo',
          DIVIDEND_TYPE_LABELS[dividend.type],
          ticker,
          dividend.payDate,
          dividend.exDate ?? '',
          dividend.note ?? '',
        ]
          .join(' ')
          .toLowerCase(),
        dividend,
      };
    });

    const cashItems: ListItem[] = state.cashLedger.map((entry) => {
      const linkedLabel = entry.orderId
        ? 'ordem vinculada'
        : entry.dividendId
          ? 'provento vinculado'
          : entry.linkedTransferId
            ? 'transferência de cofrinho'
            : 'manual';
      return {
        key: `cash-${entry.id}`,
        kind: 'cash',
        id: entry.id,
        date: entry.date,
        searchText: [
          'caixinha',
          CASH_TYPE_LABELS[entry.type] ?? entry.type,
          entry.type,
          entry.date,
          linkedLabel,
          entry.note ?? '',
        ]
          .join(' ')
          .toLowerCase(),
        entry,
      };
    });

    const combined = [...orderItems, ...dividendItems, ...cashItems];
    return combined.sort((a, b) => {
      const byDate = sortDateDescending(a.date, b.date);
      if (byDate !== 0) return byDate;
      return a.key.localeCompare(b.key);
    });
  }, [state]);

  const filteredItems = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (!needle) return true;
      return item.searchText.includes(needle);
    });
  }, [items, filter, query]);

  if (!state) return null;

  const assets = new Map<string, string>(
    state.assets.map((asset) => [asset.id, asset.ticker]),
  );
  const assetById = new Map<string, (typeof state.assets)[number]>(
    state.assets.map((asset) => [asset.id, asset] as const),
  );
  const entryCurrency = (
    assetId: string,
    currency?: string,
  ): 'USD' | 'BRL' => {
    const asset = assetById.get(assetId) as
      | { currency?: string; assetClass?: string }
      | undefined;
    return currency === 'USD' || asset?.currency === 'USD' || asset?.assetClass === 'INTERNATIONAL'
      ? 'USD'
      : 'BRL';
  };

  function isManualCashItem(item: Extract<ListItem, { kind: 'cash' }>): boolean {
    return (
      !item.entry.orderId &&
      !item.entry.dividendId &&
      !item.entry.linkedTransferId
    );
  }

  async function confirmDelete() {
    if (!pendingDelete || !state || isDeleting) return;
    setIsDeleting(true);
    try {
      const draft = cloneState(state);
      const { target, linkedTransferId } = pendingDelete;
      if (target.kind === 'order') {
        draft.orders = draft.orders.filter((order) => order.id !== target.id);
        removeOrderCashEntry(draft, target.id);
      } else if (target.kind === 'dividend') {
        draft.dividends = draft.dividends.filter((dividend) => dividend.id !== target.id);
        removeDividendCashEntry(draft, target.id);
      } else if (linkedTransferId) {
        const removedPiggy = draft.piggyBankEntries.filter(
          (entry) => entry.linkedTransferId === linkedTransferId,
        );
        const bankMap = new Map(draft.piggyBanks.map((b) => [b.id, b]));
        const outEntry = removedPiggy.find((e) => e.type === 'TRANSFER_OUT');
        const inEntry = removedPiggy.find((e) => e.type === 'TRANSFER_IN');
        const outPoolId = outEntry
          ? (outEntry.custodyPoolId ?? bankMap.get(outEntry.piggyBankId)?.custodyPoolId)
          : undefined;
        const inPoolId = inEntry
          ? (inEntry.custodyPoolId ?? bankMap.get(inEntry.piggyBankId)?.custodyPoolId)
          : undefined;
        if (outPoolId !== inPoolId) {
          draft.custodyPools = draft.custodyPools.map((pool) => {
            if (pool.status !== 'ACTIVE' || pool.lastReportedRealBalance === undefined) {
              return pool;
            }
            let delta = new Decimal(0);
            if (outPoolId === pool.id && outEntry) {
              delta = delta.plus(new Decimal(outEntry.amount));
            }
            if (inPoolId === pool.id && inEntry) {
              delta = delta.minus(new Decimal(inEntry.amount));
            }
            if (delta.eq(0)) return pool;
            return {
              ...pool,
              lastReportedRealBalance: applyPoolReportedBalanceDelta(
                pool.lastReportedRealBalance,
                delta,
              ),
            };
          });
        }
        draft.cashLedger = draft.cashLedger.filter(
          (entry) => entry.linkedTransferId !== linkedTransferId,
        );
        draft.piggyBankEntries = draft.piggyBankEntries.filter(
          (entry) => entry.linkedTransferId !== linkedTransferId,
        );
      } else {
        draft.cashLedger = draft.cashLedger.filter((entry) => entry.id !== target.id);
      }

      const saved = await portfolio.saveState(draft);
      if (!saved) {
        toast.error('Não foi possível excluir o lançamento.');
        return;
      }

      setPendingDelete(null);
      toast.success('Lançamento excluído.', {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void portfolio.undo().then((restored) => {
              if (restored) toast.success('Exclusão desfeita.');
            });
          },
        },
      });
    } catch {
      toast.error('Não foi possível excluir o lançamento.');
    } finally {
      setIsDeleting(false);
    }
  }

  const filterOptions: Array<{ value: FilterValue; label: string; count: number }> = [
    { value: 'all', label: 'Todos', count: items.length },
    {
      value: 'order',
      label: 'Ordens',
      count: items.filter((item) => item.kind === 'order').length,
    },
    {
      value: 'dividend',
      label: 'Proventos',
      count: items.filter((item) => item.kind === 'dividend').length,
    },
    {
      value: 'cash',
      label: 'Caixinha',
      count: items.filter((item) => item.kind === 'cash').length,
    },
  ];

  return (
    <section
      aria-labelledby="transaction-list-title"
      data-testid="transaction-list"
      className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="transaction-list-title" className="text-base font-semibold tracking-tight sm:text-lg">
            Histórico de lançamentos
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Ordens, proventos e movimentos da Caixinha em ordem cronológica.
          </p>
        </div>
        {onNew ? (
          <Button
            type="button"
            size="sm"
            onClick={onNew}
            data-testid="transaction-list-new-btn"
          >
            <Plus aria-hidden="true" className="size-4" />
            Novo lançamento
          </Button>
        ) : null}
      </div>

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filtrar lançamentos"
          className="flex flex-wrap gap-1.5"
        >
          {filterOptions.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={filter === option.value ? 'default' : 'outline'}
              aria-pressed={filter === option.value}
              data-testid={`transaction-filter-${option.value}`}
              onClick={() => setFilter(option.value)}
            >
              {option.label}
              <span className="ml-1 text-xs opacity-75">({option.count})</span>
            </Button>
          ))}
        </div>
        <div className="w-full lg:max-w-xs">
          <label htmlFor="transaction-search" className="sr-only">
            Buscar lançamentos
          </label>
          <Input
            id="transaction-search"
            data-testid="transaction-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por ativo, tipo, data ou observação"
            type="search"
          />
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={ReceiptText}
            title={
              items.length === 0
                ? 'Nenhum lançamento registrado'
                : 'Nenhum lançamento encontrado'
            }
            description={
              items.length === 0
                ? 'Registre sua primeira ordem, provento ou movimento da Caixinha.'
                : 'Ajuste a busca ou o filtro para ver outros lançamentos.'
            }
            data-testid="transactions-empty-state"
            action={
              items.length === 0 && onNew ? (
                <Button type="button" size="sm" onClick={onNew}>
                  <Plus aria-hidden="true" className="size-4" />
                  Novo lançamento
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <ul className="mt-4 space-y-2.5" data-testid="transactions-list">
          {filteredItems.map((item) => {
            if (item.kind === 'order') {
              const { order } = item;
              const ticker = assets.get(order.assetId) ?? 'Ativo removido';
              const isSell = order.side === 'SELL';
              const orderCurrency = entryCurrency(order.assetId, order.currency);
              return (
                <li
                  key={item.key}
                  data-testid={`transaction-item-order-${order.id}`}
                  className="rounded-lg border border-border-subtle bg-background p-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            order.side === 'BUY'
                              ? 'positive'
                              : order.side === 'SELL'
                                ? 'negative'
                                : 'neutral'
                          }
                        >
                          {ORDER_SIDE_LABELS[order.side]}
                        </Badge>
                        <span className="font-semibold tracking-tight">{ticker}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatCivilDatePtBr(order.date)}
                        </span>
                        {order.isEstimatedPrice ? (
                          <Badge variant="warning">Preço estimado</Badge>
                        ) : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span className="inline-flex items-center gap-1">
                          <MoneyValue value={order.qty} kind="quantity" />
                          <span className="text-muted-foreground">cotas ×</span>
                          <MoneyValue value={order.unitPrice} currency={orderCurrency} />
                        </span>
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          {isSell ? 'Líquido:' : 'Total:'}
                          <MoneyValue
                            value={orderTotal(order)}
                            currency={orderCurrency}
                            className="font-medium text-foreground"
                          />
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Custos: <MoneyValue value={order.fees} currency={orderCurrency} />
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>Fonte: {FUNDING_LABELS[order.fundedBy]}</span>
                        {order.note ? (
                          <span className="break-words">Nota: {displayText(order.note)}</span>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onEdit({ kind: 'order', id: order.id })}
                        aria-label={`Editar ordem de ${ticker}`}
                      >
                        <Pencil aria-hidden="true" className="size-3.5" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          setPendingDelete({
                            target: { kind: 'order', id: order.id },
                            label: `${ORDER_SIDE_LABELS[order.side]} de ${ticker}`,
                            isManualCash: false,
                          })
                        }
                        aria-label={`Excluir ordem de ${ticker}`}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Excluir
                      </Button>
                    </div>
                  </div>
                </li>
              );
            }

            if (item.kind === 'dividend') {
              const { dividend } = item;
              const ticker = assets.get(dividend.assetId) ?? 'Ativo removido';
              const dividendCurrency = entryCurrency(
                dividend.assetId,
                dividend.currency,
              );
              return (
                <li
                  key={item.key}
                  data-testid={`transaction-item-dividend-${dividend.id}`}
                  className="rounded-lg border border-border-subtle bg-background p-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="positive">
                          {DIVIDEND_TYPE_LABELS[dividend.type]}
                        </Badge>
                        <span className="font-semibold tracking-tight">{ticker}</span>
                        <span className="text-xs text-muted-foreground">
                          Pagamento: {formatCivilDatePtBr(dividend.payDate)}
                        </span>
                        {dividend.exDate ? (
                          <span className="text-xs text-muted-foreground">
                            Data ex: {formatCivilDatePtBr(dividend.exDate)}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span className="inline-flex items-center gap-1">
                          <span className="text-muted-foreground">Bruto:</span>
                          <MoneyValue value={dividend.grossAmount} currency={dividendCurrency} />
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="text-muted-foreground">IRRF:</span>
                          <MoneyValue value={dividend.withholdingTax} currency={dividendCurrency} />
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="text-muted-foreground">Líquido:</span>
                          <MoneyValue
                            value={dividend.netAmount}
                            currency={dividendCurrency}
                            className="font-medium text-positive"
                          />
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          Alíquota:
                          <MoneyValue
                            value={rateToPercentString(dividend.taxRate)}
                            kind="percent"
                          />
                        </span>
                      </div>
                      {dividend.note ? (
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          Nota: {displayText(dividend.note)}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onEdit({ kind: 'dividend', id: dividend.id })}
                        aria-label={`Editar provento de ${ticker}`}
                      >
                        <Pencil aria-hidden="true" className="size-3.5" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          setPendingDelete({
                            target: { kind: 'dividend', id: dividend.id },
                            label: `${DIVIDEND_TYPE_LABELS[dividend.type]} de ${ticker}`,
                            isManualCash: false,
                          })
                        }
                        aria-label={`Excluir provento de ${ticker}`}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Excluir
                      </Button>
                    </div>
                  </div>
                </li>
              );
            }

            const { entry } = item;
            const isManual = isManualCashItem(item);
            const isDebit = entry.type === 'BUY_DEBIT' || entry.type === 'WITHDRAWAL';
            const linkedTicker = entry.orderId
              ? assets.get(
                  state.orders.find((order) => order.id === entry.orderId)?.assetId ?? '',
                )
              : entry.dividendId
                ? assets.get(
                    state.dividends.find(
                      (dividend) => dividend.id === entry.dividendId,
                    )?.assetId ?? '',
                  )
                : null;
            return (
              <li
                key={item.key}
                data-testid={`transaction-item-cash-${entry.id}`}
                className="rounded-lg border border-border-subtle bg-background p-3"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={isDebit ? 'negative' : 'positive'}>
                        {CASH_TYPE_LABELS[entry.type] ?? entry.type}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatCivilDatePtBr(entry.date)}
                      </span>
                      {entry.linkedTransferId ? (
                        <Badge variant="neutral">Transferência de Cofrinho</Badge>
                      ) : !isManual ? (
                        <Badge variant="outline">
                          Automático{linkedTicker ? ` · ${linkedTicker}` : ''}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-2 text-sm">
                      <MoneyValue
                        value={isDebit ? `-${entry.amount}` : entry.amount}
                        showSign={isDebit}
                        className={isDebit ? 'font-medium text-negative' : 'font-medium text-positive'}
                      />
                    </p>
                    {entry.linkedTransferId ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Transferência pareada com um cofrinho pessoal; a edição
                        isolada está bloqueada e a exclusão remove ambos os lados.
                      </p>
                    ) : !isManual ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Gerado automaticamente pelo lançamento vinculado; edite ou
                        exclua o item de origem.
                      </p>
                    ) : null}
                    {entry.note ? (
                      <p className="mt-1 break-words text-xs text-muted-foreground">
                        Nota: {displayText(entry.note)}
                      </p>
                    ) : null}
                  </div>
                  {isManual ? (
                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onEdit({ kind: 'cash', id: entry.id })}
                        aria-label={`Editar movimento da Caixinha de ${formatCivilDatePtBr(entry.date)}`}
                      >
                        <Pencil aria-hidden="true" className="size-3.5" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          setPendingDelete({
                            target: { kind: 'cash', id: entry.id },
                            label: `${CASH_TYPE_LABELS[entry.type] ?? entry.type} da Caixinha`,
                            isManualCash: true,
                          })
                        }
                        aria-label={`Excluir movimento da Caixinha de ${formatCivilDatePtBr(entry.date)}`}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Excluir
                      </Button>
                    </div>
                  ) : entry.linkedTransferId ? (
                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          setPendingDelete({
                            target: { kind: 'cash', id: entry.id },
                            label: `Transferência de Cofrinho (${formatCivilDatePtBr(entry.date)})`,
                            isManualCash: false,
                            linkedTransferId: entry.linkedTransferId,
                          })
                        }
                        aria-label={`Excluir transferência de cofrinho de ${formatCivilDatePtBr(entry.date)}`}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Excluir par
                      </Button>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pendingDelete ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeleting) {
              setPendingDelete(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-transaction-title"
            data-testid="delete-transaction-modal"
            className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="delete-transaction-title" className="text-base font-semibold">
                Excluir lançamento?
              </h2>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Fechar confirmação"
                onClick={() => setPendingDelete(null)}
                disabled={isDeleting}
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Você está prestes a excluir: <strong className="text-foreground">{pendingDelete.label}</strong>.
              {pendingDelete.linkedTransferId
                ? ' Ambos os lados da transferência (Caixinha e cofrinho pessoal) serão removidos de forma atômica.'
                : pendingDelete.isManualCash
                  ? ' O saldo da Caixinha será recalculado.'
                  : ' O movimento automático vinculado na Caixinha também será removido.'}{' '}
              Você poderá desfazer pelo aviso exibido após a exclusão.
            </p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPendingDelete(null)}
                disabled={isDeleting}
                data-testid="cancel-delete-btn"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void confirmDelete()}
                disabled={isDeleting}
                data-testid="confirm-delete-btn"
              >
                <Trash2 aria-hidden="true" className="size-4" />
                {isDeleting ? 'Excluindo…' : 'Confirmar exclusão'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default TransactionList;
