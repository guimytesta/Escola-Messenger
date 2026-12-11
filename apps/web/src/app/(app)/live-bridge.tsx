'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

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
// `all`: mostra o total de não lidos (conversas, recados e avisos) em vez de só as conversas.
export function UnreadBadge({ initial, className, extra = 0, all = false }: { initial: number; className?: string; extra?: number; all?: boolean }) {
  const [n, setN] = useState(initial);
  const [more, setMore] = useState(extra);
  const path = usePathname();
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const r = await fetch(`${BASE}/api/unread`, { cache: 'no-store' });
        if (r.ok && alive) {
          const j = (await r.json()) as { conversations: number; total: number };
          if (all) { setN(j.total); setMore(0); } else setN(j.conversations);
        }
      } catch { /* mantém o valor atual */ }
    };
    const on = () => void refresh();
    if (all) on();
    window.addEventListener('escola:chat', on);
    window.addEventListener('escola:resync', on);
    window.addEventListener('escola:read', on);
    return () => { alive = false; window.removeEventListener('escola:chat', on); window.removeEventListener('escola:resync', on); window.removeEventListener('escola:read', on); };
  }, [all, path]);
  const total = n + more;
  if (total <= 0) return null;
  return <span className={className ?? "ml-1 rounded-full bg-on-primary px-2 text-xs font-bold text-primary"} aria-label={`${total} não lidos`}>{total > 99 ? '99+' : total}</span>;
}
