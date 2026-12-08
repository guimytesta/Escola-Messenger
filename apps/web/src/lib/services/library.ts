import { and, asc, eq, ilike, isNull, sql } from 'drizzle-orm';
import { addDays, checkDailyRecordAllowed, isIsoDate, schoolToday, scopeFilter } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, clean, ensure, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';
import { studentsInScope } from './scope.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

export interface LibraryConfig { loanDays: number; maxLoansPerStudent: number }

export async function getConfig(): Promise<LibraryConfig> {
  const [r] = await db().select({ l: schema.schoolSettings.library }).from(schema.schoolSettings);
  const l = (r?.l ?? {}) as Partial<LibraryConfig>;
  const days = Number(l.loanDays), max = Number(l.maxLoansPerStudent);
  return { loanDays: Number.isInteger(days) && days >= 1 && days <= 90 ? days : 7, maxLoansPerStudent: Number.isInteger(max) && max >= 1 && max <= 20 ? max : 2 };
}

// Regras da biblioteca editáveis pela administração (prazo e limite por aluno).
export async function getConfigForAdmin(actor: Actor): Promise<LibraryConfig> {
  ensure(actor, 'admin', 'settings');
  return getConfig();
}

export async function setConfig(actor: Actor, raw: { loanDays?: unknown; maxLoansPerStudent?: unknown }) {
  ensure(actor, 'admin', 'settings');
  const days = Number(raw.loanDays), max = Number(raw.maxLoansPerStudent);
  const errors: string[] = [];
  if (!Number.isInteger(days) || days < 1 || days > 90) errors.push('O prazo de devolução deve ser de 1 a 90 dias.');
  if (!Number.isInteger(max) || max < 1 || max > 20) errors.push('O limite de livros por aluno deve ser de 1 a 20.');
  if (errors.length) throw new ValidationError(errors);
  const before = await getConfig();
  const value = { loanDays: days, maxLoansPerStudent: max };
  await tx(async (t) => {
    await t.insert(schema.schoolSettings).values({ schoolId: actor.subject.schoolId, library: value })
      .onConflictDoUpdate({ target: schema.schoolSettings.schoolId, set: { library: value } });
    await audit({ actorUserId: actor.id, action: 'settings.library_updated', entityType: 'school_settings', entityId: actor.subject.schoolId, before, after: value, ip: actor.ip }, t);
  });
}

const canSeeCatalog = (actor: Actor) => scopeFilter(actor.subject, 'read', 'library', { matrix: actor.matrix }) !== 'none';

// ------------------------------------------------------------------ acervo

export async function listBooks(actor: Actor, q?: string) {
  if (!canSeeCatalog(actor)) throw new ForbiddenError();
  const term = clean(q).slice(0, 100).replace(/[%_\\]/g, '\\$&');
  const rows = await db().select({
    id: schema.books.id, title: schema.books.title, author: schema.books.author, code: schema.books.code, copies: schema.books.copies, active: schema.books.active,
    open: sql<number>`(select count(*)::int from book_loans l where l.book_id = "books"."id" and l.returned_at is null)`,
  }).from(schema.books)
    .where(term ? sql`(${schema.books.title} ilike ${`%${term}%`} or ${schema.books.author} ilike ${`%${term}%`} or ${schema.books.code} ilike ${`%${term}%`})` : undefined)
    .orderBy(asc(schema.books.title)).limit(200);
  return rows.map((b) => ({ ...b, available: Math.max(0, b.copies - b.open) }));
}

function checkBook(raw: { title?: string; author?: string; code?: string; copies?: number }) {
  const title = clean(raw.title), author = clean(raw.author), code = clean(raw.code);
  const copies = Number(raw.copies ?? 1);
  const errors: string[] = [];
  if (!title || title.length > 200) errors.push('Informe o título (até 200 caracteres).');
  if (author.length > 200) errors.push('Autor longo demais.');
  if (code.length > 60) errors.push('Código longo demais.');
  if (!Number.isInteger(copies) || copies < 1 || copies > 999) errors.push('Número de exemplares inválido.');
  if (errors.length) throw new ValidationError(errors);
  return { title, author, code, copies };
}

export async function createBook(actor: Actor, raw: { title?: string; author?: string; code?: string; copies?: number }): Promise<string> {
  ensure(actor, 'write', 'library');
  const v = checkBook(raw);
  return tx(async (t) => {
    const [b] = await t.insert(schema.books).values({ schoolId: actor.subject.schoolId, ...v }).returning({ id: schema.books.id });
    await audit({ actorUserId: actor.id, action: 'library.book_created', entityType: 'book', entityId: b!.id, after: v, ip: actor.ip }, t);
    return b!.id;
  });
}

