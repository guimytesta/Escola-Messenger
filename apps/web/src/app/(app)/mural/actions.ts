'use server';

import { run, str, flag, list, parseAudiences } from '@/lib/form.ts';
import { parseLocal } from '@/lib/dates.ts';
import * as M from '@/lib/services/communication.ts';
import { ValidationError } from '@/lib/services/context.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const createPostAction: Act = async (_p, d) => run(async (u) => {
  let event: M.EventInput | undefined;
  if (flag(d, 'withEvent')) {
    const startsAt = parseLocal(str(d, 'startsAt'));
    if (!startsAt) throw new ValidationError('Informe a data e a hora do evento.');
    const endsRaw = str(d, 'endsAt');
    const endsAt = endsRaw ? parseLocal(endsRaw) : null;
    if (endsRaw && !endsAt) throw new ValidationError('Término do evento inválido.');
    event = { title: '', startsAt, endsAt, location: str(d, 'location') };
  }
  await M.createPost(u.actor, {
    title: str(d, 'title'), body: str(d, 'body'), audiences: parseAudiences(d), pinned: flag(d, 'pinned'), event, attachmentIds: list(d, 'attachment'),
  });
  return { message: 'Recado publicado.', revalidate: ['/mural', '/calendario', '/'] };
});

export const updatePostAction: Act = async (_p, d) => run(async (u) => {
  await M.updatePost(u.actor, str(d, 'id'), { title: str(d, 'title'), body: str(d, 'body') });
  return { message: 'Recado salvo.', revalidate: ['/mural', '/'] };
});

export const archivePostAction: Act = async (_p, d) => run(async (u) => {
  await M.setPostStatus(u.actor, str(d, 'id'), str(d, 'status') === 'archived' ? 'archived' : 'published');
  return { revalidate: ['/mural', '/'] };
});

export const pinPostAction: Act = async (_p, d) => run(async (u) => {
  await M.setPostPinned(u.actor, str(d, 'id'), str(d, 'pinned') === 'true');
  return { revalidate: ['/mural', '/'] };
});
