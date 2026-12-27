'use client';

import * as React from 'react';

import { formatCivilDateShort } from '@/components/charts/chart-format';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useZenMode } from '@/hooks/useZenMode';
import {
  buildDisbandPoolPlan,
  buildPoolReconciliationPlan,
  buildTransferEntries,
  CUSTODY_POOL_STATUS_LABELS,
  D,
  Decimal,
  evaluatePiggyBanks,
  INCOME_ORIGIN_LABELS,
  PIGGY_BANK_CATEGORY_LABELS,
  PIGGY_BANK_SCOPE_LABELS,
  roundDecimal,
  validatePiggyBankEntry,
  type DisbandPoolPlan,
  type PoolReconciliationPlan,
} from '@/lib/finance';
import { asDecimalString } from '@/lib/domain/types';
import type {
  CashLedgerEntry,
  CivilDate,
  CustodyPool,
  IncomeOriginKind,
  PiggyBank,
  PiggyBankCategory,
  PiggyBankEntry,
  PiggyBankScope,
  PortfolioState,
} from '@/lib/domain/types';

import {
  generateId,
  nonNegativeDecimalStringOrNull,
  parseCivilDateInput,
  parseMoneyInput,
  positiveDecimalStringOrNull,
  toMoneyDecimalString,
} from './helpers';

const SELECT_CLASS =
  'h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';
const TEXTAREA_CLASS =
  'min-h-[68px] w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';
const FIELD_LABEL_CLASS = 'text-xs font-medium text-muted-foreground';
const ERROR_CLASS =
  'rounded-lg border border-negative/40 bg-negative-bg px-3 py-2 text-xs text-negative';

const ALL_INCOME_KINDS: readonly IncomeOriginKind[] = [
  'FIXED_RECURRING',
  'EXTRA_VARIABLE',
  'YIELD',
  'TRANSFER',
];

const ALL_CATEGORIES: readonly PiggyBankCategory[] = [
  'INVESTMENT_RESERVE',
  'DEBT_OBLIGATION',
  'RECURRING_EXPENSE',
  'LIVING_PERIOD',
  'EMERGENCY_BUFFER',
  'PERSONAL_OBJECTIVE',
  'EXTRA_RESERVE',
];

function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className={ERROR_CLASS}>
      {message}
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Piggy bank form modal                           */
/* -------------------------------------------------------------------------- */

export interface PiggyBankFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  custodyPools: CustodyPool[];
  initial: PiggyBank | null;
  /** Current computed balance used to prevent archiving non-zero banks. */
  currentBalance?: string;
  onSubmit: (bank: PiggyBank) => void | Promise<void>;
}

export function PiggyBankFormModal(props: PiggyBankFormModalProps) {
  const { open, onOpenChange, initial } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <PiggyBankFormBody key={initial?.id ?? 'new'} {...props} />
      ) : null}
    </Dialog>
  );
}

