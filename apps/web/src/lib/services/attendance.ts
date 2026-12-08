import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { checkStatusChange, isIsoDate, schoolToday } from '@escola/core';
import type { AttendanceStatus } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { emit } from './events.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, clean, ensure, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef as loadStudent } from './student-ref.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];

async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

export function checkDate(date: string): string {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  return date;
}

async function hasDailyRecords(t: Pick<ReturnType<typeof db>, 'execute'>, studentId: string, date: string): Promise<boolean> {
  const r = await t.execute(sql`select student_has_daily_records(${studentId}::uuid, ${date}::date) as v`);
  return (r.rows[0] as { v: boolean }).v;
}

// Regras de quem pode o quê, para um aluno e uma data.
function powers(actor: Actor, student: { id: string; classId?: string }, date: string) {
  const target = { studentId: student.id, classId: student.classId };
  const isPast = date < schoolToday();
  return {
    isPast,
    canWrite: allowed(actor, 'write', 'attendance', target),
    canOverride: allowed(actor, 'admin', 'attendance', target), // coordenação: desfaz presença com registros e limpa o dia
    canCorrectPast: allowed(actor, 'write', 'attendance'), // escopo total: coordenação e secretaria
  };
}

// ------------------------------------------------------------------ folha

export interface SheetRow {
  studentId: string; name: string; status: AttendanceStatus; justification: string | null;
  hasDailyRecords: boolean; canMark: boolean; canUndo: boolean; needsJustification: boolean;
}

export async function classSheet(actor: Actor, classId: string, date: string) {
  checkDate(date);
  requireUuid(classId, 'Turma');
  ensure(actor, 'read', 'attendance', { classId });
  const [cls] = await db().select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes).where(eq(schema.classes.id, classId));
  if (!cls) throw new NotFoundError('Turma não encontrada.');
  const students = await db().select({ id: schema.students.id, name: schema.students.fullName }).from(schema.students)
    .innerJoin(schema.classStudents, eq(schema.classStudents.studentId, schema.students.id))
    .where(and(eq(schema.classStudents.classId, classId), eq(schema.students.status, 'active'))).orderBy(asc(schema.students.fullName));
  const records = students.length === 0 ? [] : await db().select().from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.recordDate, date), inArray(schema.attendanceRecords.studentId, students.map((s) => s.id))));
  const byStudent = new Map(records.map((r) => [r.studentId, r]));
  const rows: SheetRow[] = [];
  for (const s of students) {
    const p = powers(actor, { id: s.id, classId }, date);
    const r = byStudent.get(s.id);
    const status: AttendanceStatus = r?.status ?? 'not_recorded';
    rows.push({
      studentId: s.id, name: s.name, status, justification: r?.justification ?? null,
      hasDailyRecords: status === 'present' ? await hasDailyRecords(db(), s.id, date) : false,
      canMark: p.canWrite && (!p.isPast || p.canCorrectPast), canUndo: p.canOverride, needsJustification: p.isPast,
    });
  }
  return {
    class: cls, date, today: schoolToday(), students: rows,
    counts: { present: rows.filter((r) => r.status === 'present').length, absent: rows.filter((r) => r.status === 'absent').length, notRecorded: rows.filter((r) => r.status === 'not_recorded').length },
  };
}

// Turmas que o ator pode ver na frequência.
export async function classesForAttendance(actor: Actor) {
  const all = await db().select({ id: schema.classes.id, name: schema.classes.name, year: schema.classes.schoolYear })
    .from(schema.classes).where(eq(schema.classes.active, true)).orderBy(asc(schema.classes.name));
  return all.filter((c) => allowed(actor, 'read', 'attendance', { classId: c.id }));
}

// ---------------------------------------------------------------- registrar

export interface SetInput { studentId: string; date: string; status: AttendanceStatus; justification?: string }

