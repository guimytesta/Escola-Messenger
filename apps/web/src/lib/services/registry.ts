import { and, asc, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { parseDate } from '@escola/core';
import type { ImportIssue, ImportStudent } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import {
  EMAIL, NotFoundError, ValidationError, allowed, clean, ensure, requireUuid, translateDbError,
} from './context.ts';
import type { Actor } from './context.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];

async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try {
    return await db().transaction(fn);
  } catch (e) {
    return translateDbError(e);
  }
}

// ---------------------------------------------------------------- estrutura

export async function listStructure(actor: Actor) {
  ensure(actor, 'read', 'directory');
  const d = db();
  const [levels, shifts, classes] = await Promise.all([
    d.select().from(schema.educationLevels).orderBy(asc(schema.educationLevels.position), asc(schema.educationLevels.name)),
    d.select().from(schema.shifts).orderBy(asc(schema.shifts.name)),
    d.select({
      id: schema.classes.id, name: schema.classes.name, schoolYear: schema.classes.schoolYear,
      active: schema.classes.active, educationLevelId: schema.classes.educationLevelId,
      shiftId: schema.classes.shiftId,
      students: sql<number>`(select count(*)::int from class_students cs where cs.class_id = ${schema.classes.id})`,
    }).from(schema.classes).orderBy(desc(schema.classes.schoolYear), asc(schema.classes.name)),
  ]);
  return { levels, shifts, classes };
}

function requireName(value: unknown, what: string): string {
  const v = clean(value);
  if (!v) throw new ValidationError(`Informe o nome ${what}.`);
  if (v.length > 120) throw new ValidationError(`O nome ${what} é longo demais (máximo 120 caracteres).`);
  return v;
}

export async function createLevel(actor: Actor, input: { name: string }) {
  ensure(actor, 'write', 'registry');
  const name = requireName(input.name, 'do nível de ensino');
  return tx(async (t) => {
    const [row] = await t.insert(schema.educationLevels)
      .values({ schoolId: actor.subject.schoolId, name }).returning({ id: schema.educationLevels.id });
    await audit({ actorUserId: actor.id, action: 'level.created', entityType: 'education_level', entityId: row!.id, after: { name }, ip: actor.ip }, t);
    return row!.id;
  });
}

export async function createShift(actor: Actor, input: { name: string }) {
  ensure(actor, 'write', 'registry');
  const name = requireName(input.name, 'do turno');
  return tx(async (t) => {
    const [row] = await t.insert(schema.shifts)
      .values({ schoolId: actor.subject.schoolId, name }).returning({ id: schema.shifts.id });
    await audit({ actorUserId: actor.id, action: 'shift.created', entityType: 'shift', entityId: row!.id, after: { name }, ip: actor.ip }, t);
    return row!.id;
  });
}

export async function createClass(actor: Actor, input: { name: string; schoolYear: number; levelId?: string; shiftId?: string }) {
  ensure(actor, 'write', 'registry');
  const name = requireName(input.name, 'da turma');
  const year = Number(input.schoolYear);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ValidationError('Ano letivo inválido.');
  const levelId = input.levelId ? requireUuid(input.levelId, 'Nível de ensino') : null;
  const shiftId = input.shiftId ? requireUuid(input.shiftId, 'Turno') : null;
  return tx(async (t) => {
    const [row] = await t.insert(schema.classes).values({
      schoolId: actor.subject.schoolId, name, schoolYear: year, educationLevelId: levelId, shiftId,
    }).returning({ id: schema.classes.id });
    await audit({
      actorUserId: actor.id, action: 'class.created', entityType: 'class', entityId: row!.id,
      after: { name, schoolYear: year, levelId, shiftId }, ip: actor.ip,
    }, t);
    return row!.id;
  });
}

export async function setClassActive(actor: Actor, classId: string, active: boolean) {
  ensure(actor, 'write', 'registry');
  requireUuid(classId, 'Turma');
  await tx(async (t) => {
    const r = await t.update(schema.classes).set({ active }).where(eq(schema.classes.id, classId)).returning({ id: schema.classes.id });
    if (r.length === 0) throw new NotFoundError('Turma não encontrada.');
    await audit({ actorUserId: actor.id, action: active ? 'class.activated' : 'class.deactivated', entityType: 'class', entityId: classId, ip: actor.ip }, t);
  });
}

