# ADR-010: Schema v4 Unificado, Planejamento Mensal Opt-In e Blindagem Fiscal Multi-Classe IRPF 2026

- **Status:** Aceito
- **Data:** 2026-12-27
- **Escopo:** `v1.2a` (`src/lib/domain/`, `src/lib/storage/`, `src/lib/finance/`, `src/lib/ai/`, `/cofrinhos`, `/impostos`)

## Contexto

Com a consolidação da `v1.1c` (Cofrinhos & Pools de Custódia, Terminal de Performance e MCP Server local), duas necessidades críticas emergiram para o ciclo `v1.2`:

1. **Fluxo Mensal & Cascata de Prioridades (*Waterfall*):** usuários que organizam reservas e compromissos nos Cofrinhos precisavam estruturar fontes de receita, distribuição por prioridade em degraus, despesas sazonais com reajuste programado e verificação antecipada de cobertura (*lead time*), mantendo o módulo 100% **opt-in** para não poluir a experiência de quem usa apenas a carteira de investimentos.
2. **Blindagem Fiscal Multi-Classe (IRPF 2026):** o motor fiscal anterior tratava todas as alienações fora de `FII` e `DAY_TRADE` como `COMMON_SWING` (`DARF 6015`). Com a preparação do schema para `FIXED_INCOME`, `FUND`, `CRYPTO` e `INTERNATIONAL`, manter um único bucket causaria contaminação fiscal ilegal entre domínios tributários incompatíveis (ex.: prejuízo de Cripto ou Renda Fixa abatendo lucro de Ações B3).

## Decisão

1. **Schema `v4` Unificado + Campos Preparatórios (`v1.2b`/`v1.2c`):**
   - `SCHEMA_VERSION = 4` com migração ACID idempotente `v3 -> v4` populando `monthlyPlanning` (`enabled: false`, `defaultWithdrawalDay: 1`, arrays vazios) sem alterar nenhum dado `v1/v2/v3`.
   - Validação de backup (`backup.ts`) aceita `v1 | v2 | v3 | v4`, verificando o checksum SHA-256 **sobre o payload original antes** de executar `applyMigrationPipeline`.
   - Schemas congelados `v1`, `v2` e `v3` em `public/schemas/` permanecem 100% imutáveis; novos artefatos `aportelab-v4.schema.json` e `aportelab-patch-v4.schema.json` são gerados via Zod v4.
   - Campos opcionais preparatórios adicionados em `AssetConfig` (`fixedIncomeSpec`, `fundSpec`, `currency`, `custodyJurisdiction`), `AssetClass` (`'FUND'`), `CorporateActionType` (`'COME_COTAS'`) e `Order`/`DividendEvent` (`currency`, `fxRateToBrl`, `foreignWithholdingTax`).

2. **Motor de Planejamento Mensal Puro (`src/lib/finance/monthly-planner.ts`):**
   - 100% `decimal.js`, sem `float64`, sem React/Dexie/fetch.
   - `computeWaterfallAllocation` garante a invariante estrita `sum(allocations) + unallocatedRemainder === receivedAmount` (e `sum(allocations) === receivedAmount` com degrau `isRemainder`).
   - `auditMonthlyPlan` simula 12 meses a partir dos saldos reais dos cofrinhos e emite diagnósticos objetivos (`DISTRIBUTION_MISMATCH`, `LEAD_TIME_VIOLATION`, `PROJECTED_NEGATIVE_BALANCE`, `ORIGIN_RESTRICTION_VIOLATION`).
   - Isolamento patrimonial preservado: depósitos em `PERSONAL_GOAL` vão para `piggyBankEntries` e nunca contaminam `totalEquity`, `TWR` ou `XIRR` da carteira de investimentos.

3. **Segregação Estrita dos 4 Domínios Fiscais IRPF 2026 (`src/lib/finance/tax.ts`):**
   - **B3 Renda Variável (`DARF 6015`):** `COMMON_SWING` (`STOCK`/`ETF`/`BDR`, isenção R$ 20k/mês apenas `STOCK` sem consumir prejuízo), `DAY_TRADE` (20%, isolado) e `FII` (20%, isolado), mínimo DARF R$ 10,00 acumulável.
   - **Criptoativos no Brasil (`CRYPTO_BR`, `DARF 4600`):** isenção mensal de alienações `<= R$ 35.000/mês`, alíquota `15%`, totalmente isolado do `DARF 6015`.
   - **Exterior & Cripto Offshore (`OFFSHORE_ANNUAL`, Lei nº 14.754/2023):** `INTERNATIONAL` ou `CRYPTO` com `custodyJurisdiction === 'FOREIGN_EXCHANGE'`, apuração anual à alíquota fixa de `15%`, sem isenção de R$ 35k, compensação restrita ao domínio offshore.
   - **Renda Fixa & Fundos (`WITHHELD_SOURCE`):** `FIXED_INCOME` e `FUND` nunca entram no `DARF 6015` nem geram prejuízo compensável com Ações/FIIs.
   - Adicionados `computeBensEDireitos` (posição fiscal em `31/12/YYYY`), `evaluateDividendTaxAlerts` (JCP `17,5%` LC 224/2025 vs `15%` pré-2026 + alerta `> R$ 50.000/mês` por pagadora — Lei 15.270/2025) e `evaluateFullTaxReport`.

4. **Protocolo Action Patch v4 (24 operações) & Context Pack v4:**
   - Adicionadas 4 operações fechadas (`UPSERT_INCOME_SOURCE`, `UPSERT_INCOME_WATERFALL`, `UPSERT_MONTHLY_RULE`, `EXECUTE_MONTHLY_DISTRIBUTION`) com validação de `allowedIncomeKinds`, expansão de `changes[]` no dry-run e `generatedEntryIds` para Undo atômico.
   - `AI Context Pack` inclui resumo de `monthlyPlanning` (`piggy_banks_only`/`full`) e resumo fiscal sintético (`investments_only`/`full`), encapsulando todo texto livre em `<user_data_untrusted>` e zerando qualquer valor em `R$` no modo `relative_only` (Zen Mode).

## Consequências

- **Positivas:** migração transparente para usuários existentes, zero quebra de backups antigos, prevenção estrutural de erros fiscais entre classes de ativos e base pronta para `v1.2b` (Renda Fixa/Tesouro) e `v1.2c` (Exterior/Cripto/Fundos) sem nova quebra de schema.
- **Compliance (CVM Res. 19/20 e Receita Federal):** a tela `/impostos` e todos os relatórios fiscais exibem aviso educativo explícito de que os valores são estimativas matemáticas locais baseadas nos lançamentos do usuário e não substituem contador, corretora ou o programa oficial da Receita Federal.
