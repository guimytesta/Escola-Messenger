// Cria a primeira escola, os papéis padrão e o primeiro administrador.
// Roda com o usuário DONO do banco (variáveis PG*), pois o papel da aplicação não cria escolas.
// Variáveis: SCHOOL_NAME, SCHOOL_SLUG, ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD (opcional: gera uma).
// Idempotente: reaproveita escola e administrador existentes. Imprime SCHOOL_ID=<uuid> ao final.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { hash } from '@node-rs/argon2';
import { environmentSeedSql, roleSeedSql } from '../packages/core/src/seed.ts';
import { ARGON2_OPTIONS, MIN_PASSWORD_LENGTH } from '../packages/core/src/password.ts';

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) { console.error(`Defina ${name}.`); process.exit(2); }
  return v;
}
const schoolName = need('SCHOOL_NAME');
const slug = need('SCHOOL_SLUG');
const email = need('ADMIN_EMAIL').toLowerCase();
const adminName = need('ADMIN_NAME');
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) { console.error('SCHOOL_SLUG: use minúsculas, números e hífens.'); process.exit(2); }
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error('ADMIN_EMAIL inválido.'); process.exit(2); }
let password = process.env.ADMIN_PASSWORD ?? '';
const generated = password === '';
if (generated) password = randomBytes(15).toString('base64url');
if (password.length < MIN_PASSWORD_LENGTH) { console.error(`ADMIN_PASSWORD: mínimo de ${MIN_PASSWORD_LENGTH} caracteres.`); process.exit(2); }

const client = new pg.Client();
await client.connect();
try {
  await client.query('BEGIN');
  const school = await client.query(
    `INSERT INTO schools (name, slug) VALUES ($1, $2)
     ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id`, [schoolName, slug]);
  const schoolId: string = school.rows[0].id;
  await client.query(`SELECT set_config('app.school_id', $1, true)`, [schoolId]);
  await client.query(`INSERT INTO school_settings (school_id) VALUES ($1) ON CONFLICT DO NOTHING`, [schoolId]);
  await client.query(roleSeedSql(schoolId));
  await client.query(environmentSeedSql(schoolId));

  const existing = await client.query(
    `SELECT id FROM users WHERE school_id = $1 AND email = $2`, [schoolId, email]);
  let created = false;
  if (existing.rowCount === 0) {
    const user = await client.query(
      `INSERT INTO users (school_id, email, display_name, status, email_verified)
       VALUES ($1, $2, $3, 'active', true) RETURNING id`, [schoolId, email, adminName]);
    const userId: string = user.rows[0].id;
    await client.query(
      `INSERT INTO auth_accounts (school_id, user_id, account_id, provider_id, password)
       VALUES ($1, $2::uuid, $2::text, 'credential', $3)`, [schoolId, userId, await hash(password, ARGON2_OPTIONS)]);
    await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE school_id = $2 AND key = 'school_admin'`, [userId, schoolId]);
    await client.query(
      `INSERT INTO audit_log (school_id, actor_user_id, action, entity_type, entity_id, after)
       VALUES ($1, NULL, 'bootstrap.admin_created', 'user', $2, $3)`,
      [schoolId, userId, JSON.stringify({ email, roles: ['school_admin'] })]);
    created = true;
  }
  await client.query('COMMIT');
  if (created) {
    console.error(`Administrador criado: ${email}`);
    if (generated) console.error(`Senha inicial (anote agora; não será exibida de novo): ${password}`);
  } else {
    console.error(`Administrador ${email} já existia; senha mantida.`);
  }
  console.log(`SCHOOL_ID=${schoolId}`);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Bootstrap falhou:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end();
}
