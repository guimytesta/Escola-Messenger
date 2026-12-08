import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { addDays, schoolToday } from '@escola/core';
import { db, schema } from '../db.ts';
import { ForbiddenError, allowed } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';
import * as A from './attendance.ts';
import * as R from './routine.ts';
import * as H from './health.ts';
import * as Med from './medication.ts';
import * as L from './library.ts';
import * as N from './incidents.ts';

// Perfil 360º: só leitura, sem dados próprios. Cada bloco aparece se, e somente se, o ator pode ler aquele módulo
// para este aluno (as mesmas regras dos módulos); sem acesso a nenhum bloco, o perfil não abre.
async function section<T>(fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch (e) { if (e instanceof ForbiddenError) return null; throw e; }
}

export async function studentProfile(actor: Actor, studentId: string) {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  const today = schoolToday();
  const from = addDays(today, -29);

  const attendance = await section(async () => {
    const days = await A.history(actor, s.id, from, today);
    return { present: days.filter((d) => d.status === 'present').length, absent: days.filter((d) => d.status === 'absent').length, recent: days.slice(-10).reverse() };
  });
  const routine = await section(() => R.listDay(actor, s.id, today));
  const alerts = await section(() => H.listForStudent(actor, s.id));
  const medications = await section(async () => {
    const m = await Med.listForStudent(actor, s.id);
    return m.items.filter((i) => i.state === 'validated' || i.state === 'pending' || i.state === 'upcoming');
  });
  const library = await section(async () => (await L.listLoans(actor, { studentId: s.id })).slice(0, 10));
  const incidents = await section(async () => (await N.listForStudent(actor, s.id)).items.slice(0, 10));
  const consents = allowed(actor, 'read', 'authorizations', t)
    ? await db().select({ title: schema.consentRequests.title, kind: schema.consentRequests.kind, answer: schema.consentResponses.answer, option: sql<string | null>`(select o.label from consent_options o where o.id = ${schema.consentResponses.optionId})`, answeredAt: schema.consentResponses.answeredAt })
      .from(schema.consentResponses).innerJoin(schema.consentRequests, eq(schema.consentRequests.id, schema.consentResponses.requestId))
      .where(and(eq(schema.consentResponses.studentId, s.id), gte(schema.consentResponses.answeredAt, new Date(Date.now() - 365 * 864e5)))).orderBy(desc(schema.consentResponses.answeredAt)).limit(10)
    : null;

  if (![attendance, routine, alerts, medications, library, incidents, consents].some((x) => x !== null)) throw new ForbiddenError('Você não pode ver o perfil deste aluno.');
  return { student: { id: s.id, name: s.name }, today, from, attendance, routine, alerts, medications, library, incidents, consents };
}
