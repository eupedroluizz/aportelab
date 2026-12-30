# Perfil de Auditoria Pós-Entrega — AporteLab

## 1. Identidade & Ambiente
- **Projeto:** AporteLab (open-source MIT, *Local-First* em Next.js 16 + React 19 + TypeScript + Dexie.js + Tailwind)
- **Repositório:** raiz do projeto (`.`)
- **Branch principal:** `main`
- **URL de Produção (Modo Demo — somente leitura):** `https://aportelab.vercel.app/?demo=1`
- **URL Local para QA:** `http://localhost:3000/?demo=1`
- **Privacidade padrão para `opencode-delegate`:** `public` *(código aberto + fixtures 100% sintéticas; nunca enviar backups reais do usuário)*

## 2. Camada 0 — Comandos Determinísticos (R$ 0)
```bash
npm run check:invariants
npm run typecheck
npm run lint
npm audit --audit-level=high
(cd packages/aportelab-mcp && npm run typecheck && npm test && npm audit --audit-level=high)
python3 -m unittest discover -s scripts/__tests__
```
- **Arquivos/Diretórios congelados (verificar `git diff main..HEAD`):**
  - `public/schemas/aportelab-v{1,2,3}.schema.json` e `public/schemas/aportelab-patch-v{1,2,3}.schema.json` *(congelados — jamais editar; `v4` é o schema ativo e só deve ser regenerado via `npm run schemas:generate` com aprovação explícita)*
  - `package.json` *(zero dependências novas sem aprovação explícita no plano da sprint)*

## 3. Invariantes Invioláveis do AporteLab
- [ ] **Precisão financeira:** zero `float64` em `src/lib/finance/**` (`decimal.js` precisão 20, `ROUND_HALF_UP`); cobertura `>= 90%` em `src/lib/finance/**`.
- [ ] **Datas civis:** zero `new Date("YYYY-MM-DD")` no motor/domínio (usar helpers `CivilDate`).
- [ ] **Isolamento `PiggyBankScope`:** `PERSONAL_GOAL` nunca entra em `totalEquity`, `TWR`/`MWR`, Simulador ou Desafio; transferências entre escopos sempre pareadas com `linkedTransferId` + Undo.
- [ ] **Modo Zen (`<MoneyValue />`):** zero vazamento de valores monetários/patrimoniais (`R$`, `US$`, PU de Renda Fixa, cota de Fundo, CNPJ, textos de alerta) em todas as telas, tooltips, gráficos, cópia para clipboard, `Context Pack`, MCP e `sync_obsidian.py` — **incluindo** barras `[role="progressbar"]` (`translateX`), `<input>` editáveis, notas livres, persistência entre rotas e percentuais que permitam engenharia reversa.
- [ ] **Zero dado inventado fora do Demo:** proibir PRNG/sparklines sintéticas, seeds estáticos hardcoded ou proxies com unidade enganosa em produção; se API falhar, exibir aviso honesto com orientação de suporte (GitHub Issues).
- [ ] **Clareza para usuário iniciante:** zero jargão interno de código vazado (`TELA X`, `alvos táteis`, `LOCF`, `Invariante contábil`, `Data civil`), **consistência numérica e monetária cruzada entre rotas** (ex.: confirmar que `USADEMO` e totais patrimoniais/proventos batem em BRL entre `/`, `/carteira`, `/evolucao?tab=composicao`, `/mercado` e `/impostos`) e zero botões duplicados no mesmo viewport.
- [ ] **Modo Demo (`?demo=1`):** **0 chamadas de rede** para `/api/market/*`, tickers 100% fictícios, `Resetar demo` funcional.
- [ ] **Compliance CVM Res. 19/20:** linguagem neutra, educativa e matemática; zero recomendação de compra/venda; sempre exibir fonte dos dados; zero dados inventados.
- [ ] **Privacidade no Git:** zero caminhos locais (`/home/...`), tokens, e-mails pessoais ou carteira real no diff.

## 4. Lentes Cross-Family Específicas (Camada 1)
- **Lente A (Segurança, Privacidade, Contratos & Veracidade — `--role heavy`):**
  - Validação estrita de rotas `/api/market/*` (regex de ticker, limites de batch, anti-cache `503 + no-store`, anti-ZIP-bomb, `Bearer` sem vazar chaves);
  - Sanitização anti-*Formula Injection* em importadores (`.xlsx`/`.csv`);
  - Integridade de `backup.ts` (SHA-256 validado **antes** de migrar) e `patch-engine.ts` (`dryRun` + validação Zod);
  - Vazamento profundo de Modo Zen (DOM/inputs/progressbars/notas/persistência) e regressão em schemas congelados;
  - **Veracidade de dados:** caçar dados sintéticos (`Math.random`/PRNG), seeds hardcoded fora do Demo e proxies enganosos.
- **Lente B (Motor Financeiro, Fiscal & Edge-Cases — `--role debug`):**
  - `position.ts`, `evaluator.ts`, `fixed-income.ts`, `tax.ts`, `monthly-planner.ts`, `daily-curve.ts`;
  - Casos de borda: quantidade `0` ou `0.00000001` (8 casas cripto), venda total/parcial, conversão cambial `USD -> BRL`, datas futuras/passadas, divisões por zero, `loading` infinito em hooks/telas.

## 5. QA Exploratório ao Vivo — Browser & APIs (Camada 2)
- **Viewports obrigatórios:** Desktop `1440×900` e Mobile `375×812` (`document.documentElement.scrollWidth <= window.innerWidth`).
- **Modos a exercitar:** Modo Demo (`?demo=1`), Modo Zen ligado/desligado, Tema Claro/Escuro.
- **Telas & Fluxos críticos:**
  1. `/` (Visão Geral) + Sidebar expandida/recolhida + Header mobile;
  2. `/carteira` (filtros de classe/teto/meta, layouts Cards/Tabela/Grade, popover opaco, drawer mobile);
  3. `/evolucao` (3 sub-abas `?tab=retornos|composicao|projecoes`, gráficos Lightweight Charts, DRIP);
  4. `/cofrinhos` (sub-abas `?tab=cofrinhos|extrato|planejamento`, transferência pareada + Undo);
  5. `/ativos/[ticker]` (Raio-X de RV vs. RF/Fundo/Cripto/Exterior — ocultar métricas incompatíveis);
  6. `/lancamentos` (abas `?tab=transactions|corporate|import|settings`, 1 linha no mobile);
  7. `/impostos` (4 sub-abas + cópia bloqueada no Zen) e `/ia` (`Context Pack` + `Action Patch` Zen-safe).
- **APIs para Smoke HTTP (`pos-deploy` em `https://aportelab.vercel.app`):**
  - `GET /api/market/macro/cdi` → `200` com pontos válidos;
  - `GET /api/market/macro/ipca` → `200` com pontos válidos;
  - `GET /api/market/macro/ibov` → `200` com pontos válidos;
  - `GET /api/market/catalog` → `200` com catálogo multi-classe;
  - `GET /api/market/fixed-income` → `200` (Tesouro Direto / fallback);
  - Novas rotas da sprint atual (ex.: `/api/market/crypto`, `/api/market/quote/VOO?market=US`).

## 6. Critérios de Produto & Roadmap
- **Olhar de usuário:** manter o complexo simples (sub-abas claras, `?` via `<GlossaryHelp />`, zero sigla técnica crua tipo `FIXED_INCOME`/`maturityDate` na UI), passado/presente/futuro factuais, mobile-first.
- **Roadmap canônico (para o bloco "O que ainda não mudou"):** consultar `README.md`, `docs/adr/` e roadmap do produto.
