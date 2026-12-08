import { inArray, sql } from 'drizzle-orm';
import { db, schema } from './db.ts';
import { currentClassSql } from './services/student-ref.ts';
import { unreadTotals } from './services/unread.ts';
import { navigation } from './nav.ts';
import type { ChildRef, NavGroup } from './nav.ts';
import type { Subject } from '@escola/core';
import type { Actor } from './services/context.ts';

// Filhos do responsável (nome e permissão de saúde) para montar os atalhos por filho.
export async function myChildRefs(user: { subject: Subject }): Promise<ChildRef[]> {
  const links = user.subject.guardianLinks ?? [];
  if (links.length === 0) return [];
  const rows = await db().select({ id: schema.students.id, name: schema.students.fullName, status: schema.students.status, classId: sql<string | null>`${currentClassSql}` }).from(schema.students)
    .where(inArray(schema.students.id, links.map((l) => l.studentId)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return links.filter((l) => byId.get(l.studentId)?.status === 'active')
    .map((l) => ({ id: l.studentId, name: byId.get(l.studentId)!.name, viewHealth: l.permissions.includes('view_health'), classId: byId.get(l.studentId)!.classId ?? undefined }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function menuFor(user: { subject: Subject; actor: Actor }): Promise<{ groups: NavGroup[]; children: ChildRef[]; chats: number; posts: number; others: number }> {
  const children = await myChildRefs(user);
  const u = await unreadTotals(user.actor);
  return { groups: navigation(user.actor, children), children, chats: u.chats, posts: u.posts, others: u.others };
}
