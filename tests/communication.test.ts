// Mural, calendário e notificações contra o PostgreSQL: público segmentado, quem escreve para quem,
// quem recebe aviso e o que cada perfil enxerga. Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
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

const tag = `com${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2080 + (Date.now() % 9);

type Comm = typeof import('../apps/web/src/lib/services/communication.ts');
type Ctx = typeof import('../apps/web/src/lib/services/context.ts');
type Subj = typeof import('../apps/web/src/lib/services/subject.ts');
let M: Comm, C: Ctx, S: Subj;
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
  [M, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/communication.ts'),
    import('../apps/web/src/lib/services/context.ts'),
    import('../apps/web/src/lib/services/subject.ts'),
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

test('mural: quem pode publicar e para quem', { skip }, async () => {
  // Responsável e cozinha só leem.
  await rejects(() => M.createPost(act('mae'), { title: 'x', body: 'y', audiences: [{ kind: 'school' }] }), C.ForbiddenError);
  await rejects(() => M.createPost(act('cozinha'), { title: 'x', body: 'y', audiences: [{ kind: 'school' }] }), C.ForbiddenError);
  // Professor: só as próprias turmas e alunos; não fixa.
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'school' }] }), C.ForbiddenError);
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'class', refId: ids.c2 }] }), C.ForbiddenError);
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'level', refId: ids.levelA }] }), C.ForbiddenError);
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'student', refId: ids.sB }] }), C.ForbiddenError);
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', pinned: true, audiences: [{ kind: 'class', refId: ids.c1 }] }), C.ForbiddenError);
  // Professor não cria evento no calendário (só leitura).
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'class', refId: ids.c1 }], event: { title: 'E', startsAt: new Date(Date.now() + 864e5) } }), C.ForbiddenError);
  // Validações.
  await rejects(() => M.createPost(act('secretaria'), { title: '  ', body: 'y', audiences: [{ kind: 'school' }] }), C.ValidationError, /título/);
  await rejects(() => M.createPost(act('secretaria'), { title: 'x', body: '', audiences: [{ kind: 'school' }] }), C.ValidationError, /Escreva/);
  await rejects(() => M.createPost(act('secretaria'), { title: 'x', body: 'y', audiences: [] }), C.ValidationError, /para quem/);
  await rejects(() => M.createPost(act('secretaria'), { title: 'x', body: 'y', audiences: [{ kind: 'class', refId: 'nao-uuid' }] }), C.ValidationError);
  await rejects(() => M.createPost(act('secretaria'), { title: 'x', body: 'y', audiences: [{ kind: 'class', refId: '00000000-0000-4000-8000-000000000001' }] }), C.ValidationError, /público/);
  await rejects(() => M.createPost(act('secretaria'), { title: 'x'.repeat(151), body: 'y', audiences: [{ kind: 'school' }] }), C.ValidationError, /longo/);
});

test('mural: cada pessoa vê só o público a que pertence', { skip }, async () => {
  ids.pEscola = await M.createPost(act('secretaria'), { title: `Escola ${tag}`, body: 'Para todos', audiences: [{ kind: 'school' }], pinned: true });
  ids.pC1 = await M.createPost(act('professor1'), { title: `Turma1 ${tag}`, body: 'Só a turma 1', audiences: [{ kind: 'class', refId: ids.c1 }] });
  ids.pC2 = await M.createPost(act('professor2'), { title: `Turma2 ${tag}`, body: 'Só a turma 2', audiences: [{ kind: 'class', refId: ids.c2 }] });
  ids.pNivA = await M.createPost(act('admin'), { title: `NivelA ${tag}`, body: 'Nível A', audiences: [{ kind: 'level', refId: ids.levelA }] });
  ids.pTarde = await M.createPost(act('admin'), { title: `Tarde ${tag}`, body: 'Turno da tarde', audiences: [{ kind: 'shift', refId: ids.shiftT }] });
  ids.pAlunoA = await M.createPost(act('secretaria'), { title: `AlunoA ${tag}`, body: 'Só o aluno A', audiences: [{ kind: 'student', refId: ids.sA }] });

  const mine = (l: string[]) => l.filter((t) => t.endsWith(tag)).map((t) => t.replace(` ${tag}`, '')).sort();
  assert.deepEqual(mine(await titles('mae', { limit: 50 })), ['AlunoA', 'Escola', 'NivelA', 'Turma1']);
  assert.deepEqual(mine(await titles('paiB', { limit: 50 })), ['Escola', 'Tarde', 'Turma2']);
  assert.deepEqual(mine(await titles('professor1', { limit: 50 })), ['AlunoA', 'Escola', 'NivelA', 'Turma1']);
  assert.deepEqual(mine(await titles('professor2', { limit: 50 })), ['Escola', 'Tarde', 'Turma2']);
  // Escopo total (secretaria, cozinha, administração) vê tudo.
  const all = ['AlunoA', 'Escola', 'NivelA', 'Tarde', 'Turma1', 'Turma2'];
  for (const n of ['secretaria', 'cozinha', 'admin']) assert.deepEqual(mine(await titles(n, { limit: 50 })), all, n);
  // Fixado vem primeiro.
  assert.equal((await M.listPosts(act('mae')))[0]!.title, `Escola ${tag}`);
  const view = (await M.listPosts(act('mae'), { limit: 50 })).find((p) => p.id === ids.pAlunoA)!;
  assert.deepEqual(view.audiences, ['Aluno específico']);
  assert.equal(view.canManage, false);
  assert.equal((await M.listPosts(act('professor1'), { limit: 50 })).find((p) => p.id === ids.pC1)!.canManage, true);
});

test('responsável que também é professor não herda a visão total', { skip }, async () => {
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = 'teacher'`, [ids.mae, SCHOOL]);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c1, ids.mae]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [ids.mae, SCHOOL]);
  await reload('mae');
  const t = (await titles('mae', { limit: 50 })).filter((x) => x.endsWith(tag));
  assert.ok(!t.includes(`Turma2 ${tag}`) && !t.includes(`Tarde ${tag}`), 'vazou post de turma alheia');
  await owner.query(`DELETE FROM class_staff WHERE user_id = $1`, [ids.mae]);
  await owner.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = (SELECT id FROM roles WHERE school_id = $2 AND key = 'teacher')`, [ids.mae, SCHOOL]);
  await reload('mae');
});

test('notificações: só quem pertence ao público, texto genérico, nunca o autor', { skip }, async () => {
  const forPost = async (n: string, post: string) => (await notes(n)).filter((x) => x.entity_id === post).length;
  // Recado da turma 1: mãe do aluno A e professor da turma 1.
  assert.equal(await forPost('mae', ids.pC1!), 1);
  assert.equal(await forPost('professor1', ids.pC1!), 0); // autor
  assert.equal(await forPost('paiB', ids.pC1!), 0);
  assert.equal(await forPost('professor2', ids.pC1!), 0);
  // Recado da escola: todos os usuários ativos, menos o autor.
  for (const n of ['mae', 'paiB', 'professor1', 'professor2', 'cozinha', 'admin']) assert.equal(await forPost(n, ids.pEscola!), 1, n);
  assert.equal(await forPost('secretaria', ids.pEscola!), 0);
  // Nível A: turma 1 (mãe A, professor 1), não a turma 2. Turno da tarde: turma 2.
  assert.equal(await forPost('mae', ids.pNivA!), 1);
  assert.equal(await forPost('paiB', ids.pNivA!), 0);
  assert.equal(await forPost('paiB', ids.pTarde!), 1);
  assert.equal(await forPost('professor2', ids.pTarde!), 1);
  // Aluno específico: só o responsável dele e o professor da turma dele.
  assert.equal(await forPost('mae', ids.pAlunoA!), 1);
  assert.equal(await forPost('professor1', ids.pAlunoA!), 1);
  assert.equal(await forPost('paiB', ids.pAlunoA!), 0);
  // Texto genérico e leitura.
  const list = await M.listNotifications(act('mae'));
  assert.ok(list.length >= 4);
  assert.ok(list.every((n) => /^Novo (recado|evento)/.test(n.text)) && list.every((n) => !n.text.includes(tag)));
  assert.equal(await M.unreadCount(act('mae')), list.length);
  await M.markRead(act('mae'), list[0]!.id);
  assert.equal(await M.unreadCount(act('mae')), list.length - 1);
  // Não marca a notificação de outra pessoa.
  const other = (await M.listNotifications(act('paiB')))[0]!;
  await M.markRead(act('mae'), other.id);
  assert.equal((await M.listNotifications(act('paiB'))).find((n) => n.id === other.id)!.read, false);
  await M.markAllRead(act('mae'));
  assert.equal(await M.unreadCount(act('mae')), 0);
  // Usuário suspenso ou inativo não recebe.
  await owner.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [ids.cozinha]);
  const p = await M.createPost(act('admin'), { title: `Susp ${tag}`, body: 'x', audiences: [{ kind: 'school' }] });
  assert.equal(await forPost('cozinha', p), 0);
  await owner.query(`UPDATE users SET status = 'active' WHERE id = $1`, [ids.cozinha]);
});

test('calendário: evento junto do recado, público segmentado e permissões', { skip }, async () => {
  const day = (n: number) => new Date(Date.now() + n * 864e5);
  const pid = await M.createPost(act('secretaria'), {
    title: `Reunião ${tag}`, body: 'Reunião de pais', audiences: [{ kind: 'class', refId: ids.c1 }],
    event: { title: '', startsAt: day(3), endsAt: new Date(day(3).getTime() + 36e5), location: 'Auditório' },
  });
  const linked = await owner.query(`SELECT title, location FROM calendar_events WHERE post_id = $1`, [pid]);
  assert.equal(linked.rows[0].title, `Reunião ${tag}`); // título herdado do recado
  assert.equal(linked.rows[0].location, 'Auditório');
  const evId = (await owner.query(`SELECT id FROM calendar_events WHERE post_id = $1`, [pid])).rows[0].id;
  assert.equal((await notes('mae')).filter((x) => x.entity_id === evId).length, 0, 'sem aviso duplicado para o evento do recado');
  assert.equal((await notes('mae')).filter((x) => x.entity_id === pid).length, 1);

  ids.ev2 = await M.createEvent(act('admin'), { title: `Prova ${tag}`, startsAt: day(5), allDay: true, audiences: [{ kind: 'class', refId: ids.c2 }] });
  ids.ev3 = await M.createEvent(act('admin'), { title: `Feriado ${tag}`, startsAt: day(7), allDay: true, audiences: [{ kind: 'school' }] });
  const seen = async (n: string) => (await M.listEvents(act(n), { from: new Date() })).map((e) => e.title).filter((t) => t.endsWith(tag)).map((t) => t.replace(` ${tag}`, '')).sort();
  assert.deepEqual(await seen('mae'), ['Feriado', 'Reunião']);
  assert.deepEqual(await seen('paiB'), ['Feriado', 'Prova']);
  assert.deepEqual(await seen('professor1'), ['Feriado', 'Reunião']);
  assert.deepEqual(await seen('secretaria'), ['Feriado', 'Prova', 'Reunião']);
  assert.deepEqual(await seen('cozinha'), ['Feriado']); // equipe sem turma: só os eventos da escola toda
  // Local aceita endereço ou link longo do Google Maps (até 500 caracteres).
  const longMaps = `https://www.google.com/maps/place/Parque/@-23.5,-46.6,17z/data=${'x'.repeat(250)}`;
  const evMap = await M.createEvent(act('admin'), { title: `Mapa ${tag}`, startsAt: day(9), allDay: true, location: longMaps, audiences: [{ kind: 'school' }] });
  assert.equal((await M.listEvents(act('admin'), { from: day(8), to: day(10) })).find((e) => e.id === evMap)?.location, longMaps);
  await rejects(() => M.createEvent(act('admin'), { title: 'x', startsAt: day(9), location: 'a'.repeat(501), audiences: [{ kind: 'school' }] }), C.ValidationError);
  await M.deleteEvent(act('admin'), evMap);
  // Eventos passados ficam fora; intervalo é respeitado.
  assert.deepEqual((await M.listEvents(act('admin'), { from: day(6), to: day(8) })).map((e) => e.title).filter((t) => t.endsWith(tag)), [`Feriado ${tag}`]);
  // Quem cria evento.
  await rejects(() => M.createEvent(act('professor1'), { title: 'x', startsAt: day(1), audiences: [{ kind: 'class', refId: ids.c1 }] }), C.ForbiddenError);
  await rejects(() => M.createEvent(act('mae'), { title: 'x', startsAt: day(1), audiences: [{ kind: 'school' }] }), C.ForbiddenError);
  await rejects(() => M.createEvent(act('admin'), { title: '', startsAt: day(1), audiences: [{ kind: 'school' }] }), C.ValidationError, /título/);
  await rejects(() => M.createEvent(act('admin'), { title: 'x', startsAt: day(2), endsAt: day(1), audiences: [{ kind: 'school' }] }), C.ValidationError, /término/);
  await rejects(() => M.createEvent(act('admin'), { title: 'x', startsAt: new Date('invalido'), audiences: [{ kind: 'school' }] }), C.ValidationError, /início/);
  // Notificação de evento.
  const ev = (await notes('paiB')).filter((x) => x.kind === 'event').map((x) => x.entity_id);
  assert.ok(ev.includes(ids.ev2!) && ev.includes(ids.ev3!));
  // Remover: só o autor ou a gestão.
  await rejects(() => M.deleteEvent(act('professor1'), ids.ev2!), C.ForbiddenError);
  await M.deleteEvent(act('secretaria'), ids.ev2!);
  assert.deepEqual(await seen('paiB'), ['Feriado']);
});

