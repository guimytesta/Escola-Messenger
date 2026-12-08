// Chat contra o PostgreSQL: acesso por perfil e por aluno, sem vazamento entre famílias, situação do
// atendimento, não lidas e aviso em tempo real. Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtempSync, readFileSync, utimesSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gif, jpegWithGps, pngSmall, svgBomb } from './fixtures.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
const storageRoot = mkdtempSync(join(tmpdir(), 'escola-files-'));
process.env.STORAGE_DIR = storageRoot;

const tag = `cht${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2060 + (Date.now() % 9);

type Chat = typeof import('../apps/web/src/lib/services/chat.ts');
type Ctx = typeof import('../apps/web/src/lib/services/context.ts');
type Subj = typeof import('../apps/web/src/lib/services/subject.ts');
let H: Chat, C: Ctx, S: Subj;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<Subj['loadUser']>>>> = {};
const act = (n: string) => actors[n]!.actor;
const mk = async (q: string, p: unknown[]) => (await owner.query(q, p)).rows[0].id as string;

async function user(name: string, role: string) {
  ids[name] = await mk(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(name), name]);
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[name], SCHOOL, role]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [ids[name], SCHOOL]);
}
const reload = async (n: string) => { actors[n] = (await S.loadUser(ids[n]!))!; };

async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}
const listIds = async (n: string) => (await H.listConversations(act(n))).map((c) => c.id);

before(async () => {
  if (skip) return;
  [H, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/chat.ts'),
    import('../apps/web/src/lib/services/context.ts'),
    import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR]);
  ids.sA = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno A ${tag}`]);
  ids.sB = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno B ${tag}`]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.sA, ids.c2, ids.sB]);
  for (const [n, r] of [['admin', 'school_admin'], ['coord', 'coordinator'], ['dir', 'director'], ['sec', 'secretary'], ['prof1', 'teacher'], ['prof2', 'teacher'],
    ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    ids[`g_${n}`] = g;
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
  }
  for (const n of ['admin', 'coord', 'dir', 'sec', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB']) await reload(n);
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM conversations WHERE student_id IN (SELECT id FROM students WHERE full_name LIKE $1)`, [`%${tag}%`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

test('sala de aula: só responsável do aluno e equipe da turma abrem; é uma por aluno', { skip }, async () => {
  ids.convA = await H.openClassroom(act('mae'), ids.sA!);
  assert.equal(await H.openClassroom(act('prof1'), ids.sA!), ids.convA); // a mesma conversa
  assert.equal(await H.openClassroom(act('mae'), ids.sA!), ids.convA);
  ids.convB = await H.openClassroom(act('paiB'), ids.sB!);
  assert.notEqual(ids.convA, ids.convB);
  await rejects(() => H.openClassroom(act('paiB'), ids.sA!), C.ForbiddenError); // outro aluno
  await rejects(() => H.openClassroom(act('prof2'), ids.sA!), C.ForbiddenError); // outra turma
  await rejects(() => H.openClassroom(act('cozinha'), ids.sA!), C.ForbiddenError);
  await rejects(() => H.openClassroom(act('sec'), ids.sA!), C.ForbiddenError);
  await rejects(() => H.openClassroom(act('coord'), ids.sA!), C.ForbiddenError); // gestão lê, não inicia
  await rejects(() => H.openClassroom(act('mae'), 'nao-uuid'), C.ValidationError);
  const n = await owner.query(`SELECT count(*)::int AS n FROM conversations WHERE student_id = $1 AND kind = 'classroom'`, [ids.sA]);
  assert.equal(n.rows[0].n, 1);
});

test('visibilidade: famílias diferentes nunca veem a conversa uma da outra', { skip }, async () => {
  const mine = (l: string[]) => l.filter((i) => [ids.convA, ids.convB].includes(i!));
  assert.deepEqual(mine(await listIds('mae')), [ids.convA]);
  assert.deepEqual(mine(await listIds('paiB')), [ids.convB]);
  assert.deepEqual(mine(await listIds('prof1')), [ids.convA]);
  assert.deepEqual(mine(await listIds('prof2')), [ids.convB]);
  assert.deepEqual(mine(await listIds('cozinha')), []);
  assert.deepEqual(mine(await listIds('sec')), []);
  for (const n of ['coord', 'dir', 'admin']) assert.deepEqual(mine(await listIds(n)).sort(), [ids.convA, ids.convB].sort(), n);
  // Quem não pode ler nem descobre que a conversa existe.
  await rejects(() => H.getConversation(act('paiB'), ids.convA!), C.NotFoundError);
  await rejects(() => H.listMessages(act('paiB'), ids.convA!), C.NotFoundError);
  await rejects(() => H.sendMessage(act('paiB'), ids.convA!, 'oi'), C.NotFoundError);
  await rejects(() => H.getConversation(act('cozinha'), ids.convA!), C.NotFoundError);
  await rejects(() => H.getConversation(act('prof2'), ids.convA!), C.NotFoundError);
  await rejects(() => H.getConversation(act('mae'), '00000000-0000-4000-8000-000000000042'), C.NotFoundError);
});

test('mensagens: validação, ordem, cursor e quem só lê', { skip }, async () => {
  await rejects(() => H.sendMessage(act('mae'), ids.convA!, '   '), C.ValidationError, /Escreva/);
  await rejects(() => H.sendMessage(act('mae'), ids.convA!, 'x'.repeat(2001)), C.ValidationError, /longa/);
  await rejects(() => H.sendMessage(act('coord'), ids.convA!, 'posso entrar?'), C.ForbiddenError, /só pode ler/); // gestão lê, não escreve
  const m1 = await H.sendMessage(act('mae'), ids.convA!, 'Bom dia, professora!');
  const m2 = await H.sendMessage(act('prof1'), ids.convA!, 'Bom dia!');
  const m3 = await H.sendMessage(act('mae'), ids.convA!, 'O João vai sair mais cedo hoje.');
  assert.ok(m1.seq < m2.seq && m2.seq < m3.seq);
  const all = await H.listMessages(act('prof1'), ids.convA!);
  assert.deepEqual(all.map((m) => m.body), ['Bom dia, professora!', 'Bom dia!', 'O João vai sair mais cedo hoje.']);
  assert.deepEqual(all.map((m) => m.senderRole), ['guardian', 'staff', 'guardian']);
  assert.deepEqual(all.map((m) => m.mine), [false, true, false]);
  assert.deepEqual((await H.listMessages(act('mae'), ids.convA!, { after: m1.seq })).map((m) => m.seq), [m2.seq, m3.seq]);
  assert.deepEqual((await H.listMessages(act('mae'), ids.convA!, { before: m3.seq, limit: 1 })).map((m) => m.seq), [m2.seq]);
  assert.deepEqual((await H.listMessages(act('mae'), ids.convA!, { limit: 2 })).map((m) => m.seq), [m2.seq, m3.seq]); // as mais recentes
  const info = await H.getConversation(act('coord'), ids.convA!);
  assert.equal(info.canWrite, false);
  assert.equal((await H.getConversation(act('mae'), ids.convA!)).canWrite, true);
  ids.last = String(m3.seq);
});

test('não lidas: contam só mensagens dos outros e zeram ao ler', { skip }, async () => {
  const row = async (n: string) => (await H.listConversations(act(n))).find((c) => c.id === ids.convA)!;
  // Quem responde já viu o que veio antes: a mãe enviou depois da professora, então não tem pendências.
  assert.equal((await row('mae')).unread, 0);
  assert.equal((await row('prof1')).unread, 1); // a última da mãe
  assert.equal((await row('coord')).unread, 3);
  assert.equal(await H.unreadConversations(act('mae')), 0);
  assert.equal(await H.unreadConversations(act('prof1')), 1);
  assert.equal((await row('mae')).preview, 'O João vai sair mais cedo hoje.');
  await H.markRead(act('prof1'), ids.convA!, Number(ids.last));
  assert.equal((await row('prof1')).unread, 0);
  assert.equal(await H.unreadConversations(act('prof1')), 0);
  await H.markRead(act('prof1'), ids.convA!, 0); // nunca retrocede
  assert.equal((await row('prof1')).unread, 0);
  await H.markRead(act('prof1'), ids.convA!, 999999999); // limitado à última mensagem
  await H.sendMessage(act('mae'), ids.convA!, 'Obrigada!');
  assert.equal((await row('prof1')).unread, 1);
  await H.sendMessage(act('prof1'), ids.convA!, 'De nada.');
  assert.equal((await row('mae')).unread, 1); // a resposta chegou depois
  assert.equal(await H.unreadConversations(act('mae')), 1);
  await H.markRead(act('mae'), ids.convA!, 999999999);
  assert.equal(await H.unreadConversations(act('mae')), 0);
  await rejects(() => H.markRead(act('paiB'), ids.convA!, 1), C.NotFoundError);
});

test('coordenação: só o responsável do aluno abre; situação muda por regra e pela equipe', { skip }, async () => {
  await rejects(() => H.createCoordination(act('paiB'), { studentId: ids.sA!, subject: 'x', body: 'y' }), C.ForbiddenError);
  await rejects(() => H.createCoordination(act('prof1'), { studentId: ids.sA!, subject: 'x', body: 'y' }), C.ForbiddenError);
  await rejects(() => H.createCoordination(act('mae'), { studentId: ids.sA!, subject: '  ', body: 'y' }), C.ValidationError, /assunto/);
  await rejects(() => H.createCoordination(act('mae'), { studentId: ids.sA!, subject: 'x'.repeat(101), body: 'y' }), C.ValidationError, /longo/);
  await rejects(() => H.createCoordination(act('mae'), { studentId: ids.sA!, subject: 'Mensalidade', body: '' }), C.ValidationError, /Escreva/);
  ids.coordConv = await H.createCoordination(act('mae'), { studentId: ids.sA!, subject: 'Dúvida sobre o boletim', body: 'Podemos conversar?' });

  assert.ok((await listIds('coord')).includes(ids.coordConv));
  assert.ok((await listIds('mae')).includes(ids.coordConv));
  assert.ok(!(await listIds('prof1')).includes(ids.coordConv), 'professor não vê atendimento da coordenação');
  assert.ok(!(await listIds('paiB')).includes(ids.coordConv));
  await rejects(() => H.getConversation(act('prof1'), ids.coordConv!), C.NotFoundError);

  const status = async () => (await H.getConversation(act('coord'), ids.coordConv!)).status;
  assert.equal(await status(), 'open');
  await H.sendMessage(act('coord'), ids.coordConv!, 'Claro, podemos marcar.');
  assert.equal(await status(), 'in_progress'); // resposta da equipe
  await rejects(() => H.setStatus(act('mae'), ids.coordConv!, 'done'), C.ForbiddenError); // responsável não muda a situação
  await rejects(() => H.setStatus(act('coord'), ids.coordConv!, 'inexistente' as never), C.ValidationError);
  await rejects(() => H.setStatus(act('coord'), ids.convA!, 'done'), C.ValidationError, /Só atendimentos/);
  await H.setStatus(act('coord'), ids.coordConv!, 'waiting');
  await H.sendMessage(act('mae'), ids.coordConv!, 'Pode ser quinta?');
  assert.equal(await status(), 'in_progress'); // resposta do responsável retoma
  await H.setStatus(act('dir'), ids.coordConv!, 'done');
  assert.equal(await status(), 'done');
  await H.sendMessage(act('mae'), ids.coordConv!, 'Mais uma dúvida.');
  assert.equal(await status(), 'open'); // responsável reabre
  assert.equal((await H.getConversation(act('mae'), ids.coordConv!)).canSetStatus, false);
  assert.equal((await H.getConversation(act('coord'), ids.coordConv!)).canSetStatus, true);
  const trail = await owner.query(`SELECT action, before->>'status' AS b, after->>'status' AS a FROM audit_log WHERE entity_id = $1 ORDER BY id`, [ids.coordConv]);
  assert.deepEqual(trail.rows.map((r) => `${r.action}:${r.b ?? ''}>${r.a ?? ''}`), [
    'conversation.created:>',
    'conversation.status_changed:open>in_progress', // resposta da equipe
    'conversation.status_changed:in_progress>waiting', // equipe aguarda retorno
    'conversation.status_changed:waiting>in_progress', // responsável respondeu
    'conversation.status_changed:in_progress>done',
    'conversation.status_changed:done>open', // responsável reabriu
  ]);
  // A auditoria não carrega o texto das mensagens.
  assert.ok(trail.rows.every((r) => !JSON.stringify(r).includes('quinta')));
});

test('tempo real: destinatários vêm da matriz e o NOTIFY leva só ids', { skip }, async () => {
  const rec = async (id: string) => { const s = await H.conversationRecipients(id); return (n: string) => s.has(ids[n]!); };
  let r = await rec(ids.convA!);
  for (const n of ['mae', 'prof1', 'coord', 'dir', 'admin']) assert.equal(r(n), true, `${n} recebe a sala de aula do A`);
  for (const n of ['paiB', 'prof2', 'sec', 'cozinha']) assert.equal(r(n), false, `${n} não recebe`);
  r = await rec(ids.coordConv!);
  for (const n of ['mae', 'coord', 'dir', 'admin']) assert.equal(r(n), true, `${n} recebe a coordenação`);
  for (const n of ['prof1', 'paiB', 'sec', 'cozinha']) assert.equal(r(n), false, `${n} não recebe`);
  assert.equal((await H.conversationRecipients('nao-uuid')).size, 0);

  const listener = new pg.Client();
  await listener.connect();
  await listener.query('LISTEN chat');
  const got = new Promise<{ s: string; c: string; k: string; q: number }>((resolve) => listener.once('notification', (m) => resolve(JSON.parse(m.payload!))));
  const m = await H.sendMessage(act('prof1'), ids.convA!, 'segredo-que-nao-pode-vazar');
  const payload = await got;
  await listener.end();
  assert.deepEqual(payload, { s: SCHOOL, c: ids.convA, k: 'classroom', q: m.seq });
});

test('acesso é dinâmico: sem vínculo ou sem permissão, a conversa some', { skip }, async () => {
  // Mãe perde o vínculo com o aluno.
  await owner.query(`DELETE FROM student_guardians WHERE guardian_id = $1`, [ids.g_mae]);
  await reload('mae');
  await rejects(() => H.getConversation(act('mae'), ids.convA!), C.NotFoundError);
  assert.deepEqual((await listIds('mae')).filter((i) => [ids.convA, ids.coordConv].includes(i)), []);
  assert.equal((await H.conversationRecipients(ids.convA!)).has(ids.mae!), false);
  // Professora sai da turma.
  await owner.query(`DELETE FROM class_staff WHERE user_id = $1`, [ids.prof1]);
  await reload('prof1');
  await rejects(() => H.sendMessage(act('prof1'), ids.convA!, 'ainda aqui?'), C.NotFoundError);
  // Aluno muda de turma: a nova professora passa a ver; a antiga, não.
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c1, ids.prof1]);
  await owner.query(`DELETE FROM class_students WHERE student_id = $1`, [ids.sA]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c2, ids.sA]);
  await reload('prof1'); await reload('prof2');
  assert.ok((await listIds('prof2')).includes(ids.convA!));
  assert.ok(!(await listIds('prof1')).includes(ids.convA!));
  // 2FA pendente: sem acesso a nada.
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": ["coordinator"]}' WHERE school_id = $1`, [SCHOOL]);
  await reload('coord');
  await rejects(() => H.listConversations(act('coord')), C.ForbiddenError);
  await rejects(() => H.getConversation(act('coord'), ids.convA!), C.NotFoundError);
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
});

