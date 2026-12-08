'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { clearDeliveredNotices, isNative, onAppActive, onPushOpen, syncPush } from '@/lib/native.ts';

// Dentro do aplicativo, com a pessoa autenticada: mantém o token de push em dia, abre a tela certa ao tocar
// num aviso e limpa os avisos já vistos da bandeja do aparelho.
export function NativePushSync() {
  const router = useRouter();
  useEffect(() => {
    if (!isNative()) return;
    let offTap: (() => void) | undefined;
    let offActive: (() => void) | undefined;
    let alive = true;
    void syncPush();
    void clearDeliveredNotices();
    void onPushOpen((path) => router.push(path)).then((o) => { if (alive) offTap = o; else o(); });
    void onAppActive((active) => { if (active) void clearDeliveredNotices(); }).then((o) => { if (alive) offActive = o; else o(); });
    return () => { alive = false; offTap?.(); offActive?.(); };
  }, [router]);
  return null;
}
