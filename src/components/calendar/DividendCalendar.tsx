'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  addMonthsToCivilDate,
  getTodayCivilDateSaoPaulo,
} from '@/lib/finance/decimal';
import { cn } from '@/lib/utils';

import {
  WEEKDAY_LABELS,
  buildAnnualSummary,
  entryEffectiveDate,
  filterEntriesForMonth,
  getCalendarMonthGrid,
  getDisplayAmount,
  summarizeAnnualRows,
  summarizeEntries,
  type CalendarClassFilter,
  type CalendarDateMode,
  type DividendCalendarEntry,
} from './dividend-estimates';

const MONTH_LABELS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
] as const;

const MONTH_SHORT_LABELS = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
] as const;

const DATE_MODE_OPTIONS: ReadonlyArray<{
  id: CalendarDateMode;
  label: string;
}> = [
  { id: 'payment', label: 'Por pagamento' },
  { id: 'exDate', label: 'Por Data-Com' },
];

const CLASS_FILTER_OPTIONS: ReadonlyArray<{
  id: CalendarClassFilter;
  label: string;
}> = [
  { id: 'all', label: 'Todos' },
  { id: 'fii', label: 'FIIs' },
  { id: 'stock', label: 'Ações' },
];

function monthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = Number(match[1]);
  const month = MONTH_LABELS[Number(match[2]) - 1];
  if (!month) return monthKey;
  return `${month} de ${year}`;
}

