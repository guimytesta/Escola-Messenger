import { currentUser } from '@/lib/session.ts';
import { openAttachment } from '@/lib/services/file-access.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

// Entrega de imagem. Só por aqui, depois de conferir o acesso; o arquivo nunca tem URL pública.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  const { id } = await params;
  try {
    const f = await openAttachment(user.actor, id);
    return new Response(new Uint8Array(f.data), {
      headers: {
        'content-type': f.mime,
        'content-length': String(f.size),
        'content-disposition': 'inline',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
        'cache-control': 'private, max-age=3600',
      },
    });
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ValidationError) return new Response('Arquivo não encontrado', { status: 404 });
    if (e instanceof ForbiddenError) return new Response('Sem acesso', { status: 403 });
    console.error('Falha ao entregar arquivo:', e);
    return new Response('Erro interno', { status: 500 });
  }
}
