import type { Dispatch, SetStateAction } from 'react';
import { X } from 'lucide-react';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { ZenInput } from '@/components/shared/ZenInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { OrderFundingSource } from '@/lib/domain/types';
import { FUNDING_LABELS } from './utils';
import {
  DEFAULT_FUNDING_CATEGORIES,
  FUNDING_CATEGORY_PREFIX,
  NEW_CUSTOM_CATEGORY_VALUE,
} from './transaction-form-helpers';

interface OrderFundingFieldsProps {
  fees: string;
  setFees: Dispatch<SetStateAction<string>>;
  isOrderUsdOrInternational: boolean;
  fundingCategory: string;
  setFundingCategory: Dispatch<SetStateAction<string>>;
  setFundedBy: Dispatch<SetStateAction<OrderFundingSource>>;
  showNewCategory: boolean;
  setShowNewCategory: Dispatch<SetStateAction<boolean>>;
  newCategoryName: string;
  setNewCategoryName: Dispatch<SetStateAction<string>>;
  categoryError: string | null;
  setCategoryError: Dispatch<SetStateAction<string | null>>;
  isSavingCategory: boolean;
  isEstimatedPrice: boolean;
  setIsEstimatedPrice: Dispatch<SetStateAction<boolean>>;
  orderNote: string;
  setOrderNote: Dispatch<SetStateAction<string>>;
  customFundingCategories: string[];
  handleSaveCustomCategory: () => Promise<void>;
  portfolioIsLoading: boolean;
}

export function OrderFundingFields({
  fees,
  setFees,
  isOrderUsdOrInternational,
  fundingCategory,
  setFundingCategory,
  setFundedBy,
  showNewCategory,
  setShowNewCategory,
  newCategoryName,
  setNewCategoryName,
  categoryError,
  setCategoryError,
  isSavingCategory,
  isEstimatedPrice,
  setIsEstimatedPrice,
  orderNote,
  setOrderNote,
  customFundingCategories,
  handleSaveCustomCategory,
  portfolioIsLoading,
}: OrderFundingFieldsProps) {
  return (
    <>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <Label htmlFor="order-fees">
            {isOrderUsdOrInternational
              ? 'Custos e emolumentos (US$)'
              : 'Custos e emolumentos (R$)'}
          </Label>
          <GlossaryHelp termKey="emolumentos" />
        </div>
        <ZenInput
          sensitive
          id="order-fees"
          data-testid="order-fees-input"
          value={fees}
          onChange={(event) => setFees(event.target.value)}
          inputMode="decimal"
          placeholder="0,00"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="order-funded-by">Fonte do recurso</Label>
        <select
          id="order-funded-by"
          data-testid="order-funded-by-select"
          value={fundingCategory}
          onChange={(event) => {
            const value = event.target.value;
            if (value === NEW_CUSTOM_CATEGORY_VALUE) {
              setCategoryError(null);
              setShowNewCategory(true);
              return;
            }
            setFundingCategory(value);
            if (!value.startsWith(FUNDING_CATEGORY_PREFIX)) {
              setFundedBy(value as OrderFundingSource);
            }
          }}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <optgroup label="Entrada de dinheiro novo">
            {DEFAULT_FUNDING_CATEGORIES.filter(
              (item) => item.source === 'NEW_CASH',
            ).map((item) => (
              <option
                key={item.label}
                value={`${FUNDING_CATEGORY_PREFIX}${item.label}`}
              >
                {item.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Usando o saldo da Caixinha">
            {DEFAULT_FUNDING_CATEGORIES.filter(
              (item) => item.source === 'CASH_BALANCE',
            ).map((item) => (
              <option
                key={item.label}
                value={`${FUNDING_CATEGORY_PREFIX}${item.label}`}
              >
                {item.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Geral">
            {(['NEW_CASH', 'CASH_BALANCE', 'MIXED'] as const).map(
              (source) => (
                <option key={source} value={source}>
                  {FUNDING_LABELS[source]}
                </option>
              ),
            )}
          </optgroup>
          {customFundingCategories.length > 0 ? (
            <optgroup label="Personalizado">
              {customFundingCategories.map((label) => (
                <option
                  key={label}
                  value={`${FUNDING_CATEGORY_PREFIX}${label}`}
                >
                  {label}
                </option>
              ))}
            </optgroup>
          ) : null}
          <option value={NEW_CUSTOM_CATEGORY_VALUE}>
            + Nova categoria personalizada…
          </option>
        </select>

        {showNewCategory ? (
          <div
            data-testid="new-funding-category-row"
            className="mt-2 space-y-1.5 rounded-md border border-border-subtle bg-background p-2"
          >
            <Label htmlFor="new-funding-category-name">
              Nova categoria personalizada
            </Label>
            <div className="flex gap-1.5">
              <Input
                id="new-funding-category-name"
                data-testid="new-funding-category-input"
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                placeholder="Ex.: Aporte familiar"
                maxLength={80}
                autoComplete="off"
              />
              <Button
                type="button"
                size="sm"
                data-testid="new-funding-category-save"
                disabled={isSavingCategory || portfolioIsLoading}
                onClick={() => void handleSaveCustomCategory()}
              >
                {isSavingCategory ? 'Salvando…' : 'Salvar'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="new-funding-category-cancel"
                disabled={isSavingCategory}
                onClick={() => {
                  setShowNewCategory(false);
                  setNewCategoryName('');
                  setCategoryError(null);
                }}
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              A categoria fica salva no seu perfil (backup v2) e passa a
              aparecer nesta lista imediatamente.
            </p>
            {categoryError ? (
              <p
                role="alert"
                data-testid="new-funding-category-error"
                className="text-xs text-negative"
              >
                {categoryError}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex items-end">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            data-testid="order-estimated-checkbox"
            checked={isEstimatedPrice}
            onChange={(event) => setIsEstimatedPrice(event.target.checked)}
            className="size-4 accent-primary"
          />
          Preço estimado
        </label>
      </div>
    </div>

    <div className="space-y-1.5">
      <Label htmlFor="order-note">Observação (opcional)</Label>
      <Textarea
        id="order-note"
        data-testid="order-note-input"
        value={orderNote}
        onChange={(event) => setOrderNote(event.target.value)}
        maxLength={500}
        rows={2}
        placeholder="Notas pessoais sobre esta ordem"
      />
    </div>
    </>
  );
}
