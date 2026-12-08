import { cachedIcon, onColorOf } from '@/lib/pwa-icon.ts';
import { getTheme } from '@/lib/settings.ts';
import { readBrand } from '@/lib/services/branding.ts';

export const dynamic = 'force-dynamic';

const SIZES: Record<string, number> = { 'icon-192.png': 192, 'icon-512.png': 512, 'maskable-512.png': 512, 'apple-touch-icon.png': 180 };

// Ícones do aplicativo, gerados na cor principal da escola.
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const size = SIZES[file];
  if (!size) return new Response('Não encontrado', { status: 404 });
  // Ícone enviado pela escola (PNG quadrado); o "maskable" continua gerado, pois o corte do sistema pode mutilar a arte.
  if (file !== 'maskable-512.png') {
    const custom = await readBrand('icon');
    if (custom) return new Response(new Uint8Array(custom.data), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=300' } });
  }
  const theme = await getTheme();
  const bg = theme.light.primary;
  return new Response(new Uint8Array(cachedIcon(size, bg, onColorOf(bg))), {
    headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=300' },
  });
}
