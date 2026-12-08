import { currentUser } from '@/lib/session.ts';
import { listMessages } from '@/lib/services/chat.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

const num = (v: string | null): number | undefined => {
  if (v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  try {
    const messages = await listMessages(user.actor, id, { after: num(q.get('after')), before: num(q.get('before')), limit: num(q.get('limit')) });
    return Response.json({ messages }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof NotFoundError) return Response.json({ error: e.message }, { status: 404 });
    if (e instanceof ForbiddenError) return Response.json({ error: e.message }, { status: 403 });
    if (e instanceof ValidationError) return Response.json({ error: e.message }, { status: 400 });
    console.error('Falha ao listar mensagens:', e);
    return Response.json({ error: 'Erro interno' }, { status: 500 });
  }
}
