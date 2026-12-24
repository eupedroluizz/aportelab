# Spec: UX, Accessibility, Zen Mode & CVM Compliance

Reference specification for `src/app/**`, `src/components/**`, and `src/hooks/**`.

## 1. Three-Pillar Information Architecture
- `/` (**Visão Geral — O que já tenho**): macro ticker bar, portfolio KPIs (Patrimônio, Aporte Líquido, Retorno Total, Proventos, YoC, Caixinha), target vs. actual allocation chart, goal deficit bars, positions table, and welcome/demo gate on empty state.
- `/metas` (**O que quero ter**): `fixed_cycle` vs. `percentage` goals, priority/phase grouping, Magic Number progress, and optional Savings Challenge grid (responsive desktop/mobile layout).
- `/mercado` (**O que posso ter**): macro snapshot panel, tabs (`Carteira | Radar (Watchlist) | Todos`), **Status vs. Seu Critério** table/cards, criteria & manual override editor, and Rebalance Simulator.
- `/ativos/[ticker]` (**Raio-X do Ativo**): historical price chart (`close`, with average price and configured ceiling reference lines), fundamentals/overrides panel, and asset-specific ledger.
- `/evolucao`: cumulative net external contributions vs. monthly/cumulative net dividends.
- `/lancamentos`: full CRUD for contribution sessions, orders, dividends, cash ledger entries, and corporate actions with Undo support.
- `/ia`: AI Central (Context Pack export, Action Patch paste/upload + `PatchDiffModal`, Chromium local file bridge, links to `/llms.txt` and `/schemas/*.json`).

## 2. Offline Demo Mode & Empty State
- Triggered via 1-click button or `/?demo=1` (never controlled by a server env var).
- Uses isolated IndexedDB `aportelab_demo_db` seeded with fictional fixtures (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`, `GROW3`, `TECH11`) tagged `DEMO_FIXTURE`.
- Makes **zero** HTTP calls to `/api/market/*` while in Demo mode and shows a persistent `DemoBanner` allowing immediate exit to the user's real empty/saved portfolio.

## 3. Zen Mode (Leak-Free Privacy)
- Persisted in `localStorage` (`aportelab-zen-mode`) and mirrored via `data-zen-mode="true|false"` on the root container.
- All personal monetary amounts and owned quantities render via `<MoneyValue />` (`src/components/shared/MoneyValue.tsx`). When Zen Mode is active, the real text is **removed from the DOM** and replaced with fixed masks (`R$ •••••`, `••••`) and neutral `aria-label` descriptions.
- Public market figures (quotes, ceilings, P/VP, percentages, Bazin/Graham references) pass `sensitive={false}` so they remain readable.
- Free-form summaries (e.g., patch diffs) redact embedded `R$` amounts via `redactMoneyText()`.

## 4. Accessibility & Theme System (WCAG 2.1 AA)
- **Dark Fintech** default + **Light** toggle via `next-themes` (`aportelab-theme`) and Tailwind v4 `@theme inline` tokens.
- Never convey positive/negative status by color alone: always pair semantic color with explicit typographic signs (`+` / `−`), icons/labels, and `tabular-nums`.
- Enforce keyboard navigation, visible focus rings, proper ARIA labels, and zero `eslint-plugin-jsx-a11y` violations.
- Include explicit `<ChartErrorBoundary>`, `app/error.tsx`, `app/global-error.tsx`, skeleton loaders, stale-data badges (`FreshnessBadge`), and corruption recovery modal.

## 5. CVM Res. 19/2020 & 20/2021 Compliance
- Permanent discreet disclaimer in `<CvmFooter />` (`data-testid="cvm-footer"`).
- All valuation badges and simulator messages describe mathematical alignment against **user-configured criteria** only — never editorial opinions or buy/sell recommendations.
- Educational tooltips (`EducationalTooltip`) explain formulas, caveats (e.g., Graham on banks/holdings, extraordinary dividends, gross vs. net dividend estimates), and official data sources.