export async function updateBook(actor: Actor, id: string, raw: { title?: string; author?: string; code?: string; copies?: number; active?: boolean }) {
  ensure(actor, 'write', 'library');
  requireUuid(id, 'Livro');
  const v = checkBook(raw);
  await tx(async (t) => {
    const [cur] = await t.select().from(schema.books).where(eq(schema.books.id, id)).for('update');
    if (!cur) throw new NotFoundError('Livro não encontrado.');
    const [{ n }] = await t.select({ n: sql<number>`count(*)::int` }).from(schema.bookLoans).where(and(eq(schema.bookLoans.bookId, id), isNull(schema.bookLoans.returnedAt))) as [{ n: number }];
    if (v.copies < n) throw new ValidationError(`Há ${n} exemplar(es) emprestado(s): o total não pode ser menor.`);
    const active = raw.active ?? cur.active;
    await t.update(schema.books).set({ ...v, active }).where(eq(schema.books.id, id));
    await audit({ actorUserId: actor.id, action: 'library.book_updated', entityType: 'book', entityId: id, before: { title: cur.title, copies: cur.copies, active: cur.active }, after: { ...v, active }, ip: actor.ip }, t);
  });
}

// ------------------------------------------------------------- empréstimos

export async function lend(actor: Actor, bookId: string, studentId: string): Promise<string> {
  requireUuid(bookId, 'Livro');
  const student = await loadStudentRef(studentId);
  if (!allowed(actor, 'write', 'library', { studentId: student.id, classId: student.classId })) throw new ForbiddenError('Você não pode registrar empréstimos.');
  const today = schoolToday();
  const [att] = await db().select({ status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, student.id), eq(schema.attendanceRecords.recordDate, today)));
  const check = checkDailyRecordAllowed(att?.status);
  if (!check.ok) throw new ValidationError(check.reason === 'absent' ? 'O aluno está ausente hoje: não é possível emprestar.' : 'Registre a presença do aluno hoje antes de emprestar.');
  const cfg = await getConfig();
  return tx(async (t) => {
    const [book] = await t.select().from(schema.books).where(eq(schema.books.id, bookId)).for('update');
    if (!book) throw new NotFoundError('Livro não encontrado.');
    const [dup] = await t.select({ id: schema.bookLoans.id }).from(schema.bookLoans)
      .where(and(eq(schema.bookLoans.studentId, student.id), eq(schema.bookLoans.bookId, bookId), isNull(schema.bookLoans.returnedAt)));
    if (dup) throw new ValidationError('O aluno já está com este livro.');
    const [{ n }] = await t.select({ n: sql<number>`count(*)::int` }).from(schema.bookLoans).where(and(eq(schema.bookLoans.studentId, student.id), isNull(schema.bookLoans.returnedAt))) as [{ n: number }];
    if (n >= cfg.maxLoansPerStudent) throw new ValidationError(`O aluno já está com ${n} livro(s) emprestado(s) (limite: ${cfg.maxLoansPerStudent}).`);
    const [l] = await t.insert(schema.bookLoans).values({
      schoolId: actor.subject.schoolId, bookId, studentId: student.id, loanedOn: today, dueOn: addDays(today, cfg.loanDays), loanedBy: actor.id,
    }).returning({ id: schema.bookLoans.id });
    await audit({ actorUserId: actor.id, action: 'library.loan_created', entityType: 'book_loan', entityId: l!.id, studentId: student.id, after: { bookId, dueOn: addDays(today, cfg.loanDays) }, ip: actor.ip }, t);
    return l!.id;
  });
}

export async function giveBack(actor: Actor, loanId: string) {
  requireUuid(loanId, 'Empréstimo');
  const [l] = await db().select().from(schema.bookLoans).where(eq(schema.bookLoans.id, loanId));
  if (!l) throw new NotFoundError('Empréstimo não encontrado.');
  const student = await loadStudentRef(l.studentId);
  if (!allowed(actor, 'write', 'library', { studentId: student.id, classId: student.classId })) throw new ForbiddenError('Você não pode registrar devoluções.');
  if (l.returnedAt) throw new ValidationError('Este livro já foi devolvido.');
  await tx(async (t) => {
    await t.update(schema.bookLoans).set({ returnedAt: new Date(), returnedBy: actor.id }).where(eq(schema.bookLoans.id, loanId));
    await audit({ actorUserId: actor.id, action: 'library.loan_returned', entityType: 'book_loan', entityId: loanId, studentId: l.studentId, after: { bookId: l.bookId }, ip: actor.ip }, t);
  });
}

