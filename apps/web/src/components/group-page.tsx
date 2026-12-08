import { forbidden } from 'next/navigation';
import { requireUser } from '@/lib/session.ts';
import { menuFor } from '@/lib/nav-server.ts';
import type { NavGroup } from '@/lib/nav.ts';
import { Tiles } from './tiles.tsx';

// Página de uma área do menu: título e blocos coloridos com o que a pessoa pode abrir.
export async function GroupPage({ keyName, children }: { keyName: NavGroup['key']; children?: (g: NavGroup) => React.ReactNode }) {
  const user = await requireUser();
  const menu = await menuFor(user);
  const group = menu.groups.find((g) => g.key === keyName);
  if (!group) forbidden();
  return (
    <>
      <h1 className="text-4xl font-extrabold tracking-tight">{group.label}</h1>
      <p className="mt-1 text-muted">{group.text}</p>
      <Tiles items={group.items} chats={menu.chats} posts={menu.posts} />
      {children?.(group)}
    </>
  );
}
