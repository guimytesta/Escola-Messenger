import { currentUser } from '@/lib/session.ts';
import { sameOrigin } from '@/lib/origin.ts';
import { saveUpload, purgeOrphans } from '@/lib/services/files.ts';
import { ForbiddenError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

const MAX_REQUEST = 6 * 1024 * 1024; // 5 MB de imagem mais o envelope do formulário
let lastPurge = 0;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado.' }, { status: 401 });
  if (user.twoFactor.pending) return Response.json({ error: 'Ative a verificação em duas etapas.' }, { status: 403 });

  const len = Number(req.headers.get('content-length'));
  if (!Number.isFinite(len) || len <= 0) return Response.json({ error: 'Tamanho do envio não informado.' }, { status: 411 });
  if (len > MAX_REQUEST) return Response.json({ error: 'Imagem grande demais (máximo de 5 MB).' }, { status: 413 });

  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return Response.json({ error: 'Envie uma imagem.' }, { status: 400 });
    const saved = await saveUpload(user.actor, new Uint8Array(await file.arrayBuffer()));
    // Limpeza oportunista (no máximo 1 vez por hora por processo) até existir o worker.
    if (Date.now() - lastPurge > 3600_000) { lastPurge = Date.now(); void purgeOrphans().catch((e) => console.error('Falha na limpeza de anexos:', e)); }
    return Response.json(saved, { status: 201 });
  } catch (e) {
    if (e instanceof ValidationError) return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof ForbiddenError) return Response.json({ error: e.message }, { status: 403 });
    console.error('Falha no envio de imagem:', e);
    return Response.json({ error: 'Não foi possível enviar agora. Tente de novo.' }, { status: 500 });
  }
}
