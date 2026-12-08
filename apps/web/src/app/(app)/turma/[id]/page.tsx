import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/session.ts';
import { allowed } from '@/lib/services/context.ts';
import { myClasses } from '@/lib/nav.ts';
import type { NavItem } from '@/lib/nav.ts';
import { Tiles, FolderHeader } from '@/components/tiles.tsx';

export const metadata: Metadata = { title: 'Turma' };

// "Pasta" da turma: o que a equipe faz com ela, em blocos.
export default async function ClassFolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const cls = (await myClasses(user.actor)).find((c) => c.id === id);
  if (!cls) notFound();
  const t = { classId: id };
  const items: NavItem[] = [];
  if (allowed(user.actor, 'read', 'attendance', t)) items.push({ href: `/frequencia?turma=${id}`, label: 'Frequência', text: 'Presença do dia', color: 'sun' });
  if (allowed(user.actor, 'read', 'routine', t) || allowed(user.actor, 'read', 'routine_meals', t)) items.push({ href: `/rotina?turma=${id}`, label: 'Rotina', text: 'Alimentação, sono e higiene', color: 'mint' });
  if (allowed(user.actor, 'read', 'chat_classroom', t)) items.push({ href: '/conversas', label: 'Conversas', text: 'Famílias da turma', color: 'coral' });
  items.push({ href: '/mural', label: 'Recados', text: 'Mural da escola', color: 'lilac' });
  if (allowed(user.actor, 'read', 'calendar')) items.push({ href: '/calendario', label: 'Calendário', text: 'Eventos e reuniões', color: 'sky' });
  if (allowed(user.actor, 'read', 'directory', t)) items.push({ href: `/alunos?turma=${id}`, label: 'Alunos', text: 'Lista da turma', color: 'tang' });
  return (
    <>
      <div className="mt-2" />
      <FolderHeader title={cls.name} sub={`${cls.students} aluno${cls.students === 1 ? '' : 's'} · ${cls.year}`} color={cls.color} />
      <Tiles items={items} />
    </>
  );
}
