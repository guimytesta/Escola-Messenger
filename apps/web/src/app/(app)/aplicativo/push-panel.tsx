'use client';

import { useCallback, useEffect, useState } from 'react';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

type Perm = 'default' | 'granted' | 'denied' | 'unsupported';
interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

const toKey = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

async function post(path: string, body: object) {
  const r = await fetch(`${BASE}/api/push/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, data: (await r.json().catch(() => null)) as { error?: string; sent?: number } | null };
}

export function PushPanel({ enabled, publicKey, serverSubscriptions }: { enabled: boolean; publicKey: string | null; serverSubscriptions: number }) {
  const [ready, setReady] = useState(false);
  const [perm, setPerm] = useState<Perm>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setPerm(supported ? (Notification.permission as Perm) : 'unsupported');
    if (supported) {
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        setSubscribed(!!sub);
        // Mantém o servidor em dia (ex.: troca de pessoa no mesmo aparelho).
        if (sub && Notification.permission === 'granted') void post('subscribe', sub.toJSON());
      } catch { /* sem Service Worker */ }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    const ua = navigator.userAgent;
    setIos(/iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1));
    setStandalone(window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    void refresh();
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [refresh]);

  async function activate() {
    setBusy(true); setError(null); setMessage(null);
    try {
      const p = await Notification.requestPermission();
      setPerm(p as Perm);
      if (p !== 'granted') { setError('As notificações não foram permitidas neste aparelho.'); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey!) });
      const r = await post('subscribe', sub.toJSON());
      if (!r.ok) { await sub.unsubscribe().catch(() => {}); setError(r.data?.error ?? 'Não foi possível ativar agora.'); return; }
      setSubscribed(true); setMessage('Avisos ativados neste aparelho.');
    } catch {
      setError('Não foi possível ativar os avisos neste aparelho. Verifique a conexão e tente de novo.');
    } finally { setBusy(false); }
  }

  async function deactivate() {
    setBusy(true); setError(null); setMessage(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await post('unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setSubscribed(false); setMessage('Avisos desativados neste aparelho.');
    } catch { setError('Não foi possível desativar agora.'); } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true); setError(null); setMessage(null);
    const r = await post('test', {});
    setBusy(false);
    if (!r.ok) setError(r.data?.error ?? 'Não foi possível enviar o teste.');
    else setMessage(r.data?.sent ? 'Aviso de teste enviado. Ele deve aparecer em instantes.' : 'Nenhum aparelho recebeu o teste. Ative os avisos e tente de novo.');
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  }

  if (!ready) return <p className="card mt-4" role="status">Verificando este aparelho…</p>;

  return (
    <div className="mt-4 flex flex-col gap-3">
      {!standalone && installEvent && (
        <div className="card"><p className="font-semibold">Instalar o aplicativo</p>
          <button type="button" className="btn mt-2" onClick={install}>Instalar neste aparelho</button></div>
      )}
      {!standalone && ios && (
        <div className="card">
          <p className="font-semibold">No iPhone ou iPad</p>
          <p className="mt-1 text-sm">Para receber avisos, instale o aplicativo: toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>. Depois abra a escola por esse ícone e volte a esta página. Sem instalar, o iPhone não recebe avisos, mas tudo continua na aba <strong>Avisos</strong> dentro do aplicativo.</p>
        </div>
      )}

      {!enabled ? (
        <p className="card">Os avisos no celular ainda não foram ativados pela administração da escola. Enquanto isso, veja os novos recados e mensagens na aba <strong>Avisos</strong>.</p>
      ) : perm === 'unsupported' ? (
        <p className="card">Este navegador não oferece avisos no celular{ios && !standalone ? ' (instale o aplicativo, como explicado acima)' : ''}. Tudo continua disponível na aba <strong>Avisos</strong>.</p>
      ) : perm === 'denied' ? (
        <p className="card">As notificações estão bloqueadas neste aparelho. Para receber avisos, permita notificações para este site nas configurações do navegador e volte aqui.</p>
      ) : subscribed ? (
        <div className="card">
          <p role="status" className="font-semibold">Avisos ativados neste aparelho.</p>
          {serverSubscriptions === 0 && <p className="mt-1 text-sm text-muted">Sincronizando com a escola…</p>}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn" onClick={test} disabled={busy}>Enviar aviso de teste</button>
            <button type="button" className="btn-ghost" onClick={deactivate} disabled={busy}>Desativar neste aparelho</button>
          </div>
        </div>
      ) : (
        <div className="card">
          <p className="font-semibold">Avisos neste aparelho</p>
          <p className="mt-1 text-sm">O navegador vai pedir permissão. O aviso só diz que há novidade; o conteúdo você lê dentro do aplicativo.</p>
          <button type="button" className="btn mt-3" onClick={activate} disabled={busy}>{busy ? 'Ativando…' : 'Ativar avisos neste aparelho'}</button>
        </div>
      )}
      {error && <p role="alert" className="alert">{error}</p>}
      {message && <p role="status" className="alert">{message}</p>}
    </div>
  );
}