// ----------------------------------------------------------------- alunos

function currentClassJoin() {
  // Turma do ano letivo mais recente do aluno. A coluna é qualificada à mão: o Drizzle a emitiria sem
  // tabela e, dentro de subconsultas com outra tabela que tenha `id`, apontaria para a coluna errada.
  return sql`(select cs.class_id from class_students cs where cs.student_id = "students"."id"
    order by cs.school_year desc limit 1)`;
}

export async function listStudents(actor: Actor, opts: { q?: string; classId?: string; includeInactive?: boolean } = {}) {
  ensure(actor, 'read', 'directory');
  const filters = [];
  const q = clean(opts.q);
  if (q) filters.push(ilike(schema.students.fullName, `%${q.replace(/[\\%_]/g, '\\$&')}%`));
  if (!opts.includeInactive) filters.push(eq(schema.students.status, 'active'));
  if (opts.classId) filters.push(sql`${currentClassJoin()} = ${requireUuid(opts.classId, 'Turma')}`);
  return db().select({
    id: schema.students.id, fullName: schema.students.fullName, status: schema.students.status,
    classId: sql<string | null>`${currentClassJoin()}`,
    className: sql<string | null>`(select c.name from classes c where c.id = ${currentClassJoin()})`,
  }).from(schema.students).where(filters.length ? and(...filters) : undefined)
    .orderBy(asc(schema.students.fullName)).limit(500);
}

export interface GuardianLinkView {
  guardianId: string; fullName: string; email: string | null; phone: string | null;
  relationship: string; viewHealth: boolean; emergencyContact: boolean; hasAccess: boolean;
}

// Dados básicos (diretório) para toda a equipe; cadastro completo só com permissão sobre o aluno.
export async function getStudent(actor: Actor, id: string) {
  ensure(actor, 'read', 'directory');
  requireUuid(id, 'Aluno');
  const d = db();
  const [base] = await d.select({
    id: schema.students.id, fullName: schema.students.fullName, status: schema.students.status,
    classId: sql<string | null>`${currentClassJoin()}`,
    className: sql<string | null>`(select c.name from classes c where c.id = ${currentClassJoin()})`,
  }).from(schema.students).where(eq(schema.students.id, id));
  if (!base) throw new NotFoundError('Aluno não encontrado.');

  const target = { studentId: id, classId: base.classId ?? undefined };
  const canRegistry = allowed(actor, 'read', 'registry', target);
  if (!canRegistry) return { ...base, canRegistry: false as const, canEdit: false, detail: null };

  const [row] = await d.select({
    birthDate: schema.students.birthDate, registration: schema.students.registration,
  }).from(schema.students).where(eq(schema.students.id, id));
  const links = await d.select({
    guardianId: schema.guardians.id, fullName: schema.guardians.fullName, email: schema.guardians.email,
    phone: schema.guardians.phone, relationship: schema.studentGuardians.relationship,
    permissions: schema.studentGuardians.permissions, emergencyContact: schema.studentGuardians.emergencyContact,
    userId: schema.guardians.userId,
  }).from(schema.studentGuardians)
    .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
    .where(eq(schema.studentGuardians.studentId, id))
    .orderBy(asc(schema.guardians.fullName));
  const guardians: GuardianLinkView[] = links.map((l) => ({
    guardianId: l.guardianId, fullName: l.fullName, email: l.email, phone: l.phone,
    relationship: l.relationship, viewHealth: l.permissions.includes('view_health'),
    emergencyContact: l.emergencyContact, hasAccess: l.userId !== null,
  }));
  return {
    ...base, canRegistry: true as const, canEdit: allowed(actor, 'write', 'registry', target),
    detail: { birthDate: row!.birthDate, registration: row!.registration, guardians },
  };
}

