// Recuperação de acesso pelo servidor (scripts/recover-access.ts), contra o PostgreSQL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import pg from 'pg';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID, DATABASE_URL e PG*' : false;
const tag = `rec${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`;
let owner: pg.Client;
const ids: Record<string, string> = {};

function run(email: string, extra: Record<string, string> = {}) {
  return spawnSync(process.execPath, ['scripts/recover-access.ts'], {
    env: { ...process.env, ADMIN_EMAIL: email, PUBLIC_URL: 'https://escola.exemplo/messenger', ...extra }, encoding: 'utf8',
  });
}

before(async () => {
  if (skip) return;
  owner = new pg.Client(); await owner.connect();
  for (const [n, status] of [['admin', 'active'], ['suspenso', 'suspended']] as const) {
    const u = await owner.query(`INSERT INTO users (school_id, email, display_name, status, two_factor_enabled) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [SCHOOL, mail(n), n, status, n === 'admin']);
    ids[n] = u.rows[0].id;
  }
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = 'school_admin'`, [ids.admin, SCHOOL]);
  await owner.query(`INSERT INTO auth_two_factor (school_id, user_id, secret, backup_codes) VALUES ($1, $2, 'x', 'y')`, [SCHOOL, ids.admin]);
  await owner.query(`INSERT INTO auth_sessions (school_id, user_id, token, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`, [SCHOOL, ids.admin, `tok${tag}`]);
  await owner.query(`INSERT INTO auth_verifications (school_id, identifier, value, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`, [SCHOOL, `reset-password:antigo${tag}`, ids.admin]);
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE entity_id = ANY($1::uuid[])`, [Object.values(ids)]);
  await owner.query(`DELETE FROM auth_verifications WHERE value = ANY($1::text[])`, [Object.values(ids)]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query('COMMIT');
  await owner.end();
});

test('recuperar acesso: link novo, link antigo invalidado, sessões encerradas, 2FA só se pedido, auditoria sem o token', { skip }, async () => {
  const r = run(mail('admin'));
  assert.equal(r.status, 0, r.stderr);
  const m = r.stdout.trim().match(/^https:\/\/escola\.exemplo\/messenger\/definir-senha\?token=([A-Za-z0-9_-]{43})$/);
  assert.ok(m, `link inesperado: ${r.stdout}`);
  const token = m![1]!;
  const v = await owner.query(`SELECT identifier, expires_at > now() + interval '6 days' AS ok FROM auth_verifications WHERE value = $1`, [ids.admin]);
  assert.deepEqual(v.rows, [{ identifier: `reset-password:${token}`, ok: true }]); // o antigo sumiu
  assert.equal((await owner.query(`SELECT 1 FROM auth_sessions WHERE user_id = $1`, [ids.admin])).rowCount, 0);
  // 2FA permanece quando não é pedido.
  assert.equal((await owner.query(`SELECT two_factor_enabled FROM users WHERE id = $1`, [ids.admin])).rows[0].two_factor_enabled, true);
  const a = await owner.query(`SELECT actor_user_id, after FROM audit_log WHERE action = 'user.access_recovered' AND entity_id = $1`, [ids.admin]);
  assert.equal(a.rowCount, 1);
  assert.equal(a.rows[0].actor_user_id, null);
  assert.ok(!JSON.stringify(a.rows[0].after).includes(token), 'token na auditoria');
});

test('recuperar acesso com --reset-2fa remove o segundo fator', { skip }, async () => {
  const r = run(mail('admin'), { RESET_2FA: '1' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await owner.query(`SELECT two_factor_enabled FROM users WHERE id = $1`, [ids.admin])).rows[0].two_factor_enabled, false);
  assert.equal((await owner.query(`SELECT 1 FROM auth_two_factor WHERE user_id = $1`, [ids.admin])).rowCount, 0);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM auth_verifications WHERE value = $1`, [ids.admin])).rows[0].n, 1);
});

test('recuperar acesso recusa conta suspensa, e-mail desconhecido e entrada incompleta', { skip }, async () => {
  const s = run(mail('suspenso'));
  assert.notEqual(s.status, 0); assert.match(s.stderr, /suspensa/);
  assert.equal((await owner.query(`SELECT 1 FROM auth_verifications WHERE value = $1`, [ids.suspenso])).rowCount, 0);
  const u = run(`ninguem.${tag}@teste.invalid`);
  assert.notEqual(u.status, 0); assert.match(u.stderr, /Nenhuma conta/);
  const e = spawnSync(process.execPath, ['scripts/recover-access.ts'], { env: { ...process.env, ADMIN_EMAIL: '', PUBLIC_URL: '' }, encoding: 'utf8' });
  assert.equal(e.status, 2);
  const other = run(mail('admin'), { SCHOOL_ID: '00000000-0000-4000-8000-000000000001' });
  assert.notEqual(other.status, 0); assert.match(other.stderr, /não pertence/);
});
