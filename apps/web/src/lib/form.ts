import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from './session.ts';
import type { CurrentUser } from './session.ts';
import { ForbiddenError, NotFoundError, ValidationError } from './services/context.ts';
import type { FormState } from './form-state.ts';

export const str = (d: FormData, k: string): string => String(d.get(k) ?? '').trim();
export const flag = (d: FormData, k: string): boolean => d.get(k) === 'on' || d.get(k) === 'true';
export const list = (d: FormData, k: string): string[] => d.getAll(k).map(String).filter(Boolean);

interface Outcome extends Omit<FormState, 'status'> {
  redirectTo?: string;
  revalidate?: string[];
}

// Executa uma ação de formulário: exige login, traduz erros de regra em mensagens
// e nunca devolve detalhes internos ao navegador.
export async function run(fn: (user: CurrentUser) => Promise<Outcome | void>): Promise<FormState> {
  const user = await requireUser();
  let outcome: Outcome | void;
  try {
    outcome = await fn(user);
  } catch (e) {
    if (e instanceof ValidationError) return { status: 'error', errors: e.messages };
    if (e instanceof ForbiddenError || e instanceof NotFoundError) return { status: 'error', errors: [e.message] };
    console.error('Falha em ação de formulário:', e);
    return { status: 'error', errors: ['Não foi possível concluir agora. Tente de novo em instantes.'] };
  }
  for (const path of outcome?.revalidate ?? []) revalidatePath(path);
  if (outcome?.redirectTo) redirect(outcome.redirectTo);
  return { status: 'ok', message: outcome?.message, link: outcome?.link };
}

// Lê os campos "tipo:id" do seletor de público.
export function parseAudiences(d: FormData, name = 'aud'): { kind: 'school' | 'level' | 'shift' | 'class' | 'student'; refId?: string }[] {
  return list(d, name).map((v) => {
    const [kind, id] = v.split(':');
    return { kind: kind as 'school' | 'level' | 'shift' | 'class' | 'student', refId: id || undefined };
  });
}