function validateStudent(input: { fullName: string; birthDate: string; registration?: string }) {
  const fullName = requireName(input.fullName, 'do aluno');
  const birthDate = parseDate(input.birthDate);
  if (!birthDate) throw new ValidationError('Data de nascimento inválida. Use DD/MM/AAAA.');
  if (birthDate > new Date().toISOString().slice(0, 10)) throw new ValidationError('A data de nascimento não pode ser no futuro.');
  const registration = clean(input.registration) || null;
  if (registration && registration.length > 40) throw new ValidationError('Matrícula longa demais.');
  return { fullName, birthDate, registration };
}

export async function createStudent(actor: Actor, input: { fullName: string; birthDate: string; registration?: string; classId?: string }) {
  ensure(actor, 'write', 'registry');
  const v = validateStudent(input);
  const classId = input.classId ? requireUuid(input.classId, 'Turma') : null;
  return tx(async (t) => {
    const [row] = await t.insert(schema.students).values({ schoolId: actor.subject.schoolId, ...v })
      .returning({ id: schema.students.id });
    const id = row!.id;
    if (classId) await t.insert(schema.classStudents).values({ schoolId: actor.subject.schoolId, classId, studentId: id, schoolYear: 0 });
    await audit({
      actorUserId: actor.id, action: 'student.created', entityType: 'student', entityId: id, studentId: id,
      after: { ...v, classId }, ip: actor.ip,
    }, t);
    return id;
  });
}

export async function updateStudent(
  actor: Actor, id: string,
  input: { fullName: string; birthDate: string; registration?: string; status: 'active' | 'inactive' },
) {
  requireUuid(id, 'Aluno');
  const current = await getStudent(actor, id);
  ensure(actor, 'write', 'registry', { studentId: id, classId: current.classId ?? undefined });
  const v = validateStudent(input);
  if (input.status !== 'active' && input.status !== 'inactive') throw new ValidationError('Situação inválida.');
  const before = { fullName: current.fullName, birthDate: current.detail?.birthDate, registration: current.detail?.registration, status: current.status };
  await tx(async (t) => {
    await t.update(schema.students).set({ ...v, status: input.status }).where(eq(schema.students.id, id));
    await audit({
      actorUserId: actor.id, action: 'student.updated', entityType: 'student', entityId: id, studentId: id,
      before, after: { ...v, status: input.status }, ip: actor.ip,
    }, t);
  });
}

// Matricula (ou transfere) o aluno na turma; vale um aluno por turma em cada ano letivo.
export async function enrollStudent(actor: Actor, studentId: string, classId: string) {
  ensure(actor, 'write', 'registry');
  requireUuid(studentId, 'Aluno'); requireUuid(classId, 'Turma');
  await tx(async (t) => {
    const [cls] = await t.select({ year: schema.classes.schoolYear, active: schema.classes.active })
      .from(schema.classes).where(eq(schema.classes.id, classId));
    if (!cls) throw new NotFoundError('Turma não encontrada.');
    if (!cls.active) throw new ValidationError('A turma está inativa.');
    const [stu] = await t.select({ id: schema.students.id }).from(schema.students).where(eq(schema.students.id, studentId));
    if (!stu) throw new NotFoundError('Aluno não encontrado.');
    const previous = await t.delete(schema.classStudents)
      .where(and(eq(schema.classStudents.studentId, studentId), eq(schema.classStudents.schoolYear, cls.year)))
      .returning({ classId: schema.classStudents.classId });
    await t.insert(schema.classStudents).values({ schoolId: actor.subject.schoolId, classId, studentId, schoolYear: cls.year });
    await audit({
      actorUserId: actor.id, action: 'student.enrolled', entityType: 'student', entityId: studentId, studentId,
      before: { classId: previous[0]?.classId ?? null }, after: { classId, schoolYear: cls.year }, ip: actor.ip,
    }, t);
  });
}

// ------------------------------------------------------------ responsáveis

export interface GuardianInput {
  fullName: string; email?: string; phone?: string; relationship: string;
  viewHealth?: boolean; emergencyContact?: boolean;
}

