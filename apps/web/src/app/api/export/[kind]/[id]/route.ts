import { currentUser } from '@/lib/session.ts';
import { exportGuardian, exportStudent } from '@/lib/services/data-export.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

// Exportação de dados de um titular (aluno ou responsável) em JSON, para a administração da escola.
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  if (user.twoFactor.pending) return new Response('Ative a verificação em duas etapas.', { status: 403 });
  const { kind, id } = await params;
  try {
    if (kind !== 'aluno' && kind !== 'responsavel') return new Response('Não encontrado', { status: 404 });
    const data = kind === 'aluno' ? await exportStudent(user.actor, id) : await exportGuardian(user.actor, id);
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="exportacao-${kind}-${stamp}.json"`,
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Sem permissão', { status: 403 });
    if (e instanceof NotFoundError || e instanceof ValidationError) return new Response('Não encontrado', { status: 404 });
    console.error('Falha na exportação:', e);
    return new Response('Não foi possível exportar agora.', { status: 500 });
  }
}
