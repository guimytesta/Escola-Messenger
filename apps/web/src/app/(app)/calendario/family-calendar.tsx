import Link from 'next/link';
import { CATEGORY_LABEL, describeRoutine } from '@escola/core';
import type { Actor } from '@/lib/services/context.ts';
import type { ChildRef } from '@/lib/nav.ts';
import * as F from '@/lib/services/family-calendar.ts';
import { formatTime } from '@/lib/dates.ts';
import { EventLocation } from '@/components/event-location.tsx';
import { AddToCalendar } from '@/components/add-to-calendar.tsx';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const pad = (n: number) => String(n).padStart(2, '0');
const dayKeyOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
const STATUS_TEXT = { present: 'Presente', absent: 'Ausente' } as const;

// Calendário do filho: presença em cada dia; ao escolher uma data, rotina, recado da turma e eventos do dia.
export async function FamilyCalendar({ actor, kids, filho, mes, dia }: { actor: Actor; kids: ChildRef[]; filho?: string; mes?: string; dia?: string }) {
  const kid = kids.find((k) => k.id === filho) ?? kids[0]!;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const m = /^(\d{4})-(\d{2})$/.exec(mes ?? '') ?? /^(\d{4})-(\d{2})/.exec(today)!;
  const year = +m[1]!, month = +m[2]!;
  const data = await F.childMonth(actor, kid.id, year, month).catch(() => null);
  if (!data) return null;
  const prev = month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`;
  const next = month === 12 ? `${year + 1}-01` : `${year}-${pad(month + 1)}`;
  const total = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const eventDays = new Set(data.events.map((e) => dayKeyOf(e.startsAt)));
  const q = (extra: Record<string, string>) => `/calendario?${new URLSearchParams({ filho: kid.id, mes: `${year}-${pad(month)}`, ...extra }).toString()}`;
  const selected = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) && dia.startsWith(`${year}-${pad(month)}`) ? dia : null;
  const detail = selected ? await F.childDay(actor, kid.id, selected).catch(() => null) : null;

  return (
    <section aria-labelledby="cal-filho" className="mt-4">
      <h2 id="cal-filho" className="sr-only">Calendário de {kid.name}</h2>
      {kids.length > 1 && (
        <nav className="mb-3 flex flex-wrap gap-2" aria-label="Filho">
          {kids.map((k) => (
            <Link key={k.id} href={`/calendario?filho=${k.id}`} aria-current={k.id === kid.id ? 'page' : undefined}
              className={`rounded-full border-2 px-3 py-1.5 text-sm font-semibold ${k.id === kid.id ? 'border-text bg-surface' : 'border-line'}`}>{k.name.split(' ')[0]}</Link>
          ))}
        </nav>
      )}
      <p className="text-muted">{kid.name}</p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={`/calendario?filho=${kid.id}&mes=${prev}`} aria-label="Mês anterior">‹</Link>
        <p className="text-2xl font-extrabold capitalize">{MONTHS[month - 1]} {year}</p>
        <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={`/calendario?filho=${kid.id}&mes=${next}`} aria-label="Próximo mês">›</Link>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span><span className="mr-1 inline-block size-3 rounded bg-mint align-middle" />Presente</span>
        <span><span className="mr-1 inline-block size-3 rounded bg-coral align-middle" />Ausente</span>
        <span><span className="mr-1 inline-block size-2 rounded-full bg-text align-middle" />Evento ou reunião</span>
      </p>
      <div className="mt-2 grid grid-cols-7 gap-1.5" role="grid" aria-label={`${MONTHS[month - 1]} de ${year}`}>
        {WEEK.map((w, i) => <div key={i} className="py-1 text-center text-xs font-bold text-muted" role="columnheader">{w}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const d = i + 1, key = `${year}-${pad(month)}-${pad(d)}`;
          const st = data.presence[key];
          const ev = eventDays.has(key);
          const cls = `${st === 'present' ? 'bg-mint text-ink' : st === 'absent' ? 'bg-coral text-ink' : 'bg-surface'} ${selected === key ? 'ring-2 ring-text ring-offset-2 ring-offset-background' : ''} ${key === today ? 'border-2 border-text' : 'border border-transparent'}`;
          return (
            <Link key={key} href={q({ dia: key })} role="gridcell" aria-current={key === today ? 'date' : undefined}
              aria-label={`${d} de ${MONTHS[month - 1]}${st ? `, ${st === 'present' ? 'presente' : 'ausente'}` : ''}${ev ? ', com evento' : ''}`}
              className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded-2xl text-sm font-bold ${cls}`}>
              <span>{d}</span><span className={`size-1.5 rounded-full ${ev ? 'bg-text' : ''}`} />
            </Link>
          );
        })}
      </div>

      {selected && detail ? (
        <div className="mt-5" aria-live="polite">
          <h3 className="text-xl font-extrabold">{Number(selected.slice(8))} de {MONTHS[month - 1]}</h3>
          <div className="card mt-2">
            <p className="font-semibold">Presença: {detail.presence && detail.presence.status !== 'not_recorded' ? STATUS_TEXT[detail.presence.status as 'present' | 'absent'] : selected > data.today ? 'ainda não registrada' : 'não registrada'}</p>
            {detail.presence?.justification && <p className="text-sm text-muted">Justificativa: {detail.presence.justification}</p>}
          </div>
          {detail.classNote && <div className="card mt-2"><p className="font-semibold">Recado da turma neste dia</p><p className="mt-1 whitespace-pre-line">{detail.classNote}</p></div>}
          {detail.routine && detail.routine.length > 0 && (
            <>
              <h4 className="mt-4 text-lg font-bold">Rotina do dia</h4>
              <ol className="mt-2 grid gap-2">
                {detail.routine.map((e) => (
                  <li key={e.id} className="card"><p className="text-sm text-muted">{formatTime(e.createdAt)} · {CATEGORY_LABEL[e.category]}</p><p>{describeRoutine(e.category, e.data)}</p></li>
                ))}
              </ol>
            </>
          )}
          <h4 className="mt-4 text-lg font-bold">Eventos e reuniões</h4>
          {detail.events.length === 0 ? <p className="card mt-2 text-muted">Nenhum evento neste dia.</p> : (
            <ul className="mt-2 grid gap-2">
              {detail.events.map((e) => (
                <li key={e.id} className="card">
                  <p className="font-semibold">{e.title}</p>
                  <p className="text-sm text-muted">{e.allDay ? 'Dia inteiro' : `${formatTime(e.startsAt)}${e.endsAt ? ` às ${formatTime(e.endsAt)}` : ''}`}{e.location && <> · <EventLocation location={e.location} /></>}</p>
                  <AddToCalendar event={e} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : <p className="card mt-4 text-center text-muted">Toque em uma data para ver a presença, a rotina e os eventos do dia.</p>}
    </section>
  );
}
