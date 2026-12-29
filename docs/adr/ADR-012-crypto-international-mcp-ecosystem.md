# ADR-012: Cripto & Internacional — Fontes Multi-Mercado, Precisão de 8 Casas, Conversão Cambial e Ecossistema MCP Aberto

- **Status:** Aceito
- **Data:** 2026-12-29
- **Escopo:** `v1.2c` (`src/lib/market/`, `src/app/api/market/`, `src/lib/finance/tax.ts`, `packages/aportelab-mcp/`, `scripts/sync_obsidian.py`, `src/lib/domain/glossary.ts`)

## Contexto

A `v1.2b` consolidou importação B3 `.xlsx`, Renda Fixa com Marcação na Curva e Fundos CVM, mas a carteira ainda não enxergava dois domínios patrimoniais inteiros:

1. **Criptoativos:** frações com até 8 casas decimais (ex.: `0.00250000`), três venues de custódia (`BR_EXCHANGE`, `FOREIGN_EXCHANGE`, `SELF_CUSTODY`) e dois domínios fiscais distintos (DARF 4600 no Brasil vs. Lei 14.754/2023 no exterior).
2. **Ativos internacionais (EUA):** lançamentos em `USD`, conversão cambial `USD/BRL`, retenção de 30% sobre dividendos na fonte norte-americana e apuração anual de 15% de ganhos de capital pela Lei 14.754/2023.
3. **Fontes de dados multi-mercado:** B3, mercado norte-americano e cripto exigem provedores diferentes, sem quebrar a política estrita de zero scraping (ADR-002) nem o custo zero de infraestrutura.
4. **MCP offline:** o servidor MCP local (`packages/aportelab-mcp`, ADR-009) lia apenas o backup; agentes precisavam de um caminho offline e auditável para injetar cotações/macro sem chamadas de rede a partir do processo local, compondo-se com MCPs abertos de terceiros.

## Decisão

### 1. Fontes multi-mercado por domínio — CoinGecko Demo API (cripto) + Yahoo Finance (fallback/exterior)

- **Cripto (Plano A):** **CoinGecko API pública (Demo)** para cotações de criptoativos — sem chave paga, dentro do orçamento gratuito, com degradação graciosa para snapshot/cache quando houver rate-limit.
- **Cripto (Plano B) e Exterior EUA (Plano A):** **`yahoo-finance2` v4** — universo EUA (`AAPL`, `VOO`, `QQQ`, `MSFT`…) via sufixo de listagem norte-americana e cripto como fallback quando a CoinGecko não responder.
- **Multi-mercado por rota:** o parâmetro `?market=B3|US|CRYPTO` segrega a consulta por domínio, preservando allowlists fechadas, `AbortSignal.timeout(5000)` e cache Edge por mercado — um mercado degradado nunca derruba os demais.
- **Zero scraping (ADR-002):** nenhuma raspagem de corretoras/exchanges; apenas APIs públicas oficiais e bibliotecas públicas com cascata Plano A → Plano B → snapshot em cache.

### 2. Precisão de 8 casas decimais para criptoativos

- Quantidades `CRYPTO` admitem **até 8 casas decimais**, armazenadas como `DecimalString` (precisão `20`, `ROUND_HALF_UP` — ADR-005), nunca `float64`.
- Exibição: até 8 casas, **sem zeros à direita**; inteiros sem casas decimais (`2`, não `2.00000000`). O mesmo formato é aplicado pelo sync Obsidian (`format_crypto_qty`).
- Ordens, preço médio fiscal e custo de aquisição seguem a máquina de estados exata existente; frações não são arredondadas para inteiros em nenhuma etapa.

### 3. Moeda nativa, custódia e conversão USD → BRL

- Cada ativo declara `currency` (`BRL` | `USD`) e `custodyJurisdiction` (`BR_EXCHANGE` | `FOREIGN_EXCHANGE` | `SELF_CUSTODY`); o snapshot de mercado carrega `fxUsdBrl` por cotação e a macro oficial (PTAX/taxa de referência) para conversão.
- Ativos `INTERNATIONAL` são avaliados na **moeda nativa** (`nativePrice`/`nativeCurrentValue` em USD) e convertidos para BRL pela taxa cambial registrada no evento/snapshot, com a taxa utilizada exposta de forma auditável (`fxRateUsed`).
- A retenção norte-americana de **30% sobre dividendos** é registrada como fato realizado no ato do crédito (valor líquido), em domínio separado do ganho de capital anual.

