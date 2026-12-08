import { currentUser } from '@/lib/session.ts';
import { sameOrigin } from '@/lib/origin.ts';
import { MAX_BRAND_BYTES, clearBrand, setBrand } from '@/lib/services/branding.ts';
import type { BrandKind } from '@/lib/services/branding.ts';
import { ForbiddenError, ValidationError } from '@/lib/services/context.ts';

export const dynamic = 'force-dynamic';

// Envia (multipart: kind + file) ou remove (kind + remove=1) o logotipo ou o ícone da escola. Só quem administra as configurações.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Origem não permitida.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado.' }, { status: 401 });
  if (user.twoFactor.pending) return Response.json({ error: 'Ative a verificação em duas etapas.' }, { status: 403 });
  const len = Number(req.headers.get('content-length'));
  if (!Number.isFinite(len) || len <= 0) return Response.json({ error: 'Tamanho do envio não informado.' }, { status: 411 });
  if (len > MAX_BRAND_BYTES.icon + 64 * 1024) return Response.json({ error: 'Arquivo grande demais.' }, { status: 413 });
  try {
    const form = await req.formData();
    const kind = String(form.get('kind'));
    if (kind !== 'logo' && kind !== 'icon') return Response.json({ error: 'Tipo inválido.' }, { status: 400 });
    if (form.get('remove') === '1') { await clearBrand(user.actor, kind as BrandKind); return Response.json({ ok: true }); }
    const file = form.get('file');
    if (!(file instanceof File)) return Response.json({ error: 'Envie uma imagem.' }, { status: 400 });
    await setBrand(user.actor, kind as BrandKind, new Uint8Array(await file.arrayBuffer()));
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof ValidationError) return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof ForbiddenError) return Response.json({ error: e.message }, { status: 403 });
    console.error('Falha na identidade visual:', e);
    return Response.json({ error: 'Não foi possível salvar agora. Tente de novo.' }, { status: 500 });
  }
}
