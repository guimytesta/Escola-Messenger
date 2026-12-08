import { buildIcs, icsFileName } from '@escola/core';
import { currentUser } from '@/lib/session.ts';
import { getEvent } from '@/lib/services/communication.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

// Evento para a agenda pessoal (.ics). Só quem pode ver o evento no calendário da escola; sem acesso, 404.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  const { id } = await params;
  try {
    const e = await getEvent(user.actor, id);
    if (!e) return new Response('Evento não encontrado', { status: 404 });
    return new Response(buildIcs(e), {
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `attachment; filename="${icsFileName(e.title)}"`,
        'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError || err instanceof ForbiddenError) return new Response('Evento não encontrado', { status: 404 });
    console.error('Falha ao exportar evento:', err);
    return new Response('Não foi possível exportar agora.', { status: 500 });
  }
}
