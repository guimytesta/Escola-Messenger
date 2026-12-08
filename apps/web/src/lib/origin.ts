import { env } from './env.ts';

// Proteção contra requisições de outros sites (CSRF) nas rotas que alteram dados com cookie de sessão.
// Navegadores sempre enviam Origin em POST de fetch/formulário.
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  return origin !== null && origin === env().publicOrigin;
}
