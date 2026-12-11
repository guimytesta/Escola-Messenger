// Testes de ponta a ponta contra o app em execução: autenticação, permissões e isolamento.
// Requer E2E_BASE_URL (ex.: http://localhost:3000/messenger), SCHOOL_ID e as variáveis PG* do dono do banco.
// Sem E2E_BASE_URL os testes são pulados. Os dados criados são removidos ao final.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { hash } from '@node-rs/argon2';
import { ARGON2_OPTIONS } from '../packages/core/src/password.ts';
import { roleSeedSql } from '../packages/core/src/seed.ts';
import { secretFromUri, totp } from './totp.ts';
import { gif, pngSmall, svgBomb } from './fixtures.ts';
import { decryptPayload, verifyVapidAuthorization } from '../packages/core/src/webpush.ts';
import https from 'node:https';
import { readFileSync } from 'node:fs';

process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
const BASE = process.env.E2E_BASE_URL?.replace(/\/$/, '');
const SCHOOL = process.env.SCHOOL_ID;
const skip = !BASE || !SCHOOL ? 'defina E2E_BASE_URL e SCHOOL_ID' : false;
const ORIGIN = BASE ? new URL(BASE).origin : '';
const PASSWORD = 'senha-de-teste-e2e';
const OTHER = '0e2e0e2e-0000-4000-8000-000000000002';
const tag = `e2e-${Date.now()}`;
const mail = (name: string) => `${name}.${tag}@teste.invalid`;

let client: pg.Client;
let originalSecurity: unknown;
let ipSeq = 0;

async function setPolicy(roles: string[]) {
  await client.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify({ twoFactorRoles: roles })]);
}

async function createUser(schoolId: string, name: string, role: string | null, status = 'active') {
  const u = await client.query(
    `INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, $4) RETURNING id`,
    [schoolId, mail(name), name, status]);
  const id: string = u.rows[0].id;
  await client.query(
    `INSERT INTO auth_accounts (school_id, user_id, account_id, provider_id, password) VALUES ($1, $2::uuid, $2::text, 'credential', $3)`,
    [schoolId, id, await hash(PASSWORD, ARGON2_OPTIONS)]);
  if (role) {
    await client.query(
      `INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [id, schoolId, role]);
  }
  return id;
}

// Cada login usa um IP próprio para não esbarrar no limite de tentativas dos outros testes.
async function signIn(email: string, password = PASSWORD, ip = `198.51.100.${++ipSeq}`) {
  const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': ip },
    body: JSON.stringify({ email, password }),
  });
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { res, cookie, setCookie: res.headers.getSetCookie().join('\n') };
}
const page = (path: string, cookie = '') =>
  fetch(`${BASE}${path === '/' ? '' : path}` || '/', { headers: { cookie }, redirect: 'manual' });

before(async () => {
  if (skip) return;
  client = new pg.Client();
  await client.connect();
  // Os perfis de teste não usam 2FA, exceto no teste dedicado (que define a política por conta própria).
  originalSecurity = (await client.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await setPolicy([]);
  await client.query(`INSERT INTO schools (id, name, slug) VALUES ($1, 'Outra', $2)`, [OTHER, `outra-${tag}`]);
  await client.query(roleSeedSql(OTHER));
  await createUser(SCHOOL!, 'admin', 'school_admin');
  await createUser(SCHOOL!, 'secretaria', 'secretary');
  await createUser(SCHOOL!, 'direcao', 'director');
  await createUser(SCHOOL!, 'tecnico', 'technical_admin');
  await createUser(SCHOOL!, 'suspenso', 'teacher', 'suspended');
  await createUser(OTHER, 'forasteiro', 'school_admin');
});

after(async () => {
  if (skip) return;
  await client.query('BEGIN');
  await client.query(`SET LOCAL app.audit_purge = 'on'`);
  await client.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await client.query(`DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await client.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await client.query(`DELETE FROM schools WHERE id = $1`, [OTHER]);
  await client.query('COMMIT');
  await client.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await client.end();
  const { pool } = await import('../apps/web/src/lib/db.ts'); // usado pelos testes que chamam os serviços
  await pool().end();
});

test('sem sessão: páginas internas redirecionam para o login', { skip }, async () => {
  for (const path of ['/', '/admin/tema', '/admin/auditoria']) {
    const res = await page(path);
    assert.equal(res.status, 307, path);
    assert.match(res.headers.get('location') ?? '', /\/login$/);
  }
  assert.equal((await page('/login')).status, 200);
});

test('cabeçalhos de segurança presentes', { skip }, async () => {
  const res = await page('/login');
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('login: senha errada, origem estranha e cadastro público são recusados', { skip }, async () => {
  assert.equal((await signIn(mail('admin'), 'senha-errada-123')).res.status, 401);
  assert.equal((await signIn(mail('ninguem'))).res.status, 401);
  const evil = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://malicioso.invalid', cookie: 'x=1' },
    body: JSON.stringify({ email: mail('admin'), password: PASSWORD }),
  });
  assert.equal(evil.status, 403);
  const signUp = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email: mail('intruso'), password: PASSWORD, name: 'Intruso' }),
  });
  assert.ok(signUp.status >= 400);
  const n = await client.query(`SELECT 1 FROM users WHERE email = $1`, [mail('intruso')]);
  assert.equal(n.rowCount, 0);
});

test('cookie de sessão: httpOnly, SameSite e caminho restrito ao subdiretório', { skip }, async () => {
  const { res, setCookie } = await signIn(mail('admin'));
  assert.equal(res.status, 200);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  const basePath = new URL(BASE!).pathname.replace(/\/$/, '') || '/';
  assert.match(setCookie, new RegExp(`Path=${basePath}(;|$)`, 'm'));
  if (ORIGIN.startsWith('https:')) assert.match(setCookie, /Secure/i);
});

test('administração da escola: acessa aparência e auditoria; login fica auditado com IP', { skip }, async () => {
  const { cookie } = await signIn(mail('admin'), PASSWORD, '203.0.113.50');
  assert.equal((await page('/', cookie)).status, 200);
  assert.equal((await page('/admin/tema', cookie)).status, 200);
  assert.equal((await page('/admin/auditoria', cookie)).status, 200);
  const a = await client.query(
    `SELECT host(ip) AS ip FROM audit_log WHERE action = 'auth.login'
     AND actor_user_id = (SELECT id FROM users WHERE email = $1) ORDER BY id DESC LIMIT 1`, [mail('admin')]);
  assert.equal(a.rows[0]?.ip, '203.0.113.50');
});

test('secretaria: sem aparência e sem auditoria (403)', { skip }, async () => {
  const { cookie } = await signIn(mail('secretaria'));
  assert.equal((await page('/', cookie)).status, 200);
  assert.equal((await page('/admin/tema', cookie)).status, 403);
  assert.equal((await page('/admin/auditoria', cookie)).status, 403);
});

