import { currentUser } from '@/lib/session.ts';
import { sameOrigin } from '@/lib/origin.ts';
import { saveSubscription } from '@/lib/services/push.ts';
import { ForbiddenError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado.' }, { status: 401 });
  if (user.twoFactor.pending) return Response.json({ error: 'Ative a verificação em duas etapas.' }, { status: 403 });
  try {
    const body = await req.json() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    await saveSubscription(user.actor, {
      endpoint: String(body.endpoint ?? ''), keys: { p256dh: String(body.keys?.p256dh ?? ''), auth: String(body.keys?.auth ?? '') },
      userAgent: req.headers.get('user-agent') ?? undefined,
    });
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    if (e instanceof ValidationError) return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof ForbiddenError) return Response.json({ error: e.message }, { status: 403 });
    if (e instanceof SyntaxError) return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
    console.error('Falha ao salvar inscrição de push:', e);
    return Response.json({ error: 'Erro interno.' }, { status: 500 });
  }
}
