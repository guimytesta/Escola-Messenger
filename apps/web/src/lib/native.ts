'use client';

// Ponte entre o sistema web e os plugins nativos do aplicativo das lojas (Capacitor). Nada daqui roda no navegador
// comum: tudo é protegido por isNative(), então o site continua funcionando igual em qualquer navegador.
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const isNative = (): boolean => { try { return Capacitor.isNativePlatform(); } catch { return false; } };
export const nativePlatform = (): 'ios' | 'android' => (Capacitor.getPlatform() === 'ios' ? 'ios' : 'android');

// ---- plugins (cada um só é criado quando usado)
interface PushPlugin {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  unregister(): Promise<void>;
  createChannel(c: { id: string; name: string; description?: string; importance: number; visibility?: number; vibration?: boolean }): Promise<void>;
  removeAllDeliveredNotifications(): Promise<void>;
  addListener(ev: 'registration', fn: (t: { value: string }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'registrationError', fn: (e: { error: string }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'pushNotificationActionPerformed', fn: (n: { notification: { data?: Record<string, unknown> } }) => void): Promise<PluginListenerHandle>;
}
interface CameraPlugin { getPhoto(o: Record<string, unknown>): Promise<{ base64String?: string; format?: string }> }
interface AppPlugin {
  getInfo(): Promise<{ id: string; name: string; version: string }>;
  addListener(ev: 'appStateChange', fn: (s: { isActive: boolean }) => void): Promise<PluginListenerHandle>;
}
interface PrefsPlugin { get(o: { key: string }): Promise<{ value: string | null }>; set(o: { key: string; value: string }): Promise<void>; remove(o: { key: string }): Promise<void> }
interface FsPlugin { writeFile(o: { path: string; data: string; directory: string }): Promise<{ uri: string }> }
interface SharePlugin { share(o: { title?: string; dialogTitle?: string; files?: string[] }): Promise<unknown> }
interface BioPlugin {
  checkBiometry(): Promise<{ isAvailable: boolean; biometryType: number; deviceIsSecure: boolean }>;
  authenticate(o: Record<string, unknown>): Promise<void>;
}

const cache = new Map<string, unknown>();
function plugin<T>(name: string): T {
  if (!cache.has(name)) cache.set(name, registerPlugin<T>(name));
  return cache.get(name) as T;
}
const Push = () => plugin<PushPlugin>('PushNotifications');
const Camera = () => plugin<CameraPlugin>('Camera');
const AppP = () => plugin<AppPlugin>('App');
const Prefs = () => plugin<PrefsPlugin>('Preferences');
const Fs = () => plugin<FsPlugin>('Filesystem');
const Share = () => plugin<SharePlugin>('Share');
const Bio = () => plugin<BioPlugin>('BiometricAuthNative');

// ---- caminho de destino de um aviso: só caminho do próprio aplicativo (nunca outro endereço)
export function safeAppPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  if (!/^\/[A-Za-z0-9/_\-.]*(\?[A-Za-z0-9=&_\-.%]*)?$/.test(raw) || raw.startsWith('//') || raw.includes('..')) return null;
  return raw;
}

// ---- preferências guardadas no aparelho (não no navegador: sobrevivem a limpezas do WebView)
const store = {
  get: async (key: string) => (await Prefs().get({ key })).value,
  set: (key: string, value: string) => Prefs().set({ key, value }),
  remove: (key: string) => Prefs().remove({ key }),
};
const K_TOKEN = 'push_token', K_BIO = 'bio_lock';

// ---- evita travar o aplicativo enquanto a câmera, o compartilhamento ou uma permissão estão abertos
let paused = 0;
export const lockPaused = () => paused > 0;
export async function withoutLock<T>(fn: () => Promise<T>): Promise<T> {
  paused++;
  try { return await fn(); } finally { setTimeout(() => { paused--; }, 1500); }
}

// ------------------------------------------------------------------------------------ avisos (push)

export type PushPermission = 'granted' | 'denied' | 'prompt';
const toPerm = (s: string): PushPermission => (s === 'granted' ? 'granted' : s === 'denied' ? 'denied' : 'prompt');

export async function pushPermission(): Promise<PushPermission> {
  try { return toPerm((await Push().checkPermissions()).receive); } catch { return 'prompt'; }
}

async function sendToken(token: string): Promise<boolean> {
  const info = await AppP().getInfo();
  const r = await fetch(`${BASE}/api/push/native`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ platform: nativePlatform(), token, appId: info.id }),
  });
  if (r.ok) await store.set(K_TOKEN, token);
  return r.ok;
}

async function fetchDeviceToken(): Promise<string> {
  if (nativePlatform() === 'android') {
    await Push().createChannel({ id: 'avisos', name: 'Avisos da escola', description: 'Recados, mensagens e comunicados da escola', importance: 4, visibility: 0, vibration: true }).catch(() => { /* já existe */ });
  }
  return new Promise<string>((resolve, reject) => {
    const handles: PluginListenerHandle[] = [];
    const done = (fn: () => void) => { handles.forEach((h) => void h.remove()); clearTimeout(timer); fn(); };
    const timer = setTimeout(() => done(() => reject(new Error('O aparelho não respondeu. Tente de novo.'))), 20_000);
    void Push().addListener('registration', (t) => done(() => resolve(t.value))).then((h) => handles.push(h));
    void Push().addListener('registrationError', (e) => done(() => reject(new Error(e.error || 'Não foi possível ativar os avisos.')))).then((h) => handles.push(h));
    Push().register().catch((e: unknown) => done(() => reject(e instanceof Error ? e : new Error('Não foi possível ativar os avisos.'))));
  });
}

