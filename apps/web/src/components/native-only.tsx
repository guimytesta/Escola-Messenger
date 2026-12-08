'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { isNative } from '@/lib/native.ts';

// Conteúdo que só faz sentido no navegador (instalar o PWA, avisos do navegador).
export function WebOnly({ children }: { children: ReactNode }) {
  const [native, setNative] = useState(false);
  useEffect(() => setNative(isNative()), []);
  return native ? null : <>{children}</>;
}

// Conteúdo que só existe dentro do aplicativo das lojas.
export function NativeOnly({ children }: { children: ReactNode }) {
  const [native, setNative] = useState(false);
  useEffect(() => setNative(isNative()), []);
  return native ? <>{children}</> : null;
}