test('gestão do recado: autor ou gestão; arquivar tira do mural; fixar só gestão; tudo auditado', { skip }, async () => {
  await rejects(() => M.updatePost(act('professor2'), ids.pC1!, { title: 'x', body: 'y' }), C.ForbiddenError);
  await rejects(() => M.setPostStatus(act('mae'), ids.pC1!, 'archived'), C.ForbiddenError);
  await rejects(() => M.setPostPinned(act('professor1'), ids.pC1!, true), C.ForbiddenError);
  await M.updatePost(act('professor1'), ids.pC1!, { title: `Turma1 editado ${tag}`, body: 'novo texto' });
  assert.ok((await titles('mae', { limit: 50 })).includes(`Turma1 editado ${tag}`));
  await M.setPostPinned(act('admin'), ids.pC1!, true);
  assert.equal((await M.listPosts(act('mae')))[0]!.pinned, true);
  await M.setPostStatus(act('secretaria'), ids.pC1!, 'archived'); // gestão arquiva recado alheio
  assert.ok(!(await titles('mae', { limit: 50 })).includes(`Turma1 editado ${tag}`));
  assert.ok(!(await titles('professor1', { limit: 50 })).includes(`Turma1 editado ${tag}`));
  assert.ok((await titles('professor1', { limit: 50, includeArchived: true })).includes(`Turma1 editado ${tag}`)); // o autor ainda vê
  assert.ok(!(await titles('mae', { limit: 50, includeArchived: true })).includes(`Turma1 editado ${tag}`));
  await rejects(() => M.updatePost(act('admin'), '00000000-0000-4000-8000-000000000009', { title: 'x', body: 'y' }), C.NotFoundError);
  const trail = await owner.query(`SELECT action, before, after FROM audit_log WHERE entity_id = $1 ORDER BY id`, [ids.pC1]);
  assert.deepEqual(trail.rows.map((r) => r.action), ['post.created', 'post.updated', 'post.pinned', 'post.archived']);
  assert.equal(trail.rows[1].before.body, 'Só a turma 1');
  assert.equal(trail.rows[1].after.body, 'novo texto');
});