function validateGuardian(input: GuardianInput) {
  const fullName = requireName(input.fullName, 'do responsável');
  const email = clean(input.email).toLowerCase() || null;
  if (email && !EMAIL.test(email)) throw new ValidationError('E-mail do responsável inválido.');
  const phone = clean(input.phone) || null;
  if (phone && phone.length > 30) throw new ValidationError('Telefone longo demais.');
  const relationship = clean(input.relationship);
  if (!relationship) throw new ValidationError('Informe o parentesco.');
  if (relationship.length > 40) throw new ValidationError('Parentesco longo demais.');
  return { fullName, email, phone, relationship };
}

const permsOf = (viewHealth?: boolean) => (viewHealth ? ['view_health'] : []);

// Vincula um responsável ao aluno; se já existir um com o mesmo e-mail na escola, reaproveita.
export async function addGuardian(actor: Actor, studentId: string, input: GuardianInput) {
  requireUuid(studentId, 'Aluno');
  const student = await getStudent(actor, studentId);
  ensure(actor, 'write', 'registry', { studentId, classId: student.classId ?? undefined });
  const v = validateGuardian(input);
  return tx(async (t) => {
    let guardianId: string | undefined;
    if (v.email) {
      const [existing] = await t.select({ id: schema.guardians.id }).from(schema.guardians).where(eq(schema.guardians.email, v.email));
      guardianId = existing?.id;
    }
    if (!guardianId) {
      const [g] = await t.insert(schema.guardians)
        .values({ schoolId: actor.subject.schoolId, fullName: v.fullName, email: v.email, phone: v.phone })
        .returning({ id: schema.guardians.id });
      guardianId = g!.id;
    }
    await t.insert(schema.studentGuardians).values({
      schoolId: actor.subject.schoolId, studentId, guardianId, relationship: v.relationship,
      permissions: permsOf(input.viewHealth), emergencyContact: !!input.emergencyContact,
    });
    await audit({
      actorUserId: actor.id, action: 'guardian.linked', entityType: 'student_guardian', entityId: guardianId, studentId,
      after: { relationship: v.relationship, viewHealth: !!input.viewHealth, emergencyContact: !!input.emergencyContact }, ip: actor.ip,
    }, t);
    return guardianId;
  });
}

export async function updateGuardianLink(
  actor: Actor, studentId: string, guardianId: string,
  input: { relationship: string; viewHealth: boolean; emergencyContact: boolean },
) {
  requireUuid(studentId, 'Aluno'); requireUuid(guardianId, 'Responsável');
  const student = await getStudent(actor, studentId);
  ensure(actor, 'write', 'registry', { studentId, classId: student.classId ?? undefined });
  const relationship = clean(input.relationship);
  if (!relationship) throw new ValidationError('Informe o parentesco.');
  await tx(async (t) => {
    const [before] = await t.select().from(schema.studentGuardians)
      .where(and(eq(schema.studentGuardians.studentId, studentId), eq(schema.studentGuardians.guardianId, guardianId)));
    if (!before) throw new NotFoundError('Vínculo não encontrado.');
    await t.update(schema.studentGuardians).set({
      relationship, permissions: permsOf(input.viewHealth), emergencyContact: input.emergencyContact,
    }).where(and(eq(schema.studentGuardians.studentId, studentId), eq(schema.studentGuardians.guardianId, guardianId)));
    await audit({
      actorUserId: actor.id, action: 'guardian.link_updated', entityType: 'student_guardian', entityId: guardianId, studentId,
      before: { relationship: before.relationship, viewHealth: before.permissions.includes('view_health'), emergencyContact: before.emergencyContact },
      after: { relationship, viewHealth: input.viewHealth, emergencyContact: input.emergencyContact }, ip: actor.ip,
    }, t);
  });
}