// Pede a permissão (se ainda não houver), registra o aparelho e avisa o servidor.
export async function enablePush(): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    let perm = await pushPermission();
    if (perm === 'prompt') perm = toPerm((await withoutLock(() => Push().requestPermissions())).receive);
    if (perm !== 'granted') return { ok: false, reason: 'As notificações estão bloqueadas. Ative-as nos Ajustes do aparelho para este aplicativo.' };
    const token = await fetchDeviceToken();
    if (!(await sendToken(token))) return { ok: false, reason: 'O servidor da escola não aceitou o registro. Tente de novo mais tarde.' };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'Não foi possível ativar os avisos.' };
  }
}

// Ao abrir o aplicativo já autenticado: se a permissão já foi dada, mantém o servidor em dia (o token pode mudar).
export async function syncPush(): Promise<void> {
  if ((await pushPermission()) !== 'granted') return;
  try { await sendToken(await fetchDeviceToken()); } catch { /* tenta na próxima abertura */ }
}

export async function disablePush(): Promise<void> {
  const token = await store.get(K_TOKEN).catch(() => null);
  if (token) await fetch(`${BASE}/api/push/native`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) }).catch(() => { /* melhor esforço */ });
  await store.remove(K_TOKEN).catch(() => { /* já limpo */ });
  await Push().unregister().catch(() => { /* já desfeito */ });
}

export async function onPushOpen(cb: (path: string) => void): Promise<() => void> {
  const h = await Push().addListener('pushNotificationActionPerformed', (e) => {
    const path = safeAppPath(e.notification?.data?.path);
    if (path) cb(path);
  });
  return () => { void h.remove(); };
}
export const clearDeliveredNotices = () => Push().removeAllDeliveredNotifications().catch(() => { /* sem avisos */ });

// ------------------------------------------------------------------------------------------ câmera

// Tira uma foto e devolve como arquivo JPEG (o servidor remove os metadados antes de guardar).
export async function takePhotoFile(): Promise<File | null> {
  try {
    const p = await withoutLock(() => Camera().getPhoto({ source: 'CAMERA', resultType: 'base64', quality: 80, width: 2000, correctOrientation: true, saveToGallery: false }));
    if (!p.base64String) return null;
    const bin = atob(p.base64String);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ext = p.format === 'png' ? 'png' : 'jpg';
    return new File([bytes], `foto-${Date.now()}.${ext}`, { type: ext === 'png' ? 'image/png' : 'image/jpeg' });
  } catch {
    return null; // cancelou ou negou a permissão
  }
}

// ---------------------------------------------------------------------------------------- biometria

export type BioKind = 'face' | 'touch' | 'fingerprint' | 'generic' | 'none';
export async function bioStatus(): Promise<{ available: boolean; kind: BioKind }> {
  try {
    const r = await Bio().checkBiometry();
    const kind: BioKind = r.biometryType === 2 || r.biometryType === 4 ? 'face' : r.biometryType === 1 ? 'touch' : r.biometryType === 3 ? 'fingerprint' : r.isAvailable ? 'generic' : 'none';
    return { available: r.isAvailable || r.deviceIsSecure, kind };
  } catch { return { available: false, kind: 'none' }; }
}
export const bioLabel = (k: BioKind) => (k === 'face' ? 'Face ID' : k === 'touch' ? 'Touch ID' : k === 'fingerprint' ? 'impressão digital' : 'biometria ou senha do aparelho');

export async function bioAuthenticate(reason: string): Promise<boolean> {
  try {
    await withoutLock(() => Bio().authenticate({ reason, cancelTitle: 'Cancelar', allowDeviceCredential: true, iosFallbackTitle: 'Usar senha do aparelho', androidTitle: 'Desbloquear', androidSubtitle: reason }));
    return true;
  } catch { return false; }
}
export const bioLockEnabled = async () => (await store.get(K_BIO).catch(() => null)) === '1';
export const setBioLock = (on: boolean) => (on ? store.set(K_BIO, '1') : store.remove(K_BIO));

// -------------------------------------------------------------------------------------------- ciclo

export async function onAppActive(cb: (active: boolean) => void): Promise<() => void> {
  const h = await AppP().addListener('appStateChange', (s) => cb(s.isActive));
  return () => { void h.remove(); };
}

// Ao sair da conta: o aparelho deixa de receber os avisos dela e o bloqueio volta ao padrão.
export async function nativeLogoutCleanup(): Promise<void> {
  await Promise.allSettled([disablePush(), setBioLock(false)]);
}

// --------------------------------------------------------------------------------------- arquivos

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
  r.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
  r.readAsDataURL(blob);
});

// No navegador do celular os downloads funcionam; dentro do aplicativo (WebView) não. Baixa com a sessão aberta
// e abre a folha de compartilhamento para salvar em Arquivos/Drive/WhatsApp.
export async function downloadAndShare(url: string, filename: string): Promise<void> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(res.status === 409 ? 'O arquivo ainda não está disponível.' : 'Não foi possível baixar o arquivo.');
  const safe = filename.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'arquivo';
  const data = await blobToBase64(await res.blob());
  const { uri } = await Fs().writeFile({ path: safe, data, directory: 'CACHE' });
  await withoutLock(() => Share().share({ title: filename, dialogTitle: 'Salvar ou compartilhar', files: [uri] }));
}
