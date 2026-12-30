# ADR-013: Guardrails Determinísticos da Camada 0 e Modularização Incremental

## Status
Accepted

## Contexto

A Camada 0 do AporteLab (`src/lib/`) é o núcleo puro do sistema: motor financeiro (`src/lib/finance/`), domínio (`src/lib/domain/`), mercado (`src/lib/market/`), storage (`src/lib/storage/`) e IA (`src/lib/ai/`). À medida que a base cresceu, surgiu o risco de:

1. **Quebra de invariantes arquitetônicos** (ex.: `float64` em moeda, `new Date(arg)` no motor financeiro, imports de React/Dexie/Next em `src/lib/finance/`).
2. **Arquivos gigantes e de difícil revisão** (baixa legibilidade, review superficial, regressões silenciosas).
3. **Compactação excessiva de código** (one-liners densos que escondem lógica de negócio financeira).
4. **Vazamento de caminhos locais e segredos** (caminhos absolutos de máquina, tokens reais em commit).

Este ADR estabelece guardrails determinísticos aplicados automaticamente por `npm run check:invariants` e reforçados por ESLint, com orçamentos de linhas e anti-compactação, além de um roteiro de modularização incremental sem quebras de contrato.

## Decisão

### 1. `npm run check:invariants` (guardrails de Camada 0)

Executado em `< 2s` via `vitest run src/lib/__tests__/architecture-invariants.test.ts --reporter=dot`. Este teste valida, a cada alteração:

- **Frozen Schemas:** `public/schemas/aportelab-v{1,2,3}.schema.json` e `aportelab-patch-v{1,2,3}.schema.json` nunca são editados (SHA-256 do payload original validado antes de `applyMigrationPipeline`).
- **Pure Finance Engine (`src/lib/finance/`):** zero imports de React/Dexie/Next, zero `float64` para moeda (`decimal.js`, precisão `20`, `ROUND_HALF_UP`), zero `new Date(arg)` (usar `CivilDate` helpers de `decimal.ts`).
- **PiggyBank Isolation:** `PERSONAL_GOAL` vive exclusivamente em `piggyBankEntries` e nunca altera `evaluator.ts` (`totalEquity`, `TWR`/`MWR`, Simulator, Challenge). Transferências entre escopos usam `linkedTransferId`. Saldo real do `CustodyPool` é limitado via `applyPoolReportedBalanceDelta`.
- **IRPF 2026 Multi-Class Segregation (`tax.ts`):** 4 domínios estritamente isolados — `B3_DARF_6015`, `WITHHELD_SOURCE`, `CRYPTO_BR_4600`, `OFFSHORE_ANNUAL_15`. JCP IRRF: `15%` <= 2025, `17.5%` >= 2026.
- **Valuation Guards:** `lpa <= 0 || vpa <= 0` antes da multiplicação de Graham; retorno `null` em `vp <= 0`; Magic Number nunca retorna `Infinity`/`NaN`; invariante do Desafio `sum(markedCells) <= newCashInjected`.
- **Zen Mode & CVM Res. 19/20:** figuras `R$` e quantidades renderizadas via `<MoneyValue />`; sem `R$` em toasts com Zen ativo; cópia de Bens e Direitos desabilitada em Zen; cópia neutra matemática, nunca `"COMPRE/VENDA"` ou garantias de retorno.
- **Security, Demo & Privacy:** zero scraping (ADR-002), `BRAPI_TOKEN` server-only, `z.strictObject` em toda parte, `<user_data_untrusted>` no `AI Context Pack` (24 ops do Action Patch), Modo Demo faz zero chamadas a `/api/market/*`, nenhum caminho local/segredo/dado pessoal em commit.

### 2. Orçamento de Linhas (<= 600) e Anti-Compactação (<= 260 chars)

Cada arquivo da Camada 0 deve respeitar:

- **Orçamento de linhas:** no máximo **600 linhas** por arquivo-fonte (excluindo comentários de bloco de licença e imports). Arquivos que ultrapassam esse limite são candidatos a modularização incremental (ver seção 4).
- **Anti-compactação:** nenhuma linha de código-fonte (excluindo imports e declarações de tipo) deve exceder **260 caracteres**. Linhas longas são sinalizadas como dívida de revisão e devem ser quebradas em expressões nomeadas intermediárias.

Esses orçamentos são verificados por `check:invariants` e por lint de domínio financeiro, garantindo que o código permaneça revisável por humanos e por agentes de IA.

### 3. Isolamento ESLint em `src/lib/finance/**`

O motor financeiro é isolado por regra de ESLint (`eslint-plugin-import` + regras customizadas de domínio):

- Zero imports de `react`, `dexie`, `next` ou qualquer camada de UI/Next.js dentro de `src/lib/finance/**`.
- Zero uso de `number` nativo para preços, quantidades, custos, taxas ou impostos — somente `decimal.js` (`D(...)`, precisão `20`, `ROUND_HALF_UP`).
- Zero `new Date(arg)` — apenas strings `"YYYY-MM-DD"` e helpers `CivilDate` de `src/lib/finance/decimal.ts`.
- Regras de negócio fiscais (JCP 17.5%, Graham duplo-negativo, guarda P/VP, Magic Number sem `Infinity`/`NaN`) cobertas por testes com cobertura `>= 90%` (gate CI em `vitest.config.ts`).

### 4. `SENSITIVE_FALSE_ALLOWLIST` por Caminho Relativo

Detecção automática de caminhos/segredos sensíveis usa uma allowlist de caminhos **relativos** (ex.: `docs/adr/`, `.agents/rules/`, `CONTRIBUTING.md`) que podem conter menções documentadas a exemplos. Qualquer correspondência fora dessa allowlist (caminho absoluto de máquina, caminho do Windows, token real, segredo) falha o build/CI. Caminhos relativos nunca são tratados como locais de máquina reais.

### 5. Modularização Incremental

A modularização da Camada 0 é feita de forma incremental e sem quebra de contrato:

- Não há reescrita em lote ("big bang") de módulos; cada PR modulariza um alvo por vez.
- Novos arquivos modularizados herdam os mesmos guardrails (600 linhas, 260 chars, ESLint de finanças).
- Contratos compartilhados (`src/lib/domain/schemas.ts`, `src/lib/finance/contracts.ts`, `src/lib/market/contracts.ts`, `src/lib/ai/patch-schema.ts`) são regerados via `npm run schemas:generate` quando mudam, e schemas `v1`/`v2`/`v3` permanecem congelados.
- Cada modularização deve incluir testes atualizados e, quando aplicável, um ADR próprio.

## Consequências

- **Positivo:** revisão determinística e rápida de PRs, invariantes financeiras garantidas automaticamente, código da Camada 0 fácil de ler e manter por humanos e agentes de IA, zero vazamento de segredos/caminhos locais.
- **Negativo:** custo inicial de refatorar arquivos acima do orçamento de linhas; necessidade de manter os orçamentos sincronizados com o crescimento do domínio.
- **Neutro:** não altera a interface do usuário nem os contratos públicos de backup/Action Patch (`v4` ativo, `v1`–`v3` congelados).

## Referências

- [`AGENTS.md`](./../../AGENTS.md) — contexto de engenharia e invariantes não-negociáveis.
- [`npm run check:invariants`](./../../package.json) — script de guardrails de Camada 0.
- [ADR-004](./ADR-004-local-first-dexie-pwa-itp.md) — persistência Local-First.
- [ADR-005](./ADR-005-decimal-precision-civil-dates.md) — aritmética decimal e Civil Dates.
- [ADR-009](./ADR-009-mcp-local-stdio.md) — servidor MCP local `stdio`.
