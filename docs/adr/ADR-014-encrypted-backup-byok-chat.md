# ADR-014: Backup Criptografado (`.aportelab.enc`) e Chat Interno Opt-in (BYOK / Ollama Local)

## Status

Accepted

## Contexto

O ciclo `v1.2` chega ao fechamento com duas demandas explicitamente adiadas no roadmap:

1. **Confidencialidade real em repouso para o arquivo de backup exportado.** O backup JSON assinado com SHA-256 (ADR-004/ADR-008) garante *integridade* e *versionamento* (`schemaVersion: 4`), mas o arquivo em si é legível por qualquer pessoa com acesso a ele (nuvem pessoal, pendrive, outro dispositivo). O Bloqueio de Tela Opcional (`<LocalLockGate />`, PIN com hash SHA-256 em `localStorage`) apenas oculta a interface dentro do navegador — não protege o arquivo exportado.
2. **Entrega da Camada 4 do protocolo de IA (ADR-007):** chat interno opt-in em `/ia` com a própria chave de API do usuário (BYOK) ou com um Ollama local (`http://localhost:11434`), sem custo de infraestrutura, sem violar Local-First, HITL ou Modo Zen.

Este ADR registra as decisões e os contratos congelados na `v1.2d` — [`backup-crypto-contracts.ts`](./../../src/lib/storage/backup-crypto-contracts.ts) e [`byok-chat-contracts.ts`](./../../src/lib/ai/byok-chat-contracts.ts) — que constituem a base tipada da implementação da release (seams typed em [`backup-crypto.ts`](./../../src/lib/storage/backup-crypto.ts) e [`byok-chat-client.ts`](./../../src/lib/ai/byok-chat-client.ts)).

## Decisão

### 1. Backup Criptografado (`.aportelab.enc`)

- **Zero dependências externas:** criptografia 100% sobre a Web Crypto API nativa do navegador (`crypto.subtle` / `crypto.getRandomValues`). Nenhum pacote novo no bundle; custo de infraestrutura permanece R$ 0/mês.
- **Derivação de chave:** `PBKDF2` com `SHA-256` e `600.000` iterações (`PBKDF2_ITERATIONS`), `salt` aleatório de `16` bytes (`ENCRYPTED_BACKUP_SALT_BYTES`) e senha com comprimento mínimo de `8` caracteres (`MIN_PASSPHRASE_LENGTH`).
- **Cifra:** `AES-256-GCM` com `iv` aleatório de `12` bytes (`ENCRYPTED_BACKUP_IV_BYTES`) gerado via `crypto.getRandomValues`.
- **Envelope JSON versionado:** `format: "aportelab.encrypted-backup"` (`ENCRYPTED_BACKUP_FORMAT`), `version: 1` (`ENCRYPTED_BACKUP_VERSION`), com `kdf` (`algorithm`, `hash`, `iterations`, `saltBase64`), `cipher` (`algorithm`, `ivBase64`), `ciphertextBase64` e `createdAt`. O envelope envolve o `BackupEnvelope` já assinado com `checksumSha256` — o `schemaVersion: 4` do backup interno é preservado **intacto**: a criptografia protege o backup, não o substitui.
- **Senha jamais persistida:** não é gravada em `localStorage`, `sessionStorage`, `IndexedDB`, cookies, URL, logs ou rede. **Sem recuperação:** perdida a senha, o arquivo é irrecuperável por design (não existe backdoor nem chave mestra).
- **Erros determinísticos** via `EncryptedBackupError`: `INVALID_ENVELOPE`, `WRONG_PASSPHRASE_OR_CORRUPTED`, `WEAK_PASSPHRASE`, `UNSUPPORTED_VERSION`, `CRYPTO_UNAVAILABLE`.
- **Distinção honesta (documentada na UI, no glossário e no `/ajuda`):** o **Bloqueio de Tela Opcional** é um PIN local no navegador (hash SHA-256 em `localStorage`, nunca bloqueia `/?demo=1`) que apenas esconde a interface; o `.aportelab.enc` oferece **confidencialidade real em repouso do arquivo**. São mecanismos complementares, jamais equivalentes.

### 2. Chat Interno BYOK / Ollama Local (Camada 4 opt-in em `/ia`)

- **Três provedores** (`ByokProviderId`):
  - `ollama` — local, endpoint padrão `http://localhost:11434` (`DEFAULT_OLLAMA_ENDPOINT`): R$ 0, zero nuvem, sem chave de API.
  - `openai_compatible` — BYOK, endpoint padrão `https://api.openai.com/v1` (`DEFAULT_OPENAI_COMPATIBLE_ENDPOINT`).
  - `gemini` — BYOK com a chave enviada exclusivamente pelo header `x-goog-api-key`, **nunca** como `?key=` na URL (evita vazamento por histórico, logs de proxy e referenciadores).