### 4. Segregação fiscal IRPF — 4 domínios isolados

| Domínio | Âmbito | Código / Regime | Regra central |
| :--- | :--- | :--- | :--- |
| `B3_DARF_6015` | Ações, FIIs, ETFs B3, BDRs, Day Trade | DARF 6015 mensal | Swing 15% / Day Trade 20% / FII 20%, isenção swing de R$ 20 mil/mês |
| `WITHHELD_SOURCE` | Renda Fixa e Fundos | IRRF na fonte / come-cotas | Retido pela instituição; **nunca** entra no 6015 |
| `CRYPTO_BR_4600` | Cripto em corretora BR / autocustódia | DARF 4600 mensal | Isenção de R$ 35 mil/mês em alienações; alíquota inicial de 15% sobre o ganho |
| `OFFSHORE_ANNUAL_15` | Exterior (EUA) e cripto em corretora estrangeira | Lei 14.754/2023 anual | 15% anual, sem isenção mensal, compensação restrita ao domínio |

- A regra de custódia decide o domínio cripto: `BR_EXCHANGE`/`SELF_CUSTODY` → `CRYPTO_BR_4600`; `FOREIGN_EXCHANGE` → `OFFSHORE_ANNUAL_15`. Perdas nunca cruzam domínios.
- Dividendos EUA: os 30% retidos na fonte são custo registrado no crédito; o ganho de capital posterior segue a apuração anual de 15% — dois fatos geradores, dois registros, nenhuma dupla contagem.

### 5. MCP `--market` — snapshot offline + composição com MCPs abertos

- Novo modo offline do `aportelab-mcp` (ADR-009): `--market <snapshot.json>` ou `APORTELAB_MARKET_FILE` carrega um `MarketContext` JSON (objeto com o registro `quotes`) e o injeta nas tools `evaluate_portfolio`/`simulate_rebalance`/`propose_action_patch` e nos 4 Resources — inclusive em `--file` mode, sem nenhuma chamada de rede.
- **Fail-fast estrito:** valor ausente ou iniciado por `-` (flag consumida como caminho) é rejeitado; arquivo inexistente, JSON inválido ou snapshot incompatível (sem `quotes`, preço não positivo/não decimal) aborta a inicialização com erro claro no `stderr` — nunca degrada silenciosamente para outro snapshot.
- **Composição aberta:** o snapshot é um contrato público simples; agentes podem montá-lo a partir de MCPs abertos como **Dados B3 MCP** (B3), **CoinGecko MCP** (cripto) e **Yahoo Finance MCP** (EUA/B3), mantendo o `aportelab-mcp` como camada de leitura local, somente-leitura e sem rede.
- **Zen Mode monotônico:** com `--zen` (ou `APORTELAB_ZEN_MODE=1`), o MCP omite valores absolutos e redige textos em `R$` **e** `US$` — incluindo posições `CRYPTO`/`INTERNATIONAL`, notas de metas e motivos de simulação/patch. O sync Obsidian `--zen` segue a mesma regra (zero `R$`/`US$` de patrimônio, valor ou quantidade), exibindo apenas metadados de classificação (moeda/custódia).

### 6. Invariantes preservadas

- `SCHEMA_VERSION` permanece `4`; schemas públicos v1–v4 congelados (nenhuma edição em `public/schemas/*`).
- **Zero dependências novas** na raiz e em `packages/aportelab-mcp/package.json` nesta entrega de docs/integrações.
- `packages/aportelab-mcp/**` nunca emite no `stdout` (JSON-RPC `stdio`): todo log vai para `stderr`.
- Copy 100% neutro-matemática (CVM Res. 19/20): nenhuma recomendação de compra/venda, nenhuma promessa de rentabilidade.

## Consequências

- **Positivas:** cripto e exterior ganham fonte oficial por domínio com fallback determinístico; frações de 8 casas são exatas de ponta a ponta (ordem → PM → Obsidian); agentes de IA avaliam qualquer classe offline via um snapshot auditável, compondo MCPs abertos sem acoplar o núcleo financeiro a nenhum provedor.
- **Conformidade:** segregação fiscal em 4 domínios impede contaminação entre DARF 6015/4600, retenção na fonte e apuração anual; Zen Mode fecha o último vetor de vazamento em USD.
- **Observações:** a conversão cambial usa a taxa registrada no snapshot/evento (`fxUsdBrl`/PTAX de referência); divergências de taxa entre o registro e a declaração anual devem ser reconciliadas nos informes oficiais da corretora.
