'use client';

import { isNative, nativeLogoutCleanup } from './native.ts';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// Sair da conta: remove os avisos deste aparelho (web e nativo), encerra a sessão e volta ao login.
export async function signOutEverywhere(): Promise<boolean> {
  try {
    // Aparelho compartilhado: quem sai deixa de receber avisos neste aparelho (melhor esforço, até 2 s).
    await Promise.race([
      (async () => {
        if (isNative()) { await nativeLogoutCleanup(); return; }
        const reg = await navigator.serviceWorker?.getRegistration(`${BASE}/`);
        const sub = await reg?.pushManager.getSubscription();
        if (sub) await fetch(`${BASE}/api/push/unsubscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      })().catch(() => {}),
      new Promise((r) => setTimeout(r, 2000)),
    ]);
    const res = await fetch(`${BASE}/api/auth/sign-out`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (res.ok) { window.location.assign(`${BASE}/login`); return true; }
  } catch { /* tratado por quem chama */ }
  return false;
}
