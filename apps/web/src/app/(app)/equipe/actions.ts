'use server';

import { run, str, list } from '@/lib/form.ts';
import * as A from '@/lib/services/access.ts';
import * as S from '@/lib/services/security.ts';
import { emailAccessLink, outcomeMessage } from '@/lib/services/access-mail.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const inviteAction: Act = async (_p, d) => run(async (u) => {
  const { link, userId } = await A.inviteStaff(u.actor, {
    name: str(d, 'name'), email: str(d, 'email'), roleKeys: list(d, 'roles'), jobTitle: str(d, 'jobTitle'),
    phone: str(d, 'phone'), classIds: list(d, 'classes'),
  });
  const mail = await emailAccessLink(u.actor, userId, link);
  return { link, message: `Convite criado.${mail.sent ? ' ' : ''}${outcomeMessage(mail)}`.trim(), revalidate: ['/equipe'] };
});

export const linkAction: Act = async (_p, d) => run(async (u) => {
  const link = await A.issueAccessLink(u.actor, str(d, 'id'));
  const mail = await emailAccessLink(u.actor, str(d, 'id'), link);
  return { link, message: `Novo link gerado; os anteriores deixaram de valer.${mail.sent ? ' ' : ''}${outcomeMessage(mail)}` };
});

export const statusAction: Act = async (_p, d) => run(async (u) => {
  await A.setUserStatus(u.actor, str(d, 'id'), str(d, 'status') === 'suspended' ? 'suspended' : 'active');
  return { revalidate: ['/equipe'] };
});

export const rolesAction: Act = async (_p, d) => run(async (u) => {
  await A.setUserRoles(u.actor, str(d, 'id'), list(d, 'roles'));
  if (d.has('classesForm')) await A.setStaffClasses(u.actor, str(d, 'id'), list(d, 'classes'));
  return { message: 'Perfis salvos.', revalidate: ['/equipe'] };
});

export const classesAction: Act = async (_p, d) => run(async (u) => {
  await A.setStaffClasses(u.actor, str(d, 'id'), list(d, 'classes'));
  return { message: 'Turmas salvas.', revalidate: ['/equipe'] };
});

export const resetTwoFactorAction: Act = async (_p, d) => run(async (u) => {
  await S.resetTwoFactor(u.actor, str(d, 'id'));
  return { message: 'Verificação em duas etapas removida. A pessoa cadastra de novo no próximo acesso.', revalidate: ['/equipe'] };
});
