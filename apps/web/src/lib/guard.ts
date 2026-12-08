import { forbidden, notFound } from 'next/navigation';
import { ForbiddenError, NotFoundError, ValidationError } from './services/context.ts';

// Para páginas: traduz erros de serviço em 403 / 404.
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ForbiddenError) forbidden();
    if (e instanceof NotFoundError || e instanceof ValidationError) notFound();
    throw e;
  }
}
