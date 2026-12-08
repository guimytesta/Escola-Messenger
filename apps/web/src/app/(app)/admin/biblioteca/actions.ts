'use server';

import { run } from '@/lib/form.ts';
import { setConfig } from '@/lib/services/library.ts';
import type { FormState } from '@/lib/form-state.ts';

export async function saveLibrarySettings(_p: FormState, d: FormData): Promise<FormState> {
  return run(async (u) => {
    await setConfig(u.actor, { loanDays: d.get('loanDays'), maxLoansPerStudent: d.get('maxLoansPerStudent') });
    return { message: 'Regras da biblioteca salvas.', revalidate: ['/admin/biblioteca'] };
  });
}
