'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type CorporateAction,
  type CorporateActionType,
} from '@/lib/domain/types';
import { createEntityId } from '@/lib/storage/repository';
import {
  ASSET_CLASS_LABELS,
  cloneState,
  formatCivilDatePtBr,
  isValidCivilDate,
  isValidTicker,
  localCivilDate,
  moneyToInput,
  normalizeTickerInput,
  parseDecimalInput,
  sortDateDescending,
} from './utils';

export const CORPORATE_ACTION_LABELS: Record<CorporateActionType, string> = {
  SPLIT: 'Desdobramento (Split)',
  REVERSE_SPLIT: 'Grupamento (Reverse Split)',
  BONUS: 'Ações Bônus',
  AMORTIZATION: 'Amortização',
  TICKER_CHANGE: 'Mudança de Ticker',
  COME_COTAS: 'Come-Cotas (Fundos)',
};

const CORPORATE_ACTION_TYPES: readonly CorporateActionType[] = [
  'SPLIT',
  'REVERSE_SPLIT',
  'BONUS',
  'AMORTIZATION',
  'TICKER_CHANGE',
];

const FACTOR_HINTS: Record<CorporateActionType, string> = {
  SPLIT: 'Fator maior que 1 (ex.: 2 para 2:1).',
  REVERSE_SPLIT: 'Fator entre 0 e 1 (ex.: 0,1 para 1:10).',
  BONUS: 'Proporção de novas ações (ex.: 0,1 para 10%).',
  AMORTIZATION: 'Use 1 e informe o valor amortizado abaixo.',
  TICKER_CHANGE: 'Use 1 (proporção de conversão 1:1).',
  COME_COTAS: 'Proporção de cotas mantidas após o recolhimento (ex.: 0,985).',
};

const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

export interface CorporateActionFormProps {
  onSaved?: () => void;
}

/**
 * Registers corporate actions (SPLIT, REVERSE_SPLIT, BONUS, AMORTIZATION,
 * TICKER_CHANGE) in `state.corporateActions` through `saveState`, keeping the
 * repository undo stack available after every save.
 */
