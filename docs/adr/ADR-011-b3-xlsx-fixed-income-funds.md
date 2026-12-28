# ADR-011: Importação B3 `.xlsx`, Renda Fixa com Marcação na Curva e Fundos CVM

- **Status:** Aceito
- **Data:** 2026-12-28
- **Escopo:** `v1.2b` (`src/lib/market/`, `src/app/api/market/`, `scripts/etl/`, `src/lib/finance/`, `src/lib/storage/`, `scripts/sync_obsidian.py`)

## Contexto

A consolidação da `v1.2a` (Schema v4, Planejamento Mensal, Blindagem Fiscal Multi-Classe IRPF 2026) preparou a base estrutural — `AssetClass` (`FIXED_INCOME`, `FUND`), `fixedIncomeSpec`, `fundSpec`, `CorporateActionType` (`COME_COTAS`) e o isolamento taxário do `WITHHELD_SOURCE` — mas ainda não entregava:

1. **Importador de planilhas da B3 (`.xlsx`):** usuários precisavam manter a posição de renda fixa/fundos manualmente em `/lancamentos`, sem caminho estruturado para consumir os exports oficiais da Área do Investidor da B3 (Negociação e Movimentação).
2. **Marcação na Curva / PU oficial:** `FIXED_INCOME` e `Tesouro Direto` precisavam de referência de mercado (PU de compra e venda, taxa de retorno e vencimento) calculada a partir de dados oficiais, não de cotações de ações.
3. **Consulta de cotas de fundos na CVM:** `FUND` precisava de uma fonte oficial (cotação diária `inf_diario_fi_YYYYMM.zip`) para conferir a cota de um fundo pelo CNPJ, sem depender de scraping ou de terceiros.
4. **Séries macro diárias reais:** a curva diária da carteira precisava de CDI real (BCB SGS série `12`), IPCA (série `433` com fallback IBGE) e IBOV (Yahoo `^BVSP`) em vez de proxies.
5. **Modelagem determinística de `COME_COTAS`:** o imposto retido sobre fundos antecipa a fonte semestral sem gerar `DARF 6015` nem contaminar o preço médio fiscal.

## Decisão

### 1. Importação B3 `.xlsx` — `read-excel-file` (0 CVEs, browser + Node)

- **Escolha:** `read-excel-file@^9` (browser + Node) em vez de `xlsx`/`exceljs`.
  - `xlsx` (SheetJS) apresenta histórico de CVEs e pegada de pacote externa sem trava de auditoria curta; `exceljs` é pesado e não é otimizado para leitura streaming navegação-first.
  - `read-excel-file` é moderno, maintido, suporta browser e Node, e tem cadeia de auditoria limpa (0 CVEs no momento da adoção).
- **Proteção:** a importação lê o `.xlsx` 100% no navegador (ou no Node local do ETL); o arquivo nunca é enviado a servidor. Aplicação de filtros de vulnerabilidades em célula (**Formula Injection** / escape de prefixo `=`, `+`, `-`, `@` em células de texto externas) e deduplicação determinística por chave `(assetClass, ticker/cnpj, side, qty, date)` — uma mesma linha repetida no export não gera ordens duplicadas.
- **Alvo:** `/lancamentos?tab=import` (help/docs antecipados); nada sai do navegador nesta v1.2b.

### 2. ETL Tesouro Transparente CSV → `data/tesouro-direto.json` + seed offline

- **ETL:** `scripts/etl/fetch-tesouro-direto.ts` baixa o CSV oficial `precotaxatesourodireto.csv` (Tesouro Transparente, dataset `df56aa42-484a-4a59-8184-7676580c81e3`), deduplica por `(Tipo Título, Data Vencimento)` mantendo a maior `referenceDate`, e escreve `data/tesouro-direto.json` (com `stale` dinâmico e degradação graciosa).
- **Seed offline:** rota `/api/market/fixed-income` faz CDN → fallback para um seed estático offline de 5 registros (`TESOURO_SELIC_2029`, `TESOURO_IPCA_MAIS_2035`, `TESOURO_PREFIXADO_2029`, `TESOURO_RENDA_MAIS_APOSENTADORIA_EXTRA_2045`, `TESOURO_EDUCA_MAIS_2035`) — todos marcados `isStale: true` para nunca mascarar degradação.
- **Marcação na curva:** o `PU` (preço unitário) de compra/venda é apresentado apenas como referência matemática de mercado (`isStale` exposto), nunca como recomendação de compra/venda.

### 3. Consulta de cotas de fundos CVM por CNPJ (`inf_diario_fi_YYYYMM.zip`)

- **Fonte:** `dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS/inf_diario_fi_YYYYMM.zip` (dados abertos CVM), parseado em memória via `node:zlib` (`inflateRawSync`).
- **Filtragem:** `CNPJ_FUNDO` e `CNPJ_FUNDO_CLASSE` (regex de 14 dígitos), CSV `latin1` com separador `;`, candidatos mês corrente e mês anterior (sem dependência de ZIP externo).
- **Degradação graciosa:** falha de download/parse retorna `{ records: {}, freshness: { isStale: true } }` — nunca retorna 500.

### 4. Séries macro diárias BCB SGS + Yahoo (`/api/market/macro/[series]`)

- **Alvo:** `cdi` → BCB SGS série `12` (CDI diário anualizado); `ipca` → BCB série `433` com fallback IBGE (`IBGE SIDRA`); `ibov` → Yahoo `^BVSP`.
- **Caching:** Edge CDN com degradação SEC (`stale-while-revalidate`), mesmo padrão da `v1.1a`.
- **Uso:** alimenta a curva diária/TWR real da carteira e o controle de desvio de peso sem depender de proxies.

### 5. Modelagem determinística de `COME_COTAS` (`src/lib/finance/position.ts`)

- **Regra:** evento corporativo `COME_COTAS` (fator `factor` ∈ `(0, 1]`) reduz `qty` (`qty *= factor`) e reajusta `averagePrice = fiscalCostBasis / qty` — preservando `fiscalCostBasis` e `netExternalCostBasis` **intactos**.
- **Isolamento:** o come-cotas **não** realiza ganho/prejuízo em `DARF 6015` (tábua de bolsa) — a retenção é semestral, na fonte, e não altera a base de custo fiscal. `tax.ts` line ~877 exclui `SPLIT`, `REVERSE_SPLIT` e `COME_COTAS` de qualquer apuração de `DARF 6015`.
- **Failsafe:** `factor <= 0` ou `> 1` lança `RangeError` com a identidade do evento.

## Consequências

- **Positivas:** `FIXED_INCOME` e `FUND` têm fonte de dados oficial com degradação visível e determinística; a importação `.xlsx` fica preparada para a `v1.2b` sem violar a política de zero-scraping (ADR-002); a curva diária da carteira passa a usar séries reais de mercado.
- **Compliance:** toda copy é neutro-matemático (CVM Res. 19/20) — sem “COMPRE/VENDA”, sem promessa de rentabilidade, com PR/P/VP/Marcação-na-Curva apresentados apenas como referência de mercado.
- **Observações:** `/lancamentos?tab=import` e a leitura real de `.xlsx` permanecem fora desta v1.2b (help/docs antecipados); qualquer implementação futura deve preservar a entrega deste ADR (zero CVEs, anti-Formula-Injection, deduplicação determinística).