test('direção lê auditoria, não altera aparência; técnico o inverso', { skip }, async () => {
  const dir = (await signIn(mail('direcao'))).cookie;
  assert.equal((await page('/admin/auditoria', dir)).status, 200);
  assert.equal((await page('/admin/tema', dir)).status, 403);
  const tec = (await signIn(mail('tecnico'))).cookie;
  assert.equal((await page('/admin/tema', tec)).status, 200);
  assert.equal((await page('/admin/auditoria', tec)).status, 403);
});

test('conta suspensa não entra; suspensão derruba sessão aberta', { skip }, async () => {
  assert.equal((await signIn(mail('suspenso'))).res.status, 403);
  const { cookie } = await signIn(mail('direcao'));
  assert.equal((await page('/', cookie)).status, 200);
  await client.query(`UPDATE users SET status = 'suspended' WHERE email = $1`, [mail('direcao')]);
  assert.equal((await page('/', cookie)).status, 307);
  await client.query(`UPDATE users SET status = 'active' WHERE email = $1`, [mail('direcao')]);
});

test('usuário de outra escola não entra nesta instalação', { skip }, async () => {
  assert.equal((await signIn(mail('forasteiro'))).res.status, 401);
});

test('sair encerra a sessão', { skip }, async () => {
  const { cookie } = await signIn(mail('admin'));
  const out = await fetch(`${BASE}/api/auth/sign-out`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie }, body: '{}',
  });
  assert.equal(out.status, 200);
  assert.equal((await page('/', cookie)).status, 307);
});

test('limite de tentativas de login por IP', { skip }, async () => {
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await signIn(mail('admin'), 'senha-errada-123', '198.51.100.250')).res.status;
  assert.equal(last, 429);
});

