'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { googleCalendarUrl } from '@escola/core';
import type { ExportEvent } from '@escola/core';
import { idle } from '@/lib/form-state.ts';
import { deleteEventAction } from './actions.ts';
import { DownloadLink } from '@/components/download-link.tsx';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// Menu "⋯" do evento: adicionar ao calendário pessoal e (para quem pode) remover.
export function EventMenu({ event, canManage }: { event: ExportEvent & { title: string }; canManage: boolean }) {
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShown(false); };
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [shown]);
  const item = 'block w-full min-h-11 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-text hover:bg-background focus-visible:bg-background';
  const remove = () => {
    if (!window.confirm(`Remover “${event.title}”?`)) return;
    start(async () => {
      const fd = new FormData(); fd.set('id', event.id);
      const r = await deleteEventAction(idle, fd);
      if (r.status === 'error') setError(r.errors?.[0] ?? 'Não foi possível remover.'); else setShown(false);
    });
  };
  return (
    <div ref={box} className={`relative shrink-0 ${shown ? 'z-10' : ''}`}>
      <button type="button" className="btn-ghost px-4" aria-haspopup="menu" aria-expanded={shown} aria-label={`Mais ações de ${event.title}`} onClick={() => setShown((v) => !v)}>⋯</button>
      {shown && (
        <div role="menu" className="absolute right-0 top-full z-10 mt-1 min-w-56 rounded-2xl border border-line bg-surface p-1.5 shadow-lg">
          <a role="menuitem" className={item} href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer">Google Agenda ↗</a>
          <DownloadLink role="menuitem" className={item} href={`${BASE}/api/calendar/${event.id}/ics`} filename="evento.ics">Apple, Outlook e outros (.ics)</DownloadLink>
          {canManage && <button type="button" role="menuitem" className={item} disabled={pending} onClick={remove}>Remover evento</button>}
          {error && <p role="alert" className="px-3 py-2 text-sm font-medium text-text">{error}</p>}
        </div>
      )}
    </div>
  );
}
