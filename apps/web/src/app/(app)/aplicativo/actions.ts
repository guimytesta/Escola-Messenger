'use server';

import { run, flag } from '@/lib/form.ts';
import { PREF_KINDS, setPreference } from '@/lib/services/push.ts';
import type { FormState } from '@/lib/form-state.ts';

export async function savePreferencesAction(_p: FormState, d: FormData): Promise<FormState> {
  return run(async (u) => {
    for (const kind of PREF_KINDS) await setPreference(u.actor, kind, flag(d, kind));
    return { message: 'Preferências salvas.', revalidate: ['/aplicativo'] };
  });
}
