import Link from 'next/link';
import { Bot, ChevronRight, Lock, ShieldAlert } from 'lucide-react';

import { HelpTutorialPage } from '@/components/help/HelpTutorialPage';
import { Badge } from '@/components/ui/badge';

export default function AjudaPage() {
  return (
    <div className="mx-auto w-full max-w-5xl py-6 px-4 md:px-8">
      <HelpTutorialPage />

      {/* v1.2d — Encrypted Backup & Opt-in Internal Chat (Layer 4) */}
      <section
        aria-labelledby="seguranca-ia-v12d-heading"
        className="mt-12 space-y-5 border-t border-border-subtle pt-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="seguranca-ia-v12d-heading"
            className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
          >
            3. Backup Criptografado &amp; Chat Interno de IA
          </h2>
          <Badge variant="outline" className="text-xs">
            Novidades v1.2d
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* Card 1 — Encrypted backup (.aportelab.enc) */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Lock aria-hidden="true" className="size-4" />
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  .aportelab.enc
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Como usar o Backup Criptografado
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Use quando a cópia de segurança vai morar{' '}
                <strong>fora do seu navegador</strong> (nuvem pessoal, pendrive
                ou outro dispositivo): o arquivo exportado é criptografado no
                seu próprio navegador com{' '}
                <strong>PBKDF2-SHA256 (600.000 iterações)</strong> +{' '}
                <strong>AES-256-GCM</strong>, via Web Crypto API nativa, sem
                nenhuma biblioteca externa. O backup interno já assinado com
                SHA-256 (schemaVersion 4) é preservado intacto dentro do
                envelope criptografado.
              </p>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>
                  Abra{' '}
                  <Link
                    href="/lancamentos?tab=settings"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Configurações &amp; Backup
                  </Link>{' '}
                  em{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                    /lancamentos?tab=settings
                  </code>
                  .
                </li>
                <li>
                  Exporte a versão criptografada{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                    .aportelab.enc
                  </code>{' '}
                  e defina uma senha com no mínimo 8 caracteres.
                </li>
                <li>
                  Para restaurar, importe o arquivo{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                    .aportelab.enc
                  </code>{' '}
                  e digite a mesma senha — tudo acontece localmente, sem enviar
                  nada a servidores.
                </li>
              </ol>
              <div
                role="note"
                className="rounded-lg border border-negative/30 bg-negative-bg p-3 text-xs leading-relaxed text-negative"
              >
                <div className="flex items-center gap-1.5 font-medium">
                  <ShieldAlert aria-hidden="true" className="size-3.5" />
                  A senha não tem recuperação
                </div>
                <p className="mt-1">
                  Ela nunca é salva em lugar nenhum. Se você esquecer a senha, o
                  arquivo é irrecuperável — guarde-a com o mesmo cuidado de uma
                  senha bancária.
                </p>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                <strong className="text-foreground">
                  Não confunda com o Bloqueio de Tela Opcional (PIN):
                </strong>{' '}
                o PIN apenas oculta a interface no navegador (hash local). Já o{' '}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                  .aportelab.enc
                </code>{' '}
                protege o <em>conteúdo do arquivo</em> em repouso — os dois
                mecanismos são complementares, nunca equivalentes.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-border-subtle/60 pt-3 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/lancamentos?tab=settings"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Configurações &amp; Backup{' '}
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Card 2 — Local Ollama / BYOK chat in /ia */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Bot aria-hidden="true" className="size-4" />
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Camada 4 opt-in
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Como conectar o Ollama local ou BYOK em /ia
              </h3>
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>
                  Instale o <strong>Ollama</strong> e libere a origem do app no
                  CORS (sem isso o navegador bloqueia a conexão):
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-muted/60 p-3 text-xs leading-relaxed text-foreground">
                    <code>
                      {
                        'OLLAMA_ORIGINS="https://aportelab.vercel.app,http://localhost:3000" ollama serve'
                      }
                    </code>
                  </pre>
                </li>
                <li>
                  Na{' '}
                  <Link
                    href="/ia"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Central de IA
                  </Link>
                  , escolha o provedor <strong>Ollama Local</strong> (
                  <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                    http://localhost:11434
                  </code>
                  ): R$ 0, zero nuvem e sem chave de API. O teste de conexão
                  avisa se o CORS estiver incorreto.
                </li>
                <li>
                  Prefere a nuvem sua? Conecte um provedor{' '}
                  <strong>BYOK</strong> (OpenAI-compatible ou Gemini). A chave
                  vive <strong>somente na RAM desta aba</strong>: nunca vai para{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                    localStorage
                  </code>
                  , IndexedDB, URL ou logs, e é descartada ao recarregar a
                  página. No Gemini ela trafega pelo header{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                    x-goog-api-key
                  </code>
                  , nunca na URL.
                </li>
              </ol>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Modo Zen profundo:</strong>{' '}
                o chat força{' '}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                  privacyMode: relative_only
                </code>{' '}
                — nenhum valor em R$ ou US$ sai do dispositivo, apenas pesos,
                desvios e percentuais relativos.
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Revisão humana obrigatória
                (HITL):</strong> o chat nunca escreve na sua carteira. Toda
                proposta vira um <strong>Action Patch</strong> para revisão no
                painel de diff, com Undo imediato antes de qualquer alteração
                ser aplicada.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-border-subtle/60 pt-3 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/ia"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Central de IA{' '}
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          Todo o conteúdo tratado nestes fluxos segue o padrão neutro e
          educativo do AporteLab (CVM Res. 19/20): nunca constitui recomendação
          de compra, venda ou garantia de retorno financeiro.
        </p>
      </section>
    </div>
  );
}