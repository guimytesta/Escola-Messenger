import { and, eq, inArray } from 'drizzle-orm';
import type { Cell, Grant, GuardianLink, Matrix, Resource, Role, Subject } from '@escola/core';
import { db, schema } from '../db.ts';
import { env } from '../env.ts';
import type { Actor } from './context.ts';

export interface TwoFactorState {
  enabled: boolean;
  required: boolean; // algum perfil do usuário exige 2FA nesta escola
  pending: boolean; // exigido e ainda não ativado: o acesso fica bloqueado até ativar
}

export interface LoadedUser {
  actor: Actor;
  twoFactor: TwoFactorState;
  name: string;
  email: string;
  roles: { key: string; name: string }[];
}

// Carrega perfis, matriz da escola, concessões, turmas, alunos e vínculos do usuário.
// null se o usuário não existe ou não está ativo (suspensão vale na hora, mesmo com sessão aberta).
export async function loadUser(userId: string): Promise<LoadedUser | null> {
  const { schoolId } = env();
  const d = db();
  const [account, roleRows, permRows, classRows, linkRows, grantsAll, settingsRows] = await Promise.all([
    d.select({
      status: schema.users.status, name: schema.users.displayName, email: schema.users.email,
      twoFactorEnabled: schema.users.twoFactorEnabled,
    }).from(schema.users).where(eq(schema.users.id, userId)),
    d.select({ key: schema.roles.key, name: schema.roles.name })
      .from(schema.userRoles)
      .innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId))
      .where(eq(schema.userRoles.userId, userId)),
    d.select({
      role: schema.roles.key, resource: schema.rolePermissions.resource,
      level: schema.rolePermissions.level, scope: schema.rolePermissions.scope,
    }).from(schema.rolePermissions)
      .innerJoin(schema.roles, eq(schema.roles.id, schema.rolePermissions.roleId))
      .where(eq(schema.roles.schoolId, schoolId)),
    d.select({ classId: schema.classStaff.classId }).from(schema.classStaff)
      .where(eq(schema.classStaff.userId, userId)),
    d.select({
      studentId: schema.studentGuardians.studentId, permissions: schema.studentGuardians.permissions,
    }).from(schema.studentGuardians)
      .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
      .where(eq(schema.guardians.userId, userId)),
    d.select().from(schema.permissionGrants)
      .where(and(eq(schema.permissionGrants.userId, userId), eq(schema.permissionGrants.schoolId, schoolId))),
    d.select({ security: schema.schoolSettings.security }).from(schema.schoolSettings)
      .where(eq(schema.schoolSettings.schoolId, schoolId)),
  ]);
  const user = account[0];
  if (!user || user.status !== 'active') return null;

  const requiredRoles = new Set<string>((settingsRows[0]?.security as { twoFactorRoles?: string[] } | undefined)?.twoFactorRoles ?? []);
  const required = roleRows.some((r) => requiredRoles.has(r.key));
  const twoFactor: TwoFactorState = {
    enabled: user.twoFactorEnabled, required, pending: required && !user.twoFactorEnabled,
  };

  const classIds = new Set(classRows.map((c) => c.classId));
  const studentIds = new Set<string>();
  if (!twoFactor.pending && classIds.size > 0) {
    const rows = await d.select({ id: schema.classStudents.studentId }).from(schema.classStudents)
      .where(inArray(schema.classStudents.classId, [...classIds]));
    rows.forEach((r) => studentIds.add(r.id));
  }

  const matrix: Record<string, Partial<Record<Resource, Cell>>> = {};
  for (const p of permRows) (matrix[p.role] ??= {})[p.resource as Resource] = [p.level, p.scope];
  const grants: Grant[] = grantsAll.map((g) => ({
    resource: g.resource as Resource, level: g.level,
    classId: g.classId ?? undefined, studentId: g.studentId ?? undefined,
    expiresAt: g.expiresAt ?? undefined,
  }));
  const guardianLinks: GuardianLink[] = linkRows.map((l) => ({ studentId: l.studentId, permissions: l.permissions }));
  // Perfil que exige 2FA sem 2FA ativo: nenhuma permissão até ativar (vale em páginas, ações e serviços).
  const subject: Subject = twoFactor.pending
    ? { userId, schoolId, roles: [], grants: [], classIds: new Set(), studentIds: new Set(), guardianLinks: [] }
    : { userId, schoolId, roles: roleRows.map((r) => r.key as Role), grants, classIds, studentIds, guardianLinks };
  return {
    actor: { id: userId, subject, matrix: matrix as Matrix },
    twoFactor, name: user.name, email: user.email, roles: roleRows,
  };
}
