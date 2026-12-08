import type { Metadata } from 'next';
import { requirePermission } from '@/lib/session.ts';
import { getTheme } from '@/lib/settings.ts';
import { getBrand } from '@/lib/services/branding.ts';
import { BrandForm } from '../identidade/brand-form.tsx';
import { ThemeForm } from './theme-form.tsx';

export const metadata: Metadata = { title: 'Aparência' };
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default async function ThemePage() {
  await requirePermission('admin', 'settings');
  const [theme, brand] = await Promise.all([getTheme(), getBrand()]);
  return (
    <>
      <h1>Aparência</h1>
      <p className="mt-1 text-muted">Cores, logotipo e ícone da escola. Valem para todos os usuários.</p>

      <h2 className="mt-6 text-lg font-semibold">Logotipo e ícone</h2>
      <p className="mt-1 text-sm text-muted">A imagem fica pública (aparece na tela de entrada e no ícone do aplicativo). Não envie nada que não possa ser visto por qualquer pessoa.</p>
      <BrandForm kind="logo" title="Logotipo" help="Aparece no cabeçalho e na tela de entrada. JPEG, PNG ou WebP, até 1 MB; PNG com fundo transparente funciona."
        current={brand.logo ? `${BASE}/brand/logo?v=${brand.logo.v}` : null} />
      <BrandForm kind="icon" title="Ícone do aplicativo" help="Usado ao instalar no celular. PNG quadrado de 512 a 2048 pixels de lado, até 3 MB. Sem ele, o sistema gera um ícone na cor da escola."
        current={brand.icon ? `${BASE}/pwa/icon-192.png?v=${brand.icon.v}` : null} />

      <h2 className="mt-8 text-lg font-semibold">Cores</h2>
      <p className="mt-1 text-sm text-muted">O sistema só aceita combinações legíveis (contraste WCAG AA).</p>
      <ThemeForm initial={theme} />
    </>
  );
}