export async function removeGuardianLink(actor: Actor, studentId: string, guardianId: string) {
  requireUuid(studentId, 'Aluno'); requireUuid(guardianId, 'Responsável');
  const student = await getStudent(actor, studentId);
  ensure(actor, 'write', 'registry', { studentId, classId: student.classId ?? undefined });
  await tx(async (t) => {
    const r = await t.delete(schema.studentGuardians)
      .where(and(eq(schema.studentGuardians.studentId, studentId), eq(schema.studentGuardians.guardianId, guardianId)))
      .returning({ id: schema.studentGuardians.guardianId });
    if (r.length === 0) throw new NotFoundError('Vínculo não encontrado.');
    await audit({ actorUserId: actor.id, action: 'guardian.unlinked', entityType: 'student_guardian', entityId: guardianId, studentId, ip: actor.ip }, t);
  });
}

// --------------------------------------------------------------- importação

export interface ImportResult {
  students: number; skipped: number; guardiansCreated: number; guardiansLinked: number; enrolled: number;
  issues: ImportIssue[];
}

class Rollback extends Error {}

// Com commit=false executa tudo numa transação e desfaz: a prévia reflete exatamente o que seria gravado.
export async function importStudents(actor: Actor, rows: ImportStudent[], commit: boolean): Promise<ImportResult> {
  ensure(actor, 'write', 'registry');
  const result: ImportResult = { students: 0, skipped: 0, guardiansCreated: 0, guardiansLinked: 0, enrolled: 0, issues: [] };
  try {
    await db().transaction(async (t) => {
      const classes = await t.select({ id: schema.classes.id, name: schema.classes.name, year: schema.classes.schoolYear })
        .from(schema.classes).where(eq(schema.classes.active, true));
      const byName = new Map<string, typeof classes>();
      for (const c of classes) byName.set(c.name.toLowerCase(), [...(byName.get(c.name.toLowerCase()) ?? []), c]);

      const existing = await t.select({
        id: schema.students.id, name: schema.students.fullName, birth: schema.students.birthDate, reg: schema.students.registration,
      }).from(schema.students);
      const regs = new Set(existing.filter((s) => s.reg).map((s) => s.reg!));
      const nameBirth = new Set(existing.map((s) => `${s.name.toLowerCase()}|${s.birth}`));

      const audits: Parameters<typeof audit>[0] = [];
      for (const s of rows) {
        if ((s.registration && regs.has(s.registration)) || nameBirth.has(`${s.name.toLowerCase()}|${s.birthDate}`)) {
          result.skipped++;
          result.issues.push({ line: s.line, message: `${s.name}: já cadastrado; linha ignorada.` });
          continue;
        }
        let classId: string | null = null;
        if (s.className) {
          const matches = byName.get(s.className.toLowerCase()) ?? [];
          if (matches.length === 0) {
            result.issues.push({ line: s.line, message: `turma "${s.className}" não existe ou está inativa` });
            continue;
          }
          if (matches.length > 1) {
            result.issues.push({ line: s.line, message: `há mais de uma turma ativa "${s.className}" (anos diferentes); ajuste antes de importar` });
            continue;
          }
          classId = matches[0]!.id;
        }
        const [stu] = await t.insert(schema.students).values({
          schoolId: actor.subject.schoolId, fullName: s.name, birthDate: s.birthDate, registration: s.registration,
        }).returning({ id: schema.students.id });
        const studentId = stu!.id;
        result.students++;
        if (s.registration) regs.add(s.registration);
        nameBirth.add(`${s.name.toLowerCase()}|${s.birthDate}`);
        if (classId) {
          await t.insert(schema.classStudents).values({ schoolId: actor.subject.schoolId, classId, studentId, schoolYear: 0 });
          result.enrolled++;
        }
        for (const g of s.guardians) {
          let guardianId: string | undefined;
          if (g.email) {
            const [e] = await t.select({ id: schema.guardians.id }).from(schema.guardians).where(eq(schema.guardians.email, g.email));
            guardianId = e?.id;
          }
          if (!guardianId) {
            const [created] = await t.insert(schema.guardians).values({
              schoolId: actor.subject.schoolId, fullName: g.name, email: g.email, phone: g.phone,
            }).returning({ id: schema.guardians.id });
            guardianId = created!.id;
            result.guardiansCreated++;
          }
          await t.insert(schema.studentGuardians).values({
            schoolId: actor.subject.schoolId, studentId, guardianId, relationship: g.relationship,
          }).onConflictDoNothing();
          result.guardiansLinked++;
        }
        audits.push({
          actorUserId: actor.id, action: 'student.created', entityType: 'student', entityId: studentId, studentId,
          after: { fullName: s.name, birthDate: s.birthDate, registration: s.registration, classId, source: 'csv' }, ip: actor.ip,
        });
      }
      if (commit) {
        await audit(audits, t);
        await audit({
          actorUserId: actor.id, action: 'students.imported', entityType: 'import',
          after: { students: result.students, skipped: result.skipped, guardiansCreated: result.guardiansCreated }, ip: actor.ip,
        }, t);
      } else {
        throw new Rollback();
      }
    });
  } catch (e) {
    if (!(e instanceof Rollback)) return translateDbError(e);
  }
  result.issues.sort((a, b) => a.line - b.line);
  return result;
}