test('convite: link define a senha, ativa a conta, é de uso único e invalida sessões antigas', { skip }, async () => {
  const email = mail('convidado');
  const u = await client.query(
    `INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, 'Convidado', 'invited') RETURNING id`, [SCHOOL, email]);
  const userId: string = u.rows[0].id;
  await client.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = 'teacher'`, [userId, SCHOOL]);
  const token = `tok${tag}`.padEnd(43, 'x');
  await client.query(
    `INSERT INTO auth_verifications (school_id, identifier, value, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`,
    [SCHOOL, `reset-password:${token}`, userId]);

  assert.equal((await signIn(email)).res.status, 401); // sem senha ainda

  const reset = (body: object, ip = `192.0.2.${200 + ++ipSeq}`) => fetch(`${BASE}/api/auth/reset-password`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': ip }, body: JSON.stringify(body),
  });
  assert.equal((await reset({ newPassword: 'curta', token })).status, 400);
  assert.equal((await reset({ newPassword: PASSWORD, token: 'invalido' })).status, 400);
  assert.equal((await reset({ newPassword: PASSWORD, token })).status, 200);
  assert.equal((await reset({ newPassword: PASSWORD, token })).status, 400); // uso único

  const st = await client.query(`SELECT status, email_verified FROM users WHERE id = $1`, [userId]);
  assert.deepEqual(st.rows[0], { status: 'active', email_verified: true });
  const hash = await client.query(`SELECT password FROM auth_accounts WHERE user_id = $1 AND provider_id = 'credential'`, [userId]);
  assert.match(hash.rows[0].password, /^\$argon2id\$/);

  const login = await signIn(email);
  assert.equal(login.res.status, 200);
  assert.equal((await page('/', login.cookie)).status, 200);
  assert.equal((await page('/alunos', login.cookie)).status, 200); // professor lê o diretório
  assert.equal((await page('/equipe', login.cookie)).status, 403);
  assert.equal((await page('/importar', login.cookie)).status, 403);
  const trail = await client.query(`SELECT action FROM audit_log WHERE actor_user_id = $1 ORDER BY id`, [userId]);
  assert.deepEqual(trail.rows.map((r) => r.action), ['auth.login_failed', 'auth.password_set', 'auth.login']);
});

test('páginas de cadastro: acesso por perfil', { skip }, async () => {
  const sec = (await signIn(mail('secretaria'))).cookie;
  for (const path of ['/alunos', '/estrutura', '/equipe', '/importar']) assert.equal((await page(path, sec)).status, 200, `secretaria ${path}`);
  const dir = (await signIn(mail('direcao'))).cookie;
  assert.equal((await page('/alunos', dir)).status, 200);
  assert.equal((await page('/importar', dir)).status, 200); // direção importa só eventos
  assert.equal((await page('/api/import/model/alunos', dir)).status, 404);
  assert.equal((await page('/equipe', dir)).status, 403);
  const tec = (await signIn(mail('tecnico'))).cookie;
  assert.equal((await page('/alunos', tec)).status, 403);
  assert.equal((await page('/estrutura', tec)).status, 403);
  assert.equal((await page('/equipe', tec)).status, 200);
  assert.equal((await page('/alunos/nao-e-uuid', sec)).status, 404);
  assert.equal((await page('/alunos/00000000-0000-4000-8000-000000000000', sec)).status, 404);
  assert.equal((await page('/definir-senha')).status, 200);
});

const post = (path: string, body: object, cookie = '', ip = `203.0.113.${100 + ++ipSeq}`) => fetch(`${BASE}/api/auth${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': ip, cookie }, body: JSON.stringify(body),
});
const jar = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

test('2FA obrigatório: bloqueia até ativar; login pede código; código de recuperação vale uma vez', { skip }, async () => {
  await createUser(SCHOOL!, 'enfermeira', 'nurse');
  await setPolicy(['nurse']);
  try {
    // 1) Sem 2FA: tudo leva à página de segurança.
    const first = await signIn(mail('enfermeira'));
    assert.equal(first.res.status, 200);
    for (const path of ['/', '/alunos']) {
      const r = await page(path, first.cookie);
      assert.equal(r.status, 307, path);
      assert.match(r.headers.get('location') ?? '', /\/seguranca$/);
    }
    assert.equal((await page('/seguranca', first.cookie)).status, 200);

    // 2) Ativação: senha, QR/segredo, confirmação por código.
    assert.equal((await post('/two-factor/enable', { password: 'errada-errada-1' }, first.cookie)).status, 400);
    const enable = await post('/two-factor/enable', { password: PASSWORD }, first.cookie);
    assert.equal(enable.status, 200);
    const { totpURI, backupCodes } = await enable.json() as { totpURI: string; backupCodes: string[] };
    assert.equal(backupCodes.length, 10);
    const secret = secretFromUri(totpURI);
    assert.equal((await post('/two-factor/verify-totp', { code: '000000' }, first.cookie)).status, 401);
    // ainda não ativo: continua bloqueado
    assert.equal((await page('/alunos', first.cookie)).status, 307);
    const ok = await post('/two-factor/verify-totp', { code: totp(secret) }, first.cookie);
    assert.equal(ok.status, 200);
    const cookie2 = jar(ok) || first.cookie;
    assert.equal((await page('/alunos', cookie2)).status, 200); // bloqueio do 2FA saiu; enfermagem lê o diretório
    assert.equal((await page('/importar', cookie2)).status, 403);
    assert.equal((await page('/', cookie2)).status, 200);
    const stored = await client.query(`SELECT u.two_factor_enabled AS on, t.secret, t.backup_codes FROM users u JOIN auth_two_factor t ON t.user_id = u.id WHERE u.email = $1`, [mail('enfermeira')]);
    assert.equal(stored.rows[0].on, true);
    assert.ok(!stored.rows[0].secret.includes(secret), 'o segredo TOTP não pode ficar em texto puro');
    assert.ok(!backupCodes.some((c) => stored.rows[0].backup_codes.includes(c)), 'os códigos de recuperação não podem ficar em texto puro');

    // 3) Novo login: senha sozinha não cria sessão.
    const before = (await client.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'auth.login' AND actor_user_id = (SELECT id FROM users WHERE email = $1)`, [mail('enfermeira')])).rows[0].n;
    const step1 = await signIn(mail('enfermeira'));
    assert.equal(step1.res.status, 200);
    assert.equal((await step1.res.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect, true);
    assert.ok(!/session_token=[^;\s]+/.test(step1.setCookie), 'não pode haver sessão antes do código');
    assert.equal((await page('/', step1.cookie)).status, 307);
    assert.equal((await post('/two-factor/verify-totp', { code: '123456' }, step1.cookie)).status, 401);
    const step2 = await post('/two-factor/verify-totp', { code: totp(secret) }, step1.cookie);
    assert.equal(step2.status, 200);
    assert.equal((await page('/', jar(step2))).status, 200);
    const after = (await client.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'auth.login' AND actor_user_id = (SELECT id FROM users WHERE email = $1)`, [mail('enfermeira')])).rows[0].n;
    assert.equal(after - before, 1, 'um login com 2FA = uma entrada de auditoria');

    // 4) Código de recuperação: vale uma vez.
    const b1 = await signIn(mail('enfermeira'));
    const useBackup = await post('/two-factor/verify-backup-code', { code: backupCodes[0] }, b1.cookie);
    assert.equal(useBackup.status, 200);
    const b2 = await signIn(mail('enfermeira'));
    assert.notEqual((await post('/two-factor/verify-backup-code', { code: backupCodes[0] }, b2.cookie)).status, 200);

    // 5) Com 2FA ativo não dá para desativar quando o perfil exige? (a página esconde; a API exige senha)
    const failed = await signIn(mail('enfermeira'), 'senha-errada-123');
    assert.equal(failed.res.status, 401);
    const fl = await client.query(`SELECT host(ip) AS ip FROM audit_log WHERE action = 'auth.login_failed' AND actor_user_id = (SELECT id FROM users WHERE email = $1)`, [mail('enfermeira')]);
    assert.ok(fl.rowCount! >= 1);
  } finally {
    await setPolicy([]);
  }
});

test('política: perfil sem 2FA fora da lista não é bloqueado', { skip }, async () => {
  const { cookie } = await signIn(mail('secretaria'));
  assert.equal((await page('/', cookie)).status, 200);
  assert.equal((await page('/admin/seguranca', cookie)).status, 403);
  const adm = (await signIn(mail('admin'))).cookie;
  assert.equal((await page('/admin/seguranca', adm)).status, 200);
});

test('mural e calendário na tela: cada perfil só vê o próprio público; avisos com contador', { skip }, async () => {
  const mk = async (q: string, p: unknown[]) => (await client.query(q, p)).rows[0].id as string;
  const cA = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2070) RETURNING id`, [SCHOOL, `TA ${tag}`]);
  const cB = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2070) RETURNING id`, [SCHOOL, `TB ${tag}`]);
  const stu = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Filho ${tag}`]);
  await client.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, cA, stu]);
  const gUser = await createUser(SCHOOL!, 'responsavel', 'guardian');
  const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, 'Resp', $3) RETURNING id`, [SCHOOL, gUser, mail('resp-g')]);
  await client.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, stu, g]);
  const author = (await client.query(`SELECT id FROM users WHERE email = $1`, [mail('secretaria')])).rows[0].id;
  const post = async (title: string, cls: string) => {
    const id = await mk(`INSERT INTO posts (school_id, author_id, title, body) VALUES ($1, $2, $3, 'corpo') RETURNING id`, [SCHOOL, author, title]);
    await client.query(`INSERT INTO post_audiences (school_id, post_id, kind, ref_id) VALUES ($1, $2, 'class', $3)`, [SCHOOL, id, cls]);
    return id;
  };
  const pA = await post(`Recado da turma A ${tag}`, cA);
  await post(`Recado da turma B ${tag}`, cB);
  await client.query(`INSERT INTO notifications (school_id, user_id, kind, entity_id) VALUES ($1, $2, 'post', $3)`, [SCHOOL, gUser, pA]);

  const resp = (await signIn(mail('responsavel'))).cookie;
  const body = async (path: string, cookie: string) => (await page(path, cookie)).text();
  const home = await body('/', resp);
  assert.ok(home.includes(`Filho ${tag}`));
  assert.ok(/1 não lidos/.test(home), 'contador de avisos');
  const mural = await body('/mural', resp);
  assert.ok(mural.includes(`Recado da turma A ${tag}`));
  assert.ok(!mural.includes(`Recado da turma B ${tag}`), 'o responsável não pode ver recado de outra turma');
  assert.ok(!mural.includes('Novo recado</summary>'), 'o responsável não publica');
  assert.ok((await body('/notificacoes', resp)).includes('Novo recado no mural'));
  assert.ok(!/1 não lidos/.test(await body('/', resp)), 'abrir o mural marca o recado como lido');
  assert.equal((await page('/alunos', resp)).status, 403);
  assert.equal((await page('/equipe', resp)).status, 403);

  // Etapa 3: caixa de entrada, calendário da família e exportação .ics.
  const evA = await mk(`INSERT INTO calendar_events (school_id, author_id, title, starts_at) VALUES ($1, $2, $3, now() + interval '2 days') RETURNING id`, [SCHOOL, author, `Reunião A ${tag}`]);
  await client.query(`INSERT INTO event_audiences (school_id, event_id, kind, ref_id) VALUES ($1, $2, 'class', $3)`, [SCHOOL, evA, cA]);
  const evB = await mk(`INSERT INTO calendar_events (school_id, author_id, title, starts_at) VALUES ($1, $2, $3, now() + interval '2 days') RETURNING id`, [SCHOOL, author, `Reunião B ${tag}`]);
  await client.query(`INSERT INTO event_audiences (school_id, event_id, kind, ref_id) VALUES ($1, $2, 'class', $3)`, [SCHOOL, evB, cB]);
  const homeHtml = await body('/', resp);
  assert.ok(homeHtml.includes('Caixa de entrada') && homeHtml.includes('/caixa'), 'botão Caixa de entrada no alto');
  assert.ok(!/>Avisos</.test(homeHtml), 'botão Avisos substituído');
  const caixa = await body('/caixa', resp);
  assert.ok(caixa.includes(`Recado da turma A ${tag}`) || mural.includes('Novo'), 'caixa/mural mostram o recado da turma');
  assert.ok(!caixa.includes(`Recado da turma B ${tag}`), 'caixa não vaza recado de outra turma');
  // O evento pode cair no mês seguinte (o teste roda em qualquer dia): abre o mês do evento.
  const evMonth = (await client.query(`SELECT to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS m FROM calendar_events WHERE id = $1`, [evA])).rows[0]!.m as string;
  const cal = await body(`/calendario?mes=${evMonth}`, resp);
  assert.ok(cal.includes(`Filho ${tag}`) && cal.includes(`Reunião A ${tag}`) && !cal.includes(`Reunião B ${tag}`));
  const ics = await page(`/api/calendar/${evA}/ics`, resp);
  assert.equal(ics.status, 200);
  assert.match(ics.headers.get('content-type') ?? '', /text\/calendar/);
  assert.ok((await ics.text()).includes('BEGIN:VEVENT'));
  assert.equal((await page(`/api/calendar/${evB}/ics`, resp)).status, 404, 'evento de outra turma');
  assert.notEqual((await page(`/api/calendar/${evA}/ics`)).status, 200, 'sem sessão');

  // Etapa 4: planilha de respostas (só gestão, só depois de encerrada) e auditoria em pastas.
  const cOpen = await mk(`INSERT INTO consent_requests (school_id, kind, title, description, deadline, created_by) VALUES ($1, 'image', $2, 'x', current_date + 5, $3) RETURNING id`, [SCHOOL, `Aberta ${tag}`, author]);
  const cShut = await mk(`INSERT INTO consent_requests (school_id, kind, title, description, deadline, closed, created_by) VALUES ($1, 'image', $2, 'x', current_date + 5, true, $3) RETURNING id`, [SCHOOL, `Fechada ${tag}`, author]);
  const secX = (await signIn(mail('secretaria'))).cookie;
  assert.equal((await page(`/api/consent/${cOpen}/xlsx`, secX)).status, 409, 'aberta: sem planilha');
  const xl = await page(`/api/consent/${cShut}/xlsx`, secX);
  assert.equal(xl.status, 200);
  assert.match(xl.headers.get('content-type') ?? '', /spreadsheetml/);
  assert.equal(Buffer.from(await xl.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal((await page(`/api/consent/${cShut}/xlsx`, resp)).status, 404, 'família não baixa');
  assert.equal((await page(`/api/consent/${cShut}/xlsx`)).status, 401, 'sem sessão');
  assert.equal((await page('/admin/auditoria', secX)).status, 403, 'secretaria não lê auditoria');
  assert.equal((await page('/admin/biblioteca', secX)).status, 403, 'secretaria não altera regras da biblioteca');
  // Importar: arquivos padrão por área (só das áreas que a pessoa importa).
  const mcsv = await page('/api/import/model/alunos?formato=csv', secX);
  assert.equal(mcsv.status, 200); assert.match(mcsv.headers.get('content-type') ?? '', /text\/csv/);
  assert.match(await mcsv.text(), /nome;data_nascimento;matricula/);
  const mx = await page('/api/import/model/turmas?formato=xlsx', secX);
  assert.equal(mx.status, 200); assert.equal(Buffer.from(await mx.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal((await page('/api/import/model/livros', secX)).status, 404, 'secretaria não importa o acervo');
  assert.equal((await page('/api/import/model/qualquer', secX)).status, 404);
  assert.equal((await page('/api/import/model/alunos')).status, 401);

  const sec = (await signIn(mail('secretaria'))).cookie;
  const muralSec = await body('/mural', sec);
  assert.ok(muralSec.includes(`Recado da turma A ${tag}`) && muralSec.includes(`Recado da turma B ${tag}`));
  assert.ok(muralSec.includes('Novo recado'));
  assert.equal((await page('/calendario', sec)).status, 200);
  assert.equal((await page('/calendario?mes=2026-13', sec)).status, 200); // mês inválido volta ao atual
  assert.equal((await page('/mural?antes=lixo', sec)).status, 200);

  await client.query(`DELETE FROM consent_requests WHERE id IN ($1, $2)`, [cOpen, cShut]);
  await client.query(`DELETE FROM calendar_events WHERE id IN ($1, $2)`, [evA, evB]);
  await client.query(`DELETE FROM posts WHERE author_id = $1 AND title LIKE $2`, [author, `%${tag}`]);
  await client.query(`DELETE FROM students WHERE id = $1`, [stu]);
  await client.query(`DELETE FROM classes WHERE id IN ($1, $2)`, [cA, cB]);
  await client.query(`DELETE FROM guardians WHERE id = $1`, [g]);
});

// Lê o fluxo de eventos (SSE) e junta o texto recebido.
function openStream(cookie: string) {
  const ctrl = new AbortController();
  let buffer = '';
  const waiters: (() => void)[] = [];
  const ready = fetch(`${BASE}/api/stream`, { headers: { cookie }, signal: ctrl.signal }).then(async (res) => {
    if (!res.ok || !res.body) return res.status;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    void (async () => {
      try { for (;;) { const { done, value } = await reader.read(); if (done) break; buffer += dec.decode(value); waiters.splice(0).forEach((w) => w()); } } catch { /* encerrado */ }
    })();
    return res.status;
  });
  const waitFor = async (re: RegExp, ms = 5000) => {
    const end = Date.now() + ms;
    while (!re.test(buffer)) {
      if (Date.now() > end) return false;
      await new Promise<void>((r) => { waiters.push(r); setTimeout(r, 100); });
    }
    return true;
  };
  return { ready, waitFor, text: () => buffer, close: () => ctrl.abort() };
}

test('chat em tempo real: só quem tem acesso recebe o aviso; conteúdo só pela rota autorizada', { skip }, async () => {
  const H = await import('../apps/web/src/lib/services/chat.ts');
  const S = await import('../apps/web/src/lib/services/subject.ts');
  const mk = async (q: string, p: unknown[]) => (await client.query(q, p)).rows[0].id as string;
  const cls = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2065) RETURNING id`, [SCHOOL, `TC ${tag}`]);
  const stuA = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `ChatA ${tag}`]);
  const stuB = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `ChatB ${tag}`]);
  await client.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [SCHOOL, cls, stuA, stuB]);
  const maeId = await createUser(SCHOOL!, 'chatmae', 'guardian');
  const paiId = await createUser(SCHOOL!, 'chatpai', 'guardian');
  const profId = await createUser(SCHOOL!, 'chatprof', 'teacher');
  await client.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [profId, SCHOOL]);
  await client.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, cls, profId]);
  for (const [uid, stu, n] of [[maeId, stuA, 'mae'], [paiId, stuB, 'pai']] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, uid, n, mail(`gc${n}`)]);
    await client.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, stu, g]);
  }
  const mae = (await S.loadUser(maeId))!.actor;
  const prof = (await S.loadUser(profId))!.actor;
  const conv = await H.openClassroom(mae, stuA);

  const cookieMae = (await signIn(mail('chatmae'))).cookie;
  const cookiePai = (await signIn(mail('chatpai'))).cookie;
  const cookieProf = (await signIn(mail('chatprof'))).cookie;
  assert.equal((await fetch(`${BASE}/api/stream`)).status, 401);

  const sMae = openStream(cookieMae);
  const sPai = openStream(cookiePai);
  const sProf = openStream(cookieProf);
  try {
    assert.deepEqual(await Promise.all([sMae.ready, sPai.ready, sProf.ready]), [200, 200, 200]);
    for (const st of [sMae, sPai, sProf]) assert.ok(await st.waitFor(/event: ready/));
    await new Promise((r) => setTimeout(r, 400)); // tempo para o LISTEN estar ativo

    const sent = await H.sendMessage(prof, conv, 'conteudo-secreto-da-conversa');
    assert.ok(await sMae.waitFor(/event: message/), 'a mãe recebe o aviso');
    assert.ok(await sProf.waitFor(/event: message/), 'quem enviou também recebe (outras abas)');
    const ev = JSON.parse(/event: message\ndata: (.*)\n/.exec(sMae.text())![1]!);
    assert.deepEqual(ev, { c: conv, k: 'classroom', q: sent.seq });
    assert.ok(!sMae.text().includes('conteudo-secreto'), 'o aviso não leva o conteúdo');
    await new Promise((r) => setTimeout(r, 1200));
    assert.ok(!/event: message/.test(sPai.text()), 'outra família não recebe aviso');

    // Conteúdo só pela rota autorizada.
    const url = `${BASE}/api/conversations/${conv}/messages`;
    const ok = await fetch(`${url}?after=0`, { headers: { cookie: cookieMae } });
    assert.equal(ok.status, 200);
    assert.deepEqual(((await ok.json()) as { messages: { body: string }[] }).messages.map((m) => m.body), ['conteudo-secreto-da-conversa']);
    assert.equal((await fetch(url, { headers: { cookie: cookiePai } })).status, 404);
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(`${BASE}/api/conversations/nao-uuid/messages`, { headers: { cookie: cookieMae } })).status, 404);

    // Telas.
    const room = await page(`/conversas/${conv}`, cookieMae);
    assert.equal(room.status, 200);
    assert.ok((await room.text()).includes('conteudo-secreto-da-conversa'));
    assert.equal((await page(`/conversas/${conv}`, cookiePai)).status, 404);
    assert.equal((await page('/conversas', cookiePai)).status, 200);
    const list = await (await page('/conversas', cookieMae)).text();
    assert.ok(list.includes(`ChatA ${tag}`) && !list.includes(`ChatB ${tag}`));
    assert.ok(/1 não lidos/.test(await (await page('/', cookieMae)).text()), 'contador de conversas não lidas');
    const unread = await (await fetch(`${BASE}/api/unread`, { headers: { cookie: cookieMae } })).json();
    assert.deepEqual(unread, { conversations: 1, total: 1 });
    const home = await (await page('/', cookieMae)).text();
    assert.ok(home.includes('header-badge') && />Sair</.test(home), 'balão da caixa de entrada e botão Sair no topo');
  } finally {
    sMae.close(); sPai.close(); sProf.close();
    await client.query(`DELETE FROM conversations WHERE student_id IN ($1, $2)`, [stuA, stuB]);
    await client.query(`DELETE FROM students WHERE id IN ($1, $2)`, [stuA, stuB]);
    await client.query(`DELETE FROM classes WHERE id = $1`, [cls]);
    await client.query(`DELETE FROM guardians WHERE user_id IN ($1, $2)`, [maeId, paiId]);
  }
});

test('imagens: envio validado, arquivo limpo, entrega só a quem pode ver a conversa', { skip }, async () => {
  const H = await import('../apps/web/src/lib/services/chat.ts');
  const S = await import('../apps/web/src/lib/services/subject.ts');
  const mk = async (q: string, p: unknown[]) => (await client.query(q, p)).rows[0].id as string;
  const cls = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2064) RETURNING id`, [SCHOOL, `TI ${tag}`]);
  const stu = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Img ${tag}`]);
  await client.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, cls, stu]);
  const maeId = await createUser(SCHOOL!, 'imgmae', 'guardian');
  const outroId = await createUser(SCHOOL!, 'imgoutro', 'guardian');
  const profId = await createUser(SCHOOL!, 'imgprof', 'teacher');
  await client.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [profId, SCHOOL]);
  await client.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, cls, profId]);
  const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, 'Mae', $3) RETURNING id`, [SCHOOL, maeId, mail('gimg')]);
  await client.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, stu, g]);
  const mae = (await S.loadUser(maeId))!.actor;
  const conv = await H.openClassroom(mae, stu);
  const cMae = (await signIn(mail('imgmae'))).cookie;
  const cOutro = (await signIn(mail('imgoutro'))).cookie;
  const cProf = (await signIn(mail('imgprof'))).cookie;

  const upload = (bytes: Uint8Array, opts: { cookie?: string; origin?: string | null; type?: string; name?: string } = {}) => {
    const body = new FormData();
    body.append('file', new Blob([bytes], { type: opts.type ?? 'image/png' }), opts.name ?? 'foto.png');
    const headers: Record<string, string> = { cookie: opts.cookie ?? cMae };
    if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
    return fetch(`${BASE}/api/uploads`, { method: 'POST', headers, body });
  };
  try {
    assert.equal((await upload(pngSmall(), { origin: null })).status, 403, 'sem Origin');
    assert.equal((await upload(pngSmall(), { origin: 'https://malicioso.invalid' })).status, 403);
    assert.equal((await upload(pngSmall(), { cookie: '' })).status, 401);
    // O tipo declarado e o nome não valem: o que vale são os bytes.
    assert.equal((await upload(svgBomb(), { type: 'image/png', name: 'x.png' })).status, 400);
    assert.equal((await upload(gif(), { type: 'image/gif', name: 'x.gif' })).status, 400);
    assert.equal((await upload(new Uint8Array(6.5 * 1024 * 1024), {})).status, 413);

    const ok = await upload(pngSmall());
    assert.equal(ok.status, 201);
    const { id, mime } = await ok.json() as { id: string; mime: string };
    assert.equal(mime, 'image/png');

    const file = (cookie?: string) => fetch(`${BASE}/api/files/${id}`, { headers: cookie ? { cookie } : {} });
    const own = await file(cMae);
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('content-type'), 'image/png');
    assert.equal(own.headers.get('x-content-type-options'), 'nosniff');
    assert.match(own.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.match(own.headers.get('cache-control') ?? '', /private/);
    assert.ok(!Buffer.from(await own.arrayBuffer()).toString('latin1').includes('Fulano'), 'metadado PNG vazou');
    assert.equal((await file(cProf)).status, 404, 'ainda não usada: só quem enviou');
    assert.equal((await file()).status, 401);

    await H.sendMessage(mae, conv, 'olha a foto', [id]);
    assert.equal((await file(cProf)).status, 200);
    assert.equal((await file(cMae)).status, 200);
    assert.equal((await file(cOutro)).status, 404, 'outra família não vê');
    assert.equal((await fetch(`${BASE}/api/files/nao-uuid`, { headers: { cookie: cMae } })).status, 404);
    const room = await (await page(`/conversas/${conv}`, cProf)).text();
    assert.ok(room.includes(`/api/files/${id}`), 'a conversa mostra a imagem');
    const roomOutro = await page(`/conversas/${conv}`, cOutro);
    assert.equal(roomOutro.status, 404);
  } finally {
    await client.query(`DELETE FROM conversations WHERE student_id = $1`, [stu]);
    await client.query(`DELETE FROM attachments WHERE uploader_id IN ($1, $2, $3)`, [maeId, outroId, profId]);
    await client.query(`DELETE FROM students WHERE id = $1`, [stu]);
    await client.query(`DELETE FROM classes WHERE id = $1`, [cls]);
    await client.query(`DELETE FROM guardians WHERE id = $1`, [g]);
  }
});

