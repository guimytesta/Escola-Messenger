import { addDays, isIsoDate, schoolToday } from '@escola/core';
import { ForbiddenError, ValidationError, allowed } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';
import * as A from './attendance.ts';
import * as R from './routine.ts';
import * as M from './communication.ts';

// Calendário do filho para a família: presença por dia, mais rotina e eventos do dia escolhido.
// Cada bloco só aparece se a pessoa pode ler aquele módulo para este aluno (mesmas regras dos módulos).
export type DayStatus = 'present' | 'absent';

export async function childMonth(actor: Actor, studentId: string, year: number, month: number) {
  const s = await loadStudentRef(studentId);
  if (!allowed(actor, 'read', 'attendance', { studentId: s.id, classId: s.classId })) throw new ForbiddenError('Você não pode ver a frequência deste aluno.');
  const pad = (n: number) => String(n).padStart(2, '0');
  const first = `${year}-${pad(month)}-01`;
  const last = `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
  const rows = await A.history(actor, s.id, first, last);
  const presence: Record<string, DayStatus> = {};
  for (const r of rows) presence[r.date] = r.status as DayStatus;
  const events = await M.listEvents(actor, { from: new Date(`${first}T00:00:00-03:00`), to: new Date(`${addDays(last, 1)}T00:00:00-03:00`), limit: 200 });
  return { student: { id: s.id, name: s.name }, presence, events, today: schoolToday() };
}

export async function childDay(actor: Actor, studentId: string, date: string) {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  const s = await loadStudentRef(studentId);
  const presence = await A.getDay(actor, s.id, date).catch(() => null);
  const routine = await R.listDay(actor, s.id, date).then((d) => d.entries).catch(() => null);
  const classNote = await R.classNoteForStudent(actor, s.id, date).catch(() => null);
  const events = (await M.listEvents(actor, { from: new Date(`${date}T00:00:00-03:00`), to: new Date(`${addDays(date, 1)}T00:00:00-03:00`), limit: 50 }));
  return { presence, routine, classNote, events };
}

