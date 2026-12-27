import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'AporteLab — Controle Patrimonial e Critérios de Aporte',
    short_name: 'AporteLab',
    description:
      'Aplicação Local-First open-source para acompanhamento de carteira, metas de aporte, critérios matemáticos de valuation e operação híbrida com agentes de IA.',
    start_url: '/',
    display: 'standalone',
    background_color: '#070B0E',
    theme_color: '#070B0E',
    lang: 'pt-BR',
    categories: ['finance', 'productivity', 'utilities'],
    icons: [
      {
        src: '/icons/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icons/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: '/icons/icon-512x512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