test('limite: no máximo 30 mensagens por minuto por pessoa', { skip }, async () => {
  let blocked = 0;
  for (let i = 0; i < 35; i++) {
    try { await H.sendMessage(act('paiB'), ids.convB!, `msg ${i}`); } catch (e) { if (e instanceof C.ValidationError && /Muitas/.test(e.message)) blocked++; else throw e; }
  }
  assert.ok(blocked >= 5, `bloqueadas: ${blocked}`);
});

test('anexos: imagem sem metadados, só do remetente, entregue só a quem lê a conversa', { skip }, async () => {
  const F = await import('../apps/web/src/lib/services/files.ts');
  const A = await import('../apps/web/src/lib/services/file-access.ts');
  // O conteúdo do arquivo gravado não leva GPS nem comentários.
  await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, ids.sA, ids.g_mae]);
  await owner.query(`DELETE FROM class_students WHERE student_id = $1`, [ids.sA]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c1, ids.sA]);
  await owner.query(`DELETE FROM class_staff WHERE user_id = $1`, [ids.prof1]);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c1, ids.prof1]);
  for (const n of ['mae', 'prof1', 'prof2', 'paiB', 'coord']) await reload(n);
  await owner.query(`DELETE FROM class_students WHERE student_id = $1 AND class_id <> $2`, [ids.sA, ids.c1]);

  const up = await F.saveUpload(act('mae'), jpegWithGps());
  assert.equal(up.mime, 'image/jpeg');
  const row = (await owner.query(`SELECT storage_key, size FROM attachments WHERE id = $1`, [up.id])).rows[0];
  const stored = readFileSync(join(storageRoot, row.storage_key)).toString('latin1');
  assert.ok(!stored.includes('GPS') && !stored.includes('modelo-do-celular'), 'metadados no arquivo gravado');
  assert.equal(readFileSync(join(storageRoot, row.storage_key)).length, row.size);
  const png = await F.saveUpload(act('mae'), pngSmall());
  assert.ok(!readFileSync(join(storageRoot, (await owner.query(`SELECT storage_key FROM attachments WHERE id = $1`, [png.id])).rows[0].storage_key)).toString('latin1').includes('Fulano'));

  // Recusados.
  await rejects(() => F.saveUpload(act('mae'), svgBomb()), C.ValidationError, /Formato não aceito/);
  await rejects(() => F.saveUpload(act('mae'), gif()), C.ValidationError, /Formato não aceito/);
  await rejects(() => F.saveUpload(act('mae'), new Uint8Array(5 * 1024 * 1024 + 1)), C.ValidationError, /5 MB/);
  await rejects(() => F.saveUpload(act('mae'), new Uint8Array(0)), C.ValidationError);

  // Antes de vinculado, só quem enviou abre.
  assert.equal((await A.openAttachment(act('mae'), up.id)).mime, 'image/jpeg');
  await rejects(() => A.openAttachment(act('prof1'), up.id), C.NotFoundError);
  await rejects(() => A.openAttachment(act('admin'), up.id), C.NotFoundError);

  // Mensagem só com imagem; sem texto e sem imagem continua recusada; a imagem de outra pessoa não vincula.
  await rejects(() => H.sendMessage(act('mae'), ids.convA!, '  '), C.ValidationError, /ou anexe/);
  await rejects(() => H.sendMessage(act('prof1'), ids.convA!, 'tentando usar a foto alheia', [up.id]), C.ValidationError, /não está mais disponível/);
  await rejects(() => H.sendMessage(act('mae'), ids.convA!, 'x', ['nao-uuid']), C.ValidationError);
  const many = await Promise.all([1, 2, 3, 4, 5].map(() => F.saveUpload(act('mae'), pngSmall())));
  await rejects(() => H.sendMessage(act('mae'), ids.convA!, 'x', many.map((m) => m.id)), C.ValidationError, /No máximo 4/);
  const sent = await H.sendMessage(act('mae'), ids.convA!, '', [up.id, png.id]);
  await rejects(() => H.sendMessage(act('mae'), ids.convA!, 'de novo', [up.id]), C.ValidationError, /não está mais disponível/); // uso único
  const msgs = await H.listMessages(act('prof1'), ids.convA!, { after: sent.seq - 1 });
  assert.deepEqual(msgs[0]!.attachments.map((a) => a.id).sort(), [up.id, png.id].sort());
  assert.equal(msgs[0]!.body, '');
  assert.equal((await H.listConversations(act('prof1'))).find((c) => c.id === ids.convA)!.preview, 'Imagem');

  // Depois de vinculado: quem lê a conversa abre; os outros, não.
  for (const n of ['mae', 'prof1', 'coord', 'admin', 'dir']) assert.equal((await A.openAttachment(act(n), up.id)).size, row.size, n);
  for (const n of ['paiB', 'prof2', 'cozinha', 'sec']) await rejects(() => A.openAttachment(act(n), up.id), C.NotFoundError, undefined);
  await rejects(() => A.openAttachment(act('mae'), '00000000-0000-4000-8000-0000000000aa'), C.NotFoundError);
  // Perdeu o vínculo: perde a imagem junto.
  await owner.query(`DELETE FROM student_guardians WHERE guardian_id = $1`, [ids.g_mae]);
  await reload('mae');
  await rejects(() => A.openAttachment(act('mae'), up.id), C.NotFoundError);
});

