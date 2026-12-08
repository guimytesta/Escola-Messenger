import { currentUser } from '@/lib/session.ts';
import { sameOrigin } from '@/lib/origin.ts';
import { pushEnabled, sendPush } from '@/lib/services/push.ts';
import { getSchool } from '@/lib/settings.ts';

export const dynamic = 'force-dynamic';

const recent = new Map<string, number[]>();

// Aviso de teste para os aparelhos da própria pessoa (texto fixo, sem conteúdo).
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user || user.twoFactor.pending) return Response.json({ error: 'Não autenticado.' }, { status: 401 });
  if (!pushEnabled()) return Response.json({ error: 'Avisos no celular não estão ativados nesta escola.' }, { status: 409 });
  const now = Date.now();
  const list = (recent.get(user.id) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= 3) return Response.json({ error: 'Aguarde um instante antes de testar de novo.' }, { status: 429 });
  recent.set(user.id, [...list, now]);
  const school = await getSchool();
  const r = await sendPush(user.id, { kind: 'message', title: school.name, body: 'Aviso de teste: está tudo certo!', url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/aplicativo` });
  return Response.json(r);
}