- **`apiKey` somente em RAM:** vive exclusivamente no estado React da aba; nunca é persistida em `localStorage`, `sessionStorage`, `IndexedDB`, cookies, URL ou logs, e é descartada ao recarregar a página. Ollama não exige chave.
- **HITL absoluto:** o chat **nunca escreve no IndexedDB**. Toda proposta retorna como `extractedPatchJson` (`ByokChatResponse`) e vira um `Action Patch` v4 (24 operações fechadas) enviado para revisão humana no `ActionPatchPanel` / `PatchDiffModal` — simulação dry-run em clone imutável, diff visual com seleção individual, commit atômico e Undo imediato.
- **Modo Zen profundo:** o chat força `privacyMode: 'relative_only'` (`ContextPackPrivacyMode`) automaticamente para que o `Context Pack` jamais envie valores absolutos em `R$`/`US$` ou quantidades; o histórico visível e mensagens livres passam por `redactMoneyText` (prefixos `R$`, `US$` e `cotas`), e recomenda-se ao usuário evitar digitar valores manuais sem prefixo monetário no prompt livre.
- **Trade-off de CSP (`next.config.ts`):** como a navegação SPA do Next.js App Router preserva o header CSP da carga inicial, `connect-src` foi ajustado para `'self' http://localhost:* http://127.0.0.1:* https:` para permitir conexões diretas ao Ollama local e a provedores BYOK HTTPS sem proxy server-side. Esse trade-off é mitigado por validação estrita de endpoint em `byok-chat-client.ts`, ausência de `dangerouslySetInnerHTML`/`eval` e política HITL/RAM-only; endurecimentos futuros incluem nonces em `script-src`.
- **Diagnóstico de conexão:** `OllamaConnectionResult` (`ok`, `models`, `error`, `isCorsError`) permite à UI detectar bloqueio de CORS e orientar o usuário a configurar `OLLAMA_ORIGINS` (ex.: `OLLAMA_ORIGINS="https://aportelab.vercel.app,http://localhost:3000" ollama serve`).
- **Compliance CVM Res. 19/20:** respostas neutras e estritamente educativas; o chat não emite recomendações de compra/venda nem promessas de retorno, e qualquer alteração patrimonial depende de aprovação humana explícita.

## Consequências

- **Positivo:** confidencialidade real em repouso para backups exportados sem custo de infraestrutura (Vercel Hobby, R$ 0/mês) e sem novas dependências npm; chaves de IA pertencem e ficam com o usuário (sem billing central nem vendor lock-in); o mesmo pipeline HITL/Diff/Undo do `Action Patch` protege a carteira; Modo Zen e compliance CVM Res. 19/20 preservados integralmente.
- **Negativo / Trade-offs:** esquecer a senha do `.aportelab.enc` implica **perda irreversível** do arquivo (sem recuperação por design); o Ollama hospedado junto com o app exige configuração de CORS via `OLLAMA_ORIGINS`; provedores BYOK cobram o usuário diretamente nas tarifas do próprio provedor; as 600.000 iterações do PBKDF2 adicionam latência deliberada (aceitável para exportação/importação pontual) ao cifrar/decifrar.
- **Neutro:** não altera os contratos públicos do backup JSON nem do `Action Patch` (`v4` ativo, `v1`–`v3` congelados); o chat é opt-in e não muda o comportamento padrão de `/ia`; schemas congelados permanecem intocados.

## Referências

- [`AGENTS.md`](./../../AGENTS.md) — contexto de engenharia e invariantes não-negociáveis.
- [ADR-004](./ADR-004-local-first-dexie-pwa-itp.md) — persistência Local-First e backup assinado SHA-256.
- [ADR-007](./ADR-007-ai-agent-interoperability.md) — protocolo aberto de IA em 4 camadas (Camada 4 planejada aqui entregue).
- [ADR-013](./ADR-013-layer0-guardrails-modularization.md) — guardrails determinísticos da Camada 0.
- Contratos congelados `v1.2d`: [`backup-crypto-contracts.ts`](./../../src/lib/storage/backup-crypto-contracts.ts) e [`byok-chat-contracts.ts`](./../../src/lib/ai/byok-chat-contracts.ts).
- Seams typed da implementação: [`backup-crypto.ts`](./../../src/lib/storage/backup-crypto.ts) e [`byok-chat-client.ts`](./../../src/lib/ai/byok-chat-client.ts).