test('anexos: limpeza de envios abandonados e de arquivos sem registro', { skip }, async () => {
  const F = await import('../apps/web/src/lib/services/files.ts');
  const { storage } = await import('../apps/web/src/lib/storage.ts');
  const lost = await F.saveUpload(act('prof2'), pngSmall());
  const fresh = await F.saveUpload(act('prof2'), pngSmall());
  const key = (await owner.query(`SELECT storage_key FROM attachments WHERE id = $1`, [lost.id])).rows[0].storage_key;
  await owner.query(`UPDATE attachments SET created_at = now() - interval '25 hours' WHERE id = $1`, [lost.id]);
  // arquivo solto no disco: um antigo, um recente
  const stray = (k: string, old: boolean) => { mkdirSync(join(storageRoot, k.slice(0, 2)), { recursive: true }); const f = join(storageRoot, k); writeFileSync(f, 'x'); if (old) utimesSync(f, new Date(Date.now() - 7200_000), new Date(Date.now() - 7200_000)); };
  stray('ab/0123456789abcdef0123456789abcdef', true);
  stray('ab/fedcba9876543210fedcba9876543210', false);
  const r = await F.purgeOrphans();
  assert.equal(r.rows >= 1, true);
  assert.equal((await owner.query(`SELECT 1 FROM attachments WHERE id = $1`, [lost.id])).rowCount, 0);
  assert.equal(existsSync(join(storageRoot, key)), false);
  assert.equal((await owner.query(`SELECT 1 FROM attachments WHERE id = $1`, [fresh.id])).rowCount, 1); // recente continua
  assert.equal(existsSync(join(storageRoot, 'ab/0123456789abcdef0123456789abcdef')), false);
  assert.equal(existsSync(join(storageRoot, 'ab/fedcba9876543210fedcba9876543210')), true); // recente: folga de 1 h
  // chave fora do formato nunca vira caminho
  await assert.rejects(() => storage().get('../../etc/passwd'), /Chave de arquivo inválida/);
  await assert.rejects(() => storage().put('ab/zz', new Uint8Array(1)), /Chave de arquivo inválida/);
});
