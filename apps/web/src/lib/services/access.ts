import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { ROLE_LABELS } from '@escola/core';
import type { Role } from '@escola/core';
import { db, schema } from '../db.ts';
import { env } from '../env.ts';
import { audit } from '../audit.ts';
import {
  EMAIL, ForbiddenError, NotFoundError, ValidationError, allowed, clean, ensure, requireUuid, translateDbError,
} from './context.ts';
import type { Actor } from './context.ts';

const ALL_ROLES = Object.keys(ROLE_LABELS) as Role[];
// Quem tem permissão de escrita (mas não de administração) no cadastro só atribui perfis operacionais.
const OPERATIONAL: Role[] = ['teacher', 'assistant', 'librarian', 'kitchen', 'nurse', 'guardian'];
const LINK_TTL_MS = 7 * 24 * 3600 * 1000;

// Perfis que o ator pode atribuir. O administrador técnico só cria outros administradores técnicos:
// assim ele não concede a si mesmo acesso a dados de alunos.
export function assignableRoles(actor: Actor): Role[] {
  if (allowed(actor, 'admin', 'registry')) return ALL_ROLES;
  if (allowed(actor, 'write', 'registry')) return OPERATIONAL;
  if (allowed(actor, 'admin', 'settings')) return ['technical_admin'];
  return [];
}

export function canManageUsers(actor: Actor): boolean {
  return assignableRoles(actor).length > 0;
}

function requireManager(actor: Actor): Role[] {
  const roles = assignableRoles(actor);
  if (roles.length === 0) throw new ForbiddenError();
  return roles;
}

async function rolesOfUser(userId: string): Promise<string[]> {
  const rows = await db().select({ key: schema.roles.key }).from(schema.userRoles)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId))
    .where(eq(schema.userRoles.userId, userId));
  return rows.map((r) => r.key);
}

// O ator só mexe em contas cujos perfis todos ele poderia atribuir.
async function ensureCanManage(actor: Actor, userId: string): Promise<string[]> {
  const assignable = requireManager(actor);
  const [u] = await db().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId));
  if (!u) throw new NotFoundError('Usuário não encontrado.');
  const roles = await rolesOfUser(userId);
  if (roles.some((r) => !assignable.includes(r as Role))) throw new ForbiddenError('Você não pode gerenciar esta conta.');
  return roles;
}

// ------------------------------------------------------------------ links

// Link de definição de senha (convite ou redefinição). Entregue pelo administrador ou, se a escola configurou o SMTP,
// também por e-mail (access-mail.ts); a instalação não depende de serviço de e-mail. Válido por 7 dias e de uso único.
async function issueLink(t: Pick<ReturnType<typeof db>, 'insert'>, schoolId: string, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await t.insert(schema.authVerifications).values({
    schoolId, identifier: `reset-password:${token}`, value: userId, expiresAt: new Date(Date.now() + LINK_TTL_MS),
  });
  const e = env();
  return `${e.publicOrigin}${e.basePath}/definir-senha?token=${token}`;
}

export async function issueAccessLink(actor: Actor, userId: string): Promise<string> {
  requireUuid(userId, 'Usuário');
  await ensureCanManage(actor, userId);
  try {
    return await db().transaction(async (t) => {
      const [u] = await t.select({ status: schema.users.status }).from(schema.users).where(eq(schema.users.id, userId));
      if (u?.status === 'suspended') throw new ValidationError('A conta está suspensa. Reative antes de gerar um link.');
      // Invalida links anteriores deste usuário.
      await t.delete(schema.authVerifications).where(and(
        sql`${schema.authVerifications.identifier} like 'reset-password:%'`, eq(schema.authVerifications.value, userId)));
      const link = await issueLink(t, actor.subject.schoolId, userId);
      await audit({ actorUserId: actor.id, action: 'user.access_link_issued', entityType: 'user', entityId: userId, ip: actor.ip }, t);
      return link;
    });
  } catch (e) {
    return translateDbError(e);
  }
}

// ------------------------------------------------------------------ equipe

export async function listRoles(actor: Actor) {
  const allowedRoles = requireManager(actor);
  const rows = await db().select({ key: schema.roles.key, name: schema.roles.name }).from(schema.roles).orderBy(asc(schema.roles.name));
  return rows.filter((r) => allowedRoles.includes(r.key as Role));
}

