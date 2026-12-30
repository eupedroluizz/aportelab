import type { Dispatch, SetStateAction } from 'react';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ZenInput } from '@/components/shared/ZenInput';
import type { PortfolioState } from '@/lib/domain/types';
import { CASH_TYPE_LABELS, cashBalanceOfLedger } from './utils';
import { MANUAL_CASH_TYPES, type ManualCashType } from './transaction-form-helpers';

interface CashTransactionFieldsProps {
  cashType: ManualCashType; setCashType: Dispatch<SetStateAction<ManualCashType>>;
  cashDate: string; setCashDate: Dispatch<SetStateAction<string>>;
  cashAmount: string; setCashAmount: Dispatch<SetStateAction<string>>;
  cashNote: string; setCashNote: Dispatch<SetStateAction<string>>;
  state: PortfolioState | null;
}

export function CashTransactionFields({
  cashType, setCashType, cashDate, setCashDate,
  cashAmount, setCashAmount, cashNote, setCashNote, state,
}: CashTransactionFieldsProps) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="cash-type">Tipo de movimento</Label>
            {cashType === 'DEPOSIT' ? (
              <GlossaryHelp termKey="caixinha_deposito" />
            ) : cashType === 'WITHDRAWAL' ? (
              <GlossaryHelp termKey="caixinha_saque" />
            ) : null}
          </div>
          <select
            id="cash-type"
            data-testid="cash-type-select"
            value={cashType}
            onChange={(event) => setCashType(event.target.value as ManualCashType)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {MANUAL_CASH_TYPES.map((type) => (
              <option key={type} value={type}>
                {CASH_TYPE_LABELS[type] ?? type}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cash-date">Data</Label>
          <Input
            id="cash-date"
            data-testid="cash-date-input"
            type="date"
            value={cashDate}
            onChange={(event) => setCashDate(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cash-amount">Valor (R$)</Label>
          <ZenInput
            sensitive
            id="cash-amount"
            data-testid="cash-amount-input"
            value={cashAmount}
            onChange={(event) => setCashAmount(event.target.value)}
            inputMode="decimal"
            placeholder="Ex.: 100,00"
            required
          />
        </div>
      </div>

      {state ? (
        <p className="text-xs text-muted-foreground">
          Saldo atual da Caixinha:{' '}
          <MoneyValue value={cashBalanceOfLedger(state.cashLedger).toFixed(2)} />
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="cash-note">Observação (opcional)</Label>
        <Textarea
          id="cash-note"
          data-testid="cash-note-input"
          value={cashNote}
          onChange={(event) => setCashNote(event.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Notas pessoais sobre este movimento"
        />
      </div>
    </div>
  );
}
