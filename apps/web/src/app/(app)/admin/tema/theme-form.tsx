'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { RADII, onColor, validateTheme } from '@escola/theme';
import type { Palette, RadiusKey, ThemeConfig } from '@escola/theme';
import { saveTheme } from './actions.ts';
import type { SaveState } from './actions.ts';

const COLOR_LABELS: Record<keyof Palette, string> = {
  primary: 'Cor principal', secondary: 'Cor secundária', background: 'Fundo',
  surface: 'Cartões', text: 'Texto',
};
const RADIUS_LABELS: Record<RadiusKey, string> = { none: 'Retos', sm: 'Pouco arredondados', md: 'Arredondados', lg: 'Bem arredondados' };
const MODE_LABELS = { auto: 'Automático (segue o aparelho)', light: 'Sempre claro', dark: 'Sempre escuro' } as const;

function Preview({ palette, radius, title }: { palette: Palette; radius: RadiusKey; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Aplicado via CSSOM: a política de segurança (CSP) não permite estilos em linha no HTML.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ok = (v: string) => /^#[0-9a-f]{6}$/i.test(v);
    const set = (name: string, value: string) => el.style.setProperty(name, value);
    if (Object.values(palette).every(ok)) {
      set('--color-primary', palette.primary); set('--color-on-primary', onColor(palette.primary));
      set('--color-secondary', palette.secondary); set('--color-on-secondary', onColor(palette.secondary));
      set('--color-background', palette.background); set('--color-surface', palette.surface);
      set('--color-text', palette.text);
      set('--color-line', `color-mix(in srgb, ${palette.text} 18%, transparent)`);
      set('--color-muted', `color-mix(in srgb, ${palette.text} 72%, ${palette.background})`);
    }
    set('--radius', RADII[radius]);
  }, [palette, radius]);

  return (
    <div ref={ref} className="rounded-token border border-line bg-background p-3 text-text">
      <p className="text-sm font-semibold">{title}</p>
      <div className="card mt-2">
        <p>Recado da turma</p>
        <p className="text-sm text-muted">Amanhã teremos aula de música.</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <span className="btn">Botão principal</span>
        <span className="inline-flex min-h-11 items-center rounded-token bg-secondary px-4 font-medium text-on-secondary">Secundário</span>
      </div>
    </div>
  );
}

export function ThemeForm({ initial }: { initial: ThemeConfig }) {
  const [theme, setTheme] = useState<ThemeConfig>(initial);
  const [state, action, pending] = useActionState<SaveState, FormData>(saveTheme, { status: 'idle', errors: [] });
  const [dirty, setDirty] = useState(false);

  const liveErrors = validateTheme(theme);
  const errors = dirty ? liveErrors : state.errors.length ? state.errors : liveErrors;

  function setColor(mode: 'light' | 'dark', key: keyof Palette, value: string) {
    setDirty(true);
    setTheme((t) => ({ ...t, [mode]: { ...t[mode], [key]: value } }));
  }

  return (
    <form action={(data) => { setDirty(false); action(data); }} className="mt-6 flex flex-col gap-6">
      {(['light', 'dark'] as const).map((mode) => (
        <fieldset key={mode} className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">{mode === 'light' ? 'Tema claro' : 'Tema escuro'}</legend>
          <div className="flex flex-col gap-2">
            {(Object.keys(COLOR_LABELS) as (keyof Palette)[]).map((key) => (
              <label key={key} className="flex min-h-11 items-center justify-between gap-3">
                <span>{COLOR_LABELS[key]}</span>
                <span className="flex items-center gap-2">
                  <code className="text-sm text-muted">{theme[mode][key]}</code>
                  <input
                    type="color" name={`${mode}.${key}`} value={theme[mode][key]}
                    onChange={(e) => setColor(mode, key, e.target.value)}
                    className="h-11 w-14 rounded-token border border-line bg-background"
                  />
                </span>
              </label>
            ))}
          </div>
          <Preview palette={theme[mode]} radius={theme.radius} title="Prévia" />
        </fieldset>
      ))}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="font-medium">Cantos</span>
          <select
            name="radius" className="field" value={theme.radius}
            onChange={(e) => { setDirty(true); setTheme((t) => ({ ...t, radius: e.target.value as RadiusKey })); }}
          >
            {(Object.keys(RADII) as RadiusKey[]).map((k) => <option key={k} value={k}>{RADIUS_LABELS[k]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">Tema</span>
          <select
            name="mode" className="field" value={theme.mode}
            onChange={(e) => { setDirty(true); setTheme((t) => ({ ...t, mode: e.target.value as ThemeConfig['mode'] })); }}
          >
            {(Object.keys(MODE_LABELS) as (keyof typeof MODE_LABELS)[]).map((k) => <option key={k} value={k}>{MODE_LABELS[k]}</option>)}
          </select>
        </label>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="alert">
          <p>Corrija antes de salvar:</p>
          <ul className="mt-1 list-disc pl-5 font-normal">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {!dirty && state.status === 'saved' && <p role="status" className="alert">Aparência salva.</p>}

      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn" disabled={pending || liveErrors.length > 0}>
          {pending ? 'Salvando…' : 'Salvar'}
        </button>
        <button
          type="button" className="btn-ghost" disabled={pending || !dirty}
          onClick={() => { setTheme(initial); setDirty(false); }}
        >
          Desfazer alterações
        </button>
      </div>
    </form>
  );
}
