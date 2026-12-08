import { and, desc, eq, sql } from 'drizzle-orm';
import { IMPORT_AREAS, IMPORT_AREA_KEYS, ROLE_ALIASES, normalizeHeader, parseStudentImport, scopeFilter, tableToCsv, tableToRecords } from '@escola/core';
import type { ImportArea, ImportIssue } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError } from './context.ts';
import type { Actor } from './context.ts';
import * as R from './registry.ts';
import * as L from './library.ts';
import * as M from './communication.ts';
import { assignableRoles } from './access.ts';

// Importação por planilha para todas as áreas. Cada linha é comparada com o que já existe: repetidas (no sistema ou no
// próprio arquivo) são ignoradas, nunca atualizadas. A prévia não grava nada; a confirmação grava linha a linha pelos
// mesmos serviços das telas (mesmas permissões, validações e auditoria).
export interface ImportReport {
  area: ImportArea; fileName: string; committed: boolean;
  read: number; created: number; skipped: number; failed: number;
  issues: ImportIssue[]; notes: string[];
}

const wide = (actor: Actor, action: 'read' | 'write', r: Parameters<typeof scopeFilter>[2]) => scopeFilter(actor.subject, action, r, { matrix: actor.matrix }) === 'all';

// Áreas que a pessoa pode importar (mesma permissão de criar o item na tela).
export function availableAreas(actor: Actor): ImportArea[] {
  const registry = wide(actor, 'write', 'registry');
  const can: Record<ImportArea, boolean> = {
    alunos: registry, responsaveis: registry, turmas: registry,
    equipe: assignableRoles(actor).length > 0, livros: L.canManageBooks(actor), eventos: wide(actor, 'write', 'calendar'),
  };
  return IMPORT_AREA_KEYS.filter((a) => can[a]);
}

const low = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
const cleanName = (n: string) => n.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200) || 'arquivo';

// Registros já validados pelo núcleo: todas as colunas da área existem (vazias = '').
interface Rec {
  line: number; aluno: string; data_nascimento_aluno: string; nome: string; email: string; telefone: string; parentesco: string;
  ano: string; nivel: string; turno: string; perfil: string; cargo: string; titulo: string; autor: string; codigo: string; exemplares: string;
  data: string; hora: string; local: string; descricao: string;
}
interface Counters { created: number; skipped: number; failed: number; issues: ImportIssue[] }

async function eachRecord(records: Rec[], keyOf: (r: Rec) => string, exists: (r: Rec) => Promise<boolean>, create: (r: Rec) => Promise<void>, commit: boolean, c: Counters) {
  const seen = new Set<string>();
  for (const r of records) {
    const k = low(keyOf(r));
    if (seen.has(k)) { c.skipped++; c.issues.push({ line: r.line, message: 'repetida no próprio arquivo; ignorada.' }); continue; }
    seen.add(k);
    try {
      if (await exists(r)) { c.skipped++; c.issues.push({ line: r.line, message: 'já existe no sistema; ignorada.' }); continue; }
      if (commit) await create(r);
      c.created++;
    } catch (e) {
      c.failed++;
      if (e instanceof ValidationError) c.issues.push({ line: r.line, message: e.messages.join(' ') });
      else if (e instanceof ForbiddenError || e instanceof NotFoundError) c.issues.push({ line: r.line, message: e.message });
      else { console.error('Falha ao importar linha:', e); c.issues.push({ line: r.line, message: 'não foi possível gravar esta linha.' }); }
    }
  }
}

async function oneStudent(name: string, birth: string) {
  const rows = await db().select({ id: schema.students.id }).from(schema.students)
    .where(and(sql`lower(${schema.students.fullName}) = ${low(name)}`, birth ? eq(schema.students.birthDate, birth) : undefined)).limit(2);
  if (rows.length === 0) throw new NotFoundError(`aluno “${name}” não encontrado.`);
  if (rows.length > 1) throw new ValidationError(`há mais de um aluno chamado “${name}”; informe data_nascimento_aluno.`);
  return rows[0]!.id;
}

