'use server';

import { run, str, flag, parseAudiences } from '@/lib/form.ts';
import { parseLocal } from '@/lib/dates.ts';
import * as M from '@/lib/services/communication.ts';
import { ValidationError } from '@/lib/services/context.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const createEventAction: Act = async (_p, d) => run(async (u) => {
  const allDay = flag(d, 'allDay');
  const startsAt = parseLocal(str(d, allDay ? 'startDate' : 'startsAt'), allDay);
  if (!startsAt) throw new ValidationError(allDay ? 'Informe a data do evento.' : 'Informe a data e a hora de início.');
  const endRaw = str(d, allDay ? 'endDate' : 'endsAt');
  const endsAt = endRaw ? parseLocal(endRaw, allDay) : null;
  if (endRaw && !endsAt) throw new ValidationError('Término inválido.');
  await M.createEvent(u.actor, {
    title: str(d, 'title'), description: str(d, 'description'), location: str(d, 'location'),
    startsAt, endsAt, allDay, audiences: parseAudiences(d),
  });
  return { message: 'Evento criado.', revalidate: ['/calendario', '/'] };
});

export const deleteEventAction: Act = async (_p, d) => run(async (u) => {
  await M.deleteEvent(u.actor, str(d, 'id'));
  return { revalidate: ['/calendario', '/'] };
});
