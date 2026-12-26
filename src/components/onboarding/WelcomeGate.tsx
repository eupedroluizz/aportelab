'use client';

import * as React from 'react';
import { Download, FileJson, PlayCircle, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Button } from '@/components/ui/button';
import { QuickStartWizard } from '@/components/onboarding/QuickStartWizard';

export interface WelcomeGateProps {
  onStartScratch?: () => void;
}

/**
 * Global onboarding gate with three offline-first paths: scratch wizard, one
 * click isolated demo and JSON backup import. The actual UI integration at `/`
 * is owned by the overview screen; this component is self-contained and ready
 * to be mounted whenever the user's real portfolio is empty.
 */
export function WelcomeGate({ onStartScratch }: WelcomeGateProps) {
  const { activateDemoMode, openBackupModal } = useAppWorkspace();
  const [wizardOpen, setWizardOpen] = React.useState(false);

  function handleStartScratch() {
    setWizardOpen(true);
    onStartScratch?.();
  }

  function handleDemo() {
    activateDemoMode();
    toast.success('Modo Demo ativado com dados fictícios isolados.');
  }

  return (
    <section
      data-testid="welcome-gate"
      aria-labelledby="welcome-gate-title"
      className="mx-auto w-full max-w-4xl rounded-2xl border border-border-subtle bg-surface p-5 shadow-sm sm:p-7"
    >
      <div className="mx-auto max-w-2xl text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
          <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
          Onboarding local-first
        </span>
        <h1
          id="welcome-gate-title"
          className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl"
        >
          Bem-vindo ao AporteLab
        </h1>
        <p className="mt-2 text-sm text-muted-foreground sm:text-base">
          Organize sua carteira e seus critérios de aporte com dados guardados
          apenas no seu dispositivo. Escolha por onde começar.
        </p>
      </div>

      <div className="mt-6 grid gap-3 lg:grid-cols-3">
        <div className="flex flex-col rounded-xl border border-border-subtle bg-background p-4">
          <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <PlayCircle aria-hidden="true" className="size-5" />
          </span>
          <h2 className="mt-3 text-base font-semibold">Começar do zero</h2>
          <p className="mt-1 flex-1 text-sm text-muted-foreground">
            Crie sua carteira em poucos passos, com nome, modo de meta e ativo
            inicial opcional.
          </p>
          <Button
            type="button"
            className="mt-4 h-auto w-full whitespace-normal py-2 text-center"
            data-testid="welcome-scratch-btn"
            onClick={handleStartScratch}
          >
            Começar minha carteira do zero
          </Button>
        </div>

        <div className="flex flex-col rounded-xl border border-border-subtle bg-background p-4">
          <span className="flex size-10 items-center justify-center rounded-lg bg-warning-bg text-warning">
            <Sparkles aria-hidden="true" className="size-5" />
          </span>
          <h2 className="mt-3 text-base font-semibold">Modo Demo offline</h2>
          <p className="mt-1 flex-1 text-sm text-muted-foreground">
            Explore a interface com uma carteira fictícia em banco isolado, sem
            nenhuma chamada a APIs de mercado.
          </p>
          <Button
            type="button"
            variant="secondary"
            className="mt-4 h-auto w-full whitespace-normal py-2 text-center"
            data-testid="welcome-demo-btn"
            onClick={handleDemo}
          >
            Explorar Modo Demo em 1 clique
          </Button>
        </div>

        <div className="flex flex-col rounded-xl border border-border-subtle bg-background p-4">
          <span className="flex size-10 items-center justify-center rounded-lg bg-positive-bg text-positive">
            <FileJson aria-hidden="true" className="size-5" />
          </span>
          <h2 className="mt-3 text-base font-semibold">Já tenho um backup</h2>
          <p className="mt-1 flex-1 text-sm text-muted-foreground">
            Restaure sua carteira a partir de um arquivo JSON validado do
            AporteLab.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-4 h-auto w-full whitespace-normal py-2 text-center"
            data-testid="welcome-import-btn"
            onClick={() => openBackupModal()}
          >
            <Upload aria-hidden="true" className="mr-2 size-4" />
            Importar Backup JSON
          </Button>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Download aria-hidden="true" className="size-3.5" />
          Sem conta e sem servidor de carteira
        </span>
        <span aria-hidden="true">·</span>
        <span>Dados isolados entre carteira real e demo</span>
      </div>

      <p
        role="note"
        className="mt-5 rounded-lg border border-border-subtle bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
      >
        AporteLab é uma ferramenta educacional de organização patrimonial e não
        constitui recomendação de investimento nem consultoria de valores
        mobiliários. Em linha com a Res. CVM nº 19/20, critérios de valuation são
        comparações configuradas pelo próprio usuário.
      </p>

      {wizardOpen ? (
        <QuickStartWizard open onOpenChange={setWizardOpen} />
      ) : null}
    </section>
  );
}
