import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { AUDIT_MAP, AUDIT_TABS, classifyAudit, scopeFilter } from '@escola/core';
import { db } from '../db.ts';
import { ForbiddenError, ValidationError, requireUuid } from './context.ts';
import type { Actor } from './context.ts';

// Auditoria em pastas: Perfil > Usuário > Aba > Balão > Ações (com data e hora). Só leitura.
// Escopo total (administração, direção) vê tudo; escopo "vinculado" (coordenação) só o que se refere a
// alunos das suas turmas. Quem não lê auditoria recebe 403.
function scope(actor: Actor): SQL {
  const s = scopeFilter(actor.subject, 'read', 'audit', { matrix: actor.matrix });
  if (s === 'none') throw new ForbiddenError('Você não pode ver a auditoria.');
  if (s === 'all') return sql`true`;
  const classes = s.classIds.map((c) => requireUuid(c, 'Turma'));
  if (classes.length === 0) return sql`false`;
  return sql`a.student_id in (select cs.student_id from class_students cs where cs.class_id = any(${sql.raw(`'{${classes.join(',')}}'::uuid[]`)}))`;
}

export interface Summary { userId: string | null; name: string; roles: { key: string; name: string }[]; action: string; n: number; last: Date }

// Uma linha por usuário e ação, com contagem; é a base de todas as pastas.
export async function summary(actor: Actor): Promise<Summary[]> {
  const where = scope(actor);
  const rows = (await db().execute(sql`
    select a.actor_user_id::text as user_id, coalesce(u.display_name, 'Sistema') as name, a.action, count(*)::int as n, max(a.created_at) as last,
      coalesce((select json_agg(json_build_object('key', r.key, 'name', r.name) order by r.name) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = a.actor_user_id), '[]'::json) as roles
    from audit_log a left join users u on u.id = a.actor_user_id
    where ${where}
    group by a.actor_user_id, u.display_name, a.action`)).rows as { user_id: string | null; name: string; action: string; n: number; last: Date | string; roles: { key: string; name: string }[] }[];
  return rows.map((r) => ({ userId: r.user_id, name: r.name, roles: r.roles, action: r.action, n: r.n, last: new Date(r.last) }));
}

export interface Folder { key: string; name: string; count: number; last: Date }
const fold = (items: { key: string; name: string; n: number; last: Date }[]): Folder[] => {
  const m = new Map<string, Folder>();
  for (const i of items) {
    const f = m.get(i.key);
    if (f) { f.count += i.n; if (i.last > f.last) f.last = i.last; } else m.set(i.key, { key: i.key, name: i.name, count: i.n, last: i.last });
  }
  return [...m.values()];
};
const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name, 'pt-BR');

export const NO_ROLE = { key: '_sem_perfil', name: 'Sem perfil / Sistema' };
const rolesOf = (s: Summary) => (s.roles.length ? s.roles : [NO_ROLE]);

export const profiles = (rows: Summary[]) => fold(rows.flatMap((r) => rolesOf(r).map((p) => ({ key: p.key, name: p.name, n: r.n, last: r.last })))).sort(byName);
export const usersOf = (rows: Summary[], role: string) => fold(rows.filter((r) => rolesOf(r).some((p) => p.key === role)).map((r) => ({ key: r.userId ?? '_sistema', name: r.name, n: r.n, last: r.last }))).sort(byName);
const ofUser = (rows: Summary[], user: string) => rows.filter((r) => (r.userId ?? '_sistema') === user);
export const tabsOf = (rows: Summary[], user: string) => {
  const f = fold(ofUser(rows, user).map((r) => ({ key: classifyAudit(r.action).tab, name: classifyAudit(r.action).tab, n: r.n, last: r.last })));
  return f.sort((a, b) => AUDIT_TABS.indexOf(a.key as never) - AUDIT_TABS.indexOf(b.key as never));
};
export const balloonsOf = (rows: Summary[], user: string, tab: string) =>
  fold(ofUser(rows, user).filter((r) => classifyAudit(r.action).tab === tab).map((r) => ({ key: classifyAudit(r.action).balloon, name: classifyAudit(r.action).balloon, n: r.n, last: r.last }))).sort(byName);

export interface Entry { id: string; action: string; label: string; at: Date; studentName: string | null }

// Ações de um usuário num balão, mais recentes primeiro, com data e hora.
export async function entries(actor: Actor, userKey: string, tab: string, balloon: string, opts: { before?: string; limit?: number } = {}): Promise<Entry[]> {
  const where = scope(actor);
  if (userKey !== '_sistema') requireUuid(userKey, 'Usuário');
  const actions = [...new Set((await summary(actor)).filter((r) => (r.userId ?? '_sistema') === userKey).map((r) => r.action)
    .filter((a) => { const c = classifyAudit(a); return c.tab === tab && c.balloon === balloon; }))];
  if (actions.length === 0) return [];
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  let beforeId: number | null = null;
  if (opts.before) { beforeId = Number(opts.before); if (!Number.isSafeInteger(beforeId)) throw new ValidationError('Página inválida.'); }
  const list = sql.join(actions.map((a) => sql`${a}`), sql`, `);
  const who = userKey === '_sistema' ? sql`a.actor_user_id is null` : sql`a.actor_user_id = ${userKey}::uuid`;
  const rows = (await db().execute(sql`
    select a.id::text as id, a.action, a.created_at, st.full_name as student_name
    from audit_log a left join students st on st.id = a.student_id
    where ${where} and ${who} and a.action in (${list}) ${beforeId === null ? sql`` : sql`and a.id < ${beforeId}`}
    order by a.id desc limit ${limit}`)).rows as { id: string; action: string; created_at: Date | string; student_name: string | null }[];
  return rows.map((r) => ({ id: r.id, action: r.action, label: AUDIT_MAP[r.action]?.label ?? r.action, at: new Date(r.created_at), studentName: r.student_name }));
}
