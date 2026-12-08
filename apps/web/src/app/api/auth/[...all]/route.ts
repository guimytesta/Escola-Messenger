import { auth } from '@/lib/auth.ts';
import { env } from '@/lib/env.ts';

export const dynamic = 'force-dynamic';

// O Next entrega a URL sem o caminho base e com o host interno. O Better Auth precisa
// da URL pública (origem + caminho base) para rotear e gerar links corretos.
function handle(request: Request): Promise<Response> {
  const e = env();
  const inner = new URL(request.url);
  const publicUrl = `${e.publicOrigin}${e.basePath}${inner.pathname}${inner.search}`;
  return auth().handler(new Request(publicUrl, request));
}

export const GET = handle;
export const POST = handle;