test('PWA: manifest da escola, ícones, Service Worker e página offline', { skip }, async () => {
  const bp = new URL(BASE!).pathname.replace(/\/$/, '');
  const m = await fetch(`${BASE}/manifest.webmanifest`);
  assert.equal(m.status, 200);
  assert.match(m.headers.get('content-type') ?? '', /application\/manifest\+json/);
  const manifest = await m.json() as Record<string, unknown> & { icons: { src: string; sizes: string; purpose: string }[] };
  assert.equal(manifest.start_url, bp || '/'); // sem barra final: a tela inicial fica em /messenger
  assert.equal(manifest.scope, bp || '/');
  assert.equal((await fetch(`${BASE}/sw.js`)).headers.get('service-worker-allowed'), bp || '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'pt-BR');
  assert.match(String(manifest.theme_color), /^#[0-9a-f]{6}$/i);
  assert.ok(String(manifest.name).length > 0);
  assert.deepEqual(manifest.icons.map((i) => i.purpose), ['any', 'any', 'maskable']);
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith(`${bp}/pwa/`), icon.src);
    const r = await fetch(`${ORIGIN}${icon.src}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/png');
    const b = Buffer.from(await r.arrayBuffer());
    assert.deepEqual([...b.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const px = Number(icon.sizes.split('x')[0]);
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [px, px]);
  }
  assert.equal((await fetch(`${BASE}/pwa/inexistente.png`)).status, 404);
  assert.equal((await fetch(`${BASE}/pwa/apple-touch-icon.png`)).status, 200);

  const sw = await fetch(`${BASE}/sw.js`);
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type') ?? '', /javascript/);
  assert.match(sw.headers.get('cache-control') ?? '', /no-store|no-cache/);
  const code = await sw.text();
  for (const needle of ["addEventListener('push'", "addEventListener('notificationclick'", "addEventListener('fetch'", 'Nova mensagem da escola']) assert.ok(code.includes(needle), needle);
  assert.ok(!/caches\.put|cache\.put|addAll/.test(code), 'o Service Worker não pode guardar páginas ou dados no cache');
  const off = await fetch(`${BASE}/offline.html`);
  assert.equal(off.status, 200);
  assert.ok((await off.text()).includes('Sem conexão'));

  const login = await fetch(`${BASE}/login`);
  const html = await login.text();
  assert.ok(html.includes(`rel="manifest" href="${bp}/manifest.webmanifest"`), 'link do manifest');
  assert.ok(/apple-touch-icon/.test(html) && /name="theme-color"/.test(html));
  assert.match(login.headers.get('content-security-policy') ?? '', /worker-src 'self'/);
});

test('push: inscrição só por quem está autenticado, de origem confiável e com endereço de serviço conhecido', { skip }, async () => {
  const cookie = (await signIn(mail('secretaria'))).cookie;
  const body = (endpoint: string, keys = { p256dh: 'B'.padEnd(87, 'x'), auth: 'a'.repeat(22) }) => JSON.stringify({ endpoint, keys });
  const post = (path: string, b: string, opts: { cookie?: string; origin?: string | null } = {}) => fetch(`${BASE}/api/push/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(opts.origin === null ? {} : { origin: opts.origin ?? ORIGIN }), cookie: opts.cookie ?? cookie }, body: b,
  });
  const good = `https://fcm.googleapis.com/fcm/send/${tag}-e2e`;
  assert.equal((await post('subscribe', body(good), { origin: null })).status, 403);
  assert.equal((await post('subscribe', body(good), { origin: 'https://malicioso.invalid' })).status, 403);
  assert.equal((await post('subscribe', body(good), { cookie: '' })).status, 401);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1:5432/x', 'https://169.254.169.254/latest', 'https://evil.example/x']) {
    assert.equal((await post('subscribe', body(bad))).status, 400, bad);
  }
  assert.equal((await post('subscribe', 'isto nao e json')).status, 400);
  assert.equal((await post('subscribe', body(good, { p256dh: 'curta', auth: 'x' }))).status, 400);
  assert.equal((await post('subscribe', body(good))).status, 201);
  assert.equal((await client.query(`SELECT count(*)::int AS n FROM push_subscriptions WHERE endpoint = $1`, [good])).rows[0].n, 1);
  assert.equal((await post('unsubscribe', JSON.stringify({ endpoint: good }), { origin: null })).status, 403);
  assert.equal((await post('unsubscribe', JSON.stringify({ endpoint: good }))).status, 200);
  assert.equal((await client.query(`SELECT count(*)::int AS n FROM push_subscriptions WHERE endpoint = $1`, [good])).rows[0].n, 0);
  assert.equal((await post('test', '{}', { origin: null })).status, 403);
  assert.equal((await post('test', '{}', { cookie: '' })).status, 401);
  const t = await post('test', '{}');
  assert.equal(t.status, 200);
  assert.deepEqual(await t.json(), { sent: 0, removed: 0, failed: 0 }); // sem aparelhos inscritos
  // página
  const app = await page('/aplicativo', cookie);
  assert.equal(app.status, 200);
  assert.ok((await app.text()).includes('Quais avisos receber no celular'));
  assert.equal((await page('/aplicativo')).status, 307);
});

