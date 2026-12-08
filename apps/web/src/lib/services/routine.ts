import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { CATEGORY_RESOURCE, ROUTINE_CATEGORIES, checkDailyRecordAllowed, isIsoDate, isRoutineCategory, schoolToday, validateRoutine } from '@escola/core';
import type { RoutineCategory, RoutineData } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';

type Target = { studentId?: string; classId?: string };

const canRead = (actor: Actor, cat: RoutineCategory, t: Target) => allowed(actor, 'read', CATEGORY_RESOURCE[cat], t);
const canWrite = (actor: Actor, cat: RoutineCategory, t: Target) => allowed(actor, 'write', CATEGORY_RESOURCE[cat], t);

// Registra um item da rotina de HOJE. A presença é conferida aqui (mensagem clara) e, por baixo, pelo banco.
export async function addEntry(actor: Actor, studentId: string, category: string, raw: Record<string, unknown>): Promise<string> {
  if (!isRoutineCategory(category)) throw new ValidationError('Categoria inválida.');
  const v = validateRoutine(category, raw);
  if (!v.ok) throw new ValidationError(v.errors);
  const student = await loadStudentRef(studentId);
  if (!canWrite(actor, category, { studentId: student.id, classId: student.classId })) throw new ForbiddenError('Você não pode registrar esta informação para este aluno.');
  const today = schoolToday();
  const [att] = await db().select({ status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, student.id), eq(schema.attendanceRecords.recordDate, today)));
  const check = checkDailyRecordAllowed(att?.status);
  if (!check.ok) {
    throw new ValidationError(check.reason === 'absent'
      ? 'O aluno está ausente hoje: não é possível lançar a rotina.'
      : 'Registre a presença do aluno hoje antes de lançar a rotina.');
  }
  try {
    return await db().transaction(async (t) => {
      const [row] = await t.insert(schema.routineEntries).values({
        schoolId: actor.subject.schoolId, studentId: student.id, recordDate: today, category, data: v.data, createdBy: actor.id,
      }).returning({ id: schema.routineEntries.id });
      await audit({ actorUserId: actor.id, action: 'routine.created', entityType: 'routine_entry', entityId: row!.id, studentId: student.id, after: { category, date: today }, ip: actor.ip }, t);
      return row!.id;
    });
  } catch (e) { return translateDbError(e); }
}

export interface EntryView {
  id: string; category: RoutineCategory; data: RoutineData; createdAt: Date; authorName: string; canDelete: boolean;
}

// O que o ator pode ver e escrever na rotina do aluno em um dia. Sono e higiene só com a sinalização do vínculo.
export async function listDay(actor: Actor, studentId: string, date: string) {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  const student = await loadStudentRef(studentId);
  const t = { studentId: student.id, classId: student.classId };
  const visible = ROUTINE_CATEGORIES.filter((c) => canRead(actor, c, t));
  if (visible.length === 0) throw new ForbiddenError('Você não pode ver a rotina deste aluno.');
  const writable = date === schoolToday() ? ROUTINE_CATEGORIES.filter((c) => canWrite(actor, c, t)) : [];
  const rows = await db().select({
    id: schema.routineEntries.id, category: schema.routineEntries.category, data: schema.routineEntries.data, createdAt: schema.routineEntries.createdAt,
    createdBy: schema.routineEntries.createdBy, authorName: schema.users.displayName,
  }).from(schema.routineEntries).innerJoin(schema.users, eq(schema.users.id, schema.routineEntries.createdBy))
    .where(and(eq(schema.routineEntries.studentId, student.id), eq(schema.routineEntries.recordDate, date), inArray(schema.routineEntries.category, visible)))
    .orderBy(asc(schema.routineEntries.createdAt));
  const today = schoolToday();
  const entries: EntryView[] = rows.map((r) => ({
    id: r.id, category: r.category, data: r.data as RoutineData, createdAt: r.createdAt, authorName: r.authorName,
    canDelete: (r.createdBy === actor.id && date === today && canWrite(actor, r.category, t)) || allowed(actor, 'admin', CATEGORY_RESOURCE[r.category], t),
  }));
  return { student: { id: student.id, name: student.name }, date, visible, writable, entries };
}

