// Etapa 3: não lidos, caixa de entrada por perfil, calendário da família e exportação .ics contra o PostgreSQL. Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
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

const tag = `inb${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2080 + (Date.now() % 9);

type Comm = typeof import('../apps/web/src/lib/services/communication.ts');
type Unr = typeof import('../apps/web/src/lib/services/unread.ts');
type Fam = typeof import('../apps/web/src/lib/services/family-calendar.ts');
type Dir = typeof import('../apps/web/src/lib/services/directory.ts');
type Ctx = typeof import('../apps/web/src/lib/services/context.ts');
type Subj = typeof import('../apps/web/src/lib/services/subject.ts');
let M: Comm, C: Ctx, S: Subj, U: Unr, F: Fam, D: Dir;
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
  [M, C, S, U, F, D] = await Promise.all([
    import('../apps/web/src/lib/services/communication.ts'),
    import('../apps/web/src/lib/services/context.ts'),
    import('../apps/web/src/lib/services/subject.ts'),
    import('../apps/web/src/lib/services/unread.ts'),
    import('../apps/web/src/lib/services/family-calendar.ts'),
    import('../apps/web/src/lib/services/directory.ts'),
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
  await user('secretaria', 'secretary');
  await user('professor1', 'teacher');
  await user('professor2', 'teacher');
  await user('cozinha', 'kitchen');
  await user('mae', 'guardian');
  await user('paiB', 'guardian');
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.professor1, ids.c2, ids.professor2]);
  for (const [name, student] of [['mae', ids.sA], ['paiB', ids.sB]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[name], name, mail(`g${name}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, student, g]);
  }
  for (const n of ['admin', 'secretaria', 'professor1', 'professor2', 'cozinha', 'mae', 'paiB']) await reload(n);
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


test('não lido: recado só conta para o público, marcar lido some e não afeta outro', { skip }, async () => {
  ids.p1 = await M.createPost(act('secretaria'), { title: `T1 ${tag}`, body: 'a', audiences: [{ kind: 'class', refId: ids.c1 }] });
  ids.p2 = await M.createPost(act('secretaria'), { title: `T2 ${tag}`, body: 'b', audiences: [{ kind: 'class', refId: ids.c2 }] });
  assert.deepEqual([...(await U.unreadPostIds(act('mae')))], [ids.p1]);
  assert.deepEqual([...(await U.unreadPostIds(act('paiB')))], [ids.p2]);
  assert.deepEqual(await U.unreadPostsByClass(act('mae')), { [ids.c1!]: 1 });
  assert.deepEqual(await U.unreadPostsByClass(act('paiB')), { [ids.c2!]: 1 });
  assert.equal((await U.unreadTotals(act('mae'))).posts, 1);
  // Marcar lido do recado alheio (que não é dela) não muda nada para o dono.
  await U.markPostsRead(act('mae'), [ids.p2!]);
  assert.equal((await U.unreadPostIds(act('paiB'))).size, 1);
  await U.markPostsRead(act('mae'), [ids.p1!]);
  assert.equal((await U.unreadPostIds(act('mae'))).size, 0);
  assert.deepEqual(await U.unreadPostsByClass(act('mae')), {});
  await rejects(() => U.markPostsRead(act('mae'), ['nao-uuid']), C.ValidationError);
});

