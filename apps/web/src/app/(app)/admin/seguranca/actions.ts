'use server';

import { run, list } from '@/lib/form.ts';
import * as S from '@/lib/services/security.ts';
import type { FormState } from '@/lib/form-state.ts';

export async function saveTwoFactorPolicy(_p: FormState, d: FormData): Promise<FormState> {
  return run(async (u) => {
    await S.setTwoFactorRoles(u.actor, list(d, 'roles'));
    return { message: 'Política salva. Quem tem esses perfis será pedido a ativar o 2FA no próximo acesso.', revalidate: ['/admin/seguranca'] };
  });
}