function capitalize(value: string): string {
  return value.length > 0 ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/** Formats a civil date "YYYY-MM-DD" as "DD/MM/YYYY" without Date parsing. */
function formatDayMonthYear(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

function yearMonthPart(monthKey: string): { year: number | null; month: number | null } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return { year: null, month: null };
  return { year: Number(match[1]), month: Number(match[2]) };
}

export interface DividendCalendarProps {
  entries: readonly DividendCalendarEntry[];
  /** Initial month as "YYYY-MM"; defaults to the current month (America/Sao_Paulo). */
  initialMonth?: string;
  /** Optional fixed display currency (e.g., 'USD' on single-asset USD detail views). */
  currency?: 'BRL' | 'USD';
  /** When true, hides the "Classe de ativo" filter (for single asset views). */
  singleAsset?: boolean;
  'data-testid'?: string;
  className?: string;
}

/**
 * Monthly dividend calendar (DOM–SÁB, 7 columns) showing `Confirmado` payments
 * recorded in the portfolio vs `Projetado` payments estimated from the recent
 * history (typical per-unit value over the last 12 months × current quantity on
 * the typical payment day).
 *
 * Mobile (`< sm`): compact day grid with day number + status dots, plus the full
 * chronological list below it so amounts are never truncated. All money values
 * render through `<MoneyValue />` for Zen Mode safety.
 */
export function DividendCalendar({
  entries,
  initialMonth,
  currency,
  singleAsset = false,
  'data-testid': dataTestId,
  className,
}: DividendCalendarProps) {
  const today = getTodayCivilDateSaoPaulo();
  const [monthKey, setMonthKey] = React.useState<string>(
    () => initialMonth ?? today.slice(0, 7),
  );
  const [dateMode, setDateMode] = React.useState<CalendarDateMode>('payment');
  const [classFilter, setClassFilter] = React.useState<CalendarClassFilter>('all');
  // Auto-hide class filter when singleAsset is true OR when entries belong to a single asset
  const isSingleAsset = singleAsset || new Set(entries.map(e => e.ticker)).size <= 1;

  const grid = React.useMemo(() => getCalendarMonthGrid(monthKey), [monthKey]);
  const { year, month } = React.useMemo(() => yearMonthPart(monthKey), [monthKey]);

  const normalizedEntries = React.useMemo(
    () =>
      currency === 'USD'
        ? entries.map((e) => ({ ...e, currency: 'USD' as const, fxRateToBrl: undefined }))
        : entries,
    [entries, currency],
  );
  const monthEntries = React.useMemo(
    () => filterEntriesForMonth(normalizedEntries, monthKey, { mode: dateMode, classFilter }),
    [normalizedEntries, monthKey, dateMode, classFilter],
  );
  const displayCurrency: 'BRL' | 'USD' = React.useMemo(() => {
    if (currency) return currency;
    const sample = monthEntries.length > 0 ? monthEntries : normalizedEntries;
    return sample.length > 0 && sample.every((e) => getDisplayAmount(e).currency === 'USD') ? 'USD' : 'BRL';
  }, [currency, monthEntries, normalizedEntries]);
  const totals = React.useMemo(() => summarizeEntries(monthEntries, currency), [monthEntries, currency]);
  const annualSummary = React.useMemo(
    () => (year === null ? [] : buildAnnualSummary(normalizedEntries, year, { mode: dateMode, classFilter })),
    [normalizedEntries, year, dateMode, classFilter],
  );

  const annualTotals = React.useMemo(
    () => summarizeAnnualRows(annualSummary),
    [annualSummary],
  );

  const daysInMonth = grid?.daysInMonth ?? 0;
  const leadingBlanks = grid?.leadingBlanks ?? 0;

  const entriesByDay = React.useMemo(() => {
    const map = new Map<number, DividendCalendarEntry[]>();
    for (const entry of monthEntries) {
      const day = Number(entryEffectiveDate(entry, dateMode).slice(8, 10));
      const list = map.get(day) ?? [];
      list.push(entry);
      map.set(day, list);
    }
    return map;
  }, [monthEntries, dateMode]);

  const hasProjected = monthEntries.some((entry) => entry.status === 'Projetado');
  const selectedMonthNumber = month ?? 0;

  function shiftMonth(delta: number) {
    setMonthKey((current) =>
      addMonthsToCivilDate(`${current}-01`, delta).slice(0, 7),
    );
  }

  return (
    <div data-testid={dataTestId} className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Mês anterior"
            data-testid="dividend-calendar-prev"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
          <h3
            data-testid="dividend-calendar-month"
            className="min-w-40 text-center text-sm font-semibold text-foreground"
          >
            {capitalize(monthLabel(monthKey))}
          </h3>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Próximo mês"
            data-testid="dividend-calendar-next"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block size-2 rounded-full bg-positive"
            />
            Confirmado
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block size-2 rounded-full border border-dashed border-primary"
            />
            Projetado
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-background p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-muted-foreground">
            Modo de data
          </span>
          <div
            role="group"
            aria-label="Modo de data do calendário"
            data-testid="calendar-filter-mode"
            className="flex flex-wrap items-center gap-1"
          >
            {DATE_MODE_OPTIONS.map((option) => {
              const active = option.id === dateMode;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`calendar-filter-mode-${option.id}`}
                  onClick={() => setDateMode(option.id)}
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {isSingleAsset ? null : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-muted-foreground">
                Classe de ativo
              </span>
              <div
                role="group"
                aria-label="Filtro por classe de ativo"
                data-testid="calendar-filter-class"
                className="flex flex-wrap items-center gap-1"
              >
                {CLASS_FILTER_OPTIONS.map((option) => {
                  const active = option.id === classFilter;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`calendar-filter-class-${option.id}`}
                      onClick={() => setClassFilter(option.id)}
                      className={cn(
                        'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
      </div>

      <div
        data-testid="calendar-month-total"
        className="grid grid-cols-1 gap-2 rounded-lg border border-primary/30 bg-background p-3 sm:grid-cols-3"
      >
        <div>
          <p className="text-[11px] text-muted-foreground">Total Confirmado</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums text-positive">
            <MoneyValue
              value={totals.confirmed}
              kind="currency"
              currency={displayCurrency}
              minimumFractionDigits={2}
              maximumFractionDigits={2}
            />
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">Total Projetado</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
            <MoneyValue
              value={totals.projected}
              kind="currency"
              currency={displayCurrency}
              minimumFractionDigits={2}
              maximumFractionDigits={2}
            />
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">
            Total do Mês (Confirmado + Projetado)
          </p>
          <p className="mt-0.5 text-base font-semibold tabular-nums text-foreground">
            <MoneyValue
              value={totals.total}
              kind="currency"
              currency={displayCurrency}
              minimumFractionDigits={2}
              maximumFractionDigits={2}
            />
          </p>
        </div>
      </div>

      {/* Mobile compact grid (< sm): day number + status dots only. */}
      <div className="grid grid-cols-7 gap-1 sm:hidden" role="presentation">
        {WEEKDAY_LABELS.map((label) => (
          <div
            key={`mobile-${label}`}
            className="pb-1 text-center text-[10px] font-medium text-muted-foreground"
          >
            {label}
          </div>
        ))}
        {Array.from({ length: leadingBlanks }, (_, index) => (
          <div key={`mobile-blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const dayEntries = entriesByDay.get(day) ?? [];
          const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
          const isToday = dateKey === today;
          const hasConfirmed = dayEntries.some(
            (entry) => entry.status === 'Confirmado',
          );
          const hasProjected = dayEntries.some(
            (entry) => entry.status === 'Projetado',
          );
          return (
            <div
              key={`mobile-day-${day}`}
              data-testid={`dividend-calendar-mobile-day-${dateKey}`}
              aria-label={`${day} de ${monthLabel(monthKey)}${
                dayEntries.length > 0
                  ? `, ${dayEntries.length} provento(s)`
                  : ''
              }`}
              className={cn(
                'flex min-h-11 flex-col items-center justify-center gap-1 rounded-md border p-1',
                isToday
                  ? 'border-primary/60 bg-primary/5'
                  : dayEntries.length > 0
                    ? 'border-border bg-background'
                    : 'border-border-subtle bg-surface',
              )}
            >
              <span
                className={cn(
                  'text-[11px] font-medium tabular-nums',
                  isToday ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {day}
              </span>
              <span className="flex items-center gap-0.5" aria-hidden="true">
                {hasConfirmed ? (
                  <span className="inline-block size-1.5 rounded-full bg-positive" />
                ) : null}
                {hasProjected ? (
                  <span className="inline-block size-1.5 rounded-full border border-dashed border-primary" />
                ) : null}
              </span>
            </div>
          );
        })}
      </div>

      {/* Desktop full grid (>= sm) with amounts inside day cells. */}
      <div className="hidden grid-cols-7 gap-1 sm:grid" role="presentation">
        {WEEKDAY_LABELS.map((label) => (
          <div
            key={label}
            data-testid="calendar-weekday-header"
            data-weekday={label}
            className="pb-1 text-center text-[11px] font-medium text-muted-foreground"
          >
            {label}
          </div>
        ))}
        {Array.from({ length: leadingBlanks }, (_, index) => (
          <div key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const dayEntries = entriesByDay.get(day) ?? [];
          const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
          const isToday = dateKey === today;
          return (
            <div
              key={day}
              data-testid={`dividend-calendar-day-${dateKey}`}
              aria-label={`${day} de ${monthLabel(monthKey)}`}
              className={cn(
                'min-h-20 min-w-0 rounded-md border p-1',
                isToday
                  ? 'border-primary/60 bg-primary/5'
                  : dayEntries.length > 0
                    ? 'border-border bg-background'
                    : 'border-border-subtle bg-surface',
              )}
            >
              <p
                className={cn(
                  'text-right text-[11px] font-medium tabular-nums',
                  isToday ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {day}
              </p>
              <ul className="mt-0.5 space-y-0.5">
                {dayEntries.map((entry, index) => {
                  const disp = getDisplayAmount(entry);
                  return (
                    <li
                      key={`${entry.assetId}-${entry.status}-${index}`}
                      data-testid={`dividend-calendar-entry-${entry.status.toLowerCase()}`}
                      className={cn(
                        'rounded px-1 py-0.5 text-[10px] leading-tight',
                        entry.status === 'Confirmado'
                          ? 'bg-positive/10 text-positive'
                          : 'border border-dashed border-primary/40 bg-primary/5 text-muted-foreground',
                      )}
                    >
                      <span className="font-semibold">{entry.ticker}</span>
                      <span className="block">
                        <MoneyValue
                          value={disp.amount}
                          currency={disp.currency}
                          className="text-[10px]"
                          minimumFractionDigits={2}
                          maximumFractionDigits={2}
                        />
                      </span>
                      <span className="sr-only">{entry.status}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      <div data-testid="calendar-mobile-list" className="space-y-1.5">
        {monthEntries.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhum provento confirmado ou projetado neste mês para os filtros
            selecionados.
          </p>
        ) : (
          <>
            <p className="text-[11px] font-medium text-muted-foreground">
              Proventos do mês (ordem cronológica)
            </p>
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-background">
              {monthEntries.map((entry, index) => {
                const effectiveDate = entryEffectiveDate(entry, dateMode);
                const disp = getDisplayAmount(entry);
                return (
                  <li
                    key={`${entry.assetId}-${effectiveDate}-${entry.status}-${index}`}
                    data-testid={`dividend-calendar-list-entry-${entry.status.toLowerCase()}`}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-foreground">
                        {entry.ticker}
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {formatDayMonthYear(effectiveDate)}
                      </span>
                      <Badge
                        variant={
                          entry.status === 'Confirmado' ? 'positive' : 'outline'
                        }
                      >
                        {entry.status}
                      </Badge>
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-foreground">
                      <MoneyValue
                        value={disp.amount}
                        kind="currency"
                        currency={disp.currency}
                        minimumFractionDigits={2}
                        maximumFractionDigits={2}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {hasProjected ? (
        <p className="text-[11px] text-muted-foreground">
          Projetado: estimativa matemática com base no valor típico por cota dos
          últimos 12 meses × quantidade atual, projetada no dia típico de
          pagamento. Referência histórica, sem garantia de pagamentos futuros.
        </p>
      ) : null}

      <div
        data-testid="calendar-annual-summary"
        className="rounded-lg border border-border-subtle bg-background p-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-semibold text-foreground">
            Resumo Anual ({year ?? '—'}) — Confirmado + Projetado
          </p>
          <p className="text-[11px] text-muted-foreground">
            Total do ano:{' '}
            <MoneyValue
              value={annualTotals.total}
              kind="currency"
              currency={displayCurrency}
              className="font-semibold text-foreground"
            />
          </p>
        </div>
        <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {annualSummary.map((row) => (
            <li
              key={row.monthKey}
              data-testid={`calendar-annual-month-${row.monthKey}`}
              className={cn(
                'flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-xs',
                row.month === selectedMonthNumber
                  ? 'border-primary/50 bg-primary/5 text-foreground'
                  : 'border-border-subtle bg-surface text-muted-foreground',
              )}
            >
              <span className="font-medium">
                {MONTH_SHORT_LABELS[row.month - 1] ?? row.monthKey}
              </span>
              <MoneyValue
                value={row.total}
                kind="currency"
                currency={displayCurrency}
                minimumFractionDigits={2}
                maximumFractionDigits={2}
                className="font-medium text-foreground"
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default DividendCalendar;
