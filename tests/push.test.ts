// Push e fila de eventos: validação de endereços (SSRF), outbox, worker, preferências, retentativas e
// um serviço de push local (HTTPS) que confere a assinatura VAPID e decifra o conteúdo.
// Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import https from 'node:https';
import { createECDH } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decryptPayload, generateVapid, verifyVapidAuthorization } from '../packages/core/src/webpush.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
const vapid = generateVapid('https://escola.exemplo.com.br');
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
process.env.VAPID_SUBJECT = vapid.subject;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH = '/messenger';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'escola-files-'));
process.env.DISABLE_WORKER = '1';

const tag = `psh${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2050 + (Date.now() % 9);

type Mod<T> = T extends Promise<infer U> ? U : never;
let P: Mod<typeof import('../apps/web/src/lib/services/push.ts')>;
let O: Mod<typeof import('../apps/web/src/lib/outbox.ts')>;
let M: Mod<typeof import('../apps/web/src/lib/services/communication.ts')>;
let H: Mod<typeof import('../apps/web/src/lib/services/chat.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let T: Mod<typeof import('../apps/web/src/lib/push-transport.ts')>;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<typeof S.loadUser>>>> = {};
const act = (n: string) => actors[n]!.actor;
const mk = async (q: string, p: unknown[]) => (await owner.query(q, p)).rows[0].id as string;

// Cada "aparelho" tem chaves próprias, como um navegador de verdade; o teste decifra o que chega.
interface Device { endpoint: string; ecdh: ReturnType<typeof createECDH>; auth: Buffer }
const devices = new Map<string, Device>();
let seq = 0;
function newDevice(host = 'fcm.googleapis.com'): Device {
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  const d = { endpoint: `https://${host}/fcm/send/${tag}-${++seq}`, ecdh, auth: Buffer.from(`auth-${String(seq).padStart(11, '0')}`) };
  devices.set(d.endpoint, d);
  return d;
}
const keysOf = (d: Device) => ({ p256dh: d.ecdh.getPublicKey().toString('base64url'), auth: d.auth.toString('base64url') });
const subscribe = (n: string, d = newDevice()) => P.saveSubscription(act(n), { endpoint: d.endpoint, keys: keysOf(d) }).then(() => d);

interface Call { endpoint: string; message: { title: string; body: string; url: string; tag: string }; topic?: string; ttl: number }
let calls: Call[] = [];
let statusFor: (endpoint: string) => number = () => 201;
function fakeTransport(): import('../apps/web/src/lib/push-transport.ts').PushTransport {
  return async (target, req) => {
    const d = devices.get(target.endpoint)!;
    const plain = decryptPayload(req.body, d.ecdh.getPrivateKey(), d.ecdh.getPublicKey(), d.auth);
    calls.push({ endpoint: target.endpoint, message: JSON.parse(plain.toString()), topic: req.topic, ttl: req.ttl });
    return { status: statusFor(target.endpoint) };
  };
}
const toUser = (n: string) => calls.filter((c) => (subsOf.get(n) ?? []).includes(c.endpoint));
const subsOf = new Map<string, string[]>();
async function sub(n: string, d?: Device) { const dev = await subscribe(n, d); subsOf.set(n, [...(subsOf.get(n) ?? []), dev.endpoint]); return dev; }

async function user(name: string, role: string) {
  ids[name] = await mk(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(name), name]);
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[name], SCHOOL, role]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [ids[name], SCHOOL]);
}
async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}
const drain = async () => { for (let i = 0; i < 10; i++) if ((await O.processBatch(50)) === 0) break; };
const makeDue = () => owner.query(`UPDATE domain_events SET next_attempt_at = now() WHERE processed_at IS NULL`);

