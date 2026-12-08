'use client';

import { useEffect, useState } from 'react';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// Uma única conexão de eventos por aba; repassa aos componentes como eventos do navegador.
export function LiveBridge() {
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(`${BASE}/api/stream`);
    es.addEventListener('message', (e) => {
      try { window.dispatchEvent(new CustomEvent('escola:chat', { detail: JSON.parse((e as MessageEvent).data) })); } catch { /* ignora */ }
    });
    es.addEventListener('resync', () => window.dispatchEvent(new Event('escola:resync')));
    let dropped = false;
    es.onerror = () => { dropped = true; };
    es.onopen = () => { if (dropped) { dropped = false; window.dispatchEvent(new Event('escola:resync')); } };
    return () => es.close();
  }, []);
  return null;
}

// Contador de conversas com mensagens não lidas, atualizado em tempo real.
export function UnreadBadge({ initial, className, extra = 0 }: { initial: number; className?: string; extra?: number }) {
  const [n, setN] = useState(initial);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const r = await fetch(`${BASE}/api/unread`, { cache: 'no-store' });
        if (r.ok && alive) setN(((await r.json()) as { conversations: number }).conversations);
      } catch { /* mantém o valor atual */ }
    };
    const on = () => void refresh();
    window.addEventListener('escola:chat', on);
    window.addEventListener('escola:resync', on);
    window.addEventListener('escola:read', on);
    return () => { alive = false; window.removeEventListener('escola:chat', on); window.removeEventListener('escola:resync', on); window.removeEventListener('escola:read', on); };
  }, []);
  const total = n + extra;
  if (total <= 0) return null;
  return <span className={className ?? "ml-1 rounded-full bg-on-primary px-2 text-xs font-bold text-primary"} aria-label={`${total} não lidos`}>{total > 99 ? '99+' : total}</span>;
}
