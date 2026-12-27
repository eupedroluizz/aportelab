'use client';

import { useTheme } from 'next-themes';

import type { CivilDate } from '@/lib/domain/types';

export interface LightweightChartPalette {
  isDark: boolean;
  background: string;
  text: string;
  grid: string;
  border: string;
  portfolio: string;
  portfolioTop: string;
  portfolioBottom: string;
  cdi: string;
  ibov: string;
  ipca: string;
  real: string;
  positive: string;
  negative: string;
  neutral: string;
}

const DARK_PALETTE: LightweightChartPalette = {
  isDark: true,
  background: 'transparent',
  text: '#a1a1aa',
  grid: 'rgba(63, 63, 70, 0.45)',
  border: '#3f3f46',
  portfolio: '#22c55e',
  portfolioTop: 'rgba(34, 197, 94, 0.32)',
  portfolioBottom: 'rgba(34, 197, 94, 0.02)',
  cdi: '#38bdf8',
  ibov: '#f59e0b',
  ipca: '#a78bfa',
  real: '#f472b6',
  positive: '#22c55e',
  negative: '#ef4444',
  neutral: '#a1a1aa',
};

const LIGHT_PALETTE: LightweightChartPalette = {
  isDark: false,
  background: 'transparent',
  text: '#52525b',
  grid: 'rgba(212, 212, 216, 0.65)',
  border: '#d4d4d8',
  portfolio: '#16a34a',
  portfolioTop: 'rgba(22, 163, 74, 0.24)',
  portfolioBottom: 'rgba(22, 163, 74, 0.02)',
  cdi: '#0284c7',
  ibov: '#d97706',
  ipca: '#7c3aed',
  real: '#db2777',
  positive: '#16a34a',
  negative: '#dc2626',
  neutral: '#71717a',
};

export function useChartPalette(): LightweightChartPalette {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
}

/**
 * Lightweight Charts v5 accepts CivilDate strings (`YYYY-MM-DD`) directly as
 * business-day `Time` values, avoiding any `Date` parsing.
 */
export function toChartTime(date: CivilDate | string): string {
  return String(date);
}

export function safeChartWidth(container: HTMLElement | null): number {
  if (!container) return 600;
  const width = container.clientWidth;
  return Number.isFinite(width) && width > 0 ? width : 600;
}