// Lista de turmas por id (uso em formulários).
export async function classesByIds(ids: string[]) {
  if (ids.length === 0) return [];
  return db().select({ id: schema.classes.id, name: schema.classes.name, year: schema.classes.schoolYear })
    .from(schema.classes).where(inArray(schema.classes.id, ids));
}

// --------------------------------------------------------------- ambientes

export async function listEnvironments(actor: Actor) {
  ensure(actor, 'read', 'directory');
  return db().select().from(schema.environments).orderBy(asc(schema.environments.displayName));
}

export async function updateEnvironment(actor: Actor, key: string, input: { displayName: string; enabled: boolean }) {
  ensure(actor, 'admin', 'settings');
  const displayName = requireName(input.displayName, 'do ambiente');
  await tx(async (t) => {
    const [before] = await t.select().from(schema.environments).where(eq(schema.environments.key, key));
    if (!before) throw new NotFoundError('Ambiente não encontrado.');
    await t.update(schema.environments).set({ displayName, enabled: input.enabled }).where(eq(schema.environments.key, key));
    await audit({
      actorUserId: actor.id, action: 'environment.updated', entityType: 'environment', entityId: before.id,
      before: { displayName: before.displayName, enabled: before.enabled }, after: { displayName, enabled: input.enabled }, ip: actor.ip,
    }, t);
  });
}

// Responsáveis da escola (visão da secretaria/administração): com os alunos vinculados e a situação de acesso.
export interface GuardianListItem {
  id: string; fullName: string; email: string | null; phone: string | null; hasAccess: boolean; accessStatus: string | null;
  students: { id: string; name: string; relationship: string; classId: string | null; className: string | null }[];
}
export async function listGuardians(actor: Actor, opts: { q?: string } = {}): Promise<GuardianListItem[]> {
  ensure(actor, 'write', 'registry');
  const q = clean(opts.q);
  const like = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const rows = await db().execute(sql`
    select g.id, g.full_name, g.email, g.phone, g.user_id is not null as has_access, u.status as access_status,
      coalesce((select json_agg(json_build_object('id', s.id, 'name', s.full_name, 'relationship', sg.relationship, 'classId', cl.id, 'className', cl.name) order by s.full_name)
        from student_guardians sg join students s on s.id = sg.student_id
        left join classes cl on cl.id = (select cs.class_id from class_students cs where cs.student_id = s.id order by cs.school_year desc limit 1)
        where sg.guardian_id = g.id), '[]'::json) as students
    from guardians g left join users u on u.id = g.user_id
    where ${like ? sql`(g.full_name ilike ${like} or g.email ilike ${like})` : sql`true`}
    order by g.full_name limit 500`);
  return (rows.rows as { id: string; full_name: string; email: string | null; phone: string | null; has_access: boolean; access_status: string | null; students: GuardianListItem['students'] }[])
    .map((r) => ({ id: r.id, fullName: r.full_name, email: r.email, phone: r.phone, hasAccess: r.has_access, accessStatus: r.access_status, students: r.students }));
}