export async function setAttendance(actor: Actor, input: SetInput): Promise<void> {
  const date = checkDate(input.date);
  const to = input.status;
  if (!['present', 'absent', 'not_recorded'].includes(to)) throw new ValidationError('Situação inválida.');
  if (date > schoolToday()) throw new ValidationError('Não é possível registrar a presença de dias futuros.');
  const student = await loadStudent(input.studentId);
  const p = powers(actor, student, date);
  if (!p.canWrite) throw new ForbiddenError('Você não pode registrar a presença deste aluno.');
  if (p.isPast && !p.canCorrectPast) throw new ForbiddenError('Só a coordenação ou a secretaria corrigem dias anteriores.');
  const justification = clean(input.justification) || undefined;
  if (justification && justification.length > 500) throw new ValidationError('Justificativa longa demais (máximo 500 caracteres).');
  if (to === 'not_recorded' && !p.canOverride) throw new ForbiddenError('Só a coordenação desfaz um registro de presença.');

  await tx(async (t) => {
    const [cur] = await t.select().from(schema.attendanceRecords)
      .where(and(eq(schema.attendanceRecords.studentId, student.id), eq(schema.attendanceRecords.recordDate, date)));
    const from: AttendanceStatus = cur?.status ?? 'not_recorded';
    if (from === to && (to !== 'absent' || (cur?.justification ?? undefined) === justification)) return; // nada a mudar
    const records = await hasDailyRecords(t, student.id, date);
    const check = checkStatusChange({
      from, to, hasDailyRecords: records, actorCanOverride: p.canOverride, isPastDay: p.isPast, actorCanCorrectPast: p.canCorrectPast, justification,
    });
    if (!check.ok) {
      throw new ValidationError(check.reason === 'has_records'
        ? 'Já há registros do dia para este aluno (rotina, empréstimo...). Só a coordenação desfaz a presença, com justificativa.'
        : check.reason === 'past_day_forbidden' ? 'Só a coordenação ou a secretaria corrigem dias anteriores.'
          : 'Informe a justificativa da correção.');
    }
    if (to === 'not_recorded' && !justification) throw new ValidationError('Informe a justificativa para desfazer o registro.');
    // Coordenação desfazendo presença com registros: libera a trava do banco só nesta transação.
    if (records && from === 'present' && to !== 'present') await t.execute(sql`select set_config('app.attendance_override', 'on', true)`);

    let recordId = cur?.id;
    if (to === 'not_recorded') {
      await t.delete(schema.attendanceRecords).where(eq(schema.attendanceRecords.id, cur!.id));
    } else if (cur) {
      await t.update(schema.attendanceRecords).set({ status: to, justification: justification ?? null, changedBy: actor.id }).where(eq(schema.attendanceRecords.id, cur.id));
    } else {
      const [row] = await t.insert(schema.attendanceRecords).values({
        schoolId: actor.subject.schoolId, studentId: student.id, recordDate: date, status: to, justification: justification ?? null, changedBy: actor.id,
      }).returning({ id: schema.attendanceRecords.id });
      recordId = row!.id;
    }
    await audit({
      actorUserId: actor.id, action: 'attendance.changed', entityType: 'attendance', entityId: recordId, studentId: student.id,
      before: { date, status: from, justification: cur?.justification ?? null }, after: { date, status: to, justification: justification ?? null }, ip: actor.ip,
    }, t);
    if (to === 'absent' && from !== 'absent' && date === schoolToday()) await notifyAbsence(t, actor, student.id);
  });
}

// Grava várias presenças de uma vez (tabela da turma). Cada aluno segue as mesmas regras de setAttendance;
// o que falhar volta com a mensagem daquele aluno, sem impedir os demais.
export async function saveAttendanceBatch(actor: Actor, input: { date: string; changes: { studentId: string; status: string; justification?: string }[] }): Promise<{ saved: string[]; errors: Record<string, string> }> {
  const date = checkDate(input.date);
  if (!Array.isArray(input.changes) || input.changes.length === 0) throw new ValidationError('Nada para salvar.');
  if (input.changes.length > 200) throw new ValidationError('Alterações demais de uma vez.');
  const saved: string[] = [], errors: Record<string, string> = {};
  for (const c of input.changes) {
    try {
      await setAttendance(actor, { studentId: c.studentId, date, status: c.status as 'present' | 'absent' | 'not_recorded', justification: c.justification });
      saved.push(c.studentId);
    } catch (e) {
      if (e instanceof ValidationError) errors[c.studentId] = e.messages.join(' ');
      else if (e instanceof ForbiddenError || e instanceof NotFoundError) errors[c.studentId] = e.message;
      else throw e;
    }
  }
  return { saved, errors };
}

