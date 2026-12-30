'use client';

import * as React from 'react';
import { Bot, ShieldCheck } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { ActionPatchPanel } from '@/components/ai/ActionPatchPanel';
import { AiResourcesPanel } from '@/components/ai/AiResourcesPanel';
import { ContextPackPanel } from '@/components/ai/ContextPackPanel';
import { LocalFileSyncPanel } from '@/components/ai/LocalFileSyncPanel';
import { AiChatPanel } from '@/components/ai/AiChatPanel';
import { Badge } from '@/components/ui/badge';

export default function IaPage() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;

  // Pending patch JSON from chat
  const [pendingPatchJson, setPendingPatchJson] = React.useState<string | null>(null);
  const actionPatchSectionRef = React.useRef<HTMLDivElement>(null);

  // Handle proposing a patch from the chat
  const handleProposePatch = React.useCallback((patchJson: string) => {
    setPendingPatchJson(patchJson);
    // Scroll to Action Patch section after state update
    setTimeout(() => {
      actionPatchSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 0);
  }, []);

  // Handle when incoming patch is consumed
  const handleIncomingPatchConsumed = React.useCallback(() => {
    setPendingPatchJson(null);
  }, []);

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
            Exporte contexto para sua IA, converse com assistentes BYOK, revise
            propostas de Action Patch com human-in-the-loop, compartilhe um
            arquivo local opcional e acesse schemas e prompts prontos.
          </p>
        </div>
        <Badge variant="positive" className="gap-1">
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          Human-in-the-loop
        </Badge>
      </header>

      {/* Section 1: Export Context Pack */}
      <ContextPackPanel />

      {/* Section 2: AI Chat Panel */}
      <AiChatPanel onProposePatch={handleProposePatch} />

      {/* Section 3: Action Patch Panel (receives patches from chat) */}
      <section
        ref={actionPatchSectionRef}
        id="action-patch-section"
        aria-labelledby="action-patch-title"
        data-testid="ai-action-patch-panel-container"
      >
        <ActionPatchPanel
          incomingPatchJson={pendingPatchJson}
          onIncomingPatchConsumed={handleIncomingPatchConsumed}
        />
      </section>

      {/* Section 4: Local File Sync */}
      <LocalFileSyncPanel />

      {/* Section 5: AI Resources */}
      <AiResourcesPanel />
    </div>
  );
}