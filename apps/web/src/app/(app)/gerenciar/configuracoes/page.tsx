import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { requireUser } from '@/lib/session.ts';
import { configItems } from '@/lib/nav.ts';
import { Tiles } from '@/components/tiles.tsx';

export const metadata: Metadata = { title: 'Configurações' };

export default async function SettingsHubPage() {
  const user = await requireUser();
  const items = configItems(user.actor);
  if (items.length === 0) forbidden();
  return (
    <>
      <h1>Configurações</h1>
      <p className="mt-1 text-muted">Aviso de ausência, biblioteca e importação.</p>
      <Tiles items={items} />
    </>
  );
}