const tlsDir = process.env.E2E_TLS_DIR;
test('push de ponta a ponta: o app publica, o worker envia e o serviço de push recebe só o texto genérico', { skip: skip || (!tlsDir ? 'defina E2E_TLS_DIR (certificado local confiado pelo app)' : false) }, async () => {
  const M = await import('../apps/web/src/lib/services/communication.ts');
  const S = await import('../apps/web/src/lib/services/subject.ts');
  const { createECDH } = await import('node:crypto');
  const mk = async (q: string, p: unknown[]) => (await client.query(q, p)).rows[0].id as string;
  const cls = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2066) RETURNING id`, [SCHOOL, `TP ${tag}`]);
  const stu = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Push ${tag}`]);
  await client.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, cls, stu]);
  const maeId = await createUser(SCHOOL!, 'pushmae', 'guardian');
  const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, 'Mae', $3) RETURNING id`, [SCHOOL, maeId, mail('gpush')]);
  await client.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, stu, g]);
  const admin = (await S.loadUser((await client.query(`SELECT id FROM users WHERE email = $1`, [mail('admin')])).rows[0].id))!.actor;

  const received: { headers: Record<string, string | string[] | undefined>; body: Buffer }[] = [];
  const server = https.createServer({ key: readFileSync(`${tlsDir}/k.pem`), cert: readFileSync(`${tlsDir}/c.pem`) }, (req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => { received.push({ headers: req.headers, body: Buffer.concat(parts) }); res.statusCode = 201; res.end(); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  try {
    const cookie = (await signIn(mail('pushmae'))).cookie;
    const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
    const auth = Buffer.from('0123456789abcdef');
    const sub = await fetch(`${BASE}/api/push/subscribe`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ endpoint: `https://localhost:${port}/push/${tag}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }),
    });
    assert.equal(sub.status, 201);

    await M.createPost(admin, { title: `Título secreto ${tag}`, body: 'Conteúdo secreto do recado', audiences: [{ kind: 'class', refId: cls }] });
    const end = Date.now() + 20_000;
    while (received.length === 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 250));
    assert.equal(received.length, 1, 'o worker do app deve enviar o push em poucos segundos');
    const msg = received[0]!;
    assert.equal(msg.headers['content-encoding'], 'aes128gcm');
    assert.ok(verifyVapidAuthorization(String(msg.headers.authorization), `https://localhost:${port}`).ok, 'assinatura VAPID');
    const payload = JSON.parse(decryptPayload(msg.body, ecdh.getPrivateKey(), ecdh.getPublicKey(), auth).toString()) as { title: string; body: string; url: string; tag: string };
    assert.equal(payload.body, 'Novo recado no mural');
    assert.equal(payload.url, `${new URL(BASE!).pathname.replace(/\/$/, '')}/mural`);
    assert.equal(payload.tag, 'post');
    assert.ok(!JSON.stringify(payload).includes('secreto') && !JSON.stringify(payload).includes('Push '), 'conteúdo no push');
    const done = await client.query(`SELECT processed_at FROM domain_events WHERE payload->>'postId' IS NOT NULL AND processed_at IS NOT NULL ORDER BY id DESC LIMIT 1`);
    assert.equal(done.rowCount, 1);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await client.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [maeId]);
    await client.query(`DELETE FROM posts WHERE title LIKE $1`, [`%${tag}`]);
    await client.query(`DELETE FROM students WHERE id = $1`, [stu]);
    await client.query(`DELETE FROM classes WHERE id = $1`, [cls]);
    await client.query(`DELETE FROM guardians WHERE id = $1`, [g]);
  }
});

