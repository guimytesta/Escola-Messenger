'use client';

import { useEffect } from 'react';
import { isNative } from '@/lib/native.ts';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// Registra o Service Worker (avisos push e página offline). Só em contexto seguro (https ou localhost).
export function PwaRegister() {
  useEffect(() => {
    if (isNative() || !('serviceWorker' in navigator)) return; // o aplicativo das lojas usa push nativo, sem Service Worker
    navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: BASE || '/' }).catch(() => { /* sem SW o app funciona normalmente */ });
  }, []);
  return null;
}
