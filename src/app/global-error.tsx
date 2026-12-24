'use client';

/**
 * Last-resort boundary. It replaces the root layout, so it ships its own
 * html/body and inline styles (globals.css is not guaranteed here).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const background = '#070B0E';
  const surface = '#0E151B';
  const border = '#1E2B36';
  const text = '#F1F5F9';
  const muted = '#94A3B8';
  const accent = '#2CE59B';

  const handleHome = () => {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- global-error replaces the root layout and has no router context.
    window.location.assign('/');
  };

  return (
    <html lang="pt-BR" className="dark">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          backgroundColor: background,
          color: text,
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <main
          data-testid="app-global-error"
          style={{
            maxWidth: '440px',
            width: '100%',
            textAlign: 'center',
            backgroundColor: surface,
            border: `1px solid ${border}`,
            borderRadius: '12px',
            padding: '32px 24px',
          }}
        >
          <p style={{ fontSize: '12px', letterSpacing: '0.08em', color: accent }}>
            APORTELAB
          </p>
          <h1 style={{ fontSize: '20px', margin: '12px 0 8px' }}>
            Não foi possível iniciar o aplicativo
          </h1>
          <p style={{ fontSize: '14px', lineHeight: 1.6, color: muted }}>
            Ocorreu uma falha inesperada. Seus dados locais não foram apagados.
            Recarregue a página para tentar novamente.
          </p>
          {error.digest ? (
            <p style={{ fontSize: '11px', color: muted, marginTop: '8px' }}>
              Código do erro: {error.digest}
            </p>
          ) : null}
          <div
            style={{
              display: 'flex',
              gap: '8px',
              justifyContent: 'center',
              marginTop: '20px',
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              onClick={reset}
              style={{
                minHeight: '44px',
                padding: '0 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: accent,
                color: background,
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={handleHome}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: '44px',
                padding: '0 16px',
                borderRadius: '8px',
                border: `1px solid ${border}`,
                backgroundColor: 'transparent',
                color: text,
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Voltar ao início
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
