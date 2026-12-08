import { currentUser } from '@/lib/session.ts';
import { sameOrigin } from '@/lib/origin.ts';
import { removeSubscription } from '@/lib/services/push.ts';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ ok: true }); // já saiu: nada a remover
  try {
    const body = await req.json() as { endpoint?: string };
    await removeSubscription(user.actor, String(body.endpoint ?? ''));
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
}
