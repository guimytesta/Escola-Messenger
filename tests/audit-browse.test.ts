// Etapa 4: auditoria em pastas (perfil > usuário > aba > balão > ação) e quem pode ler contra o PostgreSQL. Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pngSmall } from './fixtures.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'escola-files-'));

const tag = `aud${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2080 + (Date.now() % 9);

type Comm = typeof import('../apps/web/src/lib/services/communication.ts');
type Aud = typeof import('../apps/web/src/lib/services/audit-browse.ts');
type Ctx = typeof import('../apps/web/src/lib/services/context.ts');
type Subj = typeof import('../apps/web/src/lib/services/subject.ts');
let M: Comm, C: Ctx, S: Subj, B: Aud;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<Subj['loadUser']>>>> = {};
const act = (n: string) => actors[n]!.actor;

async function user(name: string, role: string) {
  const u = await owner.query(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(name), name]);
  ids[name] = u.rows[0].id;
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[name], SCHOOL, role]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [ids[name], SCHOOL]);
  return ids[name]!;
}
const reload = async (n: string) => { actors[n] = (await S.loadUser(ids[n]!))!; };

async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}
const titles = async (n: string, opts = {}) => (await M.listPosts(act(n), opts)).map((p) => p.title);
const notes = async (n: string) => (await owner.query(`SELECT kind, entity_id FROM notifications WHERE user_id = $1`, [ids[n]])).rows;

async function mk(q: string, params: unknown[]) { return (await owner.query(q, params)).rows[0].id as string; }

before(async () => {
  if (skip) return;
  [M, C, S, B] = await Promise.all([
    import('../apps/web/src/lib/services/communication.ts'),
    import('../apps/web/src/lib/services/context.ts'),
    import('../apps/web/src/lib/services/subject.ts'),
    import('../apps/web/src/lib/services/audit-browse.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);

  // Estrutura: duas turmas de níveis/turnos diferentes; alunos A (turma 1) e B (turma 2).
  ids.levelA = await mk(`INSERT INTO education_levels (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `NivA ${tag}`]);
  ids.levelB = await mk(`INSERT INTO education_levels (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `NivB ${tag}`]);
  ids.shiftM = await mk(`INSERT INTO shifts (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `Manhã ${tag}`]);
  ids.shiftT = await mk(`INSERT INTO shifts (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `Tarde ${tag}`]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year, education_level_id, shift_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR, ids.levelA, ids.shiftM]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year, education_level_id, shift_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR, ids.levelB, ids.shiftT]);
  ids.sA = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno A ${tag}`]);
  ids.sB = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno B ${tag}`]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.sA, ids.c2, ids.sB]);

  await user('admin', 'school_admin');
  await user('diretor', 'director');
  await user('coord', 'coordinator');
  await user('secretaria', 'secretary');
  await user('professor1', 'teacher');
  await user('mae', 'guardian');
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c1, ids.coord]);
  for (const n of ['admin', 'diretor', 'coord', 'secretaria', 'professor1', 'mae']) await reload(n);
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM calendar_events WHERE author_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM posts WHERE author_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM education_levels WHERE name LIKE $1`, [`%${tag}%`]);
  await owner.query(`DELETE FROM shifts WHERE name LIKE $1`, [`%${tag}%`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});


const log = (user: string, action: string, student?: string) =>
  owner.query(`INSERT INTO audit_log (school_id, actor_user_id, action, entity_type, student_id) VALUES ($1, $2, $3, 'x', $4)`, [SCHOOL, ids[user], action, student ?? null]);

test('auditoria em pastas: perfil > usuário > aba > balão > ação', { skip }, async () => {
  await log('professor1', 'attendance.changed', ids.sA);
  await log('professor1', 'attendance.changed', ids.sA);
  await log('professor1', 'routine.created', ids.sA);
  await log('professor1', 'post.created');
  await log('secretaria', 'consent.created');
  await log('secretaria', 'acao.inventada');
  const rows = await B.summary(act('diretor'));
  const mine = rows.filter((r) => r.userId === ids.professor1);
  const teacher = B.profiles(rows).find((p) => p.key === 'teacher');
  assert.ok(teacher && teacher.count >= 4);
  assert.ok(B.usersOf(rows, 'teacher').some((u) => u.key === ids.professor1 && u.count === 4));
  assert.deepEqual(B.tabsOf(rows, ids.professor1!).map((t) => [t.name, t.count]), [['Dia a dia', 3], ['Comunicação', 1]]);
  assert.deepEqual(B.balloonsOf(rows, ids.professor1!, 'Dia a dia').map((t) => [t.name, t.count]), [['Frequência', 2], ['Rotina', 1]]);
  assert.equal(mine.length, 3);
  const e = await B.entries(act('diretor'), ids.professor1!, 'Dia a dia', 'Frequência');
  assert.deepEqual(e.map((x) => [x.label, x.studentName]), [['Frequência alterada', `Aluno A ${tag}`], ['Frequência alterada', `Aluno A ${tag}`]]);
  assert.ok(e[0]!.at >= e[1]!.at, 'mais recentes primeiro');
  // Ação sem correspondência vai para Outros > Outros.
  assert.deepEqual(B.balloonsOf(rows, ids.secretaria!, 'Outros').map((t) => t.name), ['Outros']);
  assert.equal((await B.entries(act('diretor'), ids.secretaria!, 'Outros', 'Outros'))[0]!.label, 'acao.inventada');
  // Paginação por cursor.
  const page2 = await B.entries(act('diretor'), ids.professor1!, 'Dia a dia', 'Frequência', { before: e[0]!.id });
  assert.equal(page2.length, 1);
  assert.equal((await B.entries(act('admin'), ids.professor1!, 'Dia a dia', 'Frequência')).length, 2);
  await rejects(() => B.entries(act('diretor'), 'nao-uuid', 'Dia a dia', 'Frequência'), C.ValidationError);
});

test('auditoria: quem lê e o que cada um enxerga', { skip }, async () => {
  for (const n of ['secretaria', 'professor1', 'mae']) await rejects(() => B.summary(act(n)), C.ForbiddenError, undefined);
  // Coordenação (escopo vinculado): só ações sobre alunos das próprias turmas.
  await log('professor1', 'incident.created', ids.sB);
  const co = await B.summary(act('coord'));
  assert.ok(co.length > 0 && co.every((r) => r.userId === ids.professor1), 'só o que se refere ao aluno da turma 1');
  assert.ok(!co.some((r) => r.action === 'consent.created' || r.action === 'post.created'), 'sem alunos, fora do escopo');
  assert.deepEqual(await B.entries(act('coord'), ids.professor1!, 'Administrativo', 'Ocorrências'), [], 'aluno de outra turma não aparece');
  assert.equal((await B.entries(act('coord'), ids.professor1!, 'Dia a dia', 'Frequência')).length, 2);
  // Direção e administração veem também a ocorrência do aluno B.
  assert.equal((await B.entries(act('diretor'), ids.professor1!, 'Administrativo', 'Ocorrências')).length, 1);
});
