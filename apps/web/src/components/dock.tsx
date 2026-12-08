'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { groupOfPath } from '@/lib/nav-groups.ts';
import type { GroupKey } from '@/lib/nav-groups.ts';
import { UnreadBadge } from '@/app/(app)/live-bridge.tsx';

export interface DockItem { key: GroupKey; label: string; href: string; chats?: boolean }

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const ICONS: Record<GroupKey, React.ReactNode> = {
  home: <svg viewBox="0 0 24 24" aria-hidden="true" {...P}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>,
  dia: <svg viewBox="0 0 24 24" aria-hidden="true" {...P}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></svg>,
  com: <svg viewBox="0 0 24 24" aria-hidden="true" {...P}><path d="M21 12a8 8 0 0 1-11.7 7L4 20l1.1-4.6A8 8 0 1 1 21 12z" /></svg>,
  adm: <svg viewBox="0 0 24 24" aria-hidden="true" {...P}><path d="M9 4h6l1 2h3v14H5V6h3z" /><path d="M9 12h6M9 16h4" /></svg>,
  ger: <svg viewBox="0 0 24 24" aria-hidden="true" {...P}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></svg>,
};

// Menu principal flutuante: Início e as áreas a que a pessoa tem acesso.
export function Dock({ items, chats, extra = 0 }: { items: DockItem[]; chats: number; extra?: number }) {
  const current = groupOfPath(usePathname() ?? '/');
  const all: DockItem[] = [{ key: 'home', label: 'Início', href: '/' }, ...items];
  return (
    <nav className="dock" aria-label="Principal">
      {all.map((i) => (
        <Link key={i.key} href={i.href} aria-current={current === i.key ? 'page' : undefined}>
          {ICONS[i.key]}
          <span>{i.label}</span>
          {i.chats && <UnreadBadge initial={chats} extra={extra} className="dock-badge" />}
        </Link>
      ))}
    </nav>
  );
}