export async function deleteEntry(actor: Actor, id: string) {
  requireUuid(id, 'Registro');
  const [e] = await db().select().from(schema.routineEntries).where(eq(schema.routineEntries.id, id));
  if (!e) throw new NotFoundError('Registro não encontrado.');
  const student = await loadStudentRef(e.studentId);
  const t = { studentId: student.id, classId: student.classId };
  const own = e.createdBy === actor.id && e.recordDate === schoolToday() && canWrite(actor, e.category, t);
  if (!own && !allowed(actor, 'admin', CATEGORY_RESOURCE[e.category], t)) throw new ForbiddenError('Só quem lançou (no mesmo dia) ou a administração apaga este registro.');
  await db().transaction(async (tx) => {
    await tx.delete(schema.routineEntries).where(eq(schema.routineEntries.id, id));
    await audit({ actorUserId: actor.id, action: 'routine.deleted', entityType: 'routine_entry', entityId: id, studentId: e.studentId, before: { category: e.category, date: e.recordDate }, ip: actor.ip }, tx);
  });
}

// ---------------------------------------------------------------- visão da turma

export async function classesForRoutine(actor: Actor) {
  const all = await db().select({ id: schema.classes.id, name: schema.classes.name, year: schema.classes.schoolYear })
    .from(schema.classes).where(eq(schema.classes.active, true)).orderBy(asc(schema.classes.name));
  return all.filter((c) => ROUTINE_CATEGORIES.some((cat) => canRead(actor, cat, { classId: c.id })));
}

export async function classOverview(actor: Actor, classId: string, date: string) {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  requireUuid(classId, 'Turma');
  const visible = ROUTINE_CATEGORIES.filter((c) => canRead(actor, c, { classId }));
  if (visible.length === 0) throw new ForbiddenError('Você não pode ver a rotina desta turma.');
  const [cls] = await db().select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes).where(eq(schema.classes.id, classId));
  if (!cls) throw new NotFoundError('Turma não encontrada.');
  const students = await db().select({ id: schema.students.id, name: schema.students.fullName }).from(schema.students)
    .innerJoin(schema.classStudents, eq(schema.classStudents.studentId, schema.students.id))
    .where(and(eq(schema.classStudents.classId, classId), eq(schema.students.status, 'active'))).orderBy(asc(schema.students.fullName));
  const ids = students.map((s) => s.id);
  const seeAttendance = allowed(actor, 'read', 'attendance', { classId });
  const att = !seeAttendance || ids.length === 0 ? [] : await db().select({ id: schema.attendanceRecords.studentId, status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.recordDate, date), inArray(schema.attendanceRecords.studentId, ids)));
  const counts = ids.length === 0 ? [] : await db().select({ id: schema.routineEntries.studentId, category: schema.routineEntries.category, n: sql<number>`count(*)::int` })
    .from(schema.routineEntries).where(and(eq(schema.routineEntries.recordDate, date), inArray(schema.routineEntries.studentId, ids), inArray(schema.routineEntries.category, visible)))
    .groupBy(schema.routineEntries.studentId, schema.routineEntries.category);
  return {
    class: cls, date, seeAttendance, visible,
    students: students.map((s) => ({
      id: s.id, name: s.name,
      status: (seeAttendance ? (att.find((a) => a.id === s.id)?.status ?? 'not_recorded') : null) as 'present' | 'absent' | 'not_recorded' | null,
      counts: Object.fromEntries(visible.map((c) => [c, counts.find((x) => x.id === s.id && x.category === c)?.n ?? 0])) as Record<RoutineCategory, number>,
    })),
  };
}


// ---------------------------------------------------------------- tabela da turma (lançamento em lote)

export const TABLE_MEALS = ['breakfast', 'lunch', 'snack'] as const;
export interface RoutineSlots {
  meals: Partial<Record<(typeof TABLE_MEALS)[number], string>>;
  mood?: string; sleep?: { from: string; to: string }; hygiene: string[]; activity?: string; note?: string;
}
export interface SheetStudent { id: string; name: string; status: 'present' | 'absent' | 'not_recorded'; canEdit: boolean; slots: RoutineSlots }

const sameData = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};

