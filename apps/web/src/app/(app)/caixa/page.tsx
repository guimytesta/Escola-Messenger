import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import * as U from '@/lib/services/unread.ts';
import type { InboxType } from '@/lib/services/unread.ts';

export const metadata: Metadata = { title: 'Caixa de entrada' };

const TABS: { key: 'all' | InboxType; label: string; param: string }[] = [
  { key: 'all', label: 'Tudo', param: '' }, { key: 'recado', label: 'Recados', param: 'recados' },
  { key: 'conversa', label: 'Conversas', param: 'conversas' }, { key: 'aviso', label: 'Avisos', param: 'avisos' },
];
const KIND_CLASS: Record<InboxType, string> = { recado: 'pastel-sky', conversa: 'pastel-coral', aviso: 'pastel-sun' };
const KIND_LABEL: Record<InboxType, string> = { recado: 'Recado', conversa: 'Conversa', aviso: 'Aviso' };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const { items, counts } = await guard(() => U.inbox(user.actor));
  const tab = TABS.find((t) => t.param && t.param === sp.tipo) ?? TABS[0]!;
  const shown = tab.key === 'all' ? items : items.filter((i) => i.type === tab.key);
  return (
    <>
      <h1 className="text-xl font-semibold">Caixa de entrada</h1>
      <p className="mt-1 text-muted">Recados, conversas e avisos que são seus. Os não lidos vêm primeiro.</p>
      <nav className="mt-3 flex flex-wrap gap-2" aria-label="Filtrar por tipo">
        {TABS.map((t) => (
          <Link key={t.key} href={t.param ? `/caixa?tipo=${t.param}` : '/caixa'} aria-current={t.key === tab.key ? 'page' : undefined}
            className={t.key === tab.key ? 'btn' : 'btn-ghost'}>
            {t.label}{counts[t.key] > 0 && <span className="ml-1 rounded-full bg-on-primary px-2 text-xs font-bold text-primary">{counts[t.key]}</span>}
          </Link>
        ))}
      </nav>
      {shown.length === 0 ? <p className="card mt-4">Nada por aqui.</p> : (
        <ul className="mt-4 grid gap-3">
          {shown.map((i) => (
            <li key={i.key} className="min-w-0">
              <Link href={i.href} className={`bubble ${KIND_CLASS[i.type]} ${i.unread ? 'bubble-unread' : ''}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold uppercase tracking-wide opacity-70">{KIND_LABEL[i.type]}{i.unread ? ' · não lido' : ''}</span>
                  <span className={`block truncate ${i.unread ? 'font-bold' : 'font-semibold'}`}>{i.title}</span>
                  <span className="block truncate text-sm opacity-80">{i.text}</span>
                </span>
                <span className="shrink-0 text-xs opacity-80">{formatDateTime(i.at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-center text-sm"><Link className="underline" href="/notificacoes">Ver a lista de avisos</Link></p>
    </>
  );
}
