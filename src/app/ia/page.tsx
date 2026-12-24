'use client';

import { Bot, ShieldCheck } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { ActionPatchPanel } from '@/components/ai/ActionPatchPanel';
import { AiResourcesPanel } from '@/components/ai/AiResourcesPanel';
import { ContextPackPanel } from '@/components/ai/ContextPackPanel';
import { LocalFileSyncPanel } from '@/components/ai/LocalFileSyncPanel';
import { Badge } from '@/components/ui/badge';

export default function IaPage() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;

  if (portfolio.isLoading && !state) {
    return (
      <div
        data-testid="ia-loading"
        className="mx-auto flex w-full max-w-5xl flex-col gap-4"
      >
        <div className="h-9 w-56 animate-pulse rounded-lg bg-muted" />
        <div className="h-64 animate-pulse rounded-xl border border-border-subtle bg-surface" />
        <div className="h-64 animate-pulse rounded-xl border border-border-subtle bg-surface" />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <div
          role="alert"
          className="rounded-xl border border-negative/30 bg-negative-bg p-4 text-sm text-negative"
        >
          Não foi possível carregar a carteira para a Central de IA.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4" data-testid="ia-page">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Bot aria-hidden="true" className="size-5" />
            </span>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Central de IA
            </h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Exporte contexto para sua IA, revise propostas de Action Patch com
            human-in-the-loop, compartilhe um arquivo local opcional e acesse
            schemas e prompts prontos.
          </p>
        </div>
        <Badge variant="positive" className="gap-1">
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          Human-in-the-loop
        </Badge>
      </header>

      <ContextPackPanel />
      <ActionPatchPanel />
      <LocalFileSyncPanel />
      <AiResourcesPanel />
    </div>
  );
}