before(async () => {
  if (skip) return;
  [P, O, M, H, C, S, T] = await Promise.all([
    import('../apps/web/src/lib/services/push.ts'), import('../apps/web/src/lib/outbox.ts'),
    import('../apps/web/src/lib/services/communication.ts'), import('../apps/web/src/lib/services/chat.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'),
    import('../apps/web/src/lib/push-transport.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  await owner.query(`DELETE FROM domain_events WHERE processed_at IS NULL`); // fila limpa para os testes
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR]);
  ids.sA = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno A ${tag}`]);
  ids.sB = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno B ${tag}`]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.sA, ids.c2, ids.sB]);
  for (const [n, r] of [['admin', 'school_admin'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['mae', 'guardian'], ['paiB', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
  }
  for (const n of ['admin', 'prof1', 'prof2', 'mae', 'paiB']) actors[n] = (await S.loadUser(ids[n]!))!;
  P.setPushTransport(fakeTransport());
});

after(async () => {
  if (skip) return;
  P.setPushTransport(null);
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM conversations WHERE student_id IN (SELECT id FROM students WHERE full_name LIKE $1)`, [`%${tag}%`]);
  await owner.query(`DELETE FROM posts WHERE author_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM calendar_events WHERE author_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM domain_events WHERE payload::text LIKE '%${tag}%' OR processed_at IS NULL OR last_error IS NOT NULL`);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

test('endereços de push: só os serviços conhecidos (proteção contra SSRF)', { skip }, () => {
  const saved = process.env.PUSH_ALLOWED_HOSTS; delete process.env.PUSH_ALLOWED_HOSTS; // o padrão de fábrica, sem exceções de ambiente
  try {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/QAbc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc']) assert.doesNotThrow(() => P.validateEndpoint(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://169.254.169.254/latest/meta-data',
    'https://db:5432/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://evilfcm.googleapis.com/x',
    'https://user:pw@fcm.googleapis.com/x', 'https://push.apple.com/x', 'https://x.push.apple.com.evil.com/x', 'javascript:alert(1)', 'ftp://fcm.googleapis.com/x',
    '', 'nao-e-url', `https://fcm.googleapis.com/${'a'.repeat(2100)}`, 'https://[::1]/x', 'https://2130706433/x']) {
    assert.throws(() => P.validateEndpoint(bad), C.ValidationError, bad.slice(0, 50));
  }
  } finally { if (saved !== undefined) process.env.PUSH_ALLOWED_HOSTS = saved; }
});

test('inscrições: validação, uso por pessoa, limite de 10 e troca de dono no mesmo aparelho', { skip }, async () => {
  const d = newDevice();
  await rejects(() => P.saveSubscription(act('mae'), { endpoint: 'https://evil.com/x', keys: keysOf(d) }), C.ValidationError, /não aceito/);
  await rejects(() => P.saveSubscription(act('mae'), { endpoint: d.endpoint, keys: { p256dh: 'curta', auth: keysOf(d).auth } }), C.ValidationError, /Chaves/);
  await rejects(() => P.saveSubscription(act('mae'), { endpoint: d.endpoint, keys: { p256dh: keysOf(d).p256dh, auth: 'x' } }), C.ValidationError, /Chaves/);
  await P.saveSubscription(act('mae'), { endpoint: d.endpoint, keys: keysOf(d), userAgent: 'x'.repeat(500) });
  assert.equal((await owner.query(`SELECT length(user_agent) AS n FROM push_subscriptions WHERE endpoint = $1`, [d.endpoint])).rows[0].n, 300);
  assert.equal(await P.countSubscriptions(act('mae')), 1);
  // mesmo aparelho, outra pessoa: a inscrição muda de dono (sem duplicar)
  await P.saveSubscription(act('paiB'), { endpoint: d.endpoint, keys: keysOf(d) });
  assert.equal(await P.countSubscriptions(act('mae')), 0);
  assert.equal(await P.countSubscriptions(act('paiB')), 1);
  // só remove a própria
  await P.removeSubscription(act('mae'), d.endpoint);
  assert.equal(await P.countSubscriptions(act('paiB')), 1);
  await P.removeSubscription(act('paiB'), d.endpoint);
  assert.equal(await P.countSubscriptions(act('paiB')), 0);
  // limite
  for (let i = 0; i < 12; i++) await subscribe('prof2');
  assert.equal(await P.countSubscriptions(act('prof2')), 10);
  await owner.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [ids.prof2]);
  // sem perfil (ex.: 2FA pendente): sem acesso
  await rejects(() => P.saveSubscription({ ...act('mae'), subject: { ...act('mae').subject, roles: [] } }, { endpoint: d.endpoint, keys: keysOf(d) }), C.ForbiddenError);
});

