import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { requireUser } from '@/lib/session.ts';
import { peopleItems } from '@/lib/nav.ts';
import { Tiles } from '@/components/tiles.tsx';

export const metadata: Metadata = { title: 'Gestão de pessoas' };

export default async function PeoplePage() {
  const user = await requireUser();
  const items = peopleItems(user.actor);
  if (items.length === 0) forbidden();
  return (
    <>
      <h1 className="mt-1 text-4xl font-extrabold tracking-tight">Gestão de pessoas</h1>
      <p className="mt-1 text-muted">Alunos, turmas, equipe e responsáveis.</p>
      <Tiles items={items} />
    </>
  );
}
