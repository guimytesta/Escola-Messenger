import Link from 'next/link';
import type { NavItem } from '@/lib/nav.ts';
import type { MyClass } from '@/lib/nav.ts';
import type { Pastel } from '@/lib/nav-groups.ts';
import { UnreadBadge } from '@/app/(app)/live-bridge.tsx';

// A política de segurança (CSP) não aceita estilo inline: a cor vem de uma classe.
const pastel = (c: Pastel) => `pastel-${c}`;

// Grade de blocos coloridos de uma área do menu.
export function Tiles({ items, chats = 0, posts = 0 }: { items: NavItem[]; chats?: number; posts?: number }) {
  return (
    <ul className="mt-4 grid grid-cols-2 gap-3">
      {items.map((i) => (
        <li key={i.href}>
          <Link href={i.href} className={`tile h-full ${pastel(i.color)}`}>
            <span className="tile-glyph" aria-hidden="true">{i.label[0]}</span>
            <span><span className="tile-title block">{i.label}</span><span className="tile-text block">{i.text}</span></span>
            {i.badge === 'chats' && <UnreadBadge initial={chats} className="tile-badge" />}
            {i.badge === 'posts' && <UnreadBadge initial={0} extra={posts} className="tile-badge" />}
          </Link>
        </li>
      ))}
    </ul>
  );
}

// Pasta de turma (ou de filho).
export function Folder({ href, title, sub, color, badge }: { href: string; title: string; sub: string; color: Pastel; badge?: number }) {
  return (
    <Link href={href} className={`folder ${pastel(color)}`}>
      <span className="folder-tab" />
      <span className="folder-body">
        <span className="folder-peek b" /><span className="folder-peek" />
        <span className="folder-title">{title}</span>
        <span className="folder-sub">{sub}</span>
      </span>
      {badge ? <span className="folder-badge" aria-label={`${badge} novos`}>{badge}</span> : null}
    </Link>
  );
}

export function FolderHeader({ title, sub, color }: { title: string; sub: string; color: Pastel }) {
  return (
    <div className={`folder-header ${pastel(color)}`}>
      <h1 className="text-3xl font-extrabold leading-tight">{title}</h1>
      <p className="mt-1 text-sm opacity-80">{sub}</p>
    </div>
  );
}
export type { MyClass };