function PiggyBankFormBody({
  onOpenChange,
  custodyPools,
  initial,
  currentBalance,
  onSubmit,
}: PiggyBankFormModalProps) {
  const [name, setName] = React.useState(initial?.name ?? '');
  const [scope, setScope] = React.useState<PiggyBankScope>(
    initial?.scope ?? 'PERSONAL_GOAL',
  );
  const [category, setCategory] = React.useState<PiggyBankCategory>(
    initial?.category ?? 'EMERGENCY_BUFFER',
  );
  const [targetAmount, setTargetAmount] = React.useState(
    initial?.targetAmount ?? '',
  );
  const [targetDate, setTargetDate] = React.useState(
    initial?.targetDate ?? '',
  );
  const [custodyPoolId, setCustodyPoolId] = React.useState(
    initial?.custodyPoolId ?? '',
  );
  const [allowOverdraft, setAllowOverdraft] = React.useState(
    initial?.allowTemporaryOverdraft ?? false,
  );
  const [archived, setArchived] = React.useState(initial?.archived ?? false);
  const [allowedKinds, setAllowedKinds] = React.useState<IncomeOriginKind[]>(
    initial?.allowedIncomeKinds ?? [],
  );
  const [note, setNote] = React.useState(initial?.note ?? '');
  const [error, setError] = React.useState<string | null>(null);

  const hasNonZeroBalance = React.useMemo(() => {
    if (!currentBalance) return false;
    try {
      return !D(currentBalance).eq(0);
    } catch {
      return false;
    }
  }, [currentBalance]);

  const toggleKind = (kind: IncomeOriginKind) => {
    setAllowedKinds((current) =>
      current.includes(kind)
        ? current.filter((item) => item !== kind)
        : [...current, kind],
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Informe um nome para o cofrinho.');
      return;
    }
    if (trimmedName.length > 160) {
      setError('O nome deve ter no máximo 160 caracteres.');
      return;
    }
    if (note.trim().length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return;
    }
    let parsedTarget: string | null = null;
    if (targetAmount.trim()) {
      parsedTarget = positiveDecimalStringOrNull(targetAmount);
      if (parsedTarget === null) {
        setError('A meta deve ser um valor positivo.');
        return;
      }
    }
    let parsedDate: CivilDate | null = null;
    if (targetDate.trim()) {
      parsedDate = parseCivilDateInput(targetDate);
      if (parsedDate === null) {
        setError('Data da meta inválida (use YYYY-MM-DD).');
        return;
      }
    }
    if (archived && !initial?.archived && hasNonZeroBalance) {
      setError(
        'Não é possível arquivar um cofrinho com saldo diferente de zero. Transfira ou saque o saldo antes de arquivar.',
      );
      return;
    }
    const trimmedNote = note.trim();
    const pool =
      scope === 'PERSONAL_GOAL' && custodyPoolId
        ? custodyPools.find(
            (item) => item.id === custodyPoolId && item.status === 'ACTIVE',
          )
        : null;

    const bank: PiggyBank = {
      id: initial?.id ?? generateId('pb'),
      name: trimmedName,
      scope,
      category,
      allowTemporaryOverdraft: allowOverdraft,
      archived,
      ...(initial?.isDefaultInvestmentCash !== undefined
        ? { isDefaultInvestmentCash: initial.isDefaultInvestmentCash }
        : {}),
      ...(pool ? { custodyPoolId: pool.id } : {}),
      ...(parsedTarget !== null
        ? { targetAmount: parsedTarget as PiggyBank['targetAmount'] }
        : {}),
      ...(parsedDate !== null ? { targetDate: parsedDate } : {}),
      ...(allowedKinds.length > 0
        ? { allowedIncomeKinds: ALL_INCOME_KINDS.filter((kind) => allowedKinds.includes(kind)) }
        : {}),
      ...(initial?.yieldRateCdiPct !== undefined
        ? { yieldRateCdiPct: initial.yieldRateCdiPct }
        : {}),
      ...(initial?.colorToken !== undefined
        ? { colorToken: initial.colorToken }
        : {}),
      ...(initial?.iconName !== undefined ? { iconName: initial.iconName } : {}),
      ...(initial?.priorityOrder !== undefined
        ? { priorityOrder: initial.priorityOrder }
        : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    };

    void onSubmit(bank);
  };

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {initial ? 'Editar cofrinho' : 'Novo cofrinho'}
          </DialogTitle>
          <DialogDescription>
            Defina escopo, categoria, meta opcional e regras de aporte. Cofrinhos
            pessoais não interferem no cálculo de rentabilidade da carteira.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <FieldError message={error} />
          <div className="space-y-1">
            <Label htmlFor="pb-form-name" className={FIELD_LABEL_CLASS}>
              Nome
            </Label>
            <Input
              id="pb-form-name"
              data-testid="pb-form-name"
              value={name}
              maxLength={160}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Reserva de emergência"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pb-form-scope" className={FIELD_LABEL_CLASS}>
                Escopo
              </Label>
              <select
                id="pb-form-scope"
                data-testid="pb-form-scope"
                className={SELECT_CLASS}
                value={scope}
                onChange={(event) => {
                  const nextScope = event.target.value as PiggyBankScope;
                  setScope(nextScope);
                  if (nextScope !== 'PERSONAL_GOAL') {
                    setCustodyPoolId('');
                  }
                }}
                disabled={Boolean(initial?.isDefaultInvestmentCash)}
              >
                <option value="PERSONAL_GOAL">
                  {PIGGY_BANK_SCOPE_LABELS.PERSONAL_GOAL}
                </option>
                <option value="INVESTMENT_CASH">
                  {PIGGY_BANK_SCOPE_LABELS.INVESTMENT_CASH}
                </option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pb-form-category" className={FIELD_LABEL_CLASS}>
                Categoria
              </Label>
              <select
                id="pb-form-category"
                data-testid="pb-form-category"
                className={SELECT_CLASS}
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as PiggyBankCategory)
                }
              >
                {ALL_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {PIGGY_BANK_CATEGORY_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pb-form-target" className={FIELD_LABEL_CLASS}>
                Meta (R$, opcional)
              </Label>
              <Input
                id="pb-form-target"
                data-testid="pb-form-target"
                inputMode="decimal"
                value={targetAmount}
                onChange={(event) => setTargetAmount(event.target.value)}
                placeholder="Ex.: 5000,00"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pb-form-target-date" className={FIELD_LABEL_CLASS}>
                Data da meta (opcional)
              </Label>
              <Input
                id="pb-form-target-date"
                data-testid="pb-form-target-date"
                type="date"
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pb-form-pool" className={FIELD_LABEL_CLASS}>
              Pool de custódia (opcional)
            </Label>
            <select
              id="pb-form-pool"
              data-testid="pb-form-pool"
              className={SELECT_CLASS}
              value={custodyPoolId}
              onChange={(event) => setCustodyPoolId(event.target.value)}
              disabled={scope !== 'PERSONAL_GOAL'}
            >
              <option value="">Sem pool vinculado</option>
              {custodyPools
                .filter((pool) => pool.status === 'ACTIVE')
                .map((pool) => (
                  <option key={pool.id} value={pool.id}>
                    {pool.name} ({CUSTODY_POOL_STATUS_LABELS[pool.status]})
                  </option>
                ))}
            </select>
            {scope !== 'PERSONAL_GOAL' && (
              <p className="text-[11px] text-muted-foreground">
                Pool apenas disponível para cofrinhos de escopo pessoal.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border p-2.5">
            <input
              id="pb-form-overdraft"
              data-testid="pb-form-overdraft"
              type="checkbox"
              checked={allowOverdraft}
              onChange={(event) => setAllowOverdraft(event.target.checked)}
              className="size-4 accent-primary"
            />
            <Label htmlFor="pb-form-overdraft" className="text-sm font-normal">
              Permitir saldo temporariamente negativo (&quot;A repor&quot;)
            </Label>
          </div>
          <fieldset className="rounded-lg border border-border p-2.5">
            <legend className="px-1 text-xs font-medium text-muted-foreground">
              Origens permitidas para depósito (vazio = todas)
            </legend>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {ALL_INCOME_KINDS.map((kind) => (
                <label key={kind} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={allowedKinds.includes(kind)}
                    onChange={() => toggleKind(kind)}
                    className="size-4 accent-primary"
                  />
                  {INCOME_ORIGIN_LABELS[kind]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            <Label htmlFor="pb-form-note" className={FIELD_LABEL_CLASS}>
              Observação (opcional)
            </Label>
            <Textarea
              id="pb-form-note"
              data-testid="pb-form-note"
              className={TEXTAREA_CLASS}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          {initial && !initial.isDefaultInvestmentCash ? (
            <div className="space-y-1.5 rounded-lg border border-border p-2.5">
              <div className="flex items-center gap-2">
                <input
                  id="pb-form-archived"
                  data-testid="pb-form-archived"
                  type="checkbox"
                  checked={archived}
                  disabled={!archived && hasNonZeroBalance}
                  onChange={(event) => setArchived(event.target.checked)}
                  className="size-4 accent-primary disabled:opacity-50"
                />
                <Label htmlFor="pb-form-archived" className="text-sm font-normal">
                  Arquivar cofrinho
                </Label>
              </div>
              {!archived && hasNonZeroBalance ? (
                <p className="text-[11px] text-warning">
                  Zere o saldo deste cofrinho (saque ou transfira) antes de arquivar.
                </p>
              ) : archived ? (
                <p className="text-[11px] text-muted-foreground">
                  Este cofrinho está arquivado e não participa dos totais
                  consolidados. Desmarque para reativá-lo.
                </p>
              ) : null}
            </div>
          ) : initial?.archived ? (
            <p className="text-[11px] text-muted-foreground">
              Este cofrinho está arquivado e não participa dos totais
              consolidados.
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" data-testid="pb-form-submit">
              {initial ? 'Salvar alterações' : 'Criar cofrinho'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Custody pool form                             */
/* -------------------------------------------------------------------------- */

export interface PoolFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: CustodyPool | null;
  onSubmit: (pool: CustodyPool) => void | Promise<void>;
}

export function PoolFormModal(props: PoolFormModalProps) {
  const { open, onOpenChange, initial } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <PoolFormBody key={initial?.id ?? 'new'} {...props} /> : null}
    </Dialog>
  );
}

function PoolFormBody({ onOpenChange, initial, onSubmit }: PoolFormModalProps) {
  const { isZenMode } = useZenMode();
  const [name, setName] = React.useState(initial?.name ?? '');
  const [institution, setInstitution] = React.useState(
    initial?.institution ?? '',
  );
  const [yieldRate, setYieldRate] = React.useState(
    initial?.yieldRateCdiPct ?? '',
  );
  const [promoEndDate, setPromoEndDate] = React.useState(
    initial?.promoEndDate ?? '',
  );
  const [reportedBalance, setReportedBalance] = React.useState(
    initial?.lastReportedRealBalance ?? '',
  );
  const [reportedEdited, setReportedEdited] = React.useState(false);
  const [note, setNote] = React.useState(initial?.note ?? '');
  const [error, setError] = React.useState<string | null>(null);

  const effectiveReportedBalance =
    isZenMode && !reportedEdited ? '' : reportedBalance;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Informe um nome para o pool.');
      return;
    }
    if (trimmedName.length > 160) {
      setError('O nome deve ter no máximo 160 caracteres.');
      return;
    }
    if (institution.trim().length > 120) {
      setError('A instituição deve ter no máximo 120 caracteres.');
      return;
    }
    if (note.trim().length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return;
    }
    let yieldStr: string | null = null;
    if (yieldRate.trim()) {
      const parsed = parseMoneyInput(yieldRate);
      if (parsed === null || parsed.lte(0)) {
        setError('O rendimento (% do CDI) deve ser positivo.');
        return;
      }
      yieldStr = toMoneyDecimalString(parsed);
    }
    let promoDate: CivilDate | null = null;
    if (promoEndDate.trim()) {
      promoDate = parseCivilDateInput(promoEndDate);
      if (promoDate === null) {
        setError('Data promocional inválida (use YYYY-MM-DD).');
        return;
      }
    }
    let reportedStr: string | null = null;
    if (isZenMode && !reportedEdited) {
      reportedStr = initial?.lastReportedRealBalance ?? null;
    } else if (effectiveReportedBalance.trim()) {
      reportedStr = nonNegativeDecimalStringOrNull(effectiveReportedBalance);
      if (reportedStr === null) {
        setError('O saldo real deve ser um valor não negativo.');
        return;
      }
    }
    const trimmedInstitution = institution.trim();
    const trimmedNote = note.trim();
    const pool: CustodyPool = {
      id: initial?.id ?? generateId('pool'),
      name: trimmedName,
      ...(trimmedInstitution ? { institution: trimmedInstitution } : {}),
      ...(yieldStr !== null
        ? { yieldRateCdiPct: yieldStr as CustodyPool['yieldRateCdiPct'] }
        : {}),
      ...(promoDate !== null ? { promoEndDate: promoDate } : {}),
      ...(reportedStr !== null
        ? {
            lastReportedRealBalance:
              reportedStr as CustodyPool['lastReportedRealBalance'],
          }
        : {}),
      ...(initial?.lastReconciledAt !== undefined
        ? { lastReconciledAt: initial.lastReconciledAt }
        : {}),
      allocatedYieldTotal: initial?.allocatedYieldTotal ?? asDecimalString('0.00'),
      status: initial?.status ?? 'ACTIVE',
      ...(trimmedNote ? { note: trimmedNote } : {}),
    };
    void onSubmit(pool);
  };

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{initial ? 'Editar pool' : 'Novo pool de custódia'}</DialogTitle>
          <DialogDescription>
            Pools agrupam cofrinhos custodidos no mesmo lugar. O saldo real
            informado é conciliado contra a soma virtual dos cofrinhos.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <FieldError message={error} />
          <div className="space-y-1">
            <Label htmlFor="pool-form-name" className={FIELD_LABEL_CLASS}>
              Nome
            </Label>
            <Input
              id="pool-form-name"
              data-testid="pool-form-name"
              value={name}
              maxLength={160}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Cofre promocional"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pool-form-institution" className={FIELD_LABEL_CLASS}>
                Instituição (opcional)
              </Label>
              <Input
                id="pool-form-institution"
                data-testid="pool-form-institution"
                value={institution}
                maxLength={120}
                onChange={(event) => setInstitution(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pool-form-yield" className={FIELD_LABEL_CLASS}>
                Rendimento (% do CDI, opcional)
              </Label>
              <Input
                id="pool-form-yield"
                data-testid="pool-form-yield"
                inputMode="decimal"
                value={yieldRate}
                onChange={(event) => setYieldRate(event.target.value)}
                placeholder="Ex.: 120"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pool-form-promo" className={FIELD_LABEL_CLASS}>
                Fim da promoção (opcional)
              </Label>
              <Input
                id="pool-form-promo"
                data-testid="pool-form-promo"
                type="date"
                value={promoEndDate}
                onChange={(event) => setPromoEndDate(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pool-form-reported" className={FIELD_LABEL_CLASS}>
                Saldo real informado (opcional)
              </Label>
              <Input
                id="pool-form-reported"
                data-testid="pool-form-reported"
                inputMode="decimal"
                value={effectiveReportedBalance}
                onChange={(event) => {
                  setReportedEdited(true);
                  setReportedBalance(event.target.value);
                }}
                placeholder={
                  isZenMode && !reportedEdited
                    ? 'Oculto no Modo Zen'
                    : 'Ex.: 3185,50'
                }
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pool-form-note" className={FIELD_LABEL_CLASS}>
              Observação (opcional)
            </Label>
            <Textarea
              id="pool-form-note"
              data-testid="pool-form-note"
              className={TEXTAREA_CLASS}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" data-testid="pool-form-submit">
              {initial ? 'Salvar pool' : 'Criar pool'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Deposit / withdrawal modal                         */
/* -------------------------------------------------------------------------- */

export interface BuiltEntries {
  piggyBankEntries: PiggyBankEntry[];
  cashLedgerEntries: CashLedgerEntry[];
}

export interface TransactionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: PortfolioState;
  mode: 'deposit' | 'withdraw';
  bank: PiggyBank | null;
  today: CivilDate;
  onSubmit: (built: BuiltEntries) => void | Promise<void>;
}

export function TransactionModal(props: TransactionModalProps) {
  const { open, onOpenChange, bank } = props;
  if (!bank) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <TransactionBody
          key={`${bank.id}-${props.mode}-${props.today}`}
          {...props}
          bank={bank}
        />
      ) : null}
    </Dialog>
  );
}

function TransactionBody({
  onOpenChange,
  state,
  mode,
  bank,
  today,
  onSubmit,
}: TransactionModalProps & { bank: PiggyBank }) {
  const allowedKinds = bank.allowedIncomeKinds ?? [];
  const originOptions =
    allowedKinds.length > 0 ? allowedKinds : ALL_INCOME_KINDS;
  const [amount, setAmount] = React.useState('');
  const [date, setDate] = React.useState<string>(today);
  const [originKind, setOriginKind] = React.useState<string>(
    originOptions[0] ?? '',
  );
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (note.trim().length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return;
    }
    const parsedAmount = parseMoneyInput(amount);
    if (parsedAmount === null || parsedAmount.lte(0)) {
      setError('Informe um valor positivo.');
      return;
    }
    const parsedDate = parseCivilDateInput(date);
    if (parsedDate === null) {
      setError('Data inválida (use YYYY-MM-DD).');
      return;
    }
    const amountStr = toMoneyDecimalString(parsedAmount);
    const entryType = mode === 'deposit' ? 'DEPOSIT' : 'WITHDRAWAL';
    const chosenOrigin =
      mode === 'deposit' && originKind
        ? (originKind as IncomeOriginKind)
        : undefined;
    const validation = validatePiggyBankEntry(state, {
      piggyBankId: bank.id,
      type: entryType,
      amount: amountStr,
      date: parsedDate,
      ...(chosenOrigin ? { originKind: chosenOrigin } : {}),
    });
    if (!validation.valid) {
      setError(validation.errors.join(' '));
      return;
    }
    const trimmedNote = note.trim();
    if (bank.scope === 'PERSONAL_GOAL') {
      const entry: PiggyBankEntry = {
        id: generateId('pbe'),
        piggyBankId: bank.id,
        date: parsedDate,
        type: entryType,
        amount: amountStr,
        ...(chosenOrigin ? { originKind: chosenOrigin } : {}),
        ...(mode === 'deposit' && bank.custodyPoolId
          ? { custodyPoolId: bank.custodyPoolId }
          : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
      };
      void onSubmit({ piggyBankEntries: [entry], cashLedgerEntries: [] });
    } else {
      const entry: CashLedgerEntry = {
        id: generateId('cash'),
        date: parsedDate,
        type: entryType,
        amount: amountStr,
        piggyBankId: bank.id,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      };
      void onSubmit({ piggyBankEntries: [], cashLedgerEntries: [entry] });
    }
  };

  return (
    <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === 'deposit' ? '+ Depositar em' : '− Sacar de'} {bank.name}
          </DialogTitle>
          <DialogDescription>
            {mode === 'deposit'
              ? 'Registre uma entrada no cofrinho selecionado.'
              : bank.allowTemporaryOverdraft
                ? 'Este cofrinho permite saldo temporariamente negativo ("A repor").'
                : 'O saque não pode deixar o saldo negativo.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <FieldError message={error} />
          <div className="space-y-1">
            <Label htmlFor="tx-amount" className={FIELD_LABEL_CLASS}>
              Valor (R$)
            </Label>
            <Input
              id="tx-amount"
              data-testid="tx-amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Ex.: 100,00"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tx-date" className={FIELD_LABEL_CLASS}>
              Data
            </Label>
            <Input
              id="tx-date"
              data-testid="tx-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          {mode === 'deposit' ? (
            <div className="space-y-1">
              <Label htmlFor="tx-origin" className={FIELD_LABEL_CLASS}>
                Origem do aporte
                {allowedKinds.length > 0 ? ' (restrita)' : ' (opcional)'}
              </Label>
              <select
                id="tx-origin"
                data-testid="tx-origin"
                className={SELECT_CLASS}
                value={originKind}
                onChange={(event) => setOriginKind(event.target.value)}
              >
                {allowedKinds.length === 0 ? (
                  <option value="">Não informar</option>
                ) : null}
                {originOptions.map((kind) => (
                  <option key={kind} value={kind}>
                    {INCOME_ORIGIN_LABELS[kind]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="tx-note" className={FIELD_LABEL_CLASS}>
              Observação (opcional)
            </Label>
            <Textarea
              id="tx-note"
              data-testid="tx-note"
              className={TEXTAREA_CLASS}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" data-testid="tx-submit">
              {mode === 'deposit' ? 'Confirmar depósito' : 'Confirmar saque'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Transfer modal                               */
/* -------------------------------------------------------------------------- */

export interface TransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: PortfolioState;
  today: CivilDate;
  preselectedSourceId: string | null;
  onSubmit: (built: BuiltEntries) => void | Promise<void>;
}

export function TransferModal(props: TransferModalProps) {
  const { open, onOpenChange, state, preselectedSourceId } = props;
  const activeBanks = React.useMemo(
    () => state.piggyBanks.filter((bank) => !bank.archived),
    [state.piggyBanks],
  );
  const first = activeBanks[0]?.id ?? '';
  const initialSource =
    preselectedSourceId &&
    activeBanks.some((bank) => bank.id === preselectedSourceId)
      ? preselectedSourceId
      : first;
  const initialDestination =
    activeBanks.find((bank) => bank.id !== initialSource)?.id ?? '';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <TransferBody
          key={`${initialSource}-${initialDestination}-${props.today}`}
          {...props}
          activeBanks={activeBanks}
          initialSourceId={initialSource}
          initialDestinationId={initialDestination}
        />
      ) : null}
    </Dialog>
  );
}

function TransferBody({
  onOpenChange,
  state,
  today,
  onSubmit,
  activeBanks,
  initialSourceId,
  initialDestinationId,
}: TransferModalProps & {
  activeBanks: PiggyBank[];
  initialSourceId: string;
  initialDestinationId: string;
}) {
  const [sourceId, setSourceId] = React.useState(initialSourceId);
  const [destinationId, setDestinationId] = React.useState(
    initialDestinationId,
  );
  const [amount, setAmount] = React.useState('');
  const [date, setDate] = React.useState<string>(today);
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const generateTransferId = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `trf-${crypto.randomUUID().slice(0, 8)}`;
    }
    return `trf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (note.trim().length > 500) {
      setError('A observação deve ter no máximo 500 caracteres.');
      return;
    }
    const parsedAmount = parseMoneyInput(amount);
    if (parsedAmount === null || parsedAmount.lte(0)) {
      setError('Informe um valor positivo.');
      return;
    }
    const parsedDate = parseCivilDateInput(date);
    if (parsedDate === null) {
      setError('Data inválida (use YYYY-MM-DD).');
      return;
    }
    const amountStr = toMoneyDecimalString(parsedAmount);
    const linkedTransferId = generateTransferId();
    try {
      const built = buildTransferEntries({
        state,
        sourcePiggyBankId: sourceId,
        destinationPiggyBankId: destinationId,
        amount: amountStr,
        date: parsedDate,
        linkedTransferId,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      void onSubmit({
        piggyBankEntries: built.piggyBankEntries,
        cashLedgerEntries: built.cashLedgerEntries,
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível concluir a transferência.',
      );
    }
  };

  const sourceEval = evaluatePiggyBanks(state, today).piggyBanks.find(
    (item) => item.piggyBank.id === sourceId,
  );

  return (
    <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>⇄ Transferir entre cofrinhos</DialogTitle>
          <DialogDescription>
            A transferência gera lançamentos pareados com o mesmo identificador
            de vínculo, de forma atômica entre cofrinhos e caixa de
            investimentos.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <FieldError message={error} />
          <div className="space-y-1">
            <Label htmlFor="tr-source" className={FIELD_LABEL_CLASS}>
              Cofrinho de origem
            </Label>
            <select
              id="tr-source"
              data-testid="tr-source"
              className={SELECT_CLASS}
              value={sourceId}
              onChange={(event) => {
                const next = event.target.value;
                setSourceId(next);
                if (destinationId === next) {
                  setDestinationId(
                    activeBanks.find((bank) => bank.id !== next)?.id ?? '',
                  );
                }
              }}
            >
              {activeBanks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.name} · {PIGGY_BANK_SCOPE_LABELS[bank.scope]}
                </option>
              ))}
            </select>
            {sourceEval ? (
              <p className="text-[11px] text-muted-foreground">
                Saldo atual de origem:{' '}
                <MoneyValue value={sourceEval.balanceDecimalString} kind="currency" />
                {sourceEval.piggyBank.allowTemporaryOverdraft
                  ? ' · adiantamento temporário habilitado'
                  : ''}
              </p>
            ) : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="tr-destination" className={FIELD_LABEL_CLASS}>
              Cofrinho de destino
            </Label>
            <select
              id="tr-destination"
              data-testid="tr-destination"
              className={SELECT_CLASS}
              value={destinationId}
              onChange={(event) => setDestinationId(event.target.value)}
            >
              {activeBanks
                .filter((bank) => bank.id !== sourceId)
                .map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.name} · {PIGGY_BANK_SCOPE_LABELS[bank.scope]}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="tr-amount" className={FIELD_LABEL_CLASS}>
                Valor (R$)
              </Label>
              <Input
                id="tr-amount"
                data-testid="tr-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="Ex.: 100,00"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tr-date" className={FIELD_LABEL_CLASS}>
                Data
              </Label>
              <Input
                id="tr-date"
                data-testid="tr-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tr-note" className={FIELD_LABEL_CLASS}>
              Observação (opcional)
            </Label>
            <Textarea
              id="tr-note"
              data-testid="tr-note"
              className={TEXTAREA_CLASS}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="tr-submit"
              disabled={!sourceId || !destinationId}
            >
              Confirmar transferência
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Pool reconciliation modal                          */
/* -------------------------------------------------------------------------- */

export interface ReconcilePoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: PortfolioState;
  pool: CustodyPool | null;
  today: CivilDate;
  onSubmit: (nextPool: CustodyPool, entries: PiggyBankEntry[]) => void | Promise<void>;
}

interface AllocationDraft {
  rowId: string;
  piggyBankId: string;
  amount: string;
}

function safePlanPreview(
  state: PortfolioState,
  pool: CustodyPool,
  reportedInput: string,
  allocations: AllocationDraft[],
  date: CivilDate,
  note: string,
  entryIdPrefix?: string,
): { plan: PoolReconciliationPlan | null; error: string | null } {
  const parsedReported = nonNegativeDecimalStringOrNull(reportedInput);
  if (parsedReported === null) {
    return { plan: null, error: 'Informe um saldo real não negativo e válido.' };
  }
  const parsedAllocations: { piggyBankId: string; amount: string }[] = [];
  for (const allocation of allocations) {
    if (!allocation.piggyBankId && !allocation.amount.trim()) continue;
    const parsedAmount = positiveDecimalStringOrNull(allocation.amount);
    if (!allocation.piggyBankId || parsedAmount === null) {
      return {
        plan: null,
        error: 'Cada alocação precisa de cofrinho vinculado e valor positivo.',
      };
    }
    parsedAllocations.push({
      piggyBankId: allocation.piggyBankId,
      amount: parsedAmount,
    });
  }
  try {
    const plan = buildPoolReconciliationPlan({
      state,
      custodyPoolId: pool.id,
      newReportedRealBalance: parsedReported,
      date,
      ...(parsedAllocations.length > 0 ? { allocations: parsedAllocations } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(entryIdPrefix ? { entryIdPrefix } : {}),
    });
    return { plan, error: null };
  } catch (cause) {
    return {
      plan: null,
      error:
        cause instanceof Error
          ? cause.message
          : 'Não foi possível calcular a reconciliação.',
    };
  }
}

export function ReconcilePoolModal(props: ReconcilePoolModalProps) {
  const { open, onOpenChange, pool } = props;
  if (!pool) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ReconcilePoolBody
          key={`${pool.id}-${props.today}`}
          {...props}
          pool={pool}
        />
      ) : null}
    </Dialog>
  );
}

function ReconcilePoolBody({
  onOpenChange,
  state,
  pool,
  today,
  onSubmit,
}: ReconcilePoolModalProps & { pool: CustodyPool }) {
  const { isZenMode } = useZenMode();
  const initialEvaluation = evaluatePiggyBanks(state, today);
  const initialPoolEval = initialEvaluation.custodyPools.find(
    (item) => item.pool.id === pool.id,
  );
  // Zen Mode: never pre-fill the reported balance input
  const initialReported = isZenMode
    ? ''
    : (initialPoolEval?.reportedRealBalanceDecimalString ??
      pool.lastReportedRealBalance ??
      '0.00');
  const [reportedInput, setReportedInput] = React.useState(initialReported);
  const [reportedEdited, setReportedEdited] = React.useState(false);
  const [allocations, setAllocations] = React.useState<AllocationDraft[]>([]);
  const [note, setNote] = React.useState('');

  const effectiveReportedInput =
    isZenMode && !reportedEdited ? '' : reportedInput;

  const evaluation = evaluatePiggyBanks(state, today);
  const poolEval = evaluation.custodyPools.find(
    (item) => item.pool.id === pool.id,
  );
  const subBanks = poolEval?.subBanks ?? [];
  const preview = safePlanPreview(
    state,
    pool,
    effectiveReportedInput,
    allocations,
    today,
    note,
  );

  const addAllocation = () => {
    const firstBank = subBanks[0]?.piggyBank.id ?? '';
    setAllocations((current) => [
      ...current,
      { rowId: generateId('alloc'), piggyBankId: firstBank, amount: '' },
    ]);
  };

  const updateAllocation = (rowId: string, patch: Partial<Omit<AllocationDraft, 'rowId'>>) => {
    setAllocations((current) =>
      current.map((item) => (item.rowId === rowId ? { ...item, ...patch } : item)),
    );
  };

  const removeAllocation = (rowId: string) => {
    setAllocations((current) => current.filter((item) => item.rowId !== rowId));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const entryIdPrefix = `${pool.id}-yield-${today}-${generateId('r').slice(2, 10)}`;
    const finalPreview = safePlanPreview(
      state,
      pool,
      effectiveReportedInput,
      allocations,
      today,
      note,
      entryIdPrefix,
    );
    if (!finalPreview.plan) return;
    void onSubmit(finalPreview.plan.nextCustodyPool, finalPreview.plan.entries);
  };

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Reconciliar saldo real · {pool.name}</DialogTitle>
          <DialogDescription>
            Compare o saldo real informado com a soma virtual dos cofrinhos
            vinculados. A diferença positiva pode ser alocada como rendimento
            aos cofrinhos.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {poolEval ? (
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 text-xs sm:grid-cols-2">
              <p>
                Soma virtual dos cofrinhos:{' '}
                <strong className="tabular-nums">
                  <MoneyValue
                    value={poolEval.virtualSumDecimalString}
                    kind="currency"
                  />
                </strong>
              </p>
              <p>
                Saldo real atual:{' '}
                <strong className="tabular-nums">
                  <MoneyValue
                    value={poolEval.reportedRealBalanceDecimalString}
                    kind="currency"
                  />
                </strong>
              </p>
              <p>
                Rendimento livre atual:{' '}
                <strong className="tabular-nums">
                  <MoneyValue
                    value={poolEval.unallocatedYieldDecimalString}
                    kind="currency"
                  />
                </strong>
              </p>
              <p>
                Última conciliação:{' '}
                {poolEval.pool.lastReconciledAt
                  ? formatCivilDateShort(poolEval.pool.lastReconciledAt)
                  : '—'}
              </p>
            </div>
          ) : null}

          <div className="space-y-1">
            <Label htmlFor="rec-reported" className={FIELD_LABEL_CLASS}>
              Novo saldo real informado (R$)
            </Label>
            <Input
              id="rec-reported"
              data-testid="rec-reported"
              inputMode="decimal"
              placeholder={isZenMode ? 'Informe o saldo real' : undefined}
              value={effectiveReportedInput}
              onChange={(event) => {
                setReportedEdited(true);
                setReportedInput(event.target.value);
              }}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">
                Alocações opcionais de rendimento
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addAllocation}
                disabled={subBanks.length === 0}
              >
                + Alocação
              </Button>
            </div>
            {allocations.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Sem alocações: a diferença fica registrada como rendimento livre
                do pool.
              </p>
            ) : (
              <ul className="space-y-2">
                {allocations.map((allocation) => (
                  <li
                    key={allocation.rowId}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_140px_auto]"
                  >
                    <select
                      aria-label="Cofrinho vinculado"
                      className={SELECT_CLASS}
                      value={allocation.piggyBankId}
                      onChange={(event) =>
                        updateAllocation(allocation.rowId, {
                          piggyBankId: event.target.value,
                        })
                      }
                    >
                      {subBanks.map((sub) => (
                        <option key={sub.piggyBank.id} value={sub.piggyBank.id}>
                          {sub.piggyBank.name}
                        </option>
                      ))}
                    </select>
                    <Input
                      aria-label="Valor da alocação"
                      inputMode="decimal"
                      placeholder="Valor"
                      value={allocation.amount}
                      onChange={(event) =>
                        updateAllocation(allocation.rowId, { amount: event.target.value })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeAllocation(allocation.rowId)}
                    >
                      Remover
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="rec-note" className={FIELD_LABEL_CLASS}>
              Observação (opcional)
            </Label>
            <Textarea
              id="rec-note"
              data-testid="rec-note"
              className={TEXTAREA_CLASS}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>

          {preview.error ? (
            <p role="alert" className={ERROR_CLASS}>
              {preview.error}
            </p>
          ) : null}

          {preview.plan ? (
            <div className="space-y-2 rounded-lg border border-border p-3 text-xs">
              <p className="flex items-center justify-between gap-2">
                <span>Rendimento total alocado</span>
                <strong className="tabular-nums">
                  <MoneyValue
                    value={preview.plan.totalAllocatedYieldDecimalString}
                    kind="currency"
                  />
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Rendimento livre restante</span>
                <strong className="tabular-nums">
                  <MoneyValue
                    value={preview.plan.remainingUnallocatedYieldDecimalString}
                    kind="currency"
                  />
                </strong>
              </p>
              {preview.plan.hasNegativeDivergence ? (
                <p
                  role="alert"
                  data-testid="reconciliation-negative-alert"
                  className="rounded-md border border-warning/40 bg-warning-bg px-2.5 py-2 text-warning"
                >
                  Divergência negativa: o saldo real informado é menor que a
                  soma virtual dos cofrinhos. O saldo ficará marcado para
                  acompanhamento até nova conciliação.
                </p>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="rec-submit"
              disabled={!preview.plan}
            >
              Salvar conciliação
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Disband pool modal                              */
/* -------------------------------------------------------------------------- */

export interface DisbandPoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: PortfolioState;
  pool: CustodyPool | null;
  today: CivilDate;
  onSubmit: (
    nextPool: CustodyPool,
    unlinkPiggyBankIds: string[],
    entries: PiggyBankEntry[],
  ) => void | Promise<void>;
}

interface DisbandDistribution {
  plan: DisbandPoolPlan | null;
  entries: PiggyBankEntry[];
  error: string | null;
}

function buildDisbandDistribution(
  state: PortfolioState,
  pool: CustodyPool,
  date: CivilDate,
  makeEntryId?: () => string,
): DisbandDistribution {
  try {
    const plan = buildDisbandPoolPlan(state, pool.id, date);
    if (plan.hasNegativeDivergence) {
      return {
        plan,
        entries: [],
        error:
          'Há divergência negativa no pool. Reconcilie o saldo real antes de desmembrar.',
      };
    }
    const entries: PiggyBankEntry[] = [];
    if (plan.unallocatedYield.gt(0) && plan.subBanks.length > 0) {
      const eligible = plan.subBanks.filter((sub) => sub.balance.gt(0));
      const targets = eligible.length > 0 ? eligible : plan.subBanks;
      const totalWeight = targets.reduce(
        (acc, sub) => acc.plus(sub.balance.gt(0) ? sub.balance : D(1)),
        D(0),
      );
      let remaining = plan.unallocatedYield;
      targets.forEach((sub, index) => {
        const weight = sub.balance.gt(0) ? sub.balance : D(1);
        const isLast = index === targets.length - 1;
        const rawAmount = isLast
          ? remaining
          : plan.unallocatedYield
              .times(weight)
              .div(totalWeight)
              .toDecimalPlaces(2, Decimal.ROUND_DOWN);
        if (rawAmount.lte(0)) return;
        remaining = remaining.minus(rawAmount);
        entries.push({
          id: makeEntryId ? makeEntryId() : `preview-dist-${sub.piggyBankId}`,
          piggyBankId: sub.piggyBankId,
          date,
          type: 'YIELD_CREDIT',
          amount: toMoneyDecimalString(roundDecimal(rawAmount, 2)),
          originKind: 'YIELD',
          custodyPoolId: pool.id,
          note: `Distribuição proporcional no desmembramento do pool ${pool.name}.`,
        });
      });
    }
    return { plan, entries, error: null };
  } catch (cause) {
    return {
      plan: null,
      entries: [],
      error:
        cause instanceof Error
          ? cause.message
          : 'Não foi possível montar o plano de desmembramento.',
    };
  }
}

export function DisbandPoolModal({
  open,
  onOpenChange,
  state,
  pool,
  today,
  onSubmit,
}: DisbandPoolModalProps) {
  if (!pool) return null;
  const { plan, entries, error } = buildDisbandDistribution(state, pool, today);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const submitted = buildDisbandDistribution(state, pool, today, () =>
      generateId('pbe'),
    );
    if (!submitted.plan || submitted.error) return;
    const distributedTotal = submitted.entries.reduce(
      (acc, entry) => acc.plus(D(entry.amount)),
      D(0),
    );
    const nextPool: CustodyPool = {
      ...pool,
      status: 'DISBANDED',
      allocatedYieldTotal: toMoneyDecimalString(
        roundDecimal(D(pool.allocatedYieldTotal ?? '0').plus(distributedTotal), 2),
      ),
      lastReconciledAt: today,
    };
    void onSubmit(
      nextPool,
      submitted.plan.subBanks.map((sub) => sub.piggyBankId),
      submitted.entries,
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Desmembrar pool · {pool.name}</DialogTitle>
          <DialogDescription>
            O pool será encerrado e os cofrinhos vinculados passam a operar
            individualmente com seus saldos virtuais exatos. Rendimentos livres
            positivos são distribuídos proporcionalmente antes do encerramento.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {error ? (
            <p role="alert" className={ERROR_CLASS}>
              {error}
            </p>
          ) : null}
          {plan ? (
            <>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Cofrinho vinculado
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">
                        Saldo virtual
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">
                        Rendimento a distribuir
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.subBanks.map((sub) => {
                      const dist = entries.find(
                        (entry) => entry.piggyBankId === sub.piggyBankId,
                      );
                      return (
                        <tr
                          key={sub.piggyBankId}
                          className="border-t border-border"
                        >
                          <td className="px-3 py-2">{sub.name}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            <MoneyValue
                              value={sub.balanceDecimalString}
                              kind="currency"
                            />
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {dist ? (
                              <MoneyValue value={dist.amount} kind="currency" />
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 text-xs sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Soma virtual</dt>
                  <dd className="font-semibold tabular-nums">
                    <MoneyValue
                      value={plan.virtualSumDecimalString}
                      kind="currency"
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Saldo real informado</dt>
                  <dd className="font-semibold tabular-nums">
                    <MoneyValue
                      value={plan.reportedRealBalanceDecimalString}
                      kind="currency"
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">
                    Rendimento livre no pool
                  </dt>
                  <dd className="font-semibold tabular-nums">
                    <MoneyValue
                      value={plan.unallocatedYieldDecimalString}
                      kind="currency"
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Cofrinhos afetados</dt>
                  <dd className="font-semibold tabular-nums">
                    {plan.subBanks.length}
                  </dd>
                </div>
              </dl>
              {plan.hasNegativeDivergence ? (
                <p
                  role="alert"
                  className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning"
                >
                  Divergência negativa detectada: o saldo real é inferior à soma
                  virtual dos cofrinhos. Use &quot;Reconciliar saldo real&quot;
                  antes de desmembrar.
                </p>
              ) : plan.unallocatedYield.gt(0) ? (
                <p className="text-[11px] text-muted-foreground">
                  O rendimento livre positivo será creditado nos cofrinhos
                  vinculados na data de hoje antes do encerramento do pool.
                </p>
              ) : null}
            </>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="disband-submit"
              disabled={!plan || Boolean(error)}
            >
              Confirmar desmembramento
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