// A turma inteira em uma tabela: o que já foi lançado hoje por aluno, quem pode ser editado e a observação geral.
export async function routineSheet(actor: Actor, classId: string, date: string = schoolToday()) {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  requireUuid(classId, 'Turma');
  const t = { classId };
  const visible = ROUTINE_CATEGORIES.filter((c) => canRead(actor, c, t));
  if (visible.length === 0) throw new ForbiddenError('Você não pode ver a rotina desta turma.');
  const writable = date === schoolToday() ? ROUTINE_CATEGORIES.filter((c) => canWrite(actor, c, t)) : [];
  const [cls] = await db().select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes).where(eq(schema.classes.id, classId));
  if (!cls) throw new NotFoundError('Turma não encontrada.');
  const students = await db().select({ id: schema.students.id, name: schema.students.fullName }).from(schema.students)
    .innerJoin(schema.classStudents, eq(schema.classStudents.studentId, schema.students.id))
    .where(and(eq(schema.classStudents.classId, classId), eq(schema.students.status, 'active'))).orderBy(asc(schema.students.fullName));
  const ids = students.map((s) => s.id);
  const att = ids.length === 0 ? [] : await db().select({ id: schema.attendanceRecords.studentId, status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.recordDate, date), inArray(schema.attendanceRecords.studentId, ids)));
  const entries = ids.length === 0 ? [] : await db().select().from(schema.routineEntries)
    .where(and(eq(schema.routineEntries.recordDate, date), inArray(schema.routineEntries.studentId, ids), inArray(schema.routineEntries.category, visible)))
    .orderBy(asc(schema.routineEntries.createdAt));
  const rows: SheetStudent[] = students.map((s) => {
    const status = att.find((a) => a.id === s.id)?.status ?? 'not_recorded';
    const slots: RoutineSlots = { meals: {}, hygiene: [] };
    for (const e of entries.filter((x) => x.studentId === s.id)) {
      const d = e.data as Record<string, string>;
      if (e.category === 'meal' && (TABLE_MEALS as readonly string[]).includes(d.meal!)) slots.meals[d.meal as (typeof TABLE_MEALS)[number]] = d.amount;
      else if (e.category === 'behavior') slots.mood = d.mood;
      else if (e.category === 'sleep') slots.sleep = { from: d.from!, to: d.to! };
      else if (e.category === 'hygiene' && d.kind && !slots.hygiene.includes(d.kind)) slots.hygiene.push(d.kind);
      else if (e.category === 'activity') slots.activity = d.text;
      else if (e.category === 'note') slots.note = d.text;
    }
    return { id: s.id, name: s.name, status, canEdit: writable.length > 0 && status === 'present', slots };
  });
  const [note] = await db().select({ body: schema.routineClassNotes.body }).from(schema.routineClassNotes)
    .where(and(eq(schema.routineClassNotes.classId, classId), eq(schema.routineClassNotes.noteDate, date)));
  return { class: cls, date, isToday: date === schoolToday(), visible, writable, students: rows, classNote: note?.body ?? '', canWriteNote: writable.includes('activity') };
}

export interface BatchStudent {
  studentId: string;
  meals?: Record<string, string | null>; mood?: string | null; sleep?: { from: string; to: string } | null;
  hygiene?: Record<string, boolean>; activity?: string | null; note?: string | null;
}