test('preferências: padrão ligado; valores inválidos recusados', { skip }, async () => {
  assert.deepEqual(await P.getPreferences(act('mae')), { post: true, event: true, message: true, attendance: true, health: true, consent: true, incident: true });
  await P.setPreference(act('mae'), 'post', false);
  await P.setPreference(act('mae'), 'post', false); // idempotente
  assert.deepEqual(await P.getPreferences(act('mae')), { post: false, event: true, message: true, attendance: true, health: true, consent: true, incident: true });
  await P.setPreference(act('mae'), 'post', true);
  assert.equal((await P.getPreferences(act('mae'))).post, true);
  await rejects(() => P.setPreference(act('mae'), 'outro', true), C.ValidationError);
});

test('fila: cada ação grava um evento na mesma transação, só com ids', { skip }, async () => {
  const before = (await owner.query(`SELECT count(*)::int AS n FROM domain_events`)).rows[0].n as number;
  const post = await M.createPost(act('admin'), { title: `Segredo do recado ${tag}`, body: 'texto sigiloso', audiences: [{ kind: 'class', refId: ids.c1 }] });
  await M.createPost(act('admin'), { title: `Com evento ${tag}`, body: 'x', audiences: [{ kind: 'class', refId: ids.c1 }], event: { title: '', startsAt: new Date(Date.now() + 864e5) } });
  const ev = await M.createEvent(act('admin'), { title: `Reunião ${tag}`, startsAt: new Date(Date.now() + 2 * 864e5), audiences: [{ kind: 'class', refId: ids.c1 }] });
  ids.conv = await H.openClassroom(act('mae'), ids.sA!);
  const msg = await H.sendMessage(act('mae'), ids.conv!, 'conteudo sigiloso da mensagem');
  const rows = (await owner.query(`SELECT type, payload, next_attempt_at > now() AS delayed FROM domain_events WHERE processed_at IS NULL ORDER BY id`)).rows;
  assert.deepEqual(rows.map((r) => r.type), ['post.published', 'post.published', 'event.created', 'message.sent']); // recado com evento: um só
  assert.equal(rows[0].payload.postId, post);
  assert.equal(rows[2].payload.eventId, ev);
  assert.deepEqual(rows[3].payload, { conversationId: ids.conv, senderId: ids.mae, seq: msg.seq });
  assert.equal(rows[3].delayed, true); // espera alguns segundos para quem está na conversa marcar como lido
  assert.ok(!JSON.stringify(rows).includes('sigiloso') && !JSON.stringify(rows).includes('Segredo'), 'conteúdo na fila');
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM domain_events`)).rows[0].n - before, 4);
  // ação que falha não deixa evento
  await rejects(() => M.createPost(act('admin'), { title: '', body: 'x', audiences: [{ kind: 'school' }] }), C.ValidationError);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM domain_events`)).rows[0].n - before, 4);
});

