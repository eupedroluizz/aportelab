'use client';

import * as React from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { ZenInput } from '@/components/shared/ZenInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type {
  IncomeSource,
  IncomeSourceKind,
  PortfolioState,
} from '@/lib/domain/types';
import { D, ZERO, roundMoney } from '@/lib/finance/decimal';
import { makeId } from './monthly-planning-helpers';

interface IncomeSourcesSectionProps {
  incomeSources: IncomeSource[];
  onUpdateState: (
    updater: (current: PortfolioState) => PortfolioState,
  ) => Promise<void>;
}

export function IncomeSourcesSection({
  incomeSources,
  onUpdateState,
}: IncomeSourcesSectionProps) {
  // IncomeSource form state (create/edit)
  const [editingSourceId, setEditingSourceId] = React.useState<string | null>(null);
  const [sourceName, setSourceName] = React.useState('');
  const [sourceKind, setSourceKind] = React.useState<IncomeSourceKind>('FIXED_RECURRING');
  const [sourceAmount, setSourceAmount] = React.useState('');

  const resetSourceForm = () => {
    setEditingSourceId(null);
    setSourceName('');
    setSourceKind('FIXED_RECURRING');
    setSourceAmount('');
  };

  const startEditSource = (src: IncomeSource) => {
    setEditingSourceId(src.id);
    setSourceName(src.name);
    setSourceKind(src.kind);
    setSourceAmount(src.expectedAmount ?? '');
  };

  const handleSaveIncomeSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = sourceName.trim();
    if (!name) return;
    const normalized = sourceAmount.replace(',', '.').trim();
    const hasAmount = /^\d+(?:\.\d{1,2})?$/.test(normalized) && D(normalized).gt(ZERO);

    const targetId = editingSourceId ?? makeId('inc');

    await onUpdateState((current) => {
      const existing = current.monthlyPlanning.incomeSources.find(
        (item) => item.id === targetId,
      );
      const source: IncomeSource = {
        ...(existing ?? {}),
        id: targetId,
        name,
        kind: sourceKind,
        active: existing ? existing.active : true,
      };
      if (hasAmount) {
        source.expectedAmount = roundMoney(D(normalized));
      } else {
        delete source.expectedAmount;
      }
      return {
        ...current,
        monthlyPlanning: {
          ...current.monthlyPlanning,
          incomeSources: existing
            ? current.monthlyPlanning.incomeSources.map((item) =>
                item.id === targetId ? source : item,
              )
            : [...current.monthlyPlanning.incomeSources, source],
        },
      };
    });

    const wasEditing = Boolean(editingSourceId);
    resetSourceForm();
    toast.success(wasEditing ? 'Fonte de receita atualizada.' : 'Fonte de receita adicionada.');
  };

  return (
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
        <h3 className="text-sm font-semibold text-foreground">Fontes de Receita</h3>
        <ul className="space-y-1.5 text-xs">
          {incomeSources.map((src) => (
            <li
              key={src.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
            >
              <div className="min-w-0">
                <span className="font-medium text-foreground">{src.name}</span>
                <span className="ml-2 text-muted-foreground">
                  ({src.kind === 'FIXED_RECURRING' ? 'Fixa' : 'Extra'})
                </span>
                {src.expectedAmount ? (
                  <span className="ml-2">
                    <MoneyValue value={src.expectedAmount} kind="currency" />
                  </span>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={`Editar fonte ${src.name}`}
                  onClick={() => startEditSource(src)}
                >
                  <Pencil aria-hidden="true" className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 text-muted-foreground hover:text-negative"
                  aria-label={`Remover fonte ${src.name}`}
                  onClick={() => {
                    void onUpdateState((current) => ({
                      ...current,
                      monthlyPlanning: {
                        ...current.monthlyPlanning,
                        incomeSources: current.monthlyPlanning.incomeSources.filter(
                          (item) => item.id !== src.id,
                        ),
                      },
                    }));
                  }}
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <form onSubmit={(e) => void handleSaveIncomeSource(e)} className="space-y-2.5 pt-1">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="income-source-name" className="text-xs">
                Nome da fonte
              </Label>
              <Input
                id="income-source-name"
                placeholder="Ex.: Salário mensal"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="income-source-kind" className="text-xs">
                Tipo
              </Label>
              <select
                id="income-source-kind"
                value={sourceKind}
                onChange={(e) => setSourceKind(e.target.value as IncomeSourceKind)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                <option value="FIXED_RECURRING">Fixa</option>
                <option value="EXTRA_VARIABLE">Extra</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="income-source-amount" className="text-xs">
                Valor esperado (R$, opcional)
              </Label>
              <ZenInput
                sensitive
                id="income-source-amount"
                placeholder="Opcional"
                value={sourceAmount}
                onChange={(e) => setSourceAmount(e.target.value)}
                className="h-8 w-40 text-xs"
              />
            </div>
            <Button type="submit" size="sm" variant="outline">
              {editingSourceId ? (
                'Salvar fonte'
              ) : (
                <>
                  <Plus aria-hidden="true" className="size-3.5" />
                  Adicionar
                </>
              )}
            </Button>
            {editingSourceId ? (
              <Button type="button" size="sm" variant="ghost" onClick={resetSourceForm}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </form>
      </section>
  );
}
