import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AporteLab',
  description:
    'Aplicação Local-First open-source para controle patrimonial, critérios matemáticos de aporte e operação híbrida com agentes de IA.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
