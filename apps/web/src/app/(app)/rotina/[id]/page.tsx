import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORY_LABEL, addDays, describeRoutine, isIsoDate, schoolToday } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDay, formatTime } from '@/lib/dates.ts';
import * as R from '@/lib/services/routine.ts';
import * as A from '@/lib/services/attendance.ts';
import * as H from '@/lib/services/health.ts';
import { DeleteButton, EntryForm } from './form.tsx';

export const metadata: Metadata = { title: 'Rotina do aluno' };

export default async function StudentRoutinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ data?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const today = schoolToday();
  const date = sp.data && isIsoDate(sp.data) && sp.data <= today ? sp.data : today;
  const day = await guard(() => R.listDay(user.actor, id, date));
  const att = await A.getDay(user.actor, id, date).catch(() => null);
  const alerts = await H.listForStudent(user.actor, id).then((r) => r.alerts).catch(() => []);
  const q = (d: string) => `/rotina/${id}?data=${d}`;
  const canRecord = date === today && day.writable.length > 0 && att?.status === 'present';

  return (
    <>
      <p className="text-sm"><Link href={`/ocorrencias/${id}`} className="underline">Ocorrências</Link> · <Link href={`/perfil/${id}`} className="underline">Perfil</Link></p>
      <h1 className="mt-1 text-xl font-semibold">{day.student.name}</h1>
      <nav className="mt-3 flex items-center justify-between gap-2" aria-label="Dia">
        <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={q(addDays(date, -1))}>‹ Dia anterior</Link>
        <p className="text-center font-semibold first-letter:uppercase">{formatDay(new Date(`${date}T12:00:00-03:00`))}{date === today ? ' (hoje)' : ''}</p>
        {date < today ? <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={q(addDays(date, 1))}>Próximo ›</Link> : <span className="w-24" />}
      </nav>
      {alerts.length > 0 && (
        <div role="note" className="card mt-3 border-2 border-text">
          <p className="font-semibold">Alertas de saúde</p>
          <ul>{alerts.map((a) => <li key={a.id}>{H.ALERT_KINDS[a.kind]}{a.severity === 'severe' && ' (GRAVE)'}: {a.description}</li>)}</ul>
        </div>
      )}
      {att && <p className="mt-3">Presença: <strong>{att.status === 'present' ? 'Presente' : att.status === 'absent' ? 'Ausente' : 'Não registrada'}</strong></p>}
      {date === today && day.writable.length > 0 && !canRecord && (
        <p className="card mt-3">{att?.status === 'absent' ? 'O aluno está ausente hoje: a rotina não pode ser lançada.' : 'Registre a presença do aluno hoje para lançar a rotina.'} <Link href="/frequencia" className="underline">Ir para a frequência</Link></p>
      )}
      {canRecord && <EntryForm studentId={id} categories={day.writable} />}
      <section className="mt-6" aria-labelledby="linha">
        <h2 id="linha" className="text-lg font-semibold">Registros do dia</h2>
        {day.entries.length === 0 ? <p className="card mt-2">Nenhum registro neste dia.</p> : (
          <ol className="mt-2 flex flex-col gap-2">
            {day.entries.map((e) => (
              <li key={e.id} className="card">
                <p className="text-sm text-muted">{formatTime(e.createdAt)} · {CATEGORY_LABEL[e.category]} · {e.authorName}</p>
                <p>{describeRoutine(e.category, e.data)}</p>
                {e.canDelete && <DeleteButton studentId={id} entryId={e.id} />}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
