import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/session.ts';
import { myChildRefs } from '@/lib/nav-server.ts';
import { pastelFor } from '@/lib/nav-groups.ts';
import type { NavItem } from '@/lib/nav.ts';
import { Tiles, FolderHeader } from '@/components/tiles.tsx';

export const metadata: Metadata = { title: 'Meu filho' };

// "Pasta" do filho para a família.
export default async function ChildFolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const child = (await myChildRefs(user)).find((c) => c.id === id);
  if (!child) notFound();
  const items: NavItem[] = [
    { href: `/dia/${id}`, label: 'Dia do filho', text: 'Presença, rotina e livros', color: 'mint' },
    { href: `/perfil/${id}`, label: 'Perfil', text: 'Resumo reunido', color: 'sky' },
  ];
  if (child.viewHealth) items.push({ href: `/saude/${id}`, label: 'Saúde', text: 'Alertas e medicamentos', color: 'coral' });
  items.push(
    { href: '/conversas', label: 'Conversas', text: 'Com a escola', color: 'lilac' },
    { href: '/mural', label: 'Recados', text: 'Mural da escola', color: 'tang' },
    { href: '/autorizacoes', label: 'Enquetes', text: 'Autorizações e enquetes', color: 'sun' },
  );
  return (
    <>
      <div className="mt-2" />
      <FolderHeader title={child.name} sub="Tudo sobre o seu filho" color={pastelFor(id)} />
      <Tiles items={items} />
    </>
  );
}
