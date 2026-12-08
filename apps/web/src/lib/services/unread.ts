import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, schema } from '../db.ts';
import { requireUuid } from './context.ts';
import type { Actor } from './context.ts';
import * as M from './communication.ts';
import * as H from './chat.ts';

// Não lidos por pessoa: recados (aviso "post" não lido de um recado publicado) e demais avisos.
// Tudo parte das notificações do próprio usuário, então ninguém enxerga o que não é seu.
const hasRole = (a: Actor) => a.subject.roles.length > 0;

export async function unreadPostIds(actor: Actor): Promise<Set<string>> {
  if (!hasRole(actor)) return new Set();
  const rows = await db().select({ id: schema.notifications.entityId }).from(schema.notifications)
    .innerJoin(schema.posts, eq(schema.posts.id, schema.notifications.entityId))
    .where(and(eq(schema.notifications.userId, actor.id), eq(schema.notifications.kind, 'post'), sql`${schema.notifications.readAt} is null`, eq(schema.posts.status, 'published')));
  return new Set(rows.map((r) => r.id!).filter(Boolean));
}

// Marca como lidos os recados informados (só os avisos do próprio usuário).
export async function markPostsRead(actor: Actor, postIds: string[]) {
  const ids = postIds.map((i) => requireUuid(i, 'Recado'));
  if (!hasRole(actor) || ids.length === 0) return;
  await db().update(schema.notifications).set({ readAt: new Date() }).where(and(
    eq(schema.notifications.userId, actor.id), eq(schema.notifications.kind, 'post'), inArray(schema.notifications.entityId, ids), sql`${schema.notifications.readAt} is null`));
}

// Recados não lidos por turma (turma do público ou turma de um aluno do público); recados de toda a escola ficam só no total.
export async function unreadPostsByClass(actor: Actor): Promise<Record<string, number>> {
  if (!hasRole(actor)) return {};
  const r = await db().execute(sql`
    select c.class_id::text as class_id, count(distinct n.entity_id)::int as n
    from notifications n
    join posts p on p.id = n.entity_id and p.status = 'published'
    join lateral (
      select pa.ref_id as class_id from post_audiences pa where pa.post_id = n.entity_id and pa.kind = 'class'
      union
      select cs.class_id from post_audiences pa join class_students cs on cs.student_id = pa.ref_id where pa.post_id = n.entity_id and pa.kind = 'student'
    ) c on true
    where n.user_id = ${actor.id}::uuid and n.kind = 'post' and n.read_at is null
    group by c.class_id`);
  return Object.fromEntries((r.rows as { class_id: string; n: number }[]).map((x) => [x.class_id, x.n]));
}

// Avisos não lidos que não são recado nem mensagem (ausência, saúde, autorização, ocorrência, evento).
export async function unreadOthers(actor: Actor): Promise<number> {
  if (!hasRole(actor)) return 0;
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.notifications)
    .where(and(eq(schema.notifications.userId, actor.id), sql`${schema.notifications.readAt} is null`, sql`${schema.notifications.kind} not in ('post', 'message')`));
  return r?.n ?? 0;
}

export async function unreadTotals(actor: Actor) {
  const [posts, others, chats] = await Promise.all([unreadPostIds(actor), unreadOthers(actor), H.unreadConversations(actor)]);
  return { posts: posts.size, others, chats, total: posts.size + others + chats };
}

// ---------------------------------------------------------------- caixa de entrada

export type InboxType = 'recado' | 'conversa' | 'aviso';
export interface InboxItem { key: string; type: InboxType; title: string; text: string; at: Date; href: string; unread: boolean }

// Recados, conversas e avisos da pessoa, juntos. Cada parte vem do serviço do módulo, com a regra de acesso dele.
export async function inbox(actor: Actor, limit = 60): Promise<{ items: InboxItem[]; counts: Record<'all' | InboxType, number> }> {
  const [posts, convs, notes, unread] = await Promise.all([
    M.listPosts(actor, { limit: 30 }).catch(() => []),
    H.listConversations(actor).catch(() => []),
    M.listNotifications(actor, 40).catch(() => []),
    unreadPostIds(actor),
  ]);
  const items: InboxItem[] = [
    ...posts.map((p) => ({ key: `p-${p.id}`, type: 'recado' as const, title: p.title, text: `${p.authorName}${p.audiences.length ? ` · ${p.audiences.join(', ')}` : ''}`, at: p.createdAt, href: `/mural#post-${p.id}`, unread: unread.has(p.id) })),
    ...convs.map((c) => ({ key: `c-${c.id}`, type: 'conversa' as const, title: `${c.studentName} · ${c.kind === 'classroom' ? 'Sala de aula' : c.subject}`, text: c.preview ?? 'Sem mensagens', at: c.lastMessageAt, href: `/conversas/${c.id}`, unread: c.unread > 0 })),
    ...notes.filter((n) => n.kind !== 'post' && n.kind !== 'message').map((n) => ({ key: `n-${n.id}`, type: 'aviso' as const, title: n.text, text: 'Aviso', at: n.createdAt, href: n.href, unread: !n.read })),
  ].sort((a, b) => Number(b.unread) - Number(a.unread) || b.at.getTime() - a.at.getTime()).slice(0, limit);
  const count = (t?: InboxType) => items.filter((i) => i.unread && (!t || i.type === t)).length;
  return { items, counts: { all: count(), recado: count('recado'), conversa: count('conversa'), aviso: count('aviso') } };
}
