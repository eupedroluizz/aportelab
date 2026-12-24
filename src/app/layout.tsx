import type { Metadata, Viewport } from 'next';
import './globals.css';

import { AppWorkspaceProvider } from '@/components/layout/AppWorkspaceProvider';
import { Providers } from '@/components/layout/Providers';
import { LOCAL_STORAGE_KEYS } from '@/lib/domain/constants';

const zenModeInitScript = `(function(){try{var key=${JSON.stringify(
  LOCAL_STORAGE_KEYS.ZEN_MODE,
)};var stored=window.localStorage.getItem(key);document.documentElement.setAttribute('data-zen-mode',stored==='true'?'true':'false');}catch(e){document.documentElement.setAttribute('data-zen-mode','false');}})();`;

export const metadata: Metadata = {
  title: {
    default: 'AporteLab — Controle Patrimonial e Critérios de Aporte',
    template: '%s · AporteLab',
  },
  description:
    'Aplicação Local-First open-source para acompanhamento de carteira, metas de aporte, critérios matemáticos de valuation e operação híbrida com agentes de IA.',
  applicationName: 'AporteLab',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'AporteLab',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/icon-192x192.png', sizes: '192x192' }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#070B0E',
  colorScheme: 'dark light',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="dark" suppressHydrationWarning>
      <head>
        {/* Blocking, pre-hydration Zen Mode restore — zero FOUC on reload. */}
        <script dangerouslySetInnerHTML={{ __html: zenModeInitScript }} />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <Providers>
          <AppWorkspaceProvider>{children}</AppWorkspaceProvider>
        </Providers>
      </body>
    </html>
  );
}
