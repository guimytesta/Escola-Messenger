import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { dayKey, formatDay, formatMonth, formatTime, monthRange } from '@/lib/dates.ts';
import * as M from '@/lib/services/communication.ts';
import { ActionForm, Field } from '@/components/action-form.tsx';
import { EventWhen } from './event-when.tsx';
import { AudiencePicker } from '@/components/audience-picker.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { createEventAction, deleteEventAction } from './actions.ts';
import { FamilyCalendar } from './family-calendar.tsx';
import { myChildRefs } from '@/lib/nav-server.ts';
import { EventLocation } from '@/components/event-location.tsx';
import { EventMenu } from './event-menu.tsx';

export const metadata: Metadata = { title: 'Calendário' };

const PASTELS = ['pastel-sky', 'pastel-sun', 'pastel-lilac', 'pastel-mint', 'pastel-coral', 'pastel-tang'];
const TZ = 'America/Sao_Paulo';
const dayNum = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit' }).format(d);
const monthAbbr = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, month: 'short' }).format(d).replace('.', '');

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ mes?: string; filho?: string; dia?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const kids = await myChildRefs(user);
  const range = monthRange(sp.mes);
  const events = await guard(() => M.listEvents(user.actor, { from: range.from, to: range.to, limit: 200 }));
  const canCreate = M.canPublish(user.actor, 'calendar');
  const options = canCreate ? await M.audienceOptions(user.actor, 'calendar') : null;

  const byDay = new Map<string, M.EventView[]>();
  for (const e of events) byDay.set(dayKey(e.startsAt), [...(byDay.get(dayKey(e.startsAt)) ?? []), e]);

  let n = 0;
  return (
    <>
      <h1 className="text-4xl font-extrabold tracking-tight">Calendário</h1>
      {canCreate && options && (
        <div className="mt-3"><NewDialog label="+ Novo evento" title="Novo evento">
          <ActionForm action={createEventAction} submit="Criar evento" className="mt-3">
            <Field label="Título" name="title" required maxLength={150} />
            <EventWhen />
            <Field label="Local" name="location" maxLength={500} hint="Opcional. Escreva o endereço ou cole o link do Google Maps: ele vai junto quando a família adicionar o evento à agenda." />
            <label className="flex flex-col gap-1">
              <span className="font-medium">Descrição</span>
              <textarea className="field min-h-20 py-2" name="description" maxLength={2000} />
            </label>
            <AudiencePicker options={options} idPrefix="event" />
          </ActionForm>
        </NewDialog></div>
      )}
      {kids.length > 0 && <FamilyCalendar actor={user.actor} kids={kids} filho={sp.filho} mes={sp.mes} dia={sp.dia} />}
      {kids.length > 0 && <h2 className="mt-8 text-lg font-semibold">Eventos da escola neste mês</h2>}
      <nav className="mt-3 flex items-center justify-between gap-3" aria-label="Mês">
        <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={`/calendario?${new URLSearchParams({ ...(sp.filho ? { filho: sp.filho } : {}), mes: range.prev })}`} aria-label="Mês anterior">‹ Anterior</Link>
        <p className="whitespace-nowrap text-center text-base font-bold first-letter:uppercase">{formatMonth(range.from)}</p>
        <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={`/calendario?${new URLSearchParams({ ...(sp.filho ? { filho: sp.filho } : {}), mes: range.next })}`} aria-label="Próximo mês">Próximo ›</Link>
      </nav>

      {events.length === 0 ? (
        <p className="card mt-4">Nenhum evento neste mês.</p>
      ) : (
        <div className="mt-4 grid gap-4">
          {[...byDay.entries()].map(([day, list]) => (
            <section key={day} aria-label={formatDay(list[0]!.startsAt)}>
              <h2 className="font-semibold first-letter:uppercase">{formatDay(list[0]!.startsAt)}</h2>
              <ul className="mt-1 grid gap-2">
                {list.map((e) => (
                  <li key={e.id} className={`ev ${PASTELS[n++ % PASTELS.length]}`}>
                    <div className="ev-date" aria-hidden="true"><b>{dayNum(e.startsAt)}</b><span>{monthAbbr(e.startsAt)}</span></div>
                    <div className="min-w-0 flex-1">
                      <p className="ev-title">{e.title}</p>
                      <p className="text-sm opacity-80">
                        {e.allDay ? 'Dia inteiro' : `${formatTime(e.startsAt)}${e.endsAt ? ` às ${formatTime(e.endsAt)}` : ''}`}
                        {e.location && <> · <EventLocation location={e.location} /></>}
                      </p>
                      {e.description && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{e.description}</p>}
                      <p className="mt-1 text-sm opacity-80">Para: {e.audiences.join(', ')}</p>
                    </div>
                    <EventMenu canManage={e.canManage} event={{ id: e.id, title: e.title, description: e.description, location: e.location, startsAt: e.startsAt, endsAt: e.endsAt, allDay: e.allDay }} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

    </>
  );
}
