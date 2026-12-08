// E-mail de acesso: desligado sem SMTP, conteúdo mínimo, limite por minuto, falha tratada, auditoria sem o token.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import net from 'node:net';
import { schoolToday, addDays } from '../packages/core/src/dates.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.DISABLE_WORKER = '1';

const tag = `mal${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let M: Mod<typeof import('../apps/web/src/lib/services/access-mail.ts')>;
let A: Mod<typeof import('../apps/web/src/lib/services/attendance.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<typeof S.loadUser>>>> = {};
const act = (n: string) => actors[n]!.actor;
const mk = async (q: string, p: unknown[]) => (await owner.query(q, p)).rows[0].id as string;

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
before(async () => {
  if (skip) return;
  [M, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/access-mail.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR]);
  for (const [k, name, cls] of [['sA', 'Ana', 'c1'], ['sB', 'Bia', 'c2'], ['sC', 'Caio', 'c1']] as const) {
    ids[k] = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `${name} ${tag}`]);
    await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids[cls], ids[k]]);
  }
  for (const [n, r] of [['admin', 'school_admin'], ['enf', 'nurse'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian'], ['avo', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB], ['avo', ids.sA]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
    if (n !== 'avo') await owner.query(`UPDATE student_guardians SET permissions = ARRAY['view_health'] WHERE student_id = $1 AND guardian_id = $2`, [st, g]);
  }
  for (const n of ['admin', 'enf', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB', 'avo']) actors[n] = (await S.loadUser(ids[n]!))!;
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`SET LOCAL app.attendance_override = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

// SMTP de mentira: guarda o que recebeu.
interface Got { mailFrom?: string; rcpt: string[]; data: string; auth?: string }
let server: net.Server; let port = 0; let got: Got[] = [];
function startSmtp() {
  return new Promise<void>((resolve) => {
    server = net.createServer((sock) => {
      const cur: Got = { rcpt: [], data: '' }; let inData = false; let buf = '';
      sock.write('220 fake ESMTP\r\n');
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        for (;;) {
          if (inData) {
            const end = buf.indexOf('\r\n.\r\n');
            if (end < 0) return;
            cur.data = buf.slice(0, end); buf = buf.slice(end + 5); inData = false; got.push({ ...cur, rcpt: [...cur.rcpt] }); sock.write('250 ok queued\r\n'); continue;
          }
          const nl = buf.indexOf('\r\n'); if (nl < 0) return;
          const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
          const u = line.toUpperCase();
          if (u.startsWith('EHLO') || u.startsWith('HELO')) sock.write('250-fake\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
          else if (u.startsWith('AUTH PLAIN')) { cur.auth = Buffer.from(line.slice(11).trim(), 'base64').toString('utf8'); sock.write('235 ok\r\n'); }
          else if (u.startsWith('MAIL FROM')) { cur.mailFrom = line; sock.write('250 ok\r\n'); }
          else if (u.startsWith('RCPT TO')) { cur.rcpt.push(line); sock.write('250 ok\r\n'); }
          else if (u === 'DATA') { inData = true; sock.write('354 go\r\n'); }
          else if (u.startsWith('QUIT')) { sock.write('221 bye\r\n'); sock.end(); }
          else sock.write('250 ok\r\n');
        }
      });
    }).listen(0, '127.0.0.1', () => { port = (server.address() as net.AddressInfo).port; resolve(); });
  });
}
const setSmtp = (on: boolean, p = port) => {
  for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM', 'SMTP_INSECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE']) delete process.env[k];
  if (on) Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(p), SMTP_FROM: 'Escola <nao-responda@escola.invalid>', SMTP_INSECURE: '1' });
};
const LINK = 'http://localhost:3000/messenger/definir-senha?token=TOKEN_SECRETO_DE_TESTE';
const decoded = (d: string) => d.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));

test('sem SMTP configurado o recurso fica desligado', { skip }, async () => {
  await startSmtp();
  setSmtp(false);
  assert.deepEqual(await M.emailAccessLink(act('admin'), ids.mae!, LINK), { sent: false, reason: 'disabled' });
  assert.equal(got.length, 0);
  assert.equal(M.outcomeMessage({ sent: false, reason: 'disabled' }), '');
});

test('envio: destinatário certo, link e nome da escola, nada de aluno; auditoria sem o token', { skip }, async () => {
  setSmtp(true);
  const r = await M.emailAccessLink(act('admin'), ids.mae!, LINK);
  assert.deepEqual(r, { sent: true, to: mail('mae') });
  assert.equal(got.length, 1);
  assert.ok(got[0]!.rcpt[0]!.toLowerCase().includes(mail('mae')));
  assert.ok(got[0]!.mailFrom!.includes('nao-responda@escola.invalid'));
  const body = decoded(got[0]!.data);
  assert.ok(body.includes('TOKEN_SECRETO_DE_TESTE'), 'link ausente');
  assert.ok(body.includes('definir a sua senha'));
  assert.ok(!body.includes(`Ana ${tag}`) && !body.includes(`Bia ${tag}`), 'aluno no e-mail');
  const a = (await owner.query(`SELECT action, after FROM audit_log WHERE entity_id = $1 AND action LIKE 'user.access_link_email%'`, [ids.mae])).rows;
  assert.deepEqual(a.map((x) => x.action), ['user.access_link_emailed']);
  assert.ok(!JSON.stringify(a).includes('TOKEN_SECRETO'), 'token na auditoria');
});

test('no máximo um e-mail por pessoa por minuto', { skip }, async () => {
  assert.deepEqual(await M.emailAccessLink(act('admin'), ids.mae!, LINK), { sent: false, reason: 'too_soon' });
  assert.equal(got.length, 1);
  assert.match(M.outcomeMessage({ sent: false, reason: 'too_soon' }), /aguarde/);
});

test('credenciais SMTP são enviadas ao servidor; e-mail inválido não envia', { skip }, async () => {
  Object.assign(process.env, { SMTP_USER: 'usuario', SMTP_PASS: 'senha-smtp' });
  const r = await M.emailAccessLink(act('admin'), ids.paiB!, LINK);
  assert.equal(r.sent, true);
  assert.equal(got.at(-1)!.auth, '\0usuario\0senha-smtp');
  await owner.query(`UPDATE users SET email = 'sem-arroba' WHERE id = $1`, [ids.avo]);
  assert.deepEqual(await M.emailAccessLink(act('admin'), ids.avo!, LINK), { sent: false, reason: 'no_email' });
  await owner.query(`UPDATE users SET email = $2 WHERE id = $1`, [ids.avo, mail('avo')]); // volta, para a limpeza final achar a conta
});

test('servidor SMTP fora do ar: falha tratada, registrada e sem derrubar a ação', { skip }, async () => {
  setSmtp(true, 1); // porta fechada
  const r = await M.emailAccessLink(act('admin'), ids.prof1!, LINK);
  assert.deepEqual(r, { sent: false, reason: 'failed' });
  assert.match(M.outcomeMessage(r), /manualmente/);
  assert.equal((await owner.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'user.access_link_email_failed'`, [ids.prof1])).rowCount, 1);
  setSmtp(false);
  server.close();
});
