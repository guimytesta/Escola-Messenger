import { buildThemeCss } from '@escola/theme';
import { getTheme } from '@/lib/settings.ts';

export const dynamic = 'force-dynamic';

// CSS com os design tokens da escola (white-label).
export async function GET() {
  const css = buildThemeCss(await getTheme());
  return new Response(css, {
    headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-cache' },
  });
}
