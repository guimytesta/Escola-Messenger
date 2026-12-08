import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import './globals.css';
import { getSchool, getTheme } from '@/lib/settings.ts';
import { PwaRegister } from '@/components/pwa-register.tsx';
import { NativeBridge } from '@/components/native-bridge.tsx';

// Fontes empacotadas no app (sem depender de serviço externo). Licença OFL em src/app/fonts/LICENSE-*.txt.
const inter = localFont({
  src: [
    { path: './fonts/inter-latin-ext-wght-normal.woff2', weight: '100 900', style: 'normal' },
    { path: './fonts/inter-latin-wght-normal.woff2', weight: '100 900', style: 'normal' },
  ],
  variable: '--f-body', display: 'swap',
});
const bricolage = localFont({
  src: [
    { path: './fonts/bricolage-grotesque-latin-ext-wght-normal.woff2', weight: '200 800', style: 'normal' },
    { path: './fonts/bricolage-grotesque-latin-wght-normal.woff2', weight: '200 800', style: 'normal' },
  ],
  variable: '--f-display', display: 'swap',
});

const BP = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const school = await getSchool();
  return {
    title: { default: school.name, template: `%s · ${school.name}` },
    manifest: `${BP}/manifest.webmanifest`,
    icons: { icon: `${BP}/pwa/icon-192.png`, apple: `${BP}/pwa/apple-touch-icon.png` },
    appleWebApp: { capable: true, title: school.name.slice(0, 12), statusBarStyle: 'default' },
  };
}
export async function generateViewport(): Promise<Viewport> {
  const theme = await getTheme();
  return { width: 'device-width', initialScale: 1, themeColor: theme.light.primary };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = await getTheme();
  return (
    <html lang="pt-BR" data-theme={theme.mode} className={`${inter.variable} ${bricolage.variable}`}>
      <head>
        <link rel="stylesheet" href={`${process.env.NEXT_PUBLIC_BASE_PATH}/theme.css`} />
      </head>
      <body className="min-h-dvh antialiased">
        <PwaRegister />
        <NativeBridge />
        {children}
      </body>
    </html>
  );
}
