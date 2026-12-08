import { currentUser } from '@/lib/session.ts';
import { sameOrigin } from '@/lib/origin.ts';
import { registerToken, removeToken } from '@/lib/services/native-push.ts';
import { ForbiddenError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

// Registro do token de push do aplicativo (iPhone/Android). Só com sessão aberta e a partir da própria origem.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado.' }, { status: 401 });
  if (user.twoFactor.pending) return Response.json({ error: 'Ative a verificação em duas etapas.' }, { status: 403 });
  try {
    const body = await req.json() as { platform?: string; token?: string; appId?: string };
    await registerToken(user.actor, { platform: String(body.platform ?? ''), token: String(body.token ?? ''), appId: String(body.appId ?? '') });
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    if (e instanceof ValidationError) return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof ForbiddenError) return Response.json({ error: e.message }, { status: 403 });
    if (e instanceof SyntaxError) return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
    console.error('Falha ao salvar token de push nativo:', e);
    return Response.json({ error: 'Erro interno.' }, { status: 500 });
  }
}

// Ao sair da conta, o aparelho deixa de receber os avisos dela.
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ ok: true });
  try {
    const body = await req.json() as { token?: string };
    await removeToken(user.actor, String(body.token ?? ''));
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
}
