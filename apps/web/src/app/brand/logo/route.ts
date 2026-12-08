import { readBrand } from '@/lib/services/branding.ts';

export const dynamic = 'force-dynamic';

// Logotipo da escola (público: aparece no login e no cabeçalho).
export async function GET() {
  const b = await readBrand('logo');
  if (!b) return new Response('Não encontrado', { status: 404 });
  return new Response(new Uint8Array(b.data), {
    headers: { 'content-type': b.mime, 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" },
  });
}
