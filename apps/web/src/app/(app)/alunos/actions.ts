'use server';

import { run, str, flag } from '@/lib/form.ts';
import * as R from '@/lib/services/registry.ts';
import * as A from '@/lib/services/access.ts';
import * as E from '@/lib/services/student-erasure.ts';
import { emailAccessLink, outcomeMessage } from '@/lib/services/access-mail.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const createStudentAction: Act = async (_p, d) => run(async (u) => {
  const id = await R.createStudent(u.actor, {
    fullName: str(d, 'fullName'), birthDate: str(d, 'birthDate'), registration: str(d, 'registration'), classId: str(d, 'classId'),
  });
  return { redirectTo: `/alunos/${id}` };
});

export const updateStudentAction: Act = async (_p, d) => run(async (u) => {
  await R.updateStudent(u.actor, str(d, 'id'), {
    fullName: str(d, 'fullName'), birthDate: str(d, 'birthDate'), registration: str(d, 'registration'),
    status: str(d, 'status') as 'active' | 'inactive',
  });
  return { message: 'Dados salvos.', revalidate: ['/alunos', `/alunos/${str(d, 'id')}`] };
});

export const deleteStudentAction: Act = async (_p, d) => run(async (u) => {
  await E.deleteStudent(u.actor, str(d, 'id'), { confirmName: str(d, 'confirmName'), reason: str(d, 'reason') });
  return { redirectTo: '/alunos' };
});

export const enrollAction: Act = async (_p, d) => run(async (u) => {
  await R.enrollStudent(u.actor, str(d, 'id'), str(d, 'classId'));
  return { message: 'Turma atualizada.', revalidate: ['/alunos', `/alunos/${str(d, 'id')}`] };
});

export const addGuardianAction: Act = async (_p, d) => run(async (u) => {
  await R.addGuardian(u.actor, str(d, 'id'), {
    fullName: str(d, 'fullName'), email: str(d, 'email'), phone: str(d, 'phone'), relationship: str(d, 'relationship'),
    viewHealth: flag(d, 'viewHealth'), emergencyContact: flag(d, 'emergencyContact'),
  });
  return { message: 'Responsável vinculado.', revalidate: [`/alunos/${str(d, 'id')}`] };
});

export const updateLinkAction: Act = async (_p, d) => run(async (u) => {
  await R.updateGuardianLink(u.actor, str(d, 'id'), str(d, 'guardianId'), {
    relationship: str(d, 'relationship'), viewHealth: flag(d, 'viewHealth'), emergencyContact: flag(d, 'emergencyContact'),
  });
  return { message: 'Vínculo salvo.', revalidate: [`/alunos/${str(d, 'id')}`] };
});

export const removeLinkAction: Act = async (_p, d) => run(async (u) => {
  await R.removeGuardianLink(u.actor, str(d, 'id'), str(d, 'guardianId'));
  return { revalidate: [`/alunos/${str(d, 'id')}`] };
});

export const grantAccessAction: Act = async (_p, d) => run(async (u) => {
  const { link, userId } = await A.grantGuardianAccess(u.actor, str(d, 'guardianId'));
  const mail = await emailAccessLink(u.actor, userId, link);
  return { link, message: `Acesso liberado.${mail.sent ? ' ' : ''}${outcomeMessage(mail)}`, revalidate: [`/alunos/${str(d, 'id')}`] };
});