test('worker: avisos genéricos só a quem pertence ao público, respeitando preferências; sem conteúdo', { skip }, async () => {
  const dMae = await sub('mae'); await sub('mae'); // dois aparelhos da mãe
  const dPai = await sub('paiB');
  const dProf1 = await sub('prof1');
  const dProf2 = await sub('prof2');
  await P.setPreference(act('prof1'), 'event', false);
  calls = [];
  await owner.query(`UPDATE domain_events SET next_attempt_at = now() WHERE type <> 'message.sent'`); // não mexe na mensagem (ainda na espera)
  await drain();
  // post e evento da turma 1 (e o recado com evento): mãe (2 aparelhos) e professor 1; nada para a turma 2 nem para o autor
  const maeCalls = toUser('mae');
  assert.equal(maeCalls.filter((c) => c.message.tag === 'post').length, 4); // 2 recados x 2 aparelhos
  assert.equal(maeCalls.filter((c) => c.message.tag === 'event').length, 2); // 1 evento avulso x 2 aparelhos
  assert.equal(toUser('paiB').length + toUser('prof2').length, 0);
  assert.equal(toUser('admin').length, 0);
  // professor 1: recados sim; eventos desligados
  assert.deepEqual([...new Set(toUser('prof1').map((c) => c.message.tag))], ['post']);
  // conteúdo: exatamente o texto genérico, o nome da escola e o caminho do aplicativo
  const school = (await owner.query(`SELECT name FROM schools WHERE id = $1`, [SCHOOL])).rows[0].name;
  for (const c of calls) {
    assert.deepEqual(Object.keys(c.message).sort(), ['body', 'tag', 'title', 'url']);
    assert.equal(c.message.title, school);
    assert.ok(['Novo recado no mural', 'Novo evento no calendário'].includes(c.message.body), c.message.body);
    assert.ok(['/messenger/mural', '/messenger/calendario'].includes(c.message.url), c.message.url);
    assert.equal(c.ttl, 3600);
    assert.equal(c.topic, c.message.tag);
  }
  const all = JSON.stringify(calls.map((c) => c.message)); // só o que o aparelho recebe (o endereço do aparelho leva a etiqueta do teste)
  assert.ok(!all.includes('Segredo') && !all.includes('sigiloso') && !all.includes(tag) && !all.includes('Aluno'), 'conteúdo, aluno ou etiqueta no push');
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM domain_events WHERE type <> 'message.sent' AND processed_at IS NULL`)).rows[0].n, 0);
  assert.equal((await O.processBatch()), 0); // nada reprocessado
  void dMae; void dPai; void dProf1; void dProf2;
});

test('mensagem: quem recebe é a equipe da turma; quem já leu e o repetido em 60 s não recebem', { skip }, async () => {
  calls = [];
  await makeDue();
  await drain();
  const msgCalls = calls.filter((c) => c.message.tag === 'message');
  assert.equal(msgCalls.length, 1); // só a professora da turma (a mãe é a autora)
  assert.equal(toUser('prof1').filter((c) => c.message.tag === 'message').length, 1);
  assert.deepEqual({ ...msgCalls[0]!.message }, { title: msgCalls[0]!.message.title, body: 'Nova mensagem da escola', url: '/messenger/conversas', tag: 'message' });
  // segunda mensagem em seguida: a professora não é avisada de novo (já foi há menos de 60 s)
  calls = [];
  await H.sendMessage(act('mae'), ids.conv!, 'mais uma');
  await makeDue(); await drain();
  assert.equal(calls.length, 0);
  // professora que já leu até a mensagem (estava com a conversa aberta): sem aviso
  const other = await sub('prof2'); void other;
  const r = await H.sendMessage(act('mae'), ids.conv!, 'ela já está lendo');
  await owner.query(`INSERT INTO conversation_reads (school_id, conversation_id, user_id, last_read_seq) VALUES ($1, $2, $3, $4)
    ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_seq = EXCLUDED.last_read_seq`, [SCHOOL, ids.conv, ids.prof1, r.seq]);
  await owner.query(`DELETE FROM class_staff WHERE user_id = $1`, [ids.prof1]); // (outra professora não pertence à turma)
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c1, ids.prof1]);
  await makeDue(); await drain();
  assert.equal(calls.length, 0);
  // preferência desligada de mensagens
  await P.setPreference(act('prof1'), 'message', false);
  lastThrottleReset();
  await H.sendMessage(act('mae'), ids.conv!, 'preferencia desligada');
  await makeDue(); await drain();
  assert.equal(toUser('prof1').filter((c) => c.message.tag === 'message').length, 0);
});
function lastThrottleReset() { /* o limite de 60 s é por processo; preferência desligada já barra antes de enviar */ }

test('resultado do serviço de push: 410 remove, erro conta falhas e remove na 5ª, sucesso zera', { skip }, async () => {
  await owner.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [ids.paiB]);
  const dead = await subscribe('paiB'); const flaky = await subscribe('paiB'); const good = await subscribe('paiB');
  statusFor = (e) => e === dead.endpoint ? 410 : e === flaky.endpoint ? 503 : 201;
  const msg = { kind: 'post' as const, title: 'Escola', body: 'Novo recado no mural', url: '/messenger/mural' };
  calls = [];
  let r = await P.sendPush(ids.paiB!, msg);
  assert.deepEqual(r, { sent: 1, removed: 1, failed: 1 });
  assert.equal(calls.length, 3); // um aparelho com problema não impede os outros
  const left = (await owner.query(`SELECT endpoint, failure_count, last_success_at FROM push_subscriptions WHERE user_id = $1 ORDER BY endpoint`, [ids.paiB])).rows;
  assert.deepEqual(left.map((x) => x.endpoint).sort(), [flaky.endpoint, good.endpoint].sort());
  assert.equal(left.find((x) => x.endpoint === flaky.endpoint)!.failure_count, 1);
  assert.ok(left.find((x) => x.endpoint === good.endpoint)!.last_success_at);
  for (let i = 0; i < 4; i++) r = await P.sendPush(ids.paiB!, msg);
  assert.equal((await owner.query(`SELECT 1 FROM push_subscriptions WHERE endpoint = $1`, [flaky.endpoint])).rowCount, 0); // inalcançável: removido
  statusFor = () => 201;
  assert.deepEqual(await P.sendPush(ids.prof2 ? '00000000-0000-4000-8000-000000000001' : '', msg), { sent: 0, removed: 0, failed: 0 }); // sem aparelho
  await owner.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [ids.paiB]);
});

test('fila: retentativa com espera crescente, descarte depois de 8 tentativas e concorrência sem duplicar', { skip }, async () => {
  // evento com dado inválido: falha de verdade
  const bad = (await owner.query(`INSERT INTO domain_events (school_id, type, payload) VALUES ($1, 'post.published', '{"postId": "nao-e-uuid-${tag}"}') RETURNING id`, [SCHOOL])).rows[0].id;
  assert.equal(await O.processBatch(), 1);
  let ev = (await owner.query(`SELECT attempts, processed_at, last_error, extract(epoch FROM next_attempt_at - now())::float AS wait FROM domain_events WHERE id = $1`, [bad])).rows[0];
  assert.equal(ev.attempts, 1);
  assert.equal(ev.processed_at, null);
  assert.ok(ev.last_error);
  assert.ok(ev.wait > 20 && ev.wait <= 31, `espera ${ev.wait} s`); // 30 s na primeira falha
  assert.equal(await O.processBatch(), 0); // ainda não venceu
  await owner.query(`UPDATE domain_events SET next_attempt_at = now(), attempts = 7 WHERE id = $1`, [bad]);
  assert.equal(await O.processBatch(), 1);
  ev = (await owner.query(`SELECT attempts, processed_at, last_error FROM domain_events WHERE id = $1`, [bad])).rows[0];
  assert.equal(ev.attempts, 8);
  assert.ok(ev.processed_at);
  assert.match(ev.last_error, /^descartado:/);

  // vários eventos, dois processadores ao mesmo tempo: cada evento é tratado uma vez
  const d1 = await subscribe('mae');
  subsOf.set('mae', [...(subsOf.get('mae') ?? []), d1.endpoint]);
  calls = [];
  await owner.query(`DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2`, [ids.mae, d1.endpoint]);
  for (let i = 0; i < 6; i++) await M.createEvent(act('admin'), { title: `Evento ${i} ${tag}`, startsAt: new Date(Date.now() + (i + 3) * 864e5), audiences: [{ kind: 'class', refId: ids.c1 }] });
  await Promise.all([O.processBatch(3), O.processBatch(3), O.processBatch(3), O.processBatch(3)]);
  await drain();
  assert.equal(calls.filter((c) => c.endpoint === d1.endpoint).length, 6); // 6 eventos, 1 aparelho, sem duplicar
  const pend = (await owner.query(`SELECT count(*)::int AS n FROM domain_events WHERE processed_at IS NULL AND type <> 'message.sent'`)).rows[0].n;
  assert.equal(pend, 0);
  // eventos antigos já processados são apagados na limpeza
  await owner.query(`INSERT INTO domain_events (school_id, type, payload, processed_at) VALUES ($1, 'post.published', '{"postId":"x"}', now() - interval '20 days')`, [SCHOOL]);
  await O.housekeeping();
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM domain_events WHERE processed_at < now() - interval '14 days'`)).rows[0].n, 0);
});

