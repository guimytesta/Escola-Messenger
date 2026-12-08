'use client';

import { useCallback, useEffect, useState } from 'react';
import { bioAuthenticate, bioLabel, bioLockEnabled, bioStatus, disablePush, enablePush, isNative, nativePlatform, pushPermission, setBioLock } from '@/lib/native.ts';
import type { BioKind, PushPermission } from '@/lib/native.ts';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// Ajustes do aplicativo das lojas: avisos neste aparelho e desbloqueio por Face ID / biometria.
export function NativeSettings({ serverReady, iosReady, androidReady }: { serverReady: boolean; iosReady: boolean; androidReady: boolean }) {
  const [native, setNative] = useState(false);
  const [perm, setPerm] = useState<PushPermission>('prompt');
  const [bio, setBio] = useState<{ available: boolean; kind: BioKind }>({ available: false, kind: 'none' });
  const [bioOn, setBioOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setPerm(await pushPermission());
    setBio(await bioStatus());
    setBioOn(await bioLockEnabled());
  }, []);
  useEffect(() => { if (isNative()) { setNative(true); void refresh(); } }, [refresh]);
  if (!native) return null;

  async function turnOnPush() {
    setBusy(true); setError(null); setMessage(null);
    const r = await enablePush();
    if (r.ok) setMessage('Avisos ativados neste aparelho.'); else setError(r.reason);
    await refresh(); setBusy(false);
  }
  async function turnOffPush() {
    setBusy(true); setError(null); setMessage(null);
    await disablePush();
    setMessage('Este aparelho não receberá mais avisos.');
    await refresh(); setBusy(false);
  }
  async function sendTest() {
    setBusy(true); setError(null); setMessage(null);
    const r = await fetch(`${BASE}/api/push/test`, { method: 'POST' });
    const data = (await r.json().catch(() => null)) as { error?: string; sent?: number; failed?: number } | null;
    if (!r.ok) setError(data?.error ?? 'Não foi possível enviar o teste.');
    else if ((data?.sent ?? 0) > 0) setMessage('Aviso de teste enviado. Ele deve chegar em instantes.');
    else if ((data?.failed ?? 0) > 0) setError('O servidor da escola não conseguiu entregar o aviso à Apple/Google. Procure a administração (configuração dos avisos do aplicativo).');
    else setError('Nenhum aparelho está registrado para receber avisos. Ative os avisos acima e tente de novo.');
    setBusy(false);
  }
  async function toggleBio() {
    setBusy(true); setError(null); setMessage(null);
    if (bioOn) {
      await setBioLock(false);
      setMessage('Desbloqueio desligado.');
    } else if (await bioAuthenticate(`Confirme para ativar o desbloqueio com ${bioLabel(bio.kind)}`)) {
      await setBioLock(true);
      setMessage(`Pronto: o aplicativo vai pedir ${bioLabel(bio.kind)} ao abrir.`);
    } else setError('Não foi possível confirmar. O desbloqueio continua desligado.');
    await refresh(); setBusy(false);
  }

  const pushOn = perm === 'granted';
  return (
    <>
      <section className="card mt-4" aria-labelledby="avisos-app">
        <h2 id="avisos-app" className="text-lg font-semibold">Avisos neste aparelho</h2>
        {!(serverReady && (nativePlatform() === 'ios' ? iosReady : androidReady)) ? (
          <p className="mt-1 text-sm text-muted">Os avisos do aplicativo ainda não foram configurados no servidor da escola ({nativePlatform() === 'ios' ? 'iPhone' : 'Android'}). Procure a administração.</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted">{pushOn ? 'Ativados: você recebe um aviso quando chegar algo novo. O aviso nunca mostra o conteúdo.' : perm === 'denied' ? 'Bloqueados nos Ajustes do aparelho. Ative as notificações para este aplicativo e volte aqui.' : 'Desativados. Ative para saber quando chegar algo novo.'}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {pushOn ? (
                <>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={sendTest}>Enviar aviso de teste</button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={turnOffPush}>Desativar neste aparelho</button>
                </>
              ) : <button type="button" className="btn" disabled={busy} onClick={turnOnPush}>Ativar avisos</button>}
            </div>
          </>
        )}
      </section>
      <section className="card mt-4" aria-labelledby="bloqueio-app">
        <h2 id="bloqueio-app" className="text-lg font-semibold">Desbloqueio com {bioLabel(bio.kind)}</h2>
        {bio.available ? (
          <>
            <p className="mt-1 text-sm text-muted">{bioOn ? 'Ligado: o aplicativo pede a sua biometria ao abrir e ao voltar depois de alguns instantes.' : 'Entre sem digitar a senha: o aplicativo só abre depois que você se identificar no aparelho.'}</p>
            <button type="button" className={`mt-3 ${bioOn ? 'btn-ghost' : 'btn'}`} disabled={busy} onClick={toggleBio} aria-pressed={bioOn}>{bioOn ? 'Desligar o desbloqueio' : `Ativar ${bioLabel(bio.kind)}`}</button>
          </>
        ) : <p className="mt-1 text-sm text-muted">Este aparelho não tem biometria nem senha de tela configurada. Configure nos Ajustes do aparelho para usar esta opção.</p>}
      </section>
      {message && <p role="status" className="mt-3 font-medium">{message}</p>}
      {error && <p role="alert" className="mt-3 font-medium">{error}</p>}
    </>
  );
}
