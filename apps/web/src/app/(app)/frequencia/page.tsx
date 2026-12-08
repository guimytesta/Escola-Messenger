import type { Metadata } from 'next';
import Link from 'next/link';
import { addDays, isIsoDate, schoolToday } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDay } from '@/lib/dates.ts';
import * as A from '@/lib/services/attendance.ts';
import { AttendanceTable } from './table.tsx';

export const metadata: Metadata = { title: 'Frequência' };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ turma?: string; data?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const classes = await guard(() => A.classesForAttendance(user.actor));
  const today = schoolToday();
  const date = sp.data && isIsoDate(sp.data) && sp.data <= today ? sp.data : today;
  const classId = classes.find((c) => c.id === sp.turma)?.id ?? classes[0]?.id;
  const sheet = classId ? await guard(() => A.classSheet(user.actor, classId, date)) : null;
  const q = (d: string) => `/frequencia?turma=${classId}&data=${d}`;

  return (
    <>
      <h1 className="text-xl font-semibold">Frequência</h1>
      {classes.length === 0 ? <p className="card mt-4">Você não tem turmas vinculadas para registrar a frequência.</p> : (
        <>
          <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1"><span className="font-medium">Turma</span>
              <select className="field" name="turma" defaultValue={classId}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.year})</option>)}</select></label>
            <input type="hidden" name="data" value={date} />
            <button className="btn-ghost" type="submit">Abrir</button>
          </form>
          <nav className="mt-3 flex items-center justify-between gap-2" aria-label="Dia">
            <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={q(addDays(date, -1))}>‹ Dia anterior</Link>
            <p className="text-center font-semibold first-letter:uppercase">{formatDay(new Date(`${date}T12:00:00-03:00`))}{date === today ? ' (hoje)' : ''}</p>
            {date < today ? <Link className="btn-ghost whitespace-nowrap px-3 text-sm" href={q(addDays(date, 1))}>Próximo ›</Link> : <span className="w-24" />}
          </nav>
          {sheet && (sheet.students.length === 0 ? <p className="card mt-4">Esta turma não tem alunos ativos.</p> :
            <AttendanceTable key={`${classId}-${date}`} date={date} isToday={date === today} rows={sheet.students} />)}
        </>
      )}
    </>
  );
}
