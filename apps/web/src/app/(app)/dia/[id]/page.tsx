import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORY_LABEL, addDays, describeRoutine, isIsoDate, schoolToday } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDay, formatTime } from '@/lib/dates.ts';
import * as R from '@/lib/services/routine.ts';
import * as A from '@/lib/services/attendance.ts';
import * as L from '@/lib/services/library.ts';

export const metadata: Metadata = { title: 'Dia do aluno' };
const STATUS = { present: 'Presente', absent: 'Ausente', not_recorded: 'Presença ainda não registrada' } as const;

// Visão de leitura para a família (e equipe): presença e rotina do dia.
export default async function DayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ data?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const today = schoolToday();
  const date = sp.data && isIsoDate(sp.data) && sp.data <= today ? sp.data : today;
  const day = await guard(() => R.listDay(user.actor, id, date));
  const att = await A.getDay(user.actor, id, date).catch(() => null);
  const loans = await L.loansOnDay(user.actor, id, date).catch(() => []);
  const classNote = await R.classNoteForStudent(user.actor, id, date).catch(() => null);
  const q = (d: string) => `/dia/${id}?data=${d}`;

  return (
    <>
      <h1 className="text-xl font-semibold">{day.student.name}</h1>
      <nav className="mt-3 flex items-center justify-between gap-2" aria-label="Dia">
        <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={q(addDays(date, -1))}>‹ Dia anterior</Link>
        <p className="text-center font-semibold first-letter:uppercase">{formatDay(new Date(`${date}T12:00:00-03:00`))}{date === today ? ' (hoje)' : ''}</p>
        {date < today ? <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={q(addDays(date, 1))}>Próximo ›</Link> : <span className="w-24" />}
      </nav>
      {att && (
        <section className="card mt-4">
          <h2 className="font-semibold">Presença</h2>
          <p>{STATUS[att.status]}</p>
          {att.justification && <p className="text-sm text-muted">Justificativa: {att.justification}</p>}
        </section>
      )}
      {classNote && <section className="card mt-4"><h2 className="font-semibold">Recado da turma neste dia</h2><p className="mt-1 whitespace-pre-line">{classNote}</p></section>}
      <section className="mt-4" aria-labelledby="rotina">
        <h2 id="rotina" className="text-lg font-semibold">Rotina</h2>
        {day.entries.length === 0 ? <p className="card mt-2">Nenhum registro neste dia.</p> : (
          <ol className="mt-2 flex flex-col gap-2">
            {day.entries.map((e) => (
              <li key={e.id} className="card">
                <p className="text-sm text-muted">{formatTime(e.createdAt)} · {CATEGORY_LABEL[e.category]}</p>
                <p>{describeRoutine(e.category, e.data)}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
      {loans.length > 0 && (
        <section className="mt-4" aria-labelledby="livros">
          <h2 id="livros" className="text-lg font-semibold">Biblioteca</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {loans.map((l) => <li key={l.id} className="card">Retirou “{l.title}” — devolver até {l.dueOn.split('-').reverse().join('/')}{l.returnedAt ? ' (devolvido)' : ''}</li>)}
          </ul>
        </section>
      )}
    </>
  );
}
