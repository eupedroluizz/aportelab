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

export interface NavSubItem {
  id: string;
  label: string;
  href: string;
}

export interface NavItem {
  id: string;
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  /** Stable agent-facing attribute from the DOM contract. */
  testId: string;
  /** Optional sub-items for dropdown navigation. */
  subItems?: NavSubItem[];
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
    subItems: [
      { id: 'retornos', label: 'Passado & Retornos', href: '/evolucao?tab=retornos' },
      { id: 'composicao', label: 'Presente & Composição', href: '/evolucao?tab=composicao' },
      { id: 'projecoes', label: 'Futuro & Projeções', href: '/evolucao?tab=projecoes' },
    ],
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
    subItems: [
      { id: 'cofrinhos', label: 'Meus Cofrinhos', href: '/cofrinhos?tab=cofrinhos' },
      { id: 'extrato', label: 'Livro-Caixa', href: '/cofrinhos?tab=extrato' },
      { id: 'planejamento', label: 'Planejamento Mensal', href: '/cofrinhos?tab=planejamento' },
    ],
  },
  {
    id: 'impostos',
    href: '/impostos',
    label: 'Impostos',
    shortLabel: 'Impostos',
    icon: Receipt,
    testId: 'nav-link-impostos',
    subItems: [
      { id: 'b3', label: 'DARF 6015 (B3)', href: '/impostos?tab=b3' },
      { id: 'domains', label: 'Outros Domínios', href: '/impostos?tab=domains' },
      { id: 'dividends', label: 'Proventos & Alertas', href: '/impostos?tab=dividends' },
      { id: 'bens', label: 'Bens e Direitos', href: '/impostos?tab=bens' },
    ],
  },
  {
    id: 'lancamentos',
    href: '/lancamentos',
    label: 'Lançamentos',
    shortLabel: 'Lançar',
    icon: ReceiptText,
    testId: 'nav-link-lancamentos',
    subItems: [
      { id: 'transactions', label: 'Extrato & Aportes', href: '/lancamentos?tab=transactions' },
      { id: 'import', label: 'Importar B3', href: '/lancamentos?tab=import' },
      { id: 'corporate', label: 'Eventos Corporativos', href: '/lancamentos?tab=corporate' },
      { id: 'settings', label: 'Configurações & Backup', href: '/lancamentos?tab=settings' },
    ],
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

export function isSubItemActive(fullUrl: string, subItemHref: string): boolean {
  // Compare full URLs including query string
  return fullUrl === subItemHref;
}

export function isSubItemActiveByPathname(pathname: string, subItemHref: string): boolean {
  // Check if pathname matches subItemHref (which includes query string)
  // This is used when pathname already contains the full URL including search params
  return pathname === subItemHref;
}
