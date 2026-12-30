# AporteLab

[![CI](https://github.com/eupedroluizz/aportelab/actions/workflows/ci.yml/badge.svg)](https://github.com/eupedroluizz/aportelab/actions/workflows/ci.yml)
[![Market Data ETL](https://github.com/eupedroluizz/aportelab/actions/workflows/etl.yml/badge.svg)](https://github.com/eupedroluizz/aportelab/actions/workflows/etl.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-aportelab.vercel.app-10B981?logo=vercel)](https://aportelab.vercel.app/?demo=1)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%20LTS-339933.svg)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16%20App%20Router-000000.svg)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/Vitest-%E2%89%A590%25%20finance-6E9F18.svg)](./vitest.config.mts)
[![Playwright](https://img.shields.io/badge/Playwright-E2E%2012%20specs-2EAD33.svg)](./playwright.config.ts)

**AporteLab** é uma aplicação web **open-source (MIT)**, ***Local-First*** e ***AI-Agent Native*** para acompanhamento patrimonial, metas de aporte e comparação de critérios matemáticos de *valuation* no mercado brasileiro (B3) — projetada para operar com **custo de infraestrutura R$ 0/mês** na Vercel Hobby.

> **Acessar app ao vivo:** https://aportelab.vercel.app  
> **Testar em 1 clique (Modo Demo offline):** https://aportelab.vercel.app/?demo=1

Sem cadastro, sem banco de dados proprietário no servidor e sem chaves de LLM expostas: **100% dos dados da carteira vivem no navegador do usuário (`IndexedDB`)**, com backup JSON versionado e assinado via SHA-256 (ou criptografado com AES-256-GCM via `.aportelab.enc`, `v1.2d`), modo demonstração offline em 1 clique e protocolo aberto *Human-in-the-Loop* para operação híbrida (manual ou via agentes de IA).

---

## Os 3 Pilares da Experiência

| Pilar | Pergunta que Responde | O que Entrega |
| :--- | :--- | :--- |
| **1. O que já tenho** | *Como está meu patrimônio hoje e quanto já rendeu?* | Posição consolidada, máquina de estados de Preço Médio (PM) com regras B3, lucro/prejuízo em cota, proventos acumulados, **Yield on Cost (YoC)**, **Retorno Total** (sem dupla contagem de proventos reinvestidos), saldo da Caixinha e evolução mensal. |
| **2. O que quero ter** | *Quanto falta para bater minhas metas e qual a prioridade?* | Metas por ativo (`fixed_cycle` em R$ ou `percentage` em % do patrimônio), progresso visual, **Magic Number** adaptado por classe de ativo, fases/prioridades opcionais e módulo opcional de **Desafio de Aportes** (ex.: grade 60 Aportes / 52 Semanas / custom). |
| **3. O que posso ter** | *Qual o cenário macro e quais ativos estão alinhados aos meus critérios?* | Painel macro (Ibovespa, IFIX, S&P 500, Dólar, Selic, CDI, IPCA), abas `Carteira` e `Radar (Watchlist)`, tabela **Status vs. Seu Critério** (Bazin líquido com JCP 17,5%, Graham blindado, P/VP CVM, P/L, Teto Manual, DCA), Raio-X (`/ativos/[ticker]`) e **Simulador de Rebalanceamento**. |

### Recursos de Privacidade, Demonstração e Acessibilidade

- **Planejamento Mensal & Cascata (*Waterfall*, `v1.2a`):** organize fontes de receita, cascatas de prioridade para os Cofrinhos, despesas sazonais com reajuste programado, checklist do mês com cálculo automático de economia e auditoria de blindagem de 12 meses.
- **Impostos & IRPF 2026 Multi-Classe (`/impostos`, `v1.2a`):** apuração informativa estritamente segregada entre **B3 (`DARF 6015`)**, **Cripto BR (`DARF 4600`, isenção R$ 35k/mês)**, **Exterior/Offshore (`15%` anual — Lei 14.754/2023)** e **Renda Fixa & Fundos (IRRF na fonte)**, além de alertas de JCP (`17,5%`) / Dividendos `> R$ 50k/mês` (Lei 15.270/2025) e posição de **Bens e Direitos (`31/12`)** copiável (Zen-safe).
- **Schema `v4` & Action Patch (24 ops):** migração local ACID `v1/v2/v3 → v4` com verificação SHA-256 pré-migração e 24 operações fechadas para agentes de IA. Os schemas `v1`, `v2` e `v3` permanecem **congelados** para retrocompatibilidade; apenas o `v4` está ativo.
- **Modo Demo 100% Offline (`/?demo=1`):** testável em 1 clique com ativos fictícios (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`, `GROW3`, `TECH11`), armazenado em banco `IndexedDB` fisicamente separado (`aportelab_demo_db`) e **zero chamadas** para `/api/market/*`.
- **Zen Mode Anti-Vazamento:** oculta valores em `R$` e quantidades removendo os números reais do DOM via `<MoneyValue />` (substituídos por máscaras estáveis como `R$ •••••`, sem CSS `blur` vazável no inspetor ou leitores de tela).
- **Dark Fintech Padrão + Tema Light WCAG 2.1 AA:** tokens semânticos validados para contraste, sinais explícitos (`+`/`−`), `tabular-nums`, navegação por teclado e checagem automática com `eslint-plugin-jsx-a11y`.
- **Backup Criptografado `.aportelab.enc` (`v1.2d`):** exportação opt-in com confidencialidade real em repouso — PBKDF2-SHA256 (600.000 iterações, salt aleatório de 16 bytes, senha mínima de 8 caracteres) + AES-256-GCM (IV aleatório de 12 bytes) via Web Crypto API nativa (zero dependências), envelope JSON versionado (`format: "aportelab.encrypted-backup"`, `version: 1`) sobre o `BackupEnvelope` assinado (`schemaVersion: 4` intacto); a senha nunca é persistida e não há recuperação se perdida (ver [ADR-014](./docs/adr/ADR-014-encrypted-backup-byok-chat.md)).
- **Chat Interno Opt-in — Camada 4 (`/ia`, `v1.2d`):** Ollama Local (`http://localhost:11434`, R$ 0, zero nuvem) ou BYOK OpenAI-compatible/Gemini (header `x-goog-api-key`, nunca `?key=` na URL), `apiKey` somente em RAM (nunca em `localStorage`/IndexedDB/URL/logs), HITL absoluto (propostas viram Action Patch v4 revisado com diff + Undo) e Modo Zen profundo (`privacyMode: 'relative_only'` forçado).

---

## Galeria da Interface (Modo Demo)

*Capturas em `1440×900` usando exclusivamente o Modo Demo (`?demo=1`, carteira 100% fictícia).*

| Dark Fintech (Padrão) | Light Analítico (WCAG 2.1 AA) |
| :---: | :---: |
| ![Visão Geral do AporteLab em Dark Mode](./docs/screenshots/dashboard-dark.png) | ![Visão Geral do AporteLab em Light Mode WCAG 2.1 AA](./docs/screenshots/dashboard-light.png) |
| *KPIs patrimoniais, TickerBar macro, alocação Real × Meta e déficit por ativo.* | *Tema claro de alto contraste validado para leitura prolongada.* |

| Zen Mode Anti-Vazamento (DOM) | Central de IA (`Human-in-the-Loop`) |
| :---: | :---: |
| ![Visão Geral do AporteLab com Zen Mode ativo ocultando valores no DOM](./docs/screenshots/dashboard-zen.png) | ![Central de IA do AporteLab com Context Pack e Action Patch](./docs/screenshots/ai-hub-dark.png) |
| *Valores em `R$` substituídos por `R$ •••••` no DOM e gráfico convertido para `% restante`.* | *Exportação de `AI Context Pack` (`full`/Zen) e revisão visual de `Action Patch` com Undo.* |

---

## Arquitetura Serverless + Local-First (R$ 0/mês)

```mermaid
flowchart LR
    USER["Usuário (Navegador Web / PWA)"] <--> APP["AporteLab Web (Next.js 16 App Router na Vercel)"]
    APP <--> IDB["Persistência Local-First (IndexedDB via Dexie.js + UI em localStorage)"]
    IDB -->|"Exportar / Importar Backup v4 (Zod + SHA-256)"| JSON["carteira.aportelab.json (Download ou File System Access API)"]
    AGENTS["Agentes de IA (ChatGPT, Gemini, Claude, CLI, Browser, MCP Local)"] <-->|"AI Context Pack / Action Patch (Diff Modal + Undo)"| APP
    AGENTS -.->|"Arquivo Local Compartilhado (Chromium) / MCP Local (stdio)"| JSON

    subgraph ETL["Pipeline Zero-Cost (GitHub Actions Cron)"]
        BCB["BCB SGS + IBGE SIDRA + CVM Dados Abertos"] --> GHA["GitHub Actions ETL (23 15,18,22 * * 1-5 UTC)"]
        GHA -->|"macro-br.json, fii-cvm.json, market-snapshot.json, b3-catalog.json, tesouro-direto.json"| DATA["Branch data (Snapshots JSON Estáticos)"]
    end

    MKT["yahoo-finance2 v4 + AwesomeAPI + brapi.dev (fallback)"] --> EDGE["Vercel WAF + Edge CDN (Vercel-CDN-Cache-Control)"]
    DATA --> APP
    EDGE --> APP
```

**Snapshots do ETL (5 arquivos estáticos na branch `data`):**

1. `macro-br.json` — indicadores macro (Selic, CDI, IPCA, PTAX, IBOV, IFIX, S&P 500).
2. `fii-cvm.json` — VP e P/VP de FIIs a partir dos dados abertos da CVM.
3. `market-snapshot.json` — cotações e histórico de ativos (B3, EUA, cripto).
4. `b3-catalog.json` — catálogo offline de ativos da B3 (413 ativos no seed offline).
5. `tesouro-direto.json` — registros do Tesouro Direto (renda fixa / marcação na curva).

- **Isolamento de Dados (`Dexie.js`):** dois bancos separados (`aportelab_user_db` e `aportelab_demo_db`), migrações versionadas com snapshot de segurança `pre_migration_vN`, quarentena de payloads corrompidos (sem tela branca) e sincronização multi-abas via `BroadcastChannel('aportelab-sync')`.
- **Proteção Safari/iOS (ITP 7 dias):** `src/app/manifest.ts` habilita instalação PWA (`standalone`), reduzindo o risco de evicção automática de storage no WebKit, somado ao lembrete inteligente de backup (`>= 3` mutações sem exportar ou `> 14` dias).
- **Segurança nas API Routes (`/api/market/*`):** rotas canônicas com validação Zod, regex de ticker B3 (`B3_TICKER_REGEX`), allowlists fechadas para séries BCB e índices macro, `AbortSignal.timeout(5000)`, cabeçalhos de cache explícitos (`Vercel-CDN-Cache-Control`), rate limiting no Vercel WAF e headers de segurança (`CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`).

---

## Rotas Principais da Aplicação

| Rota | Descrição |
| :--- | :--- |
| `/` | Visão geral (patrimônio, retorno, Caixinha, metas) |
| `/mercado` | Cotações de mercado e snapshot macro |
| `/evolucao` | Evolução patrimonial mensal (curva diária, TWR/MWR) |
| `/metas` | Metas, fases e Desafio de Aportes (60 Aportes) |
| `/lancamentos` | Ordens, dividendos, aportes e ações corporativas |
| `/carteira` | Carteira completa (comprados, favoritos, todos) |
| `/ativos/[ticker]` | Raio-X do ativo (ex.: `/ativos/FIIP11`) |
| `/cofrinhos` | Cofrinhos, `CustodyPool` e Planejamento Mensal (`v1.2a`) |
| `/impostos` | IRPF 2026 multi-classe (DARF 6015, 4600, Offshore, IRRF na fonte) |
| `/ia` | Central de IA (Context Pack, Action Patch, Diff Modal, Chat Interno BYOK/Ollama opt-in — Camada 4) |
| `/?demo=1` | Inicia carteira de demonstração 100% offline |

---

## Matriz de APIs Gratuitas & Contingências (Plano A / B / C)

O AporteLab segue uma **política estrita de zero scraping** ([ADR-002](./docs/adr/ADR-002-no-scraping-policy.md)): nenhuma raspagem de corretoras ou portais financeiros protegidos por WAF/Cloudflare. Todos os dados externos vêm de APIs oficiais, dados abertos governamentais ou bibliotecas públicas com cascata automática:

| Dado | Plano A (Primário) | Plano B (Fallback Automático) | Plano C (Última Linha) | Cuidados Técnicos Implementados |
| :--- | :--- | :--- | :--- | :--- |
| **Macro BR (Selic `432`, CDI `4389`/`12`, IPCA `433`, PTAX `1`)** | Snapshot `macro-br.json` gerado pelo ETL GitHub Actions via **BCB SGS oficial** | **BrasilAPI** (`/api/taxas/v1`) + **IBGE SIDRA** (Tabela `1737` p/ IPCA) | Cache degradado / snapshot anterior com selo *stale* | Fatiamento automático de janela `<= 10 anos` (evita HTTP 406), ordenação ascendente obrigatória (`4389`), remoção de datas futuras (`432`) e anualização de taxa diária (`12`). |
| **Dólar (USD/BRL)** | **AwesomeAPI** (`/json/last/USD-BRL`) | **BCB SGS série `1` (PTAX)** → **Yahoo Finance (`BRL=X`)** | Snapshot ETL / cache anterior | Cascata automática contra rate-limit (HTTP 429), parsing estrito de strings decimais e timeout de `5000ms`. |
| **IFIX** | Proxy explícito **`XFIX11.SA`** via `yahoo-finance2` v4 / snapshot ETL | Cache anterior | Indicador degradado | Rotulado explicitamente como *"IFIX (via ETF XFIX11)"*; `^IFIX` e `IFIX.SA` são evitados por histórico quebrado no upstream. |
| **Cotações B3, IBOV, S&P 500 e Histórico `1d`** | **`yahoo-finance2` v4** (`new YahooFinance()` + `chart()`) atrás de Edge CDN | **`brapi.dev`** com fila serializada (`concurrency=1`) e *circuit breaker* (429/5xx) | `market-snapshot.json` (ETL) ou cache degradado | Usa **`close`** (split-adjusted) e **nunca `adjClose`** para PM/histórico; DY 12m calculado sobre `events.dividends` reais em vez do campo distorcido `dividendYield`. |
| **VP / P/VP de FIIs** | **CVM Dados Abertos** (`inf_mensal_fii_YYYY.zip`) processado no ETL → `fii-cvm.json` | `bookValue` (> 0) da cotação | Campo `vpReference` editável (override manual) com `vpReferenceDate` | Leitor ZIP puro em `node:zlib` (zero dependência extra), fallback automático de virada de ano (`ano atual -> ano anterior`), CSV `latin-1` (`;`) e mapa versionado `CNPJ -> Ticker` (`scripts/etl/fii-cnpj-map.json`). |
| **Renda Fixa (Tesouro) & Curva Diária** | `/api/market/fixed-income` via CDN (`data/tesouro-direto.json`) + `/api/market/macro/[series]` (BCB SGS `12`/`433` + Yahoo `^BVSP`) | Seed offline estático de 5 registros (`isStale: true`) | Lista degradada com selos `stale` | ETL `scripts/etl/fetch-tesouro-direto.ts` (dedup por `(Tipo Título, Data Vencimento)`) + BCB SGS/Yahoo com cache Edge `stale-while-revalidate`. |
| **Fundos CVM / Cotas por CNPJ** | `/api/market/funds` — CVM Dados Abertos (`inf_diario_fi_YYYYMM.zip`) | Degradação graciosa (`{ records: {}, freshness: { isStale: true } }`) | Nunca responde 500 | Regex de CNPJ (`14` dígitos), parser CSV `latin1` `;` em memória via `node:zlib`, candidatos mês corrente e anterior. |

---

## Uso Híbrido: Manual + Agentes de IA

Qualquer usuário pode operar o AporteLab manualmente pela interface ou assistido por agentes de IA (ChatGPT, Gemini, Claude, agentes de navegador ou CLIs locais) sobre os **mesmos dados locais**, com **revisão humana obrigatória (*Human-in-the-Loop*)**:

1. **`AI Context Pack` (`/ia`):** exporta o estado da carteira em **Markdown** ou **JSON** (`aportelab.context-pack.v1`) em dois modos:
   - `full`: inclui valores em `R$` e quantidades.
   - `relative_only` (Zen Mode): envia apenas tickers, pesos atuais vs. metas (`%`), desvios (`p.p.`), critérios configurados, P/VP, margem até o teto (`%`) e progresso das metas (`%`).
   - **Defesa anti-*Prompt Injection*:** todo campo de texto livre do usuário (`portfolio.name`, `thesisNotes`, `sourceLabel`, `note`) é encapsulado em `<user_data_untrusted>...</user_data_untrusted>`.
2. **Protocolo `Action Patch` (`aportelab.patch` v4):** envelope estrito validado via Zod (`z.strictObject`), suportando **24 operações fechadas** (máx. 100 ops por patch):
   `UPSERT_ASSET`, `SET_ASSET_STATUS`, `ADD_CONTRIBUTION_SESSION`, `ADD_ORDER`, `UPDATE_ORDER`, `DELETE_ORDER`, `ADD_DIVIDEND`, `ADD_CASH_ENTRY`, `ADD_CORPORATE_ACTION`, `UPDATE_PORTFOLIO_GOALS`, `CONFIGURE_CHALLENGE`, `TOGGLE_CHALLENGE_CELL`, `SET_MANUAL_OVERRIDES`, `UPSERT_CUSTOM_GOAL`, `DELETE_CUSTOM_GOAL`, `UPSERT_PIGGY_BANK`, `UPSERT_CUSTODY_POOL`, `ADD_PIGGY_BANK_ENTRY`, `TRANSFER_PIGGY_BANK`, `RECONCILE_CUSTODY_POOL`, `UPSERT_INCOME_SOURCE`, `UPSERT_INCOME_WATERFALL`, `UPSERT_MONTHLY_RULE`, `EXECUTE_MONTHLY_DISTRIBUTION`.
   - Simulação isolada em clone imutável (`simulatePatch`) → **Modal de Diff Visual** (com seleção individual de operações e delta de Patrimônio, Caixinha e Desafio) → gravação atômica no IndexedDB + **Undo imediato**.
3. **Descoberta Aberta & Schemas Públicos:**
   - [`/llms.txt`](./public/llms.txt): guia estruturado para agentes lerem rotas, `data-testid` estáveis e contrato de patches.
   - `/schemas/aportelab-v4.schema.json` e `/schemas/aportelab-patch-v4.schema.json` (schemas `v1`, `v2` e `v3` **congelados** para retrocompatibilidade): gerados automaticamente a partir dos schemas Zod via **`z.toJSONSchema()` (Zod v4, Draft 2020-12)** com `npm run schemas:generate`.
4. **Ponte de Arquivo Local (Chromium):** vínculo opcional de `carteira.aportelab.json` via **File System Access API** com detecção de alterações externas por hash SHA-256 (sempre abrindo o Modal de Diff, nunca sobrescrevendo silenciosamente). Firefox e Safari usam Exportar/Importar padrão.
5. **MCP Server Local (`stdio` — `packages/aportelab-mcp`, [ADR-009](./docs/adr/ADR-009-mcp-local-stdio.md)):** servidor MCP read-only sobre backup JSON local expondo 4 Resources e 3 Tools (`dryRun: true` obrigatório; `dryRun: false` rejeitado) reutilizando diretamente `src/lib/finance/` e `src/lib/ai/patch-engine.ts`. Com `--market <snapshot.json>` (ou `APORTELAB_MARKET_FILE`), um `MarketContext` offline alimenta avaliação/simulação inclusive em modo `--file`, sem nenhuma chamada de rede; snapshot inválido aborta na inicialização. Composition aberta: o snapshot pode ser montado de **Dados B3 MCP**, **CoinGecko MCP** e **Yahoo Finance MCP** (ver [ADR-012](./docs/adr/ADR-012-crypto-international-mcp-ecosystem.md)); `--zen` omite valores em `R$`/`US$` também para `CRYPTO`/`INTERNATIONAL`.
6. **Chat Interno Opt-in (Camada 4 — `v1.2d`, [ADR-014](./docs/adr/ADR-014-encrypted-backup-byok-chat.md)):** painel de chat em `/ia` com Ollama Local (CORS via `OLLAMA_ORIGINS`) ou provedores BYOK (OpenAI-compatible e Gemini via header `x-goog-api-key`); `apiKey` somente em RAM, contexto forçado em `privacyMode: 'relative_only'` sob Modo Zen e qualquer proposta retornada como `Action Patch` v4 (24 ops) para revisão humana no `ActionPatchPanel`/`PatchDiffModal` — o chat nunca escreve no IndexedDB.

---

## Spec-Driven Development (SDD) & Qualidade

Este repositório foi construído seguindo *Spec-Driven Development* com fronteiras claras entre contratos congelados, núcleo matemático puro e interface:

- **Motor Financeiro Puro (`src/lib/finance/`):** 100% livre de `float64` para valores monetários (`decimal.js`, precisão `20`, `ROUND_HALF_UP`), datas civis puras `"YYYY-MM-DD"` (algoritmo de Howard Hinnant imune a UTC-3), vigência fiscal de JCP (`15%` até `2025-12-31`, **`17,5%` a partir de `2026-01-01`** — LC nº 224/2025), guarda dupla de Graham (`lpa <= 0 || vpa <= 0`), TWR (cotas), MWR/XIRR (Brent com guarda `>= 30` dias) e invariante anti-duplicação do Desafio.
- **Testes Unitários & *Property-Based*:** **426+ testes unitários** na raiz (**>= 90% de cobertura de linhas** em `src/lib/finance/**`, gate obrigatório) + **48 testes** no servidor MCP (`packages/aportelab-mcp`) + **29 testes Python `unittest`** (`scripts/__tests__/test_sync_obsidian.py`), cobrindo regras B3/fiscais, isolamento de cofrinhos, reconciliação `CustodyPool`, curva diária/TWR/MWR/IPCA Real e invariantes via **`fast-check`**.
- **Testes E2E (Playwright):** **12 specs Playwright** (desktop `1440×900` e mobile `375×812` com `/api/market/*` mockado: Modo Demo offline, Dark/Light + Zen Mode, cadastro de ordens + recálculo de PM, Export/Import `v1/v2 → v3/v4`, fluxo `Action Patch` com Diff Modal, jornada pré-lançamento, UX `v1.1a`, `v1.1b` / `v1.1b-polish` e `v1.1c` — Cofrinhos isolados, `CustodyPool`, transferência ACID, `packScope` e TradingView Lightweight Charts v5).
- **Engenharia de Contexto Versionada:** [`AGENTS.md`](./AGENTS.md), [`.agents/rules/`](./.agents/rules/finance-domain.md) e [`.agents/specs/`](./.agents/specs/finance-domain.md).
- **14 Architecture Decision Records ([`docs/adr/`](./docs/adr/ADR-001-apis-b3-bcb-cvm.md)):**
  - [ADR-001](./docs/adr/ADR-001-apis-b3-bcb-cvm.md) — Estratégia Híbrida de APIs B3/BCB/CVM e Contingências
  - [ADR-002](./docs/adr/ADR-002-no-scraping-policy.md) — Política Estrita Anti-Scraping
  - [ADR-003](./docs/adr/ADR-003-twr-mwr-ipca-cvm-compliance.md) — TWR vs. MWR (XIRR Brent), IPCA Fisher e Compliance CVM Res. 19/20
  - [ADR-004](./docs/adr/ADR-004-local-first-dexie-pwa-itp.md) — Persistência Local-First (`Dexie.js`), PWA (Safari ITP 7d) e Quarentena SHA-256
  - [ADR-005](./docs/adr/ADR-005-decimal-precision-civil-dates.md) — Aritmética Decimal Exata (`decimal.js`), Civil Dates e JCP 17,5% (LC 224/2025)
  - [ADR-006](./docs/adr/ADR-006-zero-cost-etl-edge-waf.md) — Arquitetura Zero-Cost (GitHub Actions ETL + Vercel Edge CDN + WAF)
  - [ADR-007](./docs/adr/ADR-007-ai-agent-interoperability.md) — Protocolo Aberto de Interoperabilidade para Agentes de IA
  - [ADR-008](./docs/adr/ADR-008-schema-v2-personalization.md) — Retrocompatibilidade de Schemas (`v1 → v2 → v3`) e Personalização
  - [ADR-009](./docs/adr/ADR-009-mcp-local-stdio.md) — Servidor MCP Local `stdio` (`packages/aportelab-mcp`)
  - [ADR-010](./docs/adr/ADR-010-schema-v4-monthly-tax.md) — Schema v4, Planejamento Mensal e Blindagem Fiscal IRPF 2026
  - [ADR-011](./docs/adr/ADR-011-b3-xlsx-fixed-income-funds.md) — Importação B3 `.xlsx`, Renda Fixa com Marcação na Curva e Fundos CVM
  - [ADR-012](./docs/adr/ADR-012-crypto-international-mcp-ecosystem.md) — Cripto & Internacional: CoinGecko + Yahoo, `?market=B3|US|CRYPTO`, 8 casas decimais, conversão USD→BRL, IRPF segregado e MCP `--market`
  - [ADR-013](./docs/adr/ADR-013-layer0-guardrails-modularization.md) — Guardrails Determinísticos da Camada 0 e Modularização Incremental
  - [ADR-014](./docs/adr/ADR-014-encrypted-backup-byok-chat.md) — Backup Criptografado `.aportelab.enc` (PBKDF2-SHA256 600k + AES-256-GCM, Web Crypto nativa) e Chat Interno Opt-in BYOK / Ollama Local (Camada 4)

---

## Como Rodar Localmente & Deploy na Vercel (R$ 0/mês)

### Pré-requisitos

- **Node.js 22 LTS** (`>= 22.0.0`, exigido por `yahoo-finance2` v4)
- **npm** (incluído no Node 22)

### Execução Local

```bash
git clone https://github.com/eupedroluizz/aportelab.git
cd aportelab
npm ci
npm run dev
```

Acesse `http://localhost:3000` (ou `http://localhost:3000/?demo=1` para iniciar direto no Modo Demo offline).

### Scripts de Verificação

```bash
npm run check:invariants   # Guardrails arquitetônicos de Camada 0 (< 2s)
npm run typecheck          # TypeScript strict (tsc --noEmit)
npm run lint               # ESLint + jsx-a11y (inclui limites de domínio financeiro)
npm run test               # Vitest (domínio, finanças, storage, IA, mercado, UI)
npm run test:coverage      # Cobertura >= 90% em src/lib/finance/**
(cd packages/aportelab-mcp && npm test)              # Testes do servidor MCP (packages/aportelab-mcp)
python3 -m unittest discover -s scripts/__tests__     # Testes Python unittest (scripts/__tests__)
npm run e2e                # 12 specs Playwright E2E (desktop + mobile) com APIs mockadas
npm run schemas:generate   # Regenera public/schemas/*.json via Zod v4 z.toJSONSchema()
npm run build              # Build de produção Next.js 16
```

### Variáveis de Ambiente (Opcionais — Estritamente Server-Side)

Nenhuma variável é obrigatória para rodar localmente ou no Modo Demo. Em produção na Vercel, configure apenas variáveis **server-side** (nunca prefixe com `NEXT_PUBLIC_`):

| Variável | Obrigatória? | Finalidade |
| :--- | :---: | :--- |
| `APORTELAB_DATA_CDN_BASE_URL` | Opcional | URL base dos snapshots JSON publicados na branch `data` (ex.: `https://raw.githubusercontent.com/<org>/<repo>/data/`). Ativa o Plano A de macro/CVM e Plano C de cotações. |
| `BRAPI_TOKEN` | Opcional | Token gratuito da `brapi.dev` usado apenas no fallback server-side (Plano B) com fila `concurrency=1` e *circuit breaker*. |
| `COINGECKO_DEMO_API_KEY` | Opcional | Chave da CoinGecko Demo API para cotações de cripto (Plano A de `/api/market/crypto`). Server-side apenas. |
| `APORTELAB_MARKET_FILE` | Opcional | Caminho do snapshot de mercado offline (`--market` do MCP) — avaliação sem rede. |
| `APORTELAB_ZEN_MODE` | Opcional | Ativa Zen Mode (`1`) — redige valores `R$`/`US$` e quantidades. |
| `APORTELAB_BACKUP_FILE` | Opcional | Caminho do arquivo de backup JSON local para leitura/restauração (MCP/CLI). |
| `APORTELAB_CVM_YEAR` | Opcional | Ano do dataset CVM FII usado pelo ETL. |
| `APORTELAB_ETL_OUTPUT_DIR` | Opcional | Diretório de saída dos artefatos do ETL. |
| `APORTELAB_SKIP_LIVE_CATALOG` | Opcional | Pula o catálogo ao vivo e usa o seed offline. |
| `APORTELAB_SNAPSHOT_TICKERS` | Opcional | Tickers incluídos no snapshot de mercado gerado pelo ETL. |

### Deploy Gratuito na Vercel Hobby

1. Faça fork deste repositório e habilite o workflow [`.github/workflows/etl.yml`](./.github/workflows/etl.yml) (ele publica `macro-br.json`, `fii-cvm.json`, `market-snapshot.json`, `b3-catalog.json` e `tesouro-direto.json` na branch `data`).
2. Importe o repositório na **Vercel** (plano Hobby — R$ 0/mês) com Node.js 22.
3. Configure as variáveis acima (ex.: `APORTELAB_DATA_CDN_BASE_URL`, `BRAPI_TOKEN`, `COINGECKO_DEMO_API_KEY`) em *Project Settings → Environment Variables*.
4. Recomenda-se ativar a regra gratuita de **Rate Limiting do Vercel WAF** (`30 req / 60s` por IP em `/api/market/*`).

---

## Novidades & Roadmap

- **`v1.1a`:**
  - Sidebar expansível no desktop (persistida em `localStorage`) e navegação mobile limpa (4 abas + FAB `+ Aporte` sem overflow em `375px`).
  - Nova rota `/carteira` (`Minha Carteira`) com sub-abas `Comprados (Qtd > 0)` | `Favoritos (Radar)` | `Todos`, busca, filtros por classe/setor, ordenação e `+ Adicionar ativo`.
  - Catálogo B3 offline + `/api/market/catalog` (`b3-catalog.json` no ETL): 413 ativos com `<AssetAutocomplete />` instantâneo (0ms, zero chamadas `/api/market/*` no Modo Demo).
  - Onboarding remodelado em 4 etapas opcionais e puláveis com trava local por PIN/senha opcional (SHA-256 em `localStorage` via `<LocalLockGate />`, nunca bloqueando `/?demo=1`), seleção multi-ativos e escolha livre do intervalo do Desafio.
  - Glossário educativo (`<GlossaryHelp />`) + rota `/ajuda` (`Tutorial & Glossário`) com guia visual em 5 passos e glossário pesquisável compatível com CVM Res. 19/20.
- **`v1.1b`:**
  - Schema v2 com retrocompatibilidade `v1 → v2` (`ADR-008`): `SCHEMA_VERSION = 2` com validação SHA-256 sobre o payload original antes da migração, novos JSON Schemas `v2` (preservando `v1` congelado) e 15 operações no Action Patch.
  - Metas v2 & Run-Rate de Renda Passiva (`/metas` e Visão Geral), Metas Livres (`TOTAL_EQUITY`, `CLASS_EQUITY`, `MONTHLY_PASSIVE_INCOME`), seletor de layouts e toggle `R$ | Cotas | Ambos` na Home.
  - Personalização completa de `/carteira` (layouts, colunas visíveis), Renda Clara de FIIs, Calendário de Proventos, Paleta de Comandos (`Ctrl+K` / `Cmd+K`).
- **`v1.1c`:**
  - Schema v3 com isolamento de Cofrinhos & `CustodyPool`: `SCHEMA_VERSION = 3` com migração ACID `v2 → v3` (preservando `v1`/`v2` congelados), 20 operações no Action Patch, aba `/cofrinhos` com reconciliação CDI ao centavo e transferência ACID entre escopos.
  - Terminal `Evolução` & Lightweight Charts v5: curva patrimonial diária, Base 100 vs. CDI/IBOV/IPCA, TWR vs. MWR, toggle IPCA Real, marcadores de ordens no Raio-X e `DripSimulator`.
  - MCP Server local `stdio` (`packages/aportelab-mcp`, `ADR-009`): 4 Resources e 3 Tools reutilizando `src/lib/finance/` e `patch-engine.ts` (`dryRun: true` padrão).
- **`v1.2a`:**
  - Planejamento Mensal & Cascata (*Waterfall*, opt-in): fontes de receita, cascatas de prioridade para Cofrinhos, despesas sazonais com reajuste, checklist do mês e auditoria de blindagem de 12 meses.
  - Impostos & IRPF 2026 Multi-Classe (`/impostos`): DARF 6015, DARF 4600 (isenção R$ 35k/mês), Offshore Lei 14.754/2023, IRRF na fonte, alertas JCP/Dividendos e Bens e Direitos `31/12`.
- **`v1.2b`:**
  - Importação B3 `.xlsx` (`read-excel-file`): leitura local de planilhas de Negociação e Movimentação com proteção contra Formula Injection.
  - Renda Fixa com Marcação na Curva & Tesouro: `/api/market/fixed-income`, ETL `fetch-tesouro-direto.ts` e seed offline de 5 registros.
  - Fundos CVM / Come-Cotas: `/api/market/funds` (cotas por CNPJ, degradação graciosa) e motor determinístico de `COME_COTAS`.
  - Curva Diária Real: `/api/market/macro/[series]` (BCB SGS `12`/`433`, Yahoo `^BVSP`) para TWR/curva real.
  - Glossário (5 novos termos), passo 7 do `/ajuda`, ADR-011 e sync Obsidian cobrindo `FIXED_INCOME`/`FUND`.
- **`v1.2c-foundation`:**
  - Criptoativos & Exterior/EUA: classes `CRYPTO` (até 8 casas decimais) e `INTERNATIONAL` (lançamentos em USD, conversão USD/BRL PTAX, retenção 30% sobre dividendos EUA), fixtures offline `BTCDEMO`/`USADEMO` no Modo Demo.
  - Fontes multi-mercado (`?market=B3|US|CRYPTO`): CoinGecko Demo API como fonte primária de cripto com fallback Yahoo Finance ([ADR-012](./docs/adr/ADR-012-crypto-international-mcp-ecosystem.md)); IRPF em 4 domínios isolados (`6015` / `WITHHELD_SOURCE` / `CRYPTO_BR_4600` / `OFFSHORE_ANNUAL_15` Lei 14.754/2023).
  - MCP `--market` + Obsidian: `aportelab-mcp --file ... --market snapshot.json` avalia tudo offline; `scripts/sync_obsidian.py` formata quantidades cripto em até 8 casas; `--zen` sem nenhum `R$`/`US$`.
  - Glossário (4 novos termos), passos 8 (Cripto & Exterior) e 9 (Ecossistema MCP) do `/ajuda`; guardrails da Camada 0 ([ADR-013](./docs/adr/ADR-013-layer0-guardrails-modularization.md)).
- **`v1.2d` (fechamento do ciclo `v1.2`: `v1.2a` + `v1.2b` + `v1.2c` + `v1.2d`):**
  - Backup Criptografado `.aportelab.enc`: confidencialidade real em repouso com Web Crypto API nativa (PBKDF2-SHA256, 600.000 iterações, salt de 16 bytes + AES-256-GCM, IV de 12 bytes), envelope JSON versionado (`format: "aportelab.encrypted-backup"`, `version: 1`) sobre o `BackupEnvelope` assinado (`schemaVersion: 4` intacto); senha nunca persistida e sem recuperação (ver [ADR-014](./docs/adr/ADR-014-encrypted-backup-byok-chat.md)).
  - Camada 4 opt-in de IA em `/ia`: Chat Interno com Ollama Local (`http://localhost:11434`, R$ 0) ou BYOK (OpenAI-compatible e Gemini via header `x-goog-api-key`), `apiKey` somente em RAM, HITL absoluto via Action Patch v4 (diff + Undo) e Modo Zen profundo (`privacyMode: 'relative_only'` forçado).
  - Glossário enriquecido (`.aportelab.enc`, BYOK e Ollama) e nova seção prática "Backup Criptografado & Chat Interno de IA" em `/ajuda`.

---

## Contribuindo

Consulte [`CONTRIBUTING.md`](./CONTRIBUTING.md) para o fluxo de Spec-Driven Development, convenções de testes, contratos congelados e checklist de privacidade e compliance.

---

## Aviso Educacional & Compliance (CVM Res. 19/20)

> **AporteLab** é um software open-source (Licença MIT) de caráter **estritamente educacional e de organização patrimonial pessoal**. Ele **não** constitui oferta, recomendação, consultoria ou análise de valores mobiliários nos termos das **Resoluções CVM nº 19/2020 e nº 20/2021**.
>
> Todos os cálculos de preço-teto, P/VP, Bazin, Graham, Magic Number e simulações de rebalanceamento são comparações matemáticas sobre parâmetros definidos exclusivamente pelo próprio usuário. Rentabilidade passada não é garantia de retorno futuro. Confirme sempre notas de corretagem, eventos corporativos e obrigações fiscais nos canais oficiais da B3, CVM, Receita Federal e Banco Central do Brasil.