// Grava só o que mudou: cada "casa" da tabela substitui o lançamento anterior do mesmo item (apaga e lança de novo,
// ambos na auditoria). Cada aluno é uma transação; o que falhar volta com a mensagem do aluno, sem impedir os demais.
export async function saveRoutineBatch(actor: Actor, classId: string, input: { students?: BatchStudent[]; classNote?: string | null }) {
  requireUuid(classId, 'Turma');
  const list = input.students ?? [];
  if (list.length > 200) throw new ValidationError('Alterações demais de uma vez.');
  const today = schoolToday();
  const members = new Set((await db().select({ id: schema.classStudents.studentId }).from(schema.classStudents).where(eq(schema.classStudents.classId, classId))).map((r) => r.id));
  const saved: string[] = [], errors: Record<string, string> = {};

  for (const item of list) {
    try {
      if (!members.has(item.studentId)) throw new NotFoundError('Aluno não está nesta turma.');
      const student = await loadStudentRef(item.studentId);
      const target = { studentId: student.id, classId: student.classId };
      const [att] = await db().select({ status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
        .where(and(eq(schema.attendanceRecords.studentId, student.id), eq(schema.attendanceRecords.recordDate, today)));
      const check = checkDailyRecordAllowed(att?.status);
      if (!check.ok) throw new ValidationError(check.reason === 'absent' ? 'Aluno ausente hoje.' : 'Registre a presença do aluno hoje antes de lançar a rotina.');

      // Lista de operações: [categoria, quem é "o mesmo item", dado novo ou null para limpar]
      const ops: { category: RoutineCategory; match: (d: Record<string, string>) => boolean; data: Record<string, unknown> | null }[] = [];
      for (const [meal, amount] of Object.entries(item.meals ?? {})) ops.push({ category: 'meal', match: (d) => d.meal === meal, data: amount ? { meal, amount } : null });
      if (item.mood !== undefined) ops.push({ category: 'behavior', match: () => true, data: item.mood ? { mood: item.mood } : null });
      if (item.sleep !== undefined) ops.push({ category: 'sleep', match: () => true, data: item.sleep ? { from: item.sleep.from, to: item.sleep.to } : null });
      for (const [kind, on] of Object.entries(item.hygiene ?? {})) ops.push({ category: 'hygiene', match: (d) => d.kind === kind, data: on ? { kind } : null });
      if (item.activity !== undefined) ops.push({ category: 'activity', match: () => true, data: item.activity?.trim() ? { text: item.activity } : null });
      if (item.note !== undefined) ops.push({ category: 'note', match: () => true, data: item.note?.trim() ? { text: item.note } : null });

      for (const op of ops) {
        if (!canWrite(actor, op.category, target)) throw new ForbiddenError('Você não pode registrar esta informação para este aluno.');
        if (op.data) { const v = validateRoutine(op.category, op.data); if (!v.ok) throw new ValidationError(v.errors); op.data = v.data; }
      }
      if (ops.length === 0) continue;

      await db().transaction(async (tx) => {
        for (const op of ops) {
          const existing = (await tx.select().from(schema.routineEntries).where(and(
            eq(schema.routineEntries.studentId, student.id), eq(schema.routineEntries.recordDate, today), eq(schema.routineEntries.category, op.category))))
            .filter((e) => op.match(e.data as Record<string, string>));
          if (op.data && existing.length === 1 && sameData(existing[0]!.data as Record<string, string>, op.data as Record<string, string>)) continue; // já está assim
          for (const e of existing) {
            const own = e.createdBy === actor.id;
            if (!own && !allowed(actor, 'admin', CATEGORY_RESOURCE[op.category], target)) throw new ForbiddenError('Este item foi lançado por outra pessoa; só ela ou a administração altera.');
            await tx.delete(schema.routineEntries).where(eq(schema.routineEntries.id, e.id));
            await audit({ actorUserId: actor.id, action: 'routine.deleted', entityType: 'routine_entry', entityId: e.id, studentId: student.id, before: { category: e.category, date: e.recordDate }, ip: actor.ip }, tx);
          }
          if (op.data) {
            const [row] = await tx.insert(schema.routineEntries).values({
              schoolId: actor.subject.schoolId, studentId: student.id, recordDate: today, category: op.category, data: op.data, createdBy: actor.id,
            }).returning({ id: schema.routineEntries.id });
            await audit({ actorUserId: actor.id, action: 'routine.created', entityType: 'routine_entry', entityId: row!.id, studentId: student.id, after: { category: op.category, date: today }, ip: actor.ip }, tx);
          }
        }
      });
      saved.push(student.id);
    } catch (e) {
      if (e instanceof ValidationError) errors[item.studentId] = e.messages.join(' ');
      else if (e instanceof ForbiddenError || e instanceof NotFoundError) errors[item.studentId] = e.message;
      else { try { translateDbError(e); } catch (x) { if (x instanceof ValidationError) { errors[item.studentId] = x.messages.join(' '); continue; } throw x; } }
    }
  }

  let noteSaved: boolean | undefined;
  if (input.classNote !== undefined) {
    if (!canWrite(actor, 'activity', { classId })) throw new ForbiddenError('Você não pode registrar a observação desta turma.');
    const body = (input.classNote ?? '').trim();
    if (body.length > 1000) throw new ValidationError('Observação da turma: máximo de 1000 caracteres.');
    await db().transaction(async (tx) => {
      if (!body) await tx.delete(schema.routineClassNotes).where(and(eq(schema.routineClassNotes.classId, classId), eq(schema.routineClassNotes.noteDate, today)));
      else await tx.insert(schema.routineClassNotes).values({ schoolId: actor.subject.schoolId, classId, noteDate: today, body, updatedBy: actor.id })
        .onConflictDoUpdate({ target: [schema.routineClassNotes.schoolId, schema.routineClassNotes.classId, schema.routineClassNotes.noteDate], set: { body, updatedBy: actor.id, updatedAt: new Date() } });
      await audit({ actorUserId: actor.id, action: 'routine.class_note_saved', entityType: 'class', entityId: classId, after: { date: today, cleared: !body }, ip: actor.ip }, tx);
    });
    noteSaved = true;
  }
  return { saved, errors, noteSaved };
}

// Observação geral da turma no dia, para a família (de qualquer filho da turma com acesso à rotina).
export async function classNoteForStudent(actor: Actor, studentId: string, date: string): Promise<string | null> {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  const student = await loadStudentRef(studentId);
  if (!student.classId) return null;
  if (!ROUTINE_CATEGORIES.some((c) => canRead(actor, c, { studentId: student.id, classId: student.classId }))) return null;
  const [n] = await db().select({ body: schema.routineClassNotes.body }).from(schema.routineClassNotes)
    .where(and(eq(schema.routineClassNotes.classId, student.classId), eq(schema.routineClassNotes.noteDate, date)));
  return n?.body ?? null;
}