export interface LoanView { id: string; bookId: string; title: string; studentId: string; studentName: string; loanedOn: string; dueOn: string; returnedAt: Date | null; overdue: boolean }

// Empréstimos em aberto (todos, para quem tem escopo amplo) ou do aluno.
export async function listLoans(actor: Actor, opts: { studentId?: string; openOnly?: boolean } = {}): Promise<LoanView[]> {
  if (opts.studentId) {
    const s = await loadStudentRef(opts.studentId);
    ensure(actor, 'read', 'library', { studentId: s.id, classId: s.classId });
  }
  // Sem aluno: escopo total vê todos; escopo vinculado (professor) vê os alunos das suas turmas; sem escopo, nada.
  const scope = opts.studentId ? 'all' : scopeFilter(actor.subject, 'read', 'library', { matrix: actor.matrix });
  if (scope === 'none' || (scope !== 'all' && scope.classIds.length === 0)) throw new ForbiddenError(); // família só consulta por aluno
  const today = schoolToday();
  const rows = await db().select({
    id: schema.bookLoans.id, bookId: schema.bookLoans.bookId, title: schema.books.title, studentId: schema.bookLoans.studentId, studentName: schema.students.fullName,
    loanedOn: schema.bookLoans.loanedOn, dueOn: schema.bookLoans.dueOn, returnedAt: schema.bookLoans.returnedAt,
  }).from(schema.bookLoans)
    .innerJoin(schema.books, eq(schema.books.id, schema.bookLoans.bookId))
    .innerJoin(schema.students, eq(schema.students.id, schema.bookLoans.studentId))
    .where(and(opts.studentId ? eq(schema.bookLoans.studentId, opts.studentId) : undefined, opts.openOnly ? isNull(schema.bookLoans.returnedAt) : undefined,
      scope === 'all' ? undefined : studentsInScope(scope, schema.bookLoans.studentId)))
    .orderBy(asc(schema.bookLoans.dueOn)).limit(300);
  return rows.map((r) => ({ ...r, overdue: !r.returnedAt && r.dueOn < today }));
}

// Empréstimos feitos em um dia (para a visão do dia do aluno).
export async function loansOnDay(actor: Actor, studentId: string, date: string) {
  if (!isIsoDate(date)) throw new ValidationError('Data inválida.');
  const s = await loadStudentRef(studentId);
  ensure(actor, 'read', 'library', { studentId: s.id, classId: s.classId });
  return db().select({ id: schema.bookLoans.id, title: schema.books.title, dueOn: schema.bookLoans.dueOn, returnedAt: schema.bookLoans.returnedAt })
    .from(schema.bookLoans).innerJoin(schema.books, eq(schema.books.id, schema.bookLoans.bookId))
    .where(and(eq(schema.bookLoans.studentId, s.id), eq(schema.bookLoans.loanedOn, date))).orderBy(asc(schema.bookLoans.createdAt));
}

// Aluno para o balcão: busca por nome entre os que o ator pode atender.
export async function searchStudents(actor: Actor, q: string) {
  const scope = scopeFilter(actor.subject, 'write', 'library', { matrix: actor.matrix });
  if (scope === 'none') throw new ForbiddenError();
  const term = clean(q).slice(0, 80).replace(/[%_\\]/g, '\\$&');
  if (term.length < 2) return [];
  return db().select({ id: schema.students.id, name: schema.students.fullName }).from(schema.students)
    .where(and(eq(schema.students.status, 'active'), ilike(schema.students.fullName, `%${term}%`), scope === 'all' ? undefined : studentsInScope(scope, schema.students.id)))
    .orderBy(asc(schema.students.fullName)).limit(15);
}

// Pode registrar empréstimos (total ou vinculado) / pode cadastrar e alterar livros (só total).
export const canLend = (actor: Actor) => scopeFilter(actor.subject, 'write', 'library', { matrix: actor.matrix }) !== 'none';
export const canManageBooks = (actor: Actor) => scopeFilter(actor.subject, 'write', 'library', { matrix: actor.matrix }) === 'all';
