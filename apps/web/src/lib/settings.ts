import { cache } from 'react';
import { eq } from 'drizzle-orm';
import { DEFAULT_THEME, isLegacyDefault, validateTheme } from '@escola/theme';
import type { ThemeConfig } from '@escola/theme';
import { db, schema } from './db.ts';
import { env } from './env.ts';

export const getSchool = cache(async () => {
  const rows = await db().select({ name: schema.schools.name }).from(schema.schools)
    .where(eq(schema.schools.id, env().schoolId));
  const school = rows[0];
  if (!school) throw new Error('Escola não encontrada: confira SCHOOL_ID e rode o bootstrap.');
  return school;
});

// Tema salvo da escola; se ausente ou inválido, o padrão.
export const getTheme = cache(async (): Promise<ThemeConfig> => {
  const rows = await db().select({ theme: schema.schoolSettings.theme }).from(schema.schoolSettings)
    .where(eq(schema.schoolSettings.schoolId, env().schoolId));
  const saved = rows[0]?.theme as Partial<ThemeConfig> | undefined;
  if (!saved || !saved.light || !saved.dark) return DEFAULT_THEME;
  const theme = (isLegacyDefault(saved) ? { ...DEFAULT_THEME, radius: saved.radius ?? DEFAULT_THEME.radius, mode: saved.mode ?? DEFAULT_THEME.mode } : { ...DEFAULT_THEME, ...saved }) as ThemeConfig;
  return validateTheme(theme).length === 0 ? theme : DEFAULT_THEME;
});