test('meus filhos: o responsável vê só os próprios', { skip }, async () => {
  assert.deepEqual((await M.listMyChildren(act('mae'))).map((c) => c.fullName), [`Aluno A ${tag}`]);
  assert.deepEqual((await M.listMyChildren(act('paiB'))).map((c) => c.className), [`C2 ${tag}`]);
  assert.deepEqual(await M.listMyChildren(act('secretaria')), []);
});

test('recado com imagem: só quem vê o recado abre a imagem; arquivar a esconde', { skip }, async () => {
  const F = await import('../apps/web/src/lib/services/files.ts');
  const A = await import('../apps/web/src/lib/services/file-access.ts');
  const img = await F.saveUpload(act('professor1'), pngSmall());
  await rejects(() => A.openAttachment(act('mae'), img.id), C.NotFoundError); // ainda não publicado
  const id = await M.createPost(act('professor1'), { title: `Foto ${tag}`, body: 'Passeio', audiences: [{ kind: 'class', refId: ids.c1 }], attachmentIds: [img.id] });
  const shown = (await M.listPosts(act('mae'), { limit: 50 })).find((p) => p.id === id)!;
  assert.deepEqual(shown.attachments.map((a) => a.id), [img.id]);
  for (const n of ['mae', 'professor1', 'secretaria', 'admin']) assert.equal((await A.openAttachment(act(n), img.id)).mime, 'image/png', n);
  for (const n of ['paiB', 'professor2']) await rejects(() => A.openAttachment(act(n), img.id), C.NotFoundError);
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'class', refId: ids.c1 }], attachmentIds: [img.id] }), C.ValidationError); // já usada
  await rejects(() => M.createPost(act('professor1'), { title: 'x', body: 'y', audiences: [{ kind: 'class', refId: ids.c1 }], attachmentIds: ['1', '2', '3', '4', '5'].map((n) => `00000000-0000-4000-8000-00000000000${n}`) }), C.ValidationError, /No máximo 4/);
  await M.setPostStatus(act('secretaria'), id, 'archived');
  await rejects(() => A.openAttachment(act('mae'), img.id), C.NotFoundError); // recado arquivado some, imagem junto
  assert.equal((await A.openAttachment(act('secretaria'), img.id)).mime, 'image/png');
});
