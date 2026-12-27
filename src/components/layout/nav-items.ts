import {
  BookOpen,
  LayoutDashboard,
  LineChart,
  PiggyBank,
  Receipt,
  ReceiptText,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  id: string;
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  /** Stable agent-facing attribute from the DOM contract. */
  testId: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'visao-geral',
    href: '/',
    label: 'Visão Geral',
    shortLabel: 'Visão',
    icon: LayoutDashboard,
    testId: 'nav-link-visao-geral',
  },
  {
    id: 'carteira',
    href: '/carteira',
    label: 'Minha Carteira',
    shortLabel: 'Carteira',
    icon: Wallet,
    testId: 'nav-link-carteira',
  },
  {
    id: 'mercado',
    href: '/mercado',
    label: 'Mercado',
    shortLabel: 'Mercado',
    icon: TrendingUp,
    testId: 'nav-link-mercado',
  },
  {
    id: 'evolucao',
    href: '/evolucao',
    label: 'Evolução',
    shortLabel: 'Evolução',
    icon: LineChart,
    testId: 'nav-link-evolucao',
  },
  {
    id: 'metas',
    href: '/metas',
    label: 'Metas',
    shortLabel: 'Metas',
    icon: Target,
    testId: 'nav-link-metas',
  },
  {
    id: 'cofrinhos',
    href: '/cofrinhos',
    label: 'Cofrinhos',
    shortLabel: 'Cofrinhos',
    icon: PiggyBank,
    testId: 'nav-link-cofrinhos',
  },
  {
    id: 'impostos',
    href: '/impostos',
    label: 'Impostos',
    shortLabel: 'Impostos',
    icon: Receipt,
    testId: 'nav-link-impostos',
  },
  {
    id: 'lancamentos',
    href: '/lancamentos',
    label: 'Lançamentos',
    shortLabel: 'Lançar',
    icon: ReceiptText,
    testId: 'nav-link-lancamentos',
  },
  {
    id: 'ia',
    href: '/ia',
    label: 'Central de IA',
    shortLabel: 'IA',
    icon: Sparkles,
    testId: 'nav-link-ia',
  },
];

/** Secondary links shown in the lower section of the desktop sidebar. */
export const SECONDARY_NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'ajuda',
    href: '/ajuda',
    label: 'Tutorial & Glossário',
    shortLabel: 'Ajuda',
    icon: BookOpen,
    testId: 'nav-link-ajuda',
  },
];

/** Four primary mobile tabs (Evolução and IA live in the mobile menu/header). */
export const BOTTOM_NAV_ITEMS: readonly NavItem[] = NAV_ITEMS.filter((item) =>
  ['visao-geral', 'mercado', 'metas', 'lancamentos'].includes(item.id),
);

export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}
