'use client';

export interface WelcomeGateProps {
  onStartScratch?: () => void;
}

/**
 * Wave 2 integration stub — replaced with the full onboarding experience by
 * `w2-tx-onboarding-ai-ui`.
 */
export function WelcomeGate({ onStartScratch }: WelcomeGateProps) {
  return (
    <section
      data-testid="welcome-gate"
      className="mx-auto max-w-2xl rounded-xl border border-border-subtle bg-surface p-6 text-center"
    >
      <h1 className="text-2xl font-semibold tracking-tight">
        Bem-vindo ao AporteLab
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Configure sua carteira do zero, explore o Modo Demo ou importe um backup
        JSON.
      </p>
      {onStartScratch ? (
        <button
          type="button"
          onClick={onStartScratch}
          className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Começar do zero
        </button>
      ) : null}
    </section>
  );
}