export async function run(actor: Actor, area: ImportArea, fileName: string, table: string[][], commit: boolean): Promise<ImportReport> {
  if (!availableAreas(actor).includes(area)) throw new ForbiddenError('Você não pode importar esta área.');
  const name = cleanName(fileName);
  const base = { area, fileName: name, committed: commit };

  let report: ImportReport;
  if (area === 'alunos') {
    // Alunos usam a importação completa (turma, responsáveis, prévia exata por transação desfeita).
    const parsed = parseStudentImport(tableToCsv(table));
    const blocked = parsed.issues.length > 0;
    if (commit && blocked) throw new ValidationError('Corrija os erros do arquivo antes de importar.');
    const { issues, ...s } = await R.importStudents(actor, parsed.students, commit);
    report = { ...base, read: parsed.students.length + parsed.issues.length, created: s.students, skipped: s.skipped, failed: parsed.issues.length,
      issues: [...parsed.issues, ...issues.filter((i) => !/já cadastrado/.test(i.message))].sort((a, b) => a.line - b.line),
      notes: [`${s.enrolled} matrícula(s) em turma`, `${s.guardiansCreated} responsável(is) novo(s), ${s.guardiansLinked} vínculo(s)`] };
  } else {
    const parsedTable = tableToRecords(area, table);
    const issues = parsedTable.issues;
    const records = parsedTable.records as unknown as Rec[];
    const c: Counters = { created: 0, skipped: 0, failed: issues.length, issues: [...issues] };
    const notes: string[] = [];
    if (records.length === 0 && issues.some((i) => i.line === 1)) { // cabeçalho ou arquivo inválido
      return { ...base, read: 0, created: 0, skipped: 0, failed: 0, issues, notes };
    }
    const d = db();
    if (area === 'responsaveis') {
      await eachRecord(records, (r) => `${r.aluno}|${r.data_nascimento_aluno}|${r.email || r.nome}`,
        async (r) => {
          const sid = await oneStudent(r.aluno, r.data_nascimento_aluno);
          const [dup] = await d.select({ id: schema.studentGuardians.guardianId }).from(schema.studentGuardians)
            .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
            .where(and(eq(schema.studentGuardians.studentId, sid), r.email ? sql`(${schema.guardians.email} = ${r.email} or lower(${schema.guardians.fullName}) = ${low(r.nome)})` : sql`lower(${schema.guardians.fullName}) = ${low(r.nome)}`)).limit(1);
          return !!dup;
        },
        async (r) => { await R.addGuardian(actor, await oneStudent(r.aluno, r.data_nascimento_aluno), { fullName: r.nome, email: r.email || undefined, phone: r.telefone || undefined, relationship: r.parentesco }); },
        commit, c);
      notes.push('Responsáveis são vinculados ao aluno sem acesso à saúde; ajuste na ficha do aluno.');
    } else if (area === 'turmas') {
      const levels = new Map((await d.select({ id: schema.educationLevels.id, name: schema.educationLevels.name }).from(schema.educationLevels)).map((l) => [low(l.name), l.id]));
      const shifts = new Map((await d.select({ id: schema.shifts.id, name: schema.shifts.name }).from(schema.shifts)).map((l) => [low(l.name), l.id]));
      await eachRecord(records, (r) => `${r.nome}|${r.ano}`,
        async (r) => {
          if (r.nivel && !levels.has(low(r.nivel))) throw new ValidationError(`nível “${r.nivel}” não existe; cadastre antes em Turmas.`);
          if (r.turno && !shifts.has(low(r.turno))) throw new ValidationError(`turno “${r.turno}” não existe; cadastre antes em Turmas.`);
          const [e] = await d.select({ id: schema.classes.id }).from(schema.classes).where(and(sql`lower(${schema.classes.name}) = ${low(r.nome)}`, eq(schema.classes.schoolYear, Number(r.ano)))).limit(1);
          return !!e;
        },
        async (r) => { await R.createClass(actor, { name: r.nome, schoolYear: Number(r.ano), levelId: r.nivel ? levels.get(low(r.nivel)) : undefined, shiftId: r.turno ? shifts.get(low(r.turno)) : undefined }); },
        commit, c);
    } else if (area === 'equipe') {
      const { inviteStaff } = await import('./access.ts');
      await eachRecord(records, (r) => r.email,
        async (r) => { const [e] = await d.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, r.email)).limit(1); return !!e; },
        async (r) => { await inviteStaff(actor, { name: r.nome, email: r.email, roleKeys: [ROLE_ALIASES[normalizeHeader(r.perfil)]!], jobTitle: r.cargo || undefined, phone: r.telefone || undefined }); },
        commit, c);
      notes.push('Os convites foram criados; o link de cada pessoa sai em Equipe › Gerar novo link.');
    } else if (area === 'livros') {
      await eachRecord(records, (r) => r.codigo || `${r.titulo}|${r.autor}`,
        async (r) => {
          const [e] = await d.select({ id: schema.books.id }).from(schema.books)
            .where(r.codigo ? sql`lower(${schema.books.code}) = ${low(r.codigo)}` : and(sql`lower(${schema.books.title}) = ${low(r.titulo)}`, sql`lower(coalesce(${schema.books.author}, '')) = ${low(r.autor)}`)).limit(1);
          return !!e;
        },
        async (r) => { await L.createBook(actor, { title: r.titulo, author: r.autor, code: r.codigo, copies: r.exemplares ? Number(r.exemplares) : 1 }); },
        commit, c);
    } else {
      await eachRecord(records, (r) => `${r.titulo}|${r.data}`,
        async (r) => {
          const [e] = await d.select({ id: schema.calendarEvents.id }).from(schema.calendarEvents)
            .where(and(sql`lower(${schema.calendarEvents.title}) = ${low(r.titulo)}`, sql`(${schema.calendarEvents.startsAt} at time zone 'America/Sao_Paulo')::date = ${r.data}::date`)).limit(1);
          return !!e;
        },
        async (r) => {
          await M.createEvent(actor, { title: r.titulo, description: r.descricao || undefined, location: r.local || undefined,
            startsAt: new Date(`${r.data}T${(r.hora || '00:00').padStart(5, '0')}:00-03:00`), allDay: !r.hora, audiences: [{ kind: 'school' }] });
        }, commit, c);
      notes.push('Os eventos valem para a escola toda; para uma turma, crie pelo Calendário.');
    }
    report = { ...base, read: records.length + issues.length, created: c.created, skipped: c.skipped, failed: c.failed, issues: c.issues.sort((a, b) => a.line - b.line), notes };
  }

  if (commit) {
    await db().insert(schema.importRuns).values({
      schoolId: actor.subject.schoolId, area, fileName: name, userId: actor.id, rowsRead: report.read, created: report.created, skipped: report.skipped, failed: report.failed,
    });
    await audit({ actorUserId: actor.id, action: 'import.completed', entityType: 'import', after: { area, file: name, read: report.read, created: report.created, skipped: report.skipped, failed: report.failed }, ip: actor.ip });
  }
  return report;
}

export interface HistoryItem { id: string; at: Date; area: ImportArea; areaLabel: string; fileName: string; userName: string | null; read: number; created: number; skipped: number; failed: number }

// Histórico (mais recentes primeiro) das áreas que a pessoa pode importar.
export async function history(actor: Actor, limit = 50): Promise<HistoryItem[]> {
  const areas = availableAreas(actor);
  if (areas.length === 0) throw new ForbiddenError();
  const rows = await db().select({
    id: schema.importRuns.id, at: schema.importRuns.createdAt, area: schema.importRuns.area, fileName: schema.importRuns.fileName, userName: schema.users.displayName,
    read: schema.importRuns.rowsRead, created: schema.importRuns.created, skipped: schema.importRuns.skipped, failed: schema.importRuns.failed,
  }).from(schema.importRuns).leftJoin(schema.users, eq(schema.users.id, schema.importRuns.userId))
    .where(sql`${schema.importRuns.area} in (${sql.join(areas.map((a) => sql`${a}`), sql`, `)})`)
    .orderBy(desc(schema.importRuns.createdAt)).limit(Math.min(limit, 200));
  return rows.map((r) => ({ ...r, area: r.area as ImportArea, areaLabel: IMPORT_AREAS[r.area as ImportArea].label }));
}
