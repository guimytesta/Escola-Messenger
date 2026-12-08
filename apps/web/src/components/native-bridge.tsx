'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { bioAuthenticate, bioLabel, bioLockEnabled, bioStatus, isNative, lockPaused, nativePlatform, onAppActive } from '@/lib/native.ts';
import type { BioKind } from '@/lib/native.ts';
import { signOutEverywhere } from '@/lib/logout.ts';

const LOCK_AFTER_MS = 30_000; // volta ao aplicativo em menos de 30 s: não pede de novo

// Só age dentro do aplicativo das lojas. Marca a página (margens de tela cheia) e aplica o bloqueio por
// Face ID/biometria: ao abrir e ao voltar depois de um tempo; ao sair da tela, cobre o conteúdo (vitrine de apps).
export function NativeBridge() {
  const [locked, setLocked] = useState(false);
  const [covered, setCovered] = useState(false);
  const [kind, setKind] = useState<BioKind>('generic');
  const [error, setError] = useState(false);
  const inactiveAt = useRef(0);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true; setError(false);
    const ok = await bioAuthenticate('Desbloqueie para abrir o aplicativo');
    prompting.current = false;
    if (ok) { setLocked(false); setCovered(false); } else setError(true);
  }, []);

  useEffect(() => {
    if (!isNative()) return;
    document.documentElement.classList.add('native-app');
    document.documentElement.dataset.platform = nativePlatform();
    let alive = true;
    let off: (() => void) | undefined;
    void (async () => {
      setKind((await bioStatus()).kind);
      if (await bioLockEnabled()) { if (alive) setLocked(true); void unlock(); }
      off = await onAppActive(async (active) => {
        if (!(await bioLockEnabled())) { setCovered(false); setLocked(false); return; }
        if (!active) { inactiveAt.current = Date.now(); if (!lockPaused()) setCovered(true); return; }
        if (lockPaused() || Date.now() - inactiveAt.current <= LOCK_AFTER_MS) { setCovered(false); return; }
        setLocked(true); setCovered(true); void unlock();
      });
    })();
    return () => { alive = false; off?.(); };
  }, [unlock]);

  if (!locked && !covered) return null;
  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-background p-6 text-center" role={locked ? 'alertdialog' : undefined} aria-label={locked ? 'Aplicativo bloqueado' : undefined}>
      {locked && (
        <div className="flex max-w-xs flex-col items-center gap-3">
          <h1 className="text-2xl">Aplicativo bloqueado</h1>
          <p className="text-muted">Use {bioLabel(kind)} para continuar.</p>
          {error && <p role="alert" className="text-sm font-medium">Não foi possível desbloquear. Tente de novo.</p>}
          <button type="button" className="btn" onClick={() => void unlock()}>Desbloquear</button>
          <button type="button" className="btn-ghost" onClick={() => void signOutEverywhere()}>Sair da conta</button>
        </div>
      )}
    </div>
  );
}
