import { getSchool, getTheme } from '@/lib/settings.ts';
import { getBrand } from '@/lib/services/branding.ts';

export const dynamic = 'force-dynamic';

// Manifest da PWA gerado das configurações da escola (nome e cores). Público: o navegador o busca sem sessão.
export async function GET() {
  const [school, theme, brand] = await Promise.all([getSchool(), getTheme(), getBrand()]);
  const v = brand.icon ? `?v=${brand.icon.v}` : '';
  const bp = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  // Sem barra final: o Next serve a tela inicial em /messenger (não /messenger/), e ela precisa estar dentro do escopo.
  const root = bp || '/';
  const light = theme.light;
  const manifest = {
    name: school.name,
    short_name: school.name.length <= 12 ? school.name : school.name.slice(0, 12).trim(),
    description: `Comunicação entre a escola e as famílias · ${school.name}`,
    id: root,
    start_url: root,
    scope: root,
    display: 'standalone',
    orientation: 'portrait',
    lang: 'pt-BR',
    background_color: light.background,
    theme_color: light.primary,
    icons: [
      { src: `${bp}/pwa/icon-192.png${v}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${bp}/pwa/icon-512.png${v}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${bp}/pwa/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=300' },
  });
}
