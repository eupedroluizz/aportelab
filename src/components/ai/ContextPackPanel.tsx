'use client';

import * as React from 'react';
import { Copy, Download, EyeOff, FileCode2, FileText, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useZenMode } from '@/hooks/useZenMode';
import { generateContextPack } from '@/lib/ai/context-pack';
import { copyTextToClipboard, downloadTextFile } from '@/components/ai/utils';

type ContextFormat = 'markdown' | 'json';
type PrivacyMode = 'full' | 'relative_only';
type PackScope = 'investments_only' | 'piggy_banks_only' | 'full';

export function ContextPackPanel() {
  const { portfolio, market, evaluation } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const [format, setFormat] = React.useState<ContextFormat>('markdown');
  const [privacyMode, setPrivacyMode] = React.useState<PrivacyMode>(() =>
    zenMode ? 'relative_only' : 'full',
  );
  const [packScope, setPackScope] = React.useState<PackScope>('investments_only');

  const effectivePrivacy: PrivacyMode = zenMode ? 'relative_only' : privacyMode;

  const result = React.useMemo(() => {
    if (!state) return null;
    try {
      return generateContextPack(state, {
        format,
        privacyMode: effectivePrivacy,
        packScope,
        market: market.context,
        evaluation: evaluation ?? undefined,
      });
    } catch {
      return null;
    }
  }, [state, format, effectivePrivacy, packScope, market.context, evaluation]);

  if (!state) return null;

  const content = result?.content ?? '';

  async function handleCopy() {
    const copied = await copyTextToClipboard(content);
    if (copied) {
      toast.success('Context Pack copiado para a área de transferência.');
    } else {
      toast.error('Não foi possível copiar o Context Pack.');
    }
  }

  function handleDownload() {
    const filename =
      format === 'json'
        ? `aportelab-context-pack-${packScope}.json`
        : `aportelab-context-pack-${packScope}.md`;
    const mime = format === 'json' ? 'application/json' : 'text/markdown';
    const ok = downloadTextFile(filename, content, mime);
    if (ok) {
      toast.success('Download do Context Pack iniciado.');
    } else {
      toast.error('Não foi possível baixar o Context Pack.');
    }
  }

  return (
    <section
      aria-labelledby="context-pack-title"
      data-testid="ai-context-pack-panel"
      className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <FileText aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2
              id="context-pack-title"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              1. Exportar Contexto para sua IA
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Gere o Context Pack para colar em qualquer chat ou baixar em JSON.
              Nenhum dado sai do navegador até você copiar ou baixar.
            </p>
          </div>
        </div>
        <Badge variant="outline">Dados locais</Badge>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Privacidade</p>
          <div
            role="group"
            aria-label="Privacidade do Context Pack"
            className="mt-1.5 flex flex-wrap gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={effectivePrivacy === 'full' ? 'default' : 'outline'}
              aria-pressed={effectivePrivacy === 'full'}
              disabled={zenMode}
              data-testid="ai-privacy-full-btn"
              onClick={() => setPrivacyMode('full')}
            >
              Modo Completo (R$)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={effectivePrivacy === 'relative_only' ? 'default' : 'outline'}
              aria-pressed={effectivePrivacy === 'relative_only'}
              data-testid="ai-privacy-relative-btn"
              onClick={() => setPrivacyMode('relative_only')}
            >
              Modo Relativo / Zen (%)
            </Button>
          </div>
          {zenMode ? (
            <p
              data-testid="ai-zen-privacy-note"
              className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <EyeOff aria-hidden="true" className="size-3.5" />
              Zen Mode ativo: usando automaticamente o modo relativo, sem valores
              absolutos nem quantidades.
            </p>
          ) : null}
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">Escopo</p>
          <div
            role="group"
            aria-label="Escopo do Context Pack"
            className="mt-1.5 flex flex-wrap gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={packScope === 'investments_only' ? 'default' : 'outline'}
              aria-pressed={packScope === 'investments_only'}
              data-testid="ai-scope-investments-btn"
              onClick={() => setPackScope('investments_only')}
            >
              Somente Investimentos
            </Button>
            <Button
              type="button"
              size="sm"
              variant={packScope === 'piggy_banks_only' ? 'default' : 'outline'}
              aria-pressed={packScope === 'piggy_banks_only'}
              data-testid="ai-scope-piggy-banks-btn"
              onClick={() => setPackScope('piggy_banks_only')}
            >
              Somente Cofrinhos
            </Button>
            <Button
              type="button"
              size="sm"
              variant={packScope === 'full' ? 'default' : 'outline'}
              aria-pressed={packScope === 'full'}
              data-testid="ai-scope-full-btn"
              onClick={() => setPackScope('full')}
            >
              Completo
            </Button>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">Formato</p>
          <div
            role="group"
            aria-label="Formato do Context Pack"
            className="mt-1.5 flex flex-wrap gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={format === 'markdown' ? 'default' : 'outline'}
              aria-pressed={format === 'markdown'}
              data-testid="ai-format-markdown-btn"
              onClick={() => setFormat('markdown')}
            >
              Markdown Executivo
            </Button>
            <Button
              type="button"
              size="sm"
              variant={format === 'json' ? 'default' : 'outline'}
              aria-pressed={format === 'json'}
              data-testid="ai-format-json-btn"
              onClick={() => setFormat('json')}
            >
              JSON Estruturado
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          data-testid="ai-copy-context-btn"
          onClick={() => void handleCopy()}
          disabled={!content}
        >
          <Copy aria-hidden="true" className="size-4" />
          Copiar Contexto
        </Button>
        <Button
          type="button"
          variant="outline"
          data-testid="ai-download-context-btn"
          onClick={handleDownload}
          disabled={!content}
        >
          <Download aria-hidden="true" className="size-4" />
          Baixar Contexto
        </Button>
        <span className="text-xs text-muted-foreground">
          {format === 'json' ? 'JSON v1 estruturado' : 'Markdown executivo'} ·{' '}
          {effectivePrivacy === 'relative_only'
            ? 'sem valores absolutos/quantidades'
            : 'com valores absolutos em R$'}
        </span>
      </div>

      {result && result.warnings.length > 0 ? (
        <ul
          data-testid="ai-context-warnings"
          className="mt-3 space-y-1 rounded-md border border-warning/30 bg-warning-bg px-3 py-2 text-xs text-warning"
        >
          {result.warnings.map((warning) => (
            <li key={warning}>• {warning}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            Pré-visualização ao vivo
          </p>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            {format === 'json' ? (
              <FileCode2 aria-hidden="true" className="size-3.5" />
            ) : (
              <FileText aria-hidden="true" className="size-3.5" />
            )}
            <span>Proteção contra prompt injection ativa</span>
            <ShieldCheck aria-hidden="true" className="size-3.5 text-positive" />
          </span>
        </div>
        <pre
          data-testid="ai-context-preview"
          tabIndex={0}
          className="max-h-96 overflow-auto rounded-lg border border-border-subtle bg-background p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words"
        >
          {content || 'Não foi possível gerar o Context Pack.'}
        </pre>
      </div>
    </section>
  );
}

export default ContextPackPanel;