'use server';

import { run, str, flag } from '@/lib/form.ts';
import * as R from '@/lib/services/registry.ts';
import * as A from '@/lib/services/access.ts';
import { emailAccessLink, outcomeMessage } from '@/lib/services/access-mail.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const createGuardianAction: Act = async (_p, d) => run(async (u) => {
  await R.addGuardian(u.actor, str(d, 'id'), {
    fullName: str(d, 'fullName'), email: str(d, 'email'), phone: str(d, 'phone'), relationship: str(d, 'relationship'),
    viewHealth: flag(d, 'viewHealth'), emergencyContact: flag(d, 'emergencyContact'),
  });
  return { message: 'Responsável cadastrado e vinculado ao aluno.', revalidate: ['/responsaveis'] };
});

export const guardianAccessAction: Act = async (_p, d) => run(async (u) => {
  const { link, userId } = await A.grantGuardianAccess(u.actor, str(d, 'guardianId'));
  const mail = await emailAccessLink(u.actor, userId, link);
  return { link, message: `Acesso liberado.${mail.sent ? ' ' : ''}${outcomeMessage(mail)}`, revalidate: ['/responsaveis'] };
});
