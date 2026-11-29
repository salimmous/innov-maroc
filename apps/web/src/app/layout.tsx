import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AppProviders } from '@/lib/auth-context';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'INNOV MAROC OS | Enterprise Business Operating System',
  description:
    'Plateforme centralisee de direction generale, CRM B2B, ERP Formation, Finance, Communications unifiees et Agents IA pour Groupe INNOV MAROC.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="fr"
      data-theme="light"
      className={inter.variable}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light" />
      </head>
      <body className="min-h-dvh font-sans antialiased bg-canvas text-ink selection:bg-blue-100 selection:text-ink">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
