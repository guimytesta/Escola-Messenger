import { currentUser } from '@/lib/session.ts';
import { exportXlsx } from '@/lib/services/consent.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

// Planilha das respostas (Excel). Só a gestão e só depois de encerrada; sem acesso, 404.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  const { id } = await params;
  try {
    const { file, name } = await exportXlsx(user.actor, id);
    return new Response(new Uint8Array(file), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${name}"`,
        'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof ValidationError) return new Response(err.messages.join(' '), { status: 409 });
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return new Response('Autorização não encontrada', { status: 404 });
    console.error('Falha ao exportar autorização:', err);
    return new Response('Não foi possível exportar agora.', { status: 500 });
  }
}