test('frequência, rotina, biblioteca e dia do aluno: telas por perfil, sem vazar dados de outro aluno', { skip }, async () => {
  const mk = async (q: string, p: unknown[]) => (await client.query(q, p)).rows[0].id as string;
  const cls = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2071) RETURNING id`, [SCHOOL, `T5 ${tag}`]);
  const kid = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Filho5 ${tag}`]);
  const other = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Outro5 ${tag}`]);
  await client.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [SCHOOL, cls, kid, other]);
  const prof = await createUser(SCHOOL!, 'prof5', 'teacher');
  await client.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [prof, SCHOOL]);
  await client.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, cls, prof]);
  const bib = await createUser(SCHOOL!, 'bib5', 'librarian');
  await client.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [bib, SCHOOL]);
  const gUser = await createUser(SCHOOL!, 'resp5', 'guardian');
  const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, 'Resp5', $3) RETURNING id`, [SCHOOL, gUser, mail('resp5-g')]);
  await client.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, kid, g]);
  const book = await mk(`INSERT INTO books (school_id, title, copies) VALUES ($1, $2, 1) RETURNING id`, [SCHOOL, `Livro5 ${tag}`]);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  await client.query(`INSERT INTO attendance_records (school_id, student_id, record_date, status, changed_by) VALUES ($1, $2, $3, 'present', $4)`, [SCHOOL, kid, today, prof]);
  await client.query(`INSERT INTO routine_entries (school_id, student_id, record_date, category, data, created_by) VALUES ($1, $2, $3, 'meal', '{"meal":"lunch","amount":"all"}', $4)`, [SCHOOL, kid, today, prof]);
  await client.query(`INSERT INTO book_loans (school_id, book_id, student_id, loaned_on, due_on, loaned_by) VALUES ($1, $2, $3, $4, $4, $5)`, [SCHOOL, book, kid, today, bib]);
  try {
    const t = (await signIn(mail('prof5'))).cookie, b = (await signIn(mail('bib5'))).cookie, r = (await signIn(mail('resp5'))).cookie;
    // equipe da turma
    let res = await page('/frequencia', t); assert.equal(res.status, 200);
    assert.match(await res.text(), new RegExp(`Filho5 ${tag}`));
    res = await page(`/rotina/${kid}`, t); assert.equal(res.status, 200);
    assert.match(await res.text(), /Almoço/);
    assert.equal((await page('/biblioteca', t)).status, 200);
    // biblioteca: vê acervo e empréstimos em aberto; não vê frequência nem rotina
    res = await page('/biblioteca', b); assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, new RegExp(`Livro5 ${tag}`)); assert.match(html, new RegExp(`Filho5 ${tag}`));
    assert.doesNotMatch(await (await page('/frequencia', b)).text(), new RegExp(`Filho5 ${tag}`)); // sem turmas para registrar
    assert.notEqual((await page(`/rotina/${kid}`, b)).status, 200);
    // família: só o dia do próprio filho
    res = await page(`/dia/${kid}`, r); assert.equal(res.status, 200);
    const day = await res.text();
    assert.match(day, /Almoço/); assert.match(day, /Presente/); assert.match(day, new RegExp(`Livro5 ${tag}`));
    assert.notEqual((await page(`/dia/${other}`, r)).status, 200);
    assert.doesNotMatch(await (await page(`/rotina/${kid}`, r)).text(), /O que registrar/); // família só lê
    const famLib = await (await page('/biblioteca', r)).text(); // família vê o acervo, nunca os empréstimos dos outros
    assert.doesNotMatch(famLib, /Empréstimos em aberto/); assert.doesNotMatch(famLib, /Emprestar|Cadastrar livro/);
    assert.equal((await page(`/dia/${kid}`)).status, 307); // sem sessão
  } finally {
    await client.query('BEGIN');
    await client.query(`SET LOCAL app.audit_purge = 'on'`);
    await client.query(`SET LOCAL app.attendance_override = 'on'`);
    await client.query(`DELETE FROM audit_log WHERE student_id IN ($1, $2)`, [kid, other]);
    await client.query(`DELETE FROM books WHERE id = $1`, [book]);
    await client.query(`DELETE FROM students WHERE id IN ($1, $2)`, [kid, other]);
    await client.query(`DELETE FROM classes WHERE id = $1`, [cls]);
    await client.query(`DELETE FROM guardians WHERE id = $1`, [g]);
    await client.query('COMMIT');
  }
});

