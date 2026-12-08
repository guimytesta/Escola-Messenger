import { eq } from 'drizzle-orm';
import { ROLE_LABELS } from '@escola/core';
import type { Role } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError, ensure, requireUuid } from './context.ts';
import type { Actor } from './context.ts';
import { assignableRoles } from './access.ts';

export async function getTwoFactorRoles(actor: Actor): Promise<string[]> {
  ensure(actor, 'admin', 'settings');
  const [row] = await db().select({ security: schema.schoolSettings.security }).from(schema.schoolSettings)
    .where(eq(schema.schoolSettings.schoolId, actor.subject.schoolId));
  return (row?.security as { twoFactorRoles?: string[] } | undefined)?.twoFactorRoles ?? [];
}

// Perfis que precisam de 2FA. Quem os tem passa a ser obrigado a ativar no próximo acesso.
export async function setTwoFactorRoles(actor: Actor, roles: string[]) {
  ensure(actor, 'admin', 'settings');
  const valid = new Set(Object.keys(ROLE_LABELS));
  const next = [...new Set(roles)].filter((r) => valid.has(r));
  if (next.length !== new Set(roles).size) throw new ValidationError('Perfil desconhecido.');
  const before = await getTwoFactorRoles(actor);
  await db().transaction(async (t) => {
    await t.insert(schema.schoolSettings).values({ schoolId: actor.subject.schoolId, security: { twoFactorRoles: next } })
      .onConflictDoUpdate({ target: schema.schoolSettings.schoolId, set: { security: { twoFactorRoles: next } } });
    await audit({
      actorUserId: actor.id, action: 'settings.two_factor_policy_updated', entityType: 'school_settings',
      entityId: actor.subject.schoolId, before: { roles: before }, after: { roles: next }, ip: actor.ip,
    }, t);
  });
}

// Perda do aparelho: a administração remove o 2FA; a pessoa cadastra de novo no próximo acesso.
export async function resetTwoFactor(actor: Actor, userId: string) {
  requireUuid(userId, 'Usuário');
  const assignable = assignableRoles(actor);
  if (assignable.length === 0) throw new ForbiddenError();
  if (userId === actor.id) throw new ValidationError('Use a página de segurança para alterar o seu próprio 2FA.');
  await db().transaction(async (t) => {
    const [u] = await t.select({ id: schema.users.id, enabled: schema.users.twoFactorEnabled }).from(schema.users).where(eq(schema.users.id, userId));
    if (!u) throw new NotFoundError('Usuário não encontrado.');
    const roles = await t.select({ key: schema.roles.key }).from(schema.userRoles)
      .innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId)).where(eq(schema.userRoles.userId, userId));
    if (roles.some((r) => !assignable.includes(r.key as Role))) throw new ForbiddenError('Você não pode gerenciar esta conta.');
    if (!u.enabled) throw new ValidationError('Esta pessoa não usa 2FA.');
    await t.delete(schema.authTwoFactor).where(eq(schema.authTwoFactor.userId, userId));
    await t.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, userId));
    await t.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
    await audit({ actorUserId: actor.id, action: 'user.two_factor_reset', entityType: 'user', entityId: userId, ip: actor.ip }, t);
  });
}