export function CorporateActionForm({ onSaved }: CorporateActionFormProps) {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;
  const assets = state?.assets ?? [];

  const [assetId, setAssetId] = React.useState('');
  const [date, setDate] = React.useState(() => localCivilDate());
  const [type, setType] = React.useState<CorporateActionType>('SPLIT');
  const [factor, setFactor] = React.useState('');
  const [cashAmount, setCashAmount] = React.useState('');
  const [newTicker, setNewTicker] = React.useState('');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  /** Falls back to the first registered asset without effect-driven state. */
  const effectiveAssetId = assetId || assets[0]?.id || '';

  function handleTypeChange(next: CorporateActionType) {
    setType(next);
    setError(null);
    if (
      (next === 'AMORTIZATION' || next === 'TICKER_CHANGE') &&
      !parseDecimalInput(factor)
    ) {
      setFactor('1');
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!state || isSaving) return;

    if (!state.assets.some((asset) => asset.id === effectiveAssetId)) {
      setError('Selecione um ativo para o evento corporativo.');
      return;
    }
    if (!isValidCivilDate(date)) {
      setError('Informe uma data civil válida (AAAA-MM-DD).');
      return;
    }
    const factorDecimal = parseDecimalInput(factor);
    if (!factorDecimal || !factorDecimal.gt(0)) {
      setError('Informe um fator numérico maior que zero.');
      return;
    }
    if (type === 'SPLIT' && !factorDecimal.gt(1)) {
      setError('O fator do split deve ser maior que 1 (ex.: 2 para 2:1).');
      return;
    }
    if (type === 'REVERSE_SPLIT' && !factorDecimal.lt(1)) {
      setError('O fator do grupamento deve ser menor que 1 (ex.: 0,1 para 1:10).');
      return;
    }

    let amortizationAmount: Decimal | null = null;
    if (type === 'AMORTIZATION') {
      amortizationAmount = cashAmount.trim()
        ? parseDecimalInput(cashAmount)
        : null;
      if (!amortizationAmount || !amortizationAmount.gt(0)) {
        setError('Informe o valor amortizado em R$ (maior que zero).');
        return;
      }
    }

    const trimmedTicker = normalizeTickerInput(newTicker);
    if (trimmedTicker && !isValidTicker(trimmedTicker)) {
      setError(
        'Ticker inválido. Use letras maiúsculas, números, ponto ou hífen (até 15 caracteres).',
      );
      return;
    }
    if (type === 'TICKER_CHANGE' && !trimmedTicker) {
      setError('Informe o novo ticker para a mudança de ticker.');
      return;
    }
    if (note.length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return;
    }

    setIsSaving(true);
    try {
      const draft = cloneState(state);
      const action: CorporateAction = {
        id: createEntityId('corporate'),
        assetId: asAssetId(effectiveAssetId),
        date: asCivilDate(date),
        type,
        factor: asDecimalString(factorDecimal.toFixed()),
        sequence: draft.corporateActions.length + 1,
        ...(amortizationAmount
          ? { cashAmount: asDecimalString(moneyToInput(amortizationAmount)) }
          : {}),
        ...(type === 'TICKER_CHANGE' && trimmedTicker
          ? { newTicker: asTickerSymbol(trimmedTicker) }
          : {}),
        ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}),
      };
      draft.corporateActions.push(action);

      const saved = await portfolio.saveState(draft);
      if (!saved) {
        setError('Não foi possível salvar o evento corporativo.');
        return;
      }

      toast.success('Evento corporativo registrado.', {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void portfolio.undo().then((restored) => {
              if (restored) toast.success('Alteração desfeita.');
            });
          },
        },
      });
      setFactor('');
      setCashAmount('');
      setNewTicker('');
      setNote('');
      onSaved?.();
    } catch {
      setError('Não foi possível salvar o evento corporativo.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="corporate-action-form-title"
      data-testid="corporate-action-form"
      className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div>
        <h2
          id="corporate-action-form-title"
          className="text-base font-semibold tracking-tight sm:text-lg"
        >
          Registrar evento corporativo
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Splits, grupamentos, ações bônus, amortizações e mudanças de ticker
          ajustam a posição exata do ativo. Pode ser desfeito após salvar.
        </p>
      </div>

      <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="corporate-asset-select">Ativo</Label>
            <select
              id="corporate-asset-select"
              data-testid="corporate-asset-select"
              value={effectiveAssetId}
              onChange={(event) => setAssetId(event.target.value)}
              disabled={assets.length === 0}
              className={`${selectClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {assets.length === 0 ? (
                <option value="">Cadastre um ativo primeiro</option>
              ) : null}
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.ticker} — {ASSET_CLASS_LABELS[asset.assetClass]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="corporate-date">Data do evento</Label>
            <Input
              id="corporate-date"
              data-testid="corporate-date-input"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="corporate-type">Tipo de evento</Label>
            <select
              id="corporate-type"
              data-testid="corporate-type-select"
              value={type}
              onChange={(event) =>
                handleTypeChange(event.target.value as CorporateActionType)
              }
              className={selectClass}
            >
              {CORPORATE_ACTION_TYPES.map((value) => (
                <option key={value} value={value}>
                  {CORPORATE_ACTION_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="corporate-factor">Fator</Label>
            <Input
              id="corporate-factor"
              data-testid="corporate-factor-input"
              value={factor}
              onChange={(event) => setFactor(event.target.value)}
              inputMode="decimal"
              placeholder="Ex.: 2"
              required
            />
            <p className="text-[11px] text-muted-foreground">
              {FACTOR_HINTS[type]}
            </p>
          </div>

          {type === 'AMORTIZATION' ? (
            <div className="space-y-1.5">
              <Label htmlFor="corporate-cash-amount">
                Valor amortizado total (R$)
              </Label>
              <Input
                id="corporate-cash-amount"
                data-testid="corporate-cash-amount-input"
                value={cashAmount}
                onChange={(event) => setCashAmount(event.target.value)}
                inputMode="decimal"
                placeholder="Ex.: 150,00"
              />
            </div>
          ) : null}

          {type === 'TICKER_CHANGE' ? (
            <div className="space-y-1.5">
              <Label htmlFor="corporate-new-ticker">Novo ticker</Label>
              <Input
                id="corporate-new-ticker"
                data-testid="corporate-new-ticker-input"
                value={newTicker}
                onChange={(event) =>
                  setNewTicker(event.target.value.toUpperCase())
                }
                placeholder="Ex.: NOVO4"
                maxLength={15}
                autoCapitalize="characters"
              />
            </div>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="corporate-note">Observação (opcional)</Label>
          <Textarea
            id="corporate-note"
            data-testid="corporate-note-input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Notas pessoais sobre este evento"
          />
        </div>

        {error ? (
          <p
            role="alert"
            data-testid="corporate-action-form-error"
            className="rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="submit"
            disabled={isSaving || portfolio.isLoading || !state}
            data-testid="corporate-action-form-submit"
          >
            <Plus aria-hidden="true" className="size-4" />
            {isSaving ? 'Salvando…' : 'Registrar evento'}
          </Button>
        </div>
      </form>
    </section>
  );
}

/**
 * Lists registered corporate actions with inline two-step exclusion backed by
 * `saveState` + repository `undo`.
 */
export function CorporateActionList() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;
  const [pendingDelete, setPendingDelete] = React.useState<string | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);

  if (!state) return null;

  const assets = new Map<string, string>(
    state.assets.map((asset) => [asset.id, asset.ticker]),
  );
  const actions = [...state.corporateActions].sort(
    (a, b) =>
      sortDateDescending(a.date, b.date) ||
      (b.sequence ?? 0) - (a.sequence ?? 0),
  );

  async function confirmDelete() {
    if (!pendingDelete || !state || isDeleting) return;
    setIsDeleting(true);
    try {
      const draft = cloneState(state);
      draft.corporateActions = draft.corporateActions.filter(
        (action) => action.id !== pendingDelete,
      );
      const saved = await portfolio.saveState(draft);
      if (!saved) {
        toast.error('Não foi possível excluir o evento corporativo.');
        return;
      }
      setPendingDelete(null);
      toast.success('Evento corporativo excluído.', {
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
      toast.error('Não foi possível excluir o evento corporativo.');
    } finally {
      setIsDeleting(false);
    }
  }

  if (actions.length === 0) {
    return (
      <p
        data-testid="corporate-action-list-empty"
        className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground"
      >
        Nenhum evento corporativo registrado. Use o formulário acima para
        registrar splits, bônus, amortizações ou mudanças de ticker.
      </p>
    );
  }

  return (
    <ul
      data-testid="corporate-action-list"
      className="space-y-2.5"
      aria-label="Eventos corporativos registrados"
    >
      {actions.map((action) => {
        const ticker = assets.get(action.assetId) ?? 'Ativo removido';
        const isPending = pendingDelete === action.id;
        return (
          <li
            key={action.id}
            data-testid={`corporate-action-item-${action.id}`}
            className="rounded-lg border border-border-subtle bg-background p-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">
                    {CORPORATE_ACTION_LABELS[action.type]}
                  </Badge>
                  <span className="font-semibold tracking-tight">{ticker}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatCivilDatePtBr(action.date)}
                  </span>
                  {action.type === 'TICKER_CHANGE' && action.newTicker ? (
                    <Badge variant="outline">→ {action.newTicker}</Badge>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="text-muted-foreground">
                    Fator:{' '}
                    <MoneyValue
                      value={action.factor}
                      kind="plain"
                      sensitive={false}
                      className="font-medium text-foreground"
                    />
                  </span>
                  {action.cashAmount ? (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      Amortização:
                      <MoneyValue
                        value={action.cashAmount}
                        className="font-medium text-foreground"
                      />
                    </span>
                  ) : null}
                </div>
                {action.note ? (
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    Nota: {action.note}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-1.5">
                {isPending ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={isDeleting}
                      onClick={() => void confirmDelete()}
                      data-testid={`corporate-action-confirm-delete-${action.id}`}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      {isDeleting ? 'Excluindo…' : 'Confirmar exclusão'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isDeleting}
                      onClick={() => setPendingDelete(null)}
                    >
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => setPendingDelete(action.id)}
                    aria-label={`Excluir evento corporativo de ${ticker}`}
                    data-testid={`corporate-action-delete-${action.id}`}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    Excluir
                  </Button>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default CorporateActionForm;