export async function listStaff(actor: Actor) {
  requireManager(actor);
  const users = await db().select({
    id: schema.users.id, name: schema.users.displayName, email: schema.users.email, status: schema.users.status,
    jobTitle: schema.staff.jobTitle, twoFactorEnabled: schema.users.twoFactorEnabled,
  }).from(schema.users)
    .leftJoin(schema.staff, eq(schema.staff.userId, schema.users.id))
    .where(sql`not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id
      where ur.user_id = ${schema.users.id} and r.key = 'guardian')`)
    .orderBy(asc(schema.users.displayName));
  const roleRows = users.length === 0 ? [] : await db().select({ userId: schema.userRoles.userId, name: schema.roles.name, key: schema.roles.key })
    .from(schema.userRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId))
    .where(inArray(schema.userRoles.userId, users.map((u) => u.id)));
  return users.map((u) => ({
    ...u,
    roles: roleRows.filter((r) => r.userId === u.id).map((r) => ({ key: r.key, name: r.name })),
  }));
}

export interface StaffInput {
  name: string; email: string; roleKeys: string[]; jobTitle?: string; phone?: string; classIds?: string[];
}

async function roleIds(t: Pick<ReturnType<typeof db>, 'select'>, keys: string[]) {
  const rows = await t.select({ id: schema.roles.id, key: schema.roles.key }).from(schema.roles).where(inArray(schema.roles.key, keys));
  if (rows.length !== keys.length) throw new ValidationError('Perfil desconhecido.');
  return rows;
}

export async function inviteStaff(actor: Actor, input: StaffInput): Promise<{ userId: string; link: string }> {
  const assignable = requireManager(actor);
  const name = clean(input.name);
  const email = clean(input.email).toLowerCase();
  const keys = [...new Set(input.roleKeys.map(clean))].filter(Boolean);
  if (!name) throw new ValidationError('Informe o nome.');
  if (!EMAIL.test(email)) throw new ValidationError('E-mail inválido.');
  if (keys.length === 0) throw new ValidationError('Escolha ao menos um perfil.');
  if (keys.includes('guardian')) throw new ValidationError('Acesso de responsável é criado a partir do cadastro do aluno.');
  if (keys.some((k) => !assignable.includes(k as Role))) throw new ForbiddenError('Você não pode atribuir um dos perfis escolhidos.');
  const classIds = (input.classIds ?? []).map((c) => requireUuid(c, 'Turma'));
  try {
    return await db().transaction(async (t) => {
      const [user] = await t.insert(schema.users).values({
        schoolId: actor.subject.schoolId, email, displayName: name, status: 'invited',
      }).returning({ id: schema.users.id });
      const userId = user!.id;
      const rows = await roleIds(t, keys);
      await t.insert(schema.userRoles).values(rows.map((r) => ({ userId, roleId: r.id })));
      await t.insert(schema.staff).values({
        userId, schoolId: actor.subject.schoolId, jobTitle: clean(input.jobTitle) || null, phone: clean(input.phone) || null,
      });
      if (classIds.length) {
        await t.insert(schema.classStaff).values(classIds.map((classId) => ({ schoolId: actor.subject.schoolId, classId, userId })));
      }
      const link = await issueLink(t, actor.subject.schoolId, userId);
      await audit({
        actorUserId: actor.id, action: 'user.invited', entityType: 'user', entityId: userId,
        after: { email, roles: keys, classIds }, ip: actor.ip,
      }, t);
      return { userId, link };
    });
  } catch (e) {
    return translateDbError(e);
  }
}

export async function setUserRoles(actor: Actor, userId: string, roleKeys: string[]) {
  requireUuid(userId, 'Usuário');
  const assignable = requireManager(actor);
  const current = await ensureCanManage(actor, userId);
  const keys = [...new Set(roleKeys.map(clean))].filter(Boolean);
  if (keys.length === 0) throw new ValidationError('Escolha ao menos um perfil.');
  if (keys.some((k) => !assignable.includes(k as Role))) throw new ForbiddenError('Você não pode atribuir um dos perfis escolhidos.');
  if (userId === actor.id && !keys.some((k) => current.includes(k))) {
    throw new ValidationError('Você não pode trocar todos os seus próprios perfis.');
  }
  await db().transaction(async (t) => {
    const rows = await roleIds(t, keys);
    await t.delete(schema.userRoles).where(eq(schema.userRoles.userId, userId));
    await t.insert(schema.userRoles).values(rows.map((r) => ({ userId, roleId: r.id })));
    await audit({
      actorUserId: actor.id, action: 'user.roles_changed', entityType: 'user', entityId: userId,
      before: { roles: current }, after: { roles: keys }, ip: actor.ip,
    }, t);
  });
}

