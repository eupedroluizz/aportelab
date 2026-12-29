'use client';

import * as React from 'react';

import { useZenMode } from '@/hooks/useZenMode';
import { cn } from '@/lib/utils';

export type MoneyValueKind = 'currency' | 'quantity' | 'percent' | 'plain';

/** Literal DOM masks — never derived from the real value. */
export const ZEN_CURRENCY_MASK = 'R$ •••••';
export const ZEN_USD_MASK = 'US$ •••••';
export const ZEN_QUANTITY_MASK = '••••';
export const ZEN_PERCENT_MASK = '•••%';
export const ZEN_PLAIN_MASK = '••••';

export interface MoneyValueProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'children'> {
  /** Decimal string (e.g. "1234.56"), number, or null when unavailable. */
  value: string | number | null | undefined;
  /** How the value is rendered and masked. Defaults to `currency`. */
  kind?: MoneyValueKind;
  /**
   * When `false`, the value is public market data (quote, ceiling, P/VP,
   * percentage, Bazin, Graham) and is never masked by Zen Mode.
   */
  sensitive?: boolean;
  currency?: string;
  locale?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  /** Prefixes positive values with "+" (variations always show an explicit sign). */
  showSign?: boolean;
  /** Rendered when the value is null/undefined/NaN. */
  placeholder?: string;
  as?: 'span' | 'div' | 'p' | 'dd' | 'td';
}

const MONEY_TEXT_PATTERN = /R\$\s*[+-]?\s*\d[\d.,]*/g;
const US_MONEY_TEXT_PATTERN = /US\$\s*[+-]?\s*\d[\d.,]*/g;
const QUANTITY_NOTE_PATTERN = /\b\d[\d.,]*\s*cotas?\b/gi;

/**
 * Redacts `R$`, `US$` amounts and share quantities embedded in free-form text
 * (notes, patch summaries, change logs). Used by Zen Mode surfaces that cannot
 * rely on `<MoneyValue />`.
 */
export function redactMoneyText(text: string): string {
  return redactQuantityText(
    text
      .replace(US_MONEY_TEXT_PATTERN, ZEN_USD_MASK)
      .replace(MONEY_TEXT_PATTERN, ZEN_CURRENCY_MASK),
  );
}

/**
 * Redacts quantity patterns like "123 cotas" or "1.234,56 cotas" in notes.
 */
export function redactQuantityText(text: string): string {
  return text.replace(QUANTITY_NOTE_PATTERN, '[Zen]');
}

export function maskForKind(kind: MoneyValueKind): string {
  switch (kind) {
    case 'quantity':
      return ZEN_QUANTITY_MASK;
    case 'percent':
      return ZEN_PERCENT_MASK;
    case 'plain':
      return ZEN_PLAIN_MASK;
    case 'currency':
    default:
      return ZEN_CURRENCY_MASK;
  }
}

export function toFiniteNumber(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface FormatMoneyValueOptions {
  kind?: MoneyValueKind;
  currency?: string;
  locale?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  showSign?: boolean;
  placeholder?: string;
}

/**
 * Pure formatter shared by `<MoneyValue />` and chart axes/tooltips.
 * It never masks; callers decide whether the value is sensitive.
 */
export function formatMoneyValue(
  value: string | number | null | undefined,
  options: FormatMoneyValueOptions = {},
): string {
  const {
    kind = 'currency',
    currency = 'BRL',
    locale = 'pt-BR',
    minimumFractionDigits,
    maximumFractionDigits,
    showSign = false,
    placeholder = '—',
  } = options;

  const numeric = toFiniteNumber(value);
  if (numeric === null) return placeholder;

  let formatted: string;

  if (kind === 'currency') {
    formatted = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: minimumFractionDigits ?? 2,
      maximumFractionDigits: maximumFractionDigits ?? 2,
    }).format(numeric);
  } else if (kind === 'percent') {
    const digits = maximumFractionDigits ?? 2;
    formatted = `${new Intl.NumberFormat(locale, {
      minimumFractionDigits: minimumFractionDigits ?? digits,
      maximumFractionDigits: digits,
    }).format(numeric)}%`;
  } else if (kind === 'quantity') {
    formatted = new Intl.NumberFormat(locale, {
      minimumFractionDigits: minimumFractionDigits ?? 0,
      maximumFractionDigits: maximumFractionDigits ?? 8,
    }).format(numeric);
  } else {
    formatted = new Intl.NumberFormat(locale, {
      minimumFractionDigits: minimumFractionDigits ?? 2,
      maximumFractionDigits: maximumFractionDigits ?? 2,
    }).format(numeric);
  }

  if (showSign && numeric > 0) {
    formatted = `+${formatted}`;
  }

  // Typographic minus sign for negative variations (+/− contract).
  return formatted.replace(/^-/, '−');
}

function maskAriaLabel(kind: MoneyValueKind, currency?: string): string {
  switch (kind) {
    case 'quantity':
      return 'Quantidade oculta pelo Modo Zen';
    case 'percent':
      return 'Percentual oculto pelo Modo Zen';
    case 'plain':
      return 'Valor oculto pelo Modo Zen';
    case 'currency':
      if (currency === 'USD') return 'Valor em dólares oculto pelo Modo Zen';
      return 'Valor em reais oculto pelo Modo Zen';
  }
}

/**
 * Privacy-aware value renderer.
 *
 * In Zen Mode the real text is **removed from the DOM** (not blurred or
 * visually hidden), so screen readers, clipboard, and DOM inspection only ever
 * see a stable mask. Public data must opt out with `sensitive={false}`.
 */
export function MoneyValue({
  value,
  kind = 'currency',
  sensitive = true,
  currency = 'BRL',
  locale = 'pt-BR',
  minimumFractionDigits,
  maximumFractionDigits,
  showSign = false,
  placeholder = '—',
  as = 'span',
  className,
  ...props
}: MoneyValueProps) {
  const { zenMode } = useZenMode();
  const masked = sensitive && zenMode;

  const display = masked
    ? (kind === 'currency' && currency === 'USD'
        ? ZEN_USD_MASK
        : maskForKind(kind))
    : formatMoneyValue(value, {
        kind,
        currency,
        locale,
        minimumFractionDigits,
        maximumFractionDigits,
        showSign,
        placeholder,
      });

  const Component = as as React.ElementType;

  return (
    <Component
      data-money-value=""
      data-money-kind={kind}
      data-zen-masked={masked ? 'true' : 'false'}
      aria-label={masked ? maskAriaLabel(kind) : undefined}
      className={cn(
        'inline-block whitespace-nowrap tabular-nums',
        masked && 'min-w-[6ch]',
        className,
      )}
      {...props}
    >
      {display}
    </Component>
  );
}
