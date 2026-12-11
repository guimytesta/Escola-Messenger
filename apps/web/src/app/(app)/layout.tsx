import type { ReactNode } from 'react';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { getSchool } from '@/lib/settings.ts';
import { getBrand } from '@/lib/services/branding.ts';
import { menuFor } from '@/lib/nav-server.ts';
import { BackButton } from '@/components/back-button.tsx';
import { Dock } from '@/components/dock.tsx';
import { LiveBridge, UnreadBadge } from './live-bridge.tsx';
import { LogoutButton } from './logout-button.tsx';
import { NativePushSync } from '@/components/native-push-sync.tsx';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [user, school, brand] = await Promise.all([requireUser(), getSchool(), getBrand()]);
  const menu = await menuFor(user);
  return (
    <>
      <LiveBridge />
      <NativePushSync />
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pt-3">
        <Link href="/" className="flex min-w-0 items-center gap-2 rounded-full bg-text/10 px-3 py-1.5 text-sm font-bold">
          {brand.logo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/brand/logo?v=${brand.logo.v}`} alt="" className="max-h-9 w-auto" />}
          <span className="truncate">{school.name}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/caixa" className="relative inline-flex min-h-11 items-center rounded-full bg-lilac px-4 text-sm font-bold text-ink">
            Caixa de entrada<UnreadBadge all initial={menu.chats + menu.posts + menu.others} className="header-badge" />
          </Link>
          <LogoutButton compact />
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4 pb-32"><BackButton />{children}</main>
      <Dock items={menu.groups.map((g) => ({ key: g.key, label: g.label, href: g.href, chats: g.key === 'com' }))} chats={menu.chats} extra={menu.posts + menu.others} />
    </>
  );
}