export async function setUserStatus(actor: Actor, userId: string, status: 'active' | 'suspended') {
  requireUuid(userId, 'Usuário');
  if (userId === actor.id) throw new ValidationError('Você não pode alterar a situação da sua própria conta.');
  await ensureCanManage(actor, userId);
  await db().transaction(async (t) => {
    const [u] = await t.select({ status: schema.users.status }).from(schema.users).where(eq(schema.users.id, userId));
    if (!u) throw new NotFoundError('Usuário não encontrado.');
    if (u.status === 'invited') throw new ValidationError('A pessoa ainda não definiu a senha. Gere um novo link se necessário.');
    await t.update(schema.users).set({ status }).where(eq(schema.users.id, userId));
    if (status === 'suspended') await t.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
    await audit({
      actorUserId: actor.id, action: status === 'suspended' ? 'user.suspended' : 'user.reactivated',
      entityType: 'user', entityId: userId, before: { status: u.status }, after: { status }, ip: actor.ip,
    }, t);
  });
}

export async function setStaffClasses(actor: Actor, userId: string, classIds: string[]) {
  requireUuid(userId, 'Usuário');
  ensure(actor, 'write', 'registry');
  await ensureCanManage(actor, userId);
  const ids = [...new Set(classIds.map((c) => requireUuid(c, 'Turma')))];
  await db().transaction(async (t) => {
    const [s] = await t.select({ id: schema.staff.userId }).from(schema.staff).where(eq(schema.staff.userId, userId));
    if (!s) throw new ValidationError('Este usuário não faz parte da equipe.');
    const before = await t.select({ classId: schema.classStaff.classId }).from(schema.classStaff).where(eq(schema.classStaff.userId, userId));
    await t.delete(schema.classStaff).where(eq(schema.classStaff.userId, userId));
    if (ids.length) await t.insert(schema.classStaff).values(ids.map((classId) => ({ schoolId: actor.subject.schoolId, classId, userId })));
    await audit({
      actorUserId: actor.id, action: 'staff.classes_changed', entityType: 'user', entityId: userId,
      before: { classIds: before.map((b) => b.classId) }, after: { classIds: ids }, ip: actor.ip,
    }, t);
  });
}

// ------------------------------------------------------ acesso de responsável

// Cria a conta do responsável (perfil "responsável") ligada ao cadastro e gera o link de primeiro acesso.
export async function grantGuardianAccess(actor: Actor, guardianId: string): Promise<{ link: string; userId: string }> {
  requireUuid(guardianId, 'Responsável');
  ensure(actor, 'write', 'registry');
  try {
    return await db().transaction(async (t) => {
      const [g] = await t.select().from(schema.guardians).where(eq(schema.guardians.id, guardianId));
      if (!g) throw new NotFoundError('Responsável não encontrado.');
      if (!g.email) throw new ValidationError('Cadastre o e-mail do responsável antes de liberar o acesso.');
      let userId = g.userId;
      if (!userId) {
        const [u] = await t.insert(schema.users).values({
          schoolId: actor.subject.schoolId, email: g.email, displayName: g.fullName, status: 'invited',
        }).returning({ id: schema.users.id });
        userId = u!.id;
        const [role] = await t.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.key, 'guardian'));
        await t.insert(schema.userRoles).values({ userId, roleId: role!.id });
        await t.update(schema.guardians).set({ userId }).where(eq(schema.guardians.id, guardianId));
        await audit({
          actorUserId: actor.id, action: 'guardian.access_granted', entityType: 'user', entityId: userId,
          after: { guardianId, email: g.email }, ip: actor.ip,
        }, t);
      } else {
        const [u] = await t.select({ status: schema.users.status }).from(schema.users).where(eq(schema.users.id, userId));
        if (u?.status === 'suspended') throw new ValidationError('O acesso deste responsável está suspenso.');
        await t.delete(schema.authVerifications).where(and(
          sql`${schema.authVerifications.identifier} like 'reset-password:%'`, eq(schema.authVerifications.value, userId)));
        await audit({ actorUserId: actor.id, action: 'user.access_link_issued', entityType: 'user', entityId: userId, ip: actor.ip }, t);
      }
      return { link: await issueLink(t, actor.subject.schoolId, userId), userId };
    });
  } catch (e) {
    return translateDbError(e);
  }
}