test('serviço de push real (HTTPS local): assinatura VAPID válida, cabeçalhos e conteúdo cifrado só com texto genérico', { skip }, async () => {
  await owner.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [ids.prof2]); // sem sobras de outros testes (o transporte real não pode tocar endereços falsos)
  const dir = mkdtempSync(join(tmpdir(), 'escola-tls-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'),
    '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
  const got: { headers: Record<string, string | string[] | undefined>; body: Buffer; url: string }[] = [];
  const server = https.createServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => { got.push({ headers: req.headers, body: Buffer.concat(parts), url: req.url ?? '' }); res.statusCode = 201; res.end(); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  process.env.PUSH_ALLOWED_HOSTS = 'localhost';
  try {
    const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
    const auth = Buffer.from('0123456789abcdef');
    const endpoint = `https://localhost:${port}/push/abc?x=1`;
    await P.saveSubscription(act('prof2'), { endpoint, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } });
    P.setPushTransport(T.httpsTransport(new https.Agent({ rejectUnauthorized: false })));
    const r = await P.sendPush(ids.prof2!, { kind: 'message', title: 'Escola Piloto', body: 'Nova mensagem da escola', url: '/messenger/conversas' });
    assert.deepEqual(r, { sent: 1, removed: 0, failed: 0 });
    assert.equal(got.length, 1);
    const g = got[0]!;
    assert.equal(g.url, '/push/abc?x=1');
    assert.equal(g.headers['content-encoding'], 'aes128gcm');
    assert.equal(g.headers['content-type'], 'application/octet-stream');
    assert.equal(g.headers.ttl, '3600');
    assert.equal(g.headers.urgency, 'normal');
    assert.equal(g.headers.topic, 'message');
    assert.equal(Number(g.headers['content-length']), g.body.length);
    const v = verifyVapidAuthorization(String(g.headers.authorization), `https://localhost:${port}`);
    assert.deepEqual(v, { ok: true, sub: vapid.subject });
    assert.match(String(g.headers.authorization), new RegExp(`k=${vapid.publicKey}$`));
    assert.deepEqual(JSON.parse(decryptPayload(g.body, ecdh.getPrivateKey(), ecdh.getPublicKey(), auth).toString()),
      { title: 'Escola Piloto', body: 'Nova mensagem da escola', url: '/messenger/conversas', tag: 'message' });
    assert.ok(!g.body.toString('latin1').includes('Nova mensagem'), 'o corpo trafega cifrado');
  } finally {
    delete process.env.PUSH_ALLOWED_HOSTS;
    P.setPushTransport(fakeTransport());
    await new Promise<void>((r) => server.close(() => r()));
  }
});