test('caixa de entrada: cada perfil vê só o que é seu', { skip }, async () => {
  ids.pEsc = await M.createPost(act('secretaria'), { title: `Escola ${tag}`, body: 'todos', audiences: [{ kind: 'school' }] });
  const titles = async (n: string) => (await U.inbox(act(n))).items.filter((i) => i.title.endsWith(tag)).map((i) => i.title.replace(` ${tag}`, '')).sort();
  assert.deepEqual(await titles('mae'), ['Escola', 'T1']);
  assert.deepEqual(await titles('paiB'), ['Escola', 'T2']);
  assert.deepEqual(await titles('professor1'), ['Escola', 'T1']);
  assert.deepEqual(await titles('professor2'), ['Escola', 'T2']);
  assert.deepEqual(await titles('admin'), ['Escola', 'T1', 'T2']);
  // Não lidos vêm primeiro e são contados.
  const box = await U.inbox(act('mae'));
  assert.equal(box.counts.recado, 1); // Escola; T1 já foi lido
  const firstRead = box.items.findIndex((i) => !i.unread);
  assert.ok(firstRead === -1 || box.items.slice(0, firstRead).every((i) => i.unread));
  assert.ok(box.items.filter((i) => i.type === 'recado').every((i) => i.href.startsWith('/mural')));
  // Conversa de uma família não aparece na caixa da outra.
  const conv = await owner.query(`INSERT INTO conversations (school_id, student_id, kind, created_by) VALUES ($1, $2, 'classroom', $3) RETURNING id`, [SCHOOL, ids.sA, ids.professor1]);
  await owner.query(`INSERT INTO messages (school_id, conversation_id, sender_id, body) VALUES ($1, $2, $3, 'Olá família')`, [SCHOOL, conv.rows[0].id, ids.professor1]);
  const conversas = async (n: string) => (await U.inbox(act(n))).items.filter((i) => i.type === 'conversa').map((i) => i.href);
  assert.ok((await conversas('mae')).includes(`/conversas/${conv.rows[0].id}`));
  assert.ok(!(await conversas('paiB')).includes(`/conversas/${conv.rows[0].id}`));
  assert.ok(!(await conversas('professor2')).includes(`/conversas/${conv.rows[0].id}`));
  // Aviso de outro tipo só chega a quem o recebeu.
  await owner.query(`INSERT INTO notifications (school_id, user_id, kind, entity_id) VALUES ($1, $2, 'consent', NULL)`, [SCHOOL, ids.mae]);
  assert.equal((await U.inbox(act('mae'))).counts.aviso, 1);
  assert.equal((await U.inbox(act('paiB'))).counts.aviso, 0);
  assert.equal((await U.unreadTotals(act('mae'))).others, 1);
});

test('calendário da família: só o responsável do aluno e só o que o módulo permite', { skip }, async () => {
  const today = new Date();
  const y = today.getUTCFullYear(), mo = today.getUTCMonth() + 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = `${y}-${pad(mo)}-01`;
  await owner.query(`INSERT INTO attendance_records (school_id, student_id, record_date, status, changed_by) VALUES ($1, $2, $3, 'present', $4)`, [SCHOOL, ids.sA, d, ids.secretaria]);
  const month = await F.childMonth(act('mae'), ids.sA!, y, mo);
  assert.equal(month.presence[d], 'present');
  await rejects(() => F.childMonth(act('paiB'), ids.sA!, y, mo), C.ForbiddenError);
  await rejects(() => F.childMonth(act('mae'), ids.sB!, y, mo), C.ForbiddenError);
  const day = await F.childDay(act('mae'), ids.sA!, d);
  assert.equal(day.presence?.status, 'present');
  const other = await F.childDay(act('paiB'), ids.sA!, d);
  assert.equal(other.presence, null);
  assert.equal(other.routine, null);
  await rejects(() => F.childDay(act('mae'), ids.sA!, '2020-02-31'), C.ValidationError);
});

test('evento: getEvent respeita o público (base da exportação .ics)', { skip }, async () => {
  const id = await M.createEvent(act('secretaria'), { title: `Reunião ${tag}`, startsAt: new Date(Date.now() + 864e5), audiences: [{ kind: 'class', refId: ids.c1 }] });
  assert.equal((await M.getEvent(act('mae'), id))?.title, `Reunião ${tag}`);
  assert.equal(await M.getEvent(act('paiB'), id), null);
  assert.equal(await M.getEvent(act('professor2'), id), null);
  assert.ok(await M.getEvent(act('professor1'), id));
  assert.equal(await M.getEvent(act('mae'), '00000000-0000-4000-8000-000000000009'), null);
});

test('busca de aluno dos pop-ups "Novo": equipe encontra pelo nome; família e conta sem perfil não', { skip }, async () => {
  assert.deepEqual((await D.searchStudents(act('professor1'), `Aluno A ${tag}`)).map((x) => x.name), [`Aluno A ${tag}`]);
  assert.deepEqual(await D.searchStudents(act('secretaria'), 'A'), []); // menos de 2 letras
  assert.ok((await D.searchStudents(act('admin'), tag)).length >= 2);
  await rejects(() => D.searchStudents(act('mae'), 'Aluno'), C.ForbiddenError); // responsável não tem diretório
});