// Aviso aos responsáveis, conforme a configuração da escola. Texto genérico: sem nome do aluno.
async function notifyAbsence(t: Tx, actor: Actor, studentId: string) {
  const [cfg] = await t.select({ a: schema.schoolSettings.attendance }).from(schema.schoolSettings).where(eq(schema.schoolSettings.schoolId, actor.subject.schoolId));
  if ((cfg?.a as { notifyAbsence?: boolean } | undefined)?.notifyAbsence === false) return;
  const r = await t.execute(sql`
    select distinct g.user_id as id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id
    where sg.student_id = ${studentId}::uuid and g.user_id is not null and u.status = 'active'
      and not exists (select 1 from notifications n where n.user_id = g.user_id and n.kind = 'attendance'
        and n.entity_id = ${studentId}::uuid and n.created_at > now() - interval '6 hours')`); // não repete se a presença foi trocada várias vezes
  const userIds = (r.rows as { id: string }[]).map((x) => x.id);
  if (userIds.length === 0) return;
  await t.insert(schema.notifications).values(userIds.map((userId) => ({ schoolId: actor.subject.schoolId, userId, kind: 'attendance' as const, entityId: studentId })));
  await emit(t, actor.subject.schoolId, 'attendance.absent', { userIds });
}

// Marca como presentes todos os alunos da turma que ainda não têm registro hoje.
export async function markAllPresent(actor: Actor, classId: string): Promise<number> {
  requireUuid(classId, 'Turma');
  const date = schoolToday();
  const sheet = await classSheet(actor, classId, date);
  const todo = sheet.students.filter((s) => s.status === 'not_recorded' && s.canMark);
  if (todo.length === 0) return 0;
  return tx(async (t) => {
    for (const s of todo) {
      const [row] = await t.insert(schema.attendanceRecords).values({
        schoolId: actor.subject.schoolId, studentId: s.studentId, recordDate: date, status: 'present', changedBy: actor.id,
      }).onConflictDoNothing().returning({ id: schema.attendanceRecords.id });
      if (!row) continue;
      await audit({
        actorUserId: actor.id, action: 'attendance.changed', entityType: 'attendance', entityId: row.id, studentId: s.studentId,
        before: { date, status: 'not_recorded', justification: null }, after: { date, status: 'present', justification: null }, ip: actor.ip,
      }, t);
    }
    return todo.length;
  });
}

// ------------------------------------------------------------------ leitura

export async function getDay(actor: Actor, studentId: string, date: string) {
  checkDate(date);
  const student = await loadStudent(studentId);
  ensure(actor, 'read', 'attendance', { studentId: student.id, classId: student.classId });
  const [r] = await db().select().from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, student.id), eq(schema.attendanceRecords.recordDate, date)));
  return { status: (r?.status ?? 'not_recorded') as AttendanceStatus, justification: r?.justification ?? null };
}

export async function history(actor: Actor, studentId: string, from: string, to: string) {
  checkDate(from); checkDate(to);
  const student = await loadStudent(studentId);
  ensure(actor, 'read', 'attendance', { studentId: student.id, classId: student.classId });
  return db().select({ date: schema.attendanceRecords.recordDate, status: schema.attendanceRecords.status, justification: schema.attendanceRecords.justification })
    .from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, student.id), gte(schema.attendanceRecords.recordDate, from), lte(schema.attendanceRecords.recordDate, to)))
    .orderBy(asc(schema.attendanceRecords.recordDate));
}

// ------------------------------------------------------------ configuração

export async function getNotifyAbsence(actor: Actor): Promise<boolean> {
  ensure(actor, 'admin', 'settings');
  const [r] = await db().select({ a: schema.schoolSettings.attendance }).from(schema.schoolSettings).where(eq(schema.schoolSettings.schoolId, actor.subject.schoolId));
  return (r?.a as { notifyAbsence?: boolean } | undefined)?.notifyAbsence !== false;
}

export async function setNotifyAbsence(actor: Actor, value: boolean) {
  ensure(actor, 'admin', 'settings');
  const before = await getNotifyAbsence(actor);
  await tx(async (t) => {
    await t.insert(schema.schoolSettings).values({ schoolId: actor.subject.schoolId, attendance: { notifyAbsence: value } })
      .onConflictDoUpdate({ target: schema.schoolSettings.schoolId, set: { attendance: { notifyAbsence: value } } });
    await audit({ actorUserId: actor.id, action: 'settings.attendance_updated', entityType: 'school_settings', entityId: actor.subject.schoolId, before: { notifyAbsence: before }, after: { notifyAbsence: value }, ip: actor.ip }, t);
  });
}

