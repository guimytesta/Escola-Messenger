import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import * as M from '@/lib/services/communication.ts';
import { markAllReadAction, openNotification } from './actions.ts';

export const metadata: Metadata = { title: 'Avisos' };

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await guard(() => M.listNotifications(user.actor, 50));
  const unread = items.filter((n) => !n.read).length;
  return (
    <>
      <h1 className="text-xl font-semibold">Avisos</h1>
      {unread > 0 && (
        <form action={markAllReadAction} className="mt-3"><button type="submit" className="btn-ghost">Marcar todos como lidos</button></form>
      )}
      {items.length === 0 ? <p className="card mt-4">Nenhum aviso por enquanto.</p> : (
        <ul className="mt-4 divide-y divide-line rounded-token border border-line">
          {items.map((n) => (
            <li key={n.id}>
              <form action={openNotification}>
                <input type="hidden" name="id" value={n.id} />
                <input type="hidden" name="kind" value={n.kind} />
                <input type="hidden" name="href" value={n.href} />
                <button type="submit" className="flex min-h-11 w-full items-center justify-between gap-3 p-3 text-left">
                  <span className={n.read ? '' : 'font-semibold'}>{!n.read && <span aria-hidden>● </span>}{n.text}{!n.read && <span className="sr-only"> (não lido)</span>}</span>
                  <span className="shrink-0 text-sm text-muted">{formatDateTime(n.createdAt)}</span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
