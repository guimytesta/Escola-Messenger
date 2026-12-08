import { cache } from 'react';
import { headers } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';
import type { Action, Matrix, Resource, Subject, Target } from '@escola/core';
import { auth } from './auth.ts';
import { clientIp } from './audit.ts';
import { allowed as actorAllowed } from './services/context.ts';
import type { Actor } from './services/context.ts';
import { loadUser } from './services/subject.ts';
import type { TwoFactorState } from './services/subject.ts';

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  roles: { key: string; name: string }[];
  subject: Subject;
  matrix: Matrix;
  actor: Actor;
  twoFactor: TwoFactorState;
}

// Usuário da requisição, com papéis, matriz da escola, vínculos e concessões. null se não autenticado.
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const h = await headers();
  const session = await auth().api.getSession({ headers: h });
  if (!session) return null;
  const loaded = await loadUser(session.user.id);
  if (!loaded) return null;
  const actor: Actor = { ...loaded.actor, ip: clientIp(h) };
  return {
    id: actor.id, name: loaded.name, email: loaded.email, roles: loaded.roles,
    subject: actor.subject, matrix: actor.matrix, actor, twoFactor: loaded.twoFactor,
  };
});

// Com 2FA exigido e ainda não ativado, tudo leva à página de segurança
// (que chama com allowPending). Os serviços também negam, pois o ator não tem permissões.
export async function requireUser(opts: { allowPending?: boolean } = {}): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.twoFactor.pending && !opts.allowPending) redirect('/seguranca');
  return user;
}

export function allowed(user: CurrentUser, action: Action, resource: Resource, target?: Omit<Target, 'schoolId'>): boolean {
  return actorAllowed(user.actor, action, resource, target);
}

// Para páginas e ações do servidor: sem sessão vai ao login; sem permissão, 403.
export async function requirePermission(action: Action, resource: Resource, target?: Omit<Target, 'schoolId'>): Promise<CurrentUser> {
  const user = await requireUser();
  if (!allowed(user, action, resource, target)) forbidden();
  return user;
}
