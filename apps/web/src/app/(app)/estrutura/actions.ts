'use server';

import { run, str } from '@/lib/form.ts';
import * as R from '@/lib/services/registry.ts';
import { flag } from '@/lib/form.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const createLevelAction: Act = async (_p, d) => run(async (u) => {
  await R.createLevel(u.actor, { name: str(d, 'name') });
  return { message: 'Nível criado.', revalidate: ['/estrutura'] };
});
export const createShiftAction: Act = async (_p, d) => run(async (u) => {
  await R.createShift(u.actor, { name: str(d, 'name') });
  return { message: 'Turno criado.', revalidate: ['/estrutura'] };
});
export const createClassAction: Act = async (_p, d) => run(async (u) => {
  await R.createClass(u.actor, {
    name: str(d, 'name'), schoolYear: Number(str(d, 'schoolYear')), levelId: str(d, 'levelId'), shiftId: str(d, 'shiftId'),
  });
  return { message: 'Turma criada.', revalidate: ['/estrutura'] };
});
export const toggleClassAction: Act = async (_p, d) => run(async (u) => {
  await R.setClassActive(u.actor, str(d, 'id'), str(d, 'active') === 'true');
  return { revalidate: ['/estrutura'] };
});
export const updateEnvironmentAction: Act = async (_p, d) => run(async (u) => {
  await R.updateEnvironment(u.actor, str(d, 'key'), { displayName: str(d, 'displayName'), enabled: flag(d, 'enabled') });
  return { message: 'Ambiente salvo.', revalidate: ['/estrutura'] };
});
