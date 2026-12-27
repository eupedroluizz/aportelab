'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  addMonthsToCivilDate,
  civilDateToEpochDay,
  getTodayCivilDateSaoPaulo,
} from '@/lib/finance/decimal';
import { cn } from '@/lib/utils';

import type { DividendCalendarEntry } from './dividend-estimates';

const WEEKDAY_LABELS = ['DOM', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'] as const;

const MONTH_LABELS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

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

/** Days since epoch for the first day of the displayed month (pure civil math). */
function firstOfMonthEpochDay(monthKey: string): number {
  return civilDateToEpochDay(`${monthKey}-01`);
}

export interface DividendCalendarProps {
  entries: readonly DividendCalendarEntry[];
  /** Initial month as "YYYY-MM"; defaults to the current month (America/Sao_Paulo). */
  initialMonth?: string;
  'data-testid'?: string;
  className?: string;
}

/**
 * Monthly dividend calendar (DOM–SÁB) showing `Confirmado` payments recorded
 * in the portfolio vs `Projetado` payments estimated from the recent history
 * (median 12m × current quantity on the typical payment day).
 * All money values render through `<MoneyValue />` for Zen Mode safety.
 */
export function DividendCalendar({
  entries,
  initialMonth,
  'data-testid': dataTestId,
  className,
}: DividendCalendarProps) {
  const today = getTodayCivilDateSaoPaulo();
  const [monthKey, setMonthKey] = React.useState<string>(
    () => initialMonth ?? today.slice(0, 7),
  );

  const monthEntries = React.useMemo(
    () =>
      entries
        .filter((entry) => entry.date.slice(0, 7) === monthKey)
        .sort((a, b) => a.date.localeCompare(b.date) || a.ticker.localeCompare(b.ticker)),
    [entries, monthKey],
  );

  const [year, month] = React.useMemo(() => {
    const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
    return match ? [Number(match[1]), Number(match[2])] : [null, null];
  }, [monthKey]);

  const leadingBlanks = React.useMemo(() => {
    if (year === null || month === null) return 0;
    // 1970-01-01 was a Thursday (index 4 when Sunday = 0).
    const epochDay = firstOfMonthEpochDay(monthKey);
    return (epochDay + 4) % 7;
  }, [year, month, monthKey]);

  const daysInMonth = React.useMemo(() => {
    if (year === null || month === null) return 0;
    const nextMonthFirst = addMonthsToCivilDate(`${monthKey}-01`, 1);
    return civilDateToEpochDay(nextMonthFirst) - firstOfMonthEpochDay(monthKey);
  }, [year, month, monthKey]);

  const entriesByDay = React.useMemo(() => {
    const map = new Map<number, DividendCalendarEntry[]>();
    for (const entry of monthEntries) {
      const day = Number(entry.date.slice(8, 10));
      const list = map.get(day) ?? [];
      list.push(entry);
      map.set(day, list);
    }
    return map;
  }, [monthEntries]);

  const hasProjected = monthEntries.some((entry) => entry.status === 'Projetado');

  function shiftMonth(delta: number) {
    setMonthKey((current) => addMonthsToCivilDate(`${current}-01`, delta).slice(0, 7));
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

      <div className="grid grid-cols-7 gap-1" role="presentation">
        {WEEKDAY_LABELS.map((label) => (
          <div
            key={label}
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
                'min-h-20 rounded-md border p-1',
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
                {dayEntries.map((entry, index) => (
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
                        value={entry.amount}
                        className="text-[10px]"
                        minimumFractionDigits={2}
                        maximumFractionDigits={2}
                      />
                    </span>
                    <span className="sr-only">{entry.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {monthEntries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nenhum provento confirmado ou projetado neste mês.
        </p>
      ) : null}

      {hasProjected ? (
        <p className="text-[11px] text-muted-foreground">
          Projetado: estimativa matemática com base no histórico recente (mediana
          de 12 meses × quantidade atual, no dia típico de pagamento).
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        <Badge variant="positive">Confirmado</Badge>
        <Badge variant="outline">Projetado</Badge>
      </div>
    </div>
  );
}

export default DividendCalendar;
