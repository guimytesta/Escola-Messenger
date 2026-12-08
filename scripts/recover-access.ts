// Recuperação de acesso por quem opera o servidor (usuário DONO do banco), para o caso de a escola ficar
// sem nenhum administrador que consiga entrar (senha perdida, 2FA perdido). Não depende do aplicativo.
// Variáveis: PG* (dono), ADMIN_EMAIL (conta existente), PUBLIC_URL (endereço público com o caminho base),
// RESET_2FA=1 (opcional: remove o 2FA da conta; ela ativa de novo no próximo acesso).
// Gera um link de definição de senha de uso único (7 dias), invalida links anteriores e encerra as sessões
// abertas da conta. Fica na auditoria (`user.access_recovered`, sem o token). Imprime o link em stdout.
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const publicUrl = process.env.PUBLIC_URL?.trim().replace(/\/+$/, '');
const reset2fa = process.env.RESET_2FA === '1';
if (!email) { console.error('Defina ADMIN_EMAIL (e-mail da conta a recuperar).'); process.exit(2); }
if (!publicUrl || !/^https?:\/\//.test(publicUrl)) { console.error('Defina PUBLIC_URL (endereço público do aplicativo, com o caminho base).'); process.exit(2); }

const client = new pg.Client();
await client.connect();
try {
  await client.query('BEGIN');
  const found = await client.query(
    `SELECT u.id, u.school_id, u.status, u.display_name,
            coalesce((SELECT array_agg(r.key ORDER BY r.key) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '{}') AS roles
       FROM users u WHERE u.email = $1`, [email]);
  if (found.rowCount === 0) throw new Error('Nenhuma conta com esse e-mail.');
  if (found.rowCount! > 1) throw new Error('Mais de uma escola com esse e-mail: informe SCHOOL_ID.');
  const u = found.rows[0] as { id: string; school_id: string; status: string; display_name: string; roles: string[] };
  if (process.env.SCHOOL_ID && process.env.SCHOOL_ID !== u.school_id) throw new Error('A conta não pertence à escola informada.');
  if (u.status === 'suspended') throw new Error('A conta está suspensa. Reative-a antes (a suspensão é decisão da escola).');
  await client.query(`SELECT set_config('app.school_id', $1, true)`, [u.school_id]);

  await client.query(`DELETE FROM auth_verifications WHERE identifier LIKE 'reset-password:%' AND value = $1`, [u.id]);
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO auth_verifications (school_id, identifier, value, expires_at) VALUES ($1, $2, $3, now() + interval '7 days')`,
    [u.school_id, `reset-password:${token}`, u.id]);
  await client.query(`DELETE FROM auth_sessions WHERE user_id = $1`, [u.id]);
  if (reset2fa) {
    await client.query(`DELETE FROM auth_two_factor WHERE user_id = $1`, [u.id]);
    await client.query(`UPDATE users SET two_factor_enabled = false WHERE id = $1`, [u.id]);
  }
  await client.query(
    `INSERT INTO audit_log (school_id, actor_user_id, action, entity_type, entity_id, after)
     VALUES ($1, NULL, 'user.access_recovered', 'user', $2, $3)`,
    [u.school_id, u.id, JSON.stringify({ via: 'servidor', twoFactorReset: reset2fa })]);
  await client.query('COMMIT');
  console.error(`Conta: ${u.display_name} (${u.roles.join(', ') || 'sem perfil'}). Link válido por 7 dias, de uso único${reset2fa ? '; 2FA removido' : ''}.`);
  console.log(`${publicUrl}/definir-senha?token=${token}`);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(`Falha: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
