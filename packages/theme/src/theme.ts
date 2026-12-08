// Design tokens white-label: validação (WCAG) e geração de CSS. Sem dependências.
export const FONT_STACKS = {
  // Padrão do produto: Inter (texto) e Bricolage Grotesque (títulos), empacotadas no app (licença OFL).
  brand: 'var(--f-body, Inter), system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  humanist: '"Source Sans 3", "Segoe UI", system-ui, sans-serif',
  geometric: 'Inter, "Segoe UI", system-ui, sans-serif',
  serif: 'Merriweather, Georgia, "Times New Roman", serif',
} as const;
export type FontKey = keyof typeof FONT_STACKS;
export const DISPLAY_STACKS: Record<FontKey, string> = {
  brand: 'var(--f-display, "Bricolage Grotesque"), var(--f-body, Inter), system-ui, sans-serif',
  system: FONT_STACKS.system, humanist: FONT_STACKS.humanist, geometric: FONT_STACKS.geometric, serif: FONT_STACKS.serif,
};

export const RADII = { none: '0', sm: '0.25rem', md: '0.5rem', lg: '0.875rem' } as const;
export type RadiusKey = keyof typeof RADII;

export interface Palette {
  primary: string; secondary: string; background: string; surface: string; text: string;
}
export interface ThemeConfig {
  light: Palette; dark: Palette; font: FontKey; radius: RadiusKey; mode: 'light' | 'dark' | 'auto';
}

export const DEFAULT_THEME: ThemeConfig = {
  light: { primary: '#1c1a17', secondary: '#4a5568', background: '#f6f1e9', surface: '#fffdf9', text: '#1c1a17' },
  dark: { primary: '#f3eee4', secondary: '#a0aec0', background: '#16140f', surface: '#201d17', text: '#f3eee4' },
  font: 'brand', radius: 'lg', mode: 'auto',
};

// Padrão anterior (azul, fonte do aparelho): instalações que nunca personalizaram passam a usar o padrão atual.
export const LEGACY_DEFAULT = {
  light: { primary: '#1d4e89', secondary: '#4a5568', background: '#f6f1e9', surface: '#fffdf9', text: '#1c1a17' },
  dark: { primary: '#7fb2f0', secondary: '#a0aec0', background: '#16140f', surface: '#201d17', text: '#f3eee4' },
};
export function isLegacyDefault(t: Partial<ThemeConfig>): boolean {
  return JSON.stringify(t.light) === JSON.stringify(LEGACY_DEFAULT.light) && JSON.stringify(t.dark) === JSON.stringify(LEGACY_DEFAULT.dark);
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
// Cor de texto (branco ou quase preto) com melhor contraste sobre o fundo.
export function onColor(bg: string): string {
  return contrast(bg, '#ffffff') >= contrast(bg, '#111111') ? '#ffffff' : '#111111';
}

const MIN = 4.5; // WCAG AA, texto normal

export function validateTheme(t: ThemeConfig): string[] {
  const errors: string[] = [];
  if (!(t.font in FONT_STACKS)) errors.push(`fonte inválida: ${t.font}`);
  if (!(t.radius in RADII)) errors.push(`raio inválido: ${t.radius}`);
  if (!['light', 'dark', 'auto'].includes(t.mode)) errors.push(`modo inválido: ${t.mode}`);
  for (const key of ['light', 'dark'] as const) {
    const p = t[key];
    const mode = key === 'light' ? 'Tema claro' : 'Tema escuro';
    for (const [k, v] of Object.entries(p)) {
      if (!HEX.test(v)) errors.push(`${mode}, ${k}: cor inválida (${v}); use #RRGGBB`);
    }
    if (Object.values(p).some((v) => !HEX.test(v))) continue;
    if (contrast(p.text, p.background) < MIN) errors.push(`${mode}: texto sobre fundo abaixo de ${MIN}:1`);
    if (contrast(p.text, p.surface) < MIN) errors.push(`${mode}: texto sobre superfície abaixo de ${MIN}:1`);
    if (contrast(p.primary, onColor(p.primary)) < MIN) errors.push(`${mode}: cor primária sem contraste suficiente para texto`);
    if (contrast(p.secondary, onColor(p.secondary)) < MIN) errors.push(`${mode}: cor secundária sem contraste suficiente para texto`);
  }
  return errors;
}

function vars(p: Palette): string {
  return [
    `--color-primary:${p.primary}`, `--color-on-primary:${onColor(p.primary)}`,
    `--color-secondary:${p.secondary}`, `--color-on-secondary:${onColor(p.secondary)}`,
    `--color-background:${p.background}`, `--color-surface:${p.surface}`, `--color-text:${p.text}`,
  ].join(';');
}

export function buildThemeCss(t: ThemeConfig): string {
  const errors = validateTheme(t);
  if (errors.length) throw new Error(`Tema inválido: ${errors.join('; ')}`);
  return [
    `:root{${vars(t.light)};--font-body:${FONT_STACKS[t.font]};--font-display:${DISPLAY_STACKS[t.font]};--radius:${RADII[t.radius]};color-scheme:light}`,
    `:root[data-theme="dark"]{${vars(t.dark)};color-scheme:dark}`,
    `@media (prefers-color-scheme:dark){:root[data-theme="auto"]{${vars(t.dark)};color-scheme:dark}}`,
  ].join('\n');
}
