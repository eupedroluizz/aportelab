# Contribuindo com o AporteLab

Obrigado pelo interesse em contribuir com o **AporteLab**! Este projeto segue **Spec-Driven Development (SDD)** com forte rigor em precisão financeira, privacidade *Local-First*, segurança e compliance regulatório (CVM Res. 19/20).

---

## 1. Ambiente & Comandos Obrigatórios

- **Node.js:** `>= 22.0.0` (LTS — exigido por `yahoo-finance2` v4).
- **Instalação limpa:** use sempre `npm ci` (evite alterações acidentais no `package-lock.json`).

```bash
npm ci
npm run check:invariants   # guardrails arquitetônicos de Camada 0 (< 2s)
npm run typecheck        # tsc --noEmit (TypeScript strict + noUncheckedIndexedAccess)
npm run lint             # eslint . (inclui eslint-plugin-jsx-a11y)
npm run test             # vitest (unidade: domínio, finanças, storage, IA, mercado, UI)
(cd packages/aportelab-mcp && npm test)   # testes do servidor MCP (packages/aportelab-mcp)
npm run test:coverage    # vitest run --coverage (>= 90% obrigatório em src/lib/finance/**)
cd scripts && python -m unittest discover -s __tests__  # testes Python unittest (scripts/__tests__)
npm run e2e              # playwright test (12 specs E2E com /api/market/* mockado)
npm run build            # next build
```

---

## 2. Fluxo Spec-Driven Development (SDD)

1. **Leia antes de codar:** consulte [`AGENTS.md`](./AGENTS.md), os specs técnicos em `.agents/specs/`, as regras em `.agents/rules/` e os ADRs em `docs/adr/`.
2. **Mudança arquitetural exige ADR:** decisões sobre APIs externas, persistência, precisão numérica, protocolo de IA ou segurança devem criar ou atualizar um documento em `docs/adr/`.
3. **Regenere os JSON Schemas quando o domínio mudar:** se um schema Zod exportado em `src/lib/domain/schemas.ts` ou `src/lib/ai/patch-schema.ts` mudar, execute:
   ```bash
   npm run schemas:generate
   ```
   e verifique os arquivos atualizados em `public/schemas/`.

---

## 3. Disciplina de Contratos Congelados

Os arquivos abaixo formam a fronteira de contratos compartilhados entre o motor financeiro, a persistência, as APIs de mercado, o protocolo de IA e a UI:

- `src/lib/domain/constants.ts`
- `src/lib/domain/types.ts`
- `src/lib/domain/schemas.ts`
- `src/lib/finance/contracts.ts`
- `src/lib/market/contracts.ts`
- `src/lib/ai/patch-schema.ts`

Qualquer alteração nesses arquivos deve:
- Manter compatibilidade retroativa com `schemaVersion` (ou adicionar passo de migração testado em `src/lib/storage/migrations.ts`);
- Incluir testes atualizados em `src/lib/domain/__tests__/contracts.test.ts` e nas camadas consumidoras;
- Regenerar `public/schemas/*.json` e revisar `public/llms.txt` caso o contrato de Backup ou Action Patch mude;
- **Schemas `v1`, `v2` e `v3` estão congelados** (`public/schemas/aportelab-v{1,2,3}.schema.json` e `aportelab-patch-v{1,2,3}.schema.json`): nunca edite esses arquivos. Somente o schema `v4` é ativo e passível de regeneração via `npm run schemas:generate`.

---

## 4. Regras de Qualidade do Motor Financeiro

- **Zero `float64` em moeda:** todo cálculo em `src/lib/finance/**` deve usar `decimal.js` (`D(...)`, precisão `20`, `ROUND_HALF_UP`). Nunca use `number` nativo para preços, quantidades, custos, taxas ou impostos.
- **Datas Civis (`CivilDate`):** use strings `"YYYY-MM-DD"` e os helpers de `src/lib/finance/decimal.ts` (imunes a deslocamento UTC). Jamais use `new Date("YYYY-MM-DD")` para agrupar dias ou meses.
- **Cobertura mínima:** o CI exige **>= 90%** de `lines`, `functions`, `branches` e `statements` em `src/lib/finance/**` (configurado em `vitest.config.mts`). Novas fórmulas devem incluir casos de borda e, quando aplicável, propriedades com `fast-check`.
- **Invariantes obrigatórias:** preservar vigência de JCP (`15%` até `2025-12-31`, `17,5%` a partir de `2026-01-01` — LC nº 224/2025), guarda dupla de Graham (`lpa <= 0 || vpa <= 0`), guarda de P/VP (`vp <= 0`), ausência de `Infinity`/`NaN` no Magic Number e invariante anti-duplicação do Desafio (`sum(casas) <= newCashInjected`).

---

## 5. Diretrizes de Copy & Compliance (CVM Res. 19/20)

O AporteLab é uma ferramenta educacional e de controle pessoal — nunca um recomendador de investimentos.

- **Use termos neutros e matemáticos:** *"Abaixo do seu teto"*, *"Acima do seu limite"*, *"Abaixo da meta %"*, *"Modo DCA"*, *"Simulador de Rebalanceamento"*, *"Critério configurado pelo usuário"*.
- **Evite imperativos ou juízos editoriais:** nunca escreva *"COMPRE"*, *"VENDA"*, *"Barato"*, *"Caro"*, *"Oportunidade imperdível"*, *"Ativo recomendado"* ou *"Garantia de retorno"*.
- **Preserve o rodapé permanente:** `<CvmFooter />` e avisos de dados estimados/defasados não devem ser removidos.

---

## 6. Checklist de Privacidade, Segurança e Acessibilidade

Antes de abrir um Pull Request, confirme todos os itens abaixo:

- [ ] **Zero dados pessoais no Git:** nenhum caminho local de máquina, nome pessoal de carteira real, saldos reais, CPFs, CNPJs pessoais ou tokens/chaves de API.
- [ ] **Dados Demo 100% fictícios:** testes e fixtures usam apenas tickers fictícios (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`, `GROW3`, `TECH11` para B3; `CDBDEMO`, `FIMDEMO` para renda fixa/fundos; `BTCDEMO`, `USADEMO` para cripto/exterior) e zero chamadas a `/api/market/*` no Modo Demo.
- [ ] **Zero scraping:** nenhuma requisição a portais protegidos por WAF/Cloudflare ou endpoints privados não-oficiais ([ADR-002](./docs/adr/ADR-002-no-scraping-policy.md)).
- [ ] **Validação estrita & anti-SSRF:** entradas externas validadas com Zod (`z.strictObject`), allowlists fechadas, `new URL()` + `encodeURIComponent()` e `AbortSignal.timeout(5000)`.
- [ ] **Segredos server-side:** tokens como `BRAPI_TOKEN` nunca usam prefixo `NEXT_PUBLIC_` e nunca aparecem em logs.
- [ ] **Zen Mode sem vazamento:** qualquer valor sensível em `R$` ou quantidade possuída renderiza via `<MoneyValue />` (substituição literal no DOM).
- [ ] **Acessibilidade WCAG 2.1 AA:** foco visível, semântica ARIA, contraste nos temas Dark e Light e zero erros no `npm run lint`.

---

## 7. Convenção de Commits

Utilize [Conventional Commits](https://www.conventionalcommits.org/) em inglês ou português claro:

- `feat(finance): ...`
- `fix(market): ...`
- `docs(adr): ...`
- `test(storage): ...`
- `refactor(ui): ...`
- `chore(ci): ...`
