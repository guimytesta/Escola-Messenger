'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { eq } from 'drizzle-orm';
import { validateTheme } from '@escola/theme';
import type { Palette, ThemeConfig } from '@escola/theme';
import { audit, clientIp } from '@/lib/audit.ts';
import { db, schema } from '@/lib/db.ts';
import { env } from '@/lib/env.ts';
import { requirePermission } from '@/lib/session.ts';
import { getTheme } from '@/lib/settings.ts';

export interface SaveState { status: 'idle' | 'saved' | 'error'; errors: string[] }

const KEYS = ['primary', 'secondary', 'background', 'surface', 'text'] as const;

function palette(data: FormData, mode: 'light' | 'dark'): Palette {
  const p = {} as Record<(typeof KEYS)[number], string>;
  for (const k of KEYS) p[k] = String(data.get(`${mode}.${k}`) ?? '').trim().toLowerCase();
  return p;
}

export async function saveTheme(_prev: SaveState, data: FormData): Promise<SaveState> {
  const user = await requirePermission('admin', 'settings');
  const before = await getTheme();
  const theme = {
    light: palette(data, 'light'),
    dark: palette(data, 'dark'),
    font: before.font, // outras fontes entram quando os arquivos forem empacotados
    radius: String(data.get('radius') ?? ''),
    mode: String(data.get('mode') ?? ''),
  } as ThemeConfig;

  const errors = validateTheme(theme);
  if (errors.length) return { status: 'error', errors };

  try {
    const { schoolId } = env();
    await db().insert(schema.schoolSettings).values({ schoolId, theme })
      .onConflictDoUpdate({ target: schema.schoolSettings.schoolId, set: { theme } });
    await audit({
      actorUserId: user.id, action: 'settings.theme_updated', entityType: 'school_settings',
      entityId: schoolId, before, after: theme, ip: clientIp(await headers()),
    });
  } catch {
    return { status: 'error', errors: ['Não foi possível salvar agora. Tente de novo em instantes.'] };
  }
  revalidatePath('/', 'layout');
  return { status: 'saved', errors: [] };
}
