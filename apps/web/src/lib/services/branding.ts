import { eq } from 'drizzle-orm';
import { ImageError, pngSize, sanitizeImage } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { newKey, storage } from '../storage.ts';
import { ValidationError, ensure } from './context.ts';
import type { Actor } from './context.ts';
import { env } from '../env.ts';

// Identidade visual da escola: logotipo (cabeçalho e login) e ícone do aplicativo (PWA).
// Os arquivos ficam no armazenamento de arquivos; a referência em school_settings.pwa. São públicos por natureza
// (o navegador busca o manifest e o ícone sem sessão), então não carregam nada além da imagem.
export type BrandKind = 'logo' | 'icon';
export interface BrandRef { key: string; mime: string; v: number }
export type Brand = Partial<Record<BrandKind, BrandRef>>;

export const MAX_BRAND_BYTES: Record<BrandKind, number> = { logo: 1024 * 1024, icon: 3 * 1024 * 1024 };
export const ICON_MIN = 512, ICON_MAX = 2048;

const isRef = (r: unknown): r is BrandRef => !!r && typeof (r as BrandRef).key === 'string' && typeof (r as BrandRef).mime === 'string';

export async function getBrand(): Promise<Brand> {
  const [row] = await db().select({ pwa: schema.schoolSettings.pwa }).from(schema.schoolSettings).where(eq(schema.schoolSettings.schoolId, env().schoolId));
  const pwa = (row?.pwa ?? {}) as Record<string, unknown>;
  const out: Brand = {};
  if (isRef(pwa.logo)) out.logo = pwa.logo;
  if (isRef(pwa.icon)) out.icon = pwa.icon;
  return out;
}

export async function readBrand(kind: BrandKind): Promise<{ data: Buffer; mime: string; v: number } | null> {
  const ref = (await getBrand())[kind];
  if (!ref) return null;
  try { return { data: await storage().get(ref.key), mime: ref.mime, v: ref.v }; } catch { return null; }
}

export function checkBrand(kind: BrandKind, bytes: Uint8Array): { mime: string; bytes: Uint8Array } {
  if (bytes.length > MAX_BRAND_BYTES[kind]) throw new ValidationError(`Arquivo grande demais (máximo de ${MAX_BRAND_BYTES[kind] / 1024 / 1024} MB).`);
  let clean;
  try { clean = sanitizeImage(bytes); } catch (e) {
    if (e instanceof ImageError) throw new ValidationError(e.message);
    throw e;
  }
  if (kind === 'icon') {
    if (clean.mime !== 'image/png') throw new ValidationError('O ícone do aplicativo precisa ser PNG.');
    const s = pngSize(clean.bytes);
    if (!s || s.width !== s.height) throw new ValidationError('O ícone precisa ser quadrado.');
    if (s.width < ICON_MIN || s.width > ICON_MAX) throw new ValidationError(`O ícone precisa ter entre ${ICON_MIN} e ${ICON_MAX} pixels de lado.`);
  }
  return clean;
}

async function save(actor: Actor, kind: BrandKind, ref: BrandRef | null, action: string) {
  const [row] = await db().select({ pwa: schema.schoolSettings.pwa }).from(schema.schoolSettings).where(eq(schema.schoolSettings.schoolId, actor.subject.schoolId));
  const cur = (row?.pwa ?? {}) as Record<string, unknown>;
  const next = { ...cur } as Record<string, unknown>;
  if (ref) next[kind] = ref; else delete next[kind];
  await db().transaction(async (t) => {
    await t.insert(schema.schoolSettings).values({ schoolId: actor.subject.schoolId, pwa: next })
      .onConflictDoUpdate({ target: schema.schoolSettings.schoolId, set: { pwa: next } });
    await audit({ actorUserId: actor.id, action, entityType: 'school_settings', entityId: actor.subject.schoolId, after: { kind }, ip: actor.ip }, t);
  });
  const old = cur[kind];
  if (isRef(old)) await storage().delete(old.key).catch(() => {});
}

export async function setBrand(actor: Actor, kind: BrandKind, bytes: Uint8Array) {
  ensure(actor, 'admin', 'settings');
  const clean = checkBrand(kind, bytes);
  const key = newKey();
  await storage().put(key, clean.bytes);
  try { await save(actor, kind, { key, mime: clean.mime, v: Date.now() }, 'settings.brand_updated'); }
  catch (e) { await storage().delete(key).catch(() => {}); throw e; }
}

export async function clearBrand(actor: Actor, kind: BrandKind) {
  ensure(actor, 'admin', 'settings');
  await save(actor, kind, null, 'settings.brand_removed');
}

// Chaves de arquivo que a limpeza de órfãos nunca pode apagar.
export async function brandKeys(): Promise<string[]> {
  const rows = await db().select({ pwa: schema.schoolSettings.pwa }).from(schema.schoolSettings);
  return rows.flatMap((r) => Object.values((r.pwa ?? {}) as Record<string, unknown>).filter(isRef).map((x) => x.key));
}
