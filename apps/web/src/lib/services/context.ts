import { can } from '@escola/core';
import type { Action, Matrix, Resource, Subject, Target } from '@escola/core';

// Quem executa a operação. As permissões são conferidas dentro dos serviços,
// então páginas, ações e testes passam pela mesma regra.
export interface Actor {
  id: string;
  subject: Subject;
  matrix: Matrix;
  ip?: string | null;
}

export class ForbiddenError extends Error {
  constructor(message = 'Seu perfil não tem permissão para esta operação.') { super(message); }
}
export class NotFoundError extends Error {
  constructor(message = 'Registro não encontrado.') { super(message); }
}
export class ValidationError extends Error {
  readonly messages: string[];
  constructor(messages: string | string[]) {
    const list = Array.isArray(messages) ? messages : [messages];
    super(list.join('; '));
    this.messages = list;
  }
}

export function allowed(actor: Actor, action: Action, resource: Resource, target?: Omit<Target, 'schoolId'>): boolean {
  return can(actor.subject, action, resource, { schoolId: actor.subject.schoolId, ...target }, { matrix: actor.matrix });
}

export function ensure(actor: Actor, action: Action, resource: Resource, target?: Omit<Target, 'schoolId'>): void {
  if (!allowed(actor, action, resource, target)) throw new ForbiddenError();
}

// Traduz violações de restrição do PostgreSQL em mensagens para o usuário.
const CONSTRAINTS: Record<string, string> = {
  students_registration_uq: 'Já existe um aluno com esta matrícula.',
  classes_school_id_name_school_year_key: 'Já existe uma turma com este nome neste ano letivo.',
  education_levels_school_id_name_key: 'Já existe um nível de ensino com este nome.',
  shifts_school_id_name_key: 'Já existe um turno com este nome.',
  class_students_student_id_school_year_key: 'O aluno já está em uma turma neste ano letivo.',
  guardians_email_uq: 'Já existe um responsável com este e-mail.',
  users_school_email_uq: 'Já existe um usuário com este e-mail.',
};

export function translateDbError(e: unknown): never {
  const err = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string; message?: string } };
  const code = err.cause?.code ?? err.code;
  const constraint = err.cause?.constraint ?? err.constraint;
  if (code === '23505' && constraint && CONSTRAINTS[constraint]) throw new ValidationError(CONSTRAINTS[constraint]);
  if (code === 'P0001' && /público inválido/.test(err.cause?.message ?? '')) throw new ValidationError('Um dos públicos escolhidos não existe mais. Atualize a página.');
  const raw = err.cause?.message ?? '';
  if (code === 'P0001' && /presença não registrada/.test(raw)) throw new ValidationError('O aluno precisa estar com a presença registrada hoje para este registro.');
  if (code === 'P0001' && /presença com registros do dia/.test(raw)) throw new ValidationError('Já há registros do dia para este aluno: só a coordenação desfaz a presença, com justificativa.');
  if (code === 'P0001' && /sem exemplar disponível/.test(raw)) throw new ValidationError('Não há exemplar disponível deste livro.');
  if (code === 'P0001' && /livro inativo/.test(raw)) throw new ValidationError('Este livro está inativo.');
  if (code === '23514') throw new ValidationError('Algum valor informado não é aceito. Confira os campos.');
  throw e;
}

export const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function requireUuid(v: string, what: string): string {
  if (!UUID.test(v)) throw new ValidationError(`${what} inválido.`);
  return v;
}
