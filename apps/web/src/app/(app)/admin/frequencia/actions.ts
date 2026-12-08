'use server';

import { run, flag } from '@/lib/form.ts';
import { setNotifyAbsence } from '@/lib/services/attendance.ts';
import type { FormState } from '@/lib/form-state.ts';

export async function saveAttendanceSettings(_p: FormState, d: FormData): Promise<FormState> {
  return run(async (u) => {
    await setNotifyAbsence(u.actor, flag(d, 'notifyAbsence'));
    return { message: 'Configuração salva.', revalidate: ['/admin/frequencia'] };
  });
}