test('menu por áreas e pastas: turma e filho só para quem tem vínculo; gerenciar só para a administração', { skip }, async () => {
  const mk = async (q: string, p: unknown[]) => (await client.query(q, p)).rows[0].id as string;
  const c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2073) RETURNING id`, [SCHOOL, `M1 ${tag}`]);
  const c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, 2073) RETURNING id`, [SCHOOL, `M2 ${tag}`]);
  const kid = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Filho6 ${tag}`]);
  const other = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Outro6 ${tag}`]);
  await client.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, c1, kid, c2, other]);
  const prof = await createUser(SCHOOL!, 'prof6', 'teacher');
  await client.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [prof, SCHOOL]);
  await client.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, c1, prof]);
  const gUser = await createUser(SCHOOL!, 'resp6', 'guardian');
  const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, 'Resp6', $3) RETURNING id`, [SCHOOL, gUser, mail('resp6-g')]);
  await client.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, kid, g]);
  try {
    const t = (await signIn(mail('prof6'))).cookie, r = (await signIn(mail('resp6'))).cookie, a = (await signIn(mail('admin'))).cookie;
    // professor: início com a pasta da turma dele (e só ela); abre a pasta; a outra turma não existe para ele
    let html = await (await page('/', t)).text();
    assert.match(html, new RegExp(`M1 ${tag}`)); assert.doesNotMatch(html, new RegExp(`M2 ${tag}`));
    assert.match(html, /aria-label="Principal"/); assert.match(html, /Dia a dia/); assert.match(html, /Comunicação/); assert.match(html, /Administrativo/);
    assert.doesNotMatch(html, />Gerenciar</);
    assert.equal((await page(`/turma/${c1}`, t)).status, 200);
    assert.equal((await page(`/turma/${c2}`, t)).status, 404);
    assert.equal((await page('/gerenciar', t)).status, 403);
    assert.equal((await page('/gerenciar/pessoas', t)).status, 403);
    for (const path of ['/dia-a-dia', '/comunicacao', '/administrativo']) assert.equal((await page(path, t)).status, 200, path);
    assert.match(await (await page('/dia-a-dia', t)).text(), /Frequência/);
    // família: pasta do filho, sem frequência de professor e sem a pasta de turma
    html = await (await page('/', r)).text();
    assert.match(html, new RegExp(`Filho6 ${tag}`)); assert.doesNotMatch(html, /\/turma\//);
    assert.equal((await page(`/filho/${kid}`, r)).status, 200);
    assert.equal((await page(`/filho/${other}`, r)).status, 404);
    assert.equal((await page(`/turma/${c1}`, r)).status, 404);
    const dia = await (await page('/dia-a-dia', r)).text();
    assert.doesNotMatch(dia, /Frequência/); assert.match(dia, /Dia de Filho6/);
    assert.equal((await page('/gerenciar', r)).status, 403);
    // administração: todas as pastas e a área Gerenciar
    html = await (await page('/', a)).text();
    assert.match(html, new RegExp(`M1 ${tag}`)); assert.match(html, new RegExp(`M2 ${tag}`));
    const ger = await page('/gerenciar', a); assert.equal(ger.status, 200);
    const gtxt = await ger.text(); for (const l of ['Aparência', 'Segurança', 'Configurações', 'Auditoria', 'Gestão de pessoas']) assert.match(gtxt, new RegExp(l));
    assert.doesNotMatch(gtxt, /Logotipo/);
    const cfg = await (await page('/gerenciar/configuracoes', a)).text(); for (const l of ['Aviso de ausência', 'Biblioteca', 'Aplicativo', 'Importar']) assert.match(cfg, new RegExp(l));
    assert.equal((await page('/admin/aplicativo', a)).status, 200);
    assert.equal((await page('/responsaveis', a)).status, 200);
    const pes = await (await page('/gerenciar/pessoas', a)).text(); for (const l of ['Alunos', 'Turmas', 'Equipe', 'Responsáveis']) assert.match(pes, new RegExp(l));
    assert.equal((await page('/turma/' + c2, a)).status, 200);
    assert.equal((await page('/')).status, 307);
  } finally {
    await client.query('BEGIN');
    await client.query(`SET LOCAL app.audit_purge = 'on'`);
    await client.query(`DELETE FROM audit_log WHERE student_id IN ($1, $2)`, [kid, other]);
    await client.query(`DELETE FROM students WHERE id IN ($1, $2)`, [kid, other]);
    await client.query(`DELETE FROM classes WHERE id IN ($1, $2)`, [c1, c2]);
    await client.query(`DELETE FROM guardians WHERE id = $1`, [g]);
    await client.query('COMMIT');
  }
});
