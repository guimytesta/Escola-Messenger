import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as R from '@/lib/services/routine.ts';
import { RoutineTable } from './table.tsx';

export const metadata: Metadata = { title: 'Rotina diária' };

export default async function RoutinePage({ searchParams }: { searchParams: Promise<{ turma?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const classes = await guard(() => R.classesForRoutine(user.actor));
  const classId = classes.find((c) => c.id === sp.turma)?.id ?? classes[0]?.id;
  const sheet = classId ? await guard(() => R.routineSheet(user.actor, classId)) : null;

  return (
    <>
      <h1 className="text-4xl font-extrabold tracking-tight">Rotina</h1>
      {classes.length === 0 ? <p className="card mt-4">Você não tem turmas vinculadas.</p> : (
        <>
          <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1"><span className="font-medium">Turma</span>
              <select className="field" name="turma" defaultValue={classId}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.year})</option>)}</select></label>
            <button className="btn-ghost" type="submit">Abrir</button>
          </form>
          {sheet && (sheet.students.length === 0 ? <p className="card mt-4">Esta turma não tem alunos ativos.</p> : (
            <RoutineTable key={`${classId}-${sheet.date}`} classId={sheet.class.id} students={sheet.students} writable={sheet.writable} visible={sheet.visible} classNote={sheet.classNote} canWriteNote={sheet.canWriteNote} />
          ))}
        </>
      )}
    </>
  );
}
