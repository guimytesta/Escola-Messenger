'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { formatDay, formatTime, dayKey } from '@/lib/dates.ts';
import { AttachmentGallery, AttachmentPicker } from '@/components/attachment-picker.tsx';
import { pastelFor } from '@/lib/nav-groups.ts';
import { markReadAction, sendMessageAction } from './actions.ts';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export interface ClientMessage {
  seq: number; id: string; senderId: string; senderName: string; senderRole: 'guardian' | 'staff';
  body: string; createdAt: string; mine: boolean; attachments: { id: string; mime: string }[];
}

async function fetchMessages(id: string, query: string): Promise<ClientMessage[] | null> {
  try {
    const r = await fetch(`${BASE}/api/conversations/${id}/messages?${query}`, { cache: 'no-store' });
    if (!r.ok) return null;
    return ((await r.json()) as { messages: ClientMessage[] }).messages;
  } catch {
    return null;
  }
}

export function ChatRoom({ conversationId, initial, canWrite, readOnlyReason }: {
  conversationId: string; initial: ClientMessage[]; canWrite: boolean; readOnlyReason?: string;
}) {
  const [messages, setMessages] = useState<ClientMessage[]>(initial);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [resetPicker, setResetPicker] = useState(0);
  const [hasOlder, setHasOlder] = useState(initial.length >= 50);
  const [offline, setOffline] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // só rola sozinho se a pessoa já estava no fim
  const lastSeq = useRef(initial.at(-1)?.seq ?? 0);

  const merge = useCallback((incoming: ClientMessage[]) => {
    if (incoming.length === 0) return;
    setMessages((cur) => {
      const have = new Set(cur.map((m) => m.seq));
      const add = incoming.filter((m) => !have.has(m.seq));
      return add.length ? [...cur, ...add].sort((a, b) => a.seq - b.seq) : cur;
    });
  }, []);

  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible' || lastSeq.current === 0) return;
    void markReadAction(conversationId, lastSeq.current).then(() => window.dispatchEvent(new Event('escola:read')));
  }, [conversationId]);

  const refresh = useCallback(async () => {
    const more = await fetchMessages(conversationId, `after=${lastSeq.current}`);
    if (more === null) { setOffline(true); return; }
    setOffline(false);
    if (more.length) { merge(more); }
  }, [conversationId, merge]);

  useEffect(() => { lastSeq.current = messages.at(-1)?.seq ?? 0; }, [messages]);

  useEffect(() => {
    const onChat = (e: Event) => { if ((e as CustomEvent<{ c: string }>).detail?.c === conversationId) void refresh(); };
    const onResync = () => void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') { void refresh(); markRead(); } };
    window.addEventListener('escola:chat', onChat);
    window.addEventListener('escola:resync', onResync);
    document.addEventListener('visibilitychange', onVisible);
    const poll = setInterval(() => void refresh(), 30_000); // rede de segurança caso o fluxo de eventos caia
    return () => {
      window.removeEventListener('escola:chat', onChat); window.removeEventListener('escola:resync', onResync);
      document.removeEventListener('visibilitychange', onVisible); clearInterval(poll);
    };
  }, [conversationId, refresh, markRead]);

  useEffect(() => {
    if (stick.current) bottom.current?.scrollIntoView({ block: 'end' });
    markRead();
  }, [messages, markRead]);

  async function loadOlder() {
    const first = messages[0]?.seq;
    if (!first) return;
    const older = await fetchMessages(conversationId, `before=${first}&limit=50`);
    if (older === null) { setError('Não foi possível carregar as mensagens anteriores.'); return; }
    stick.current = false;
    setHasOlder(older.length >= 50);
    merge(older);
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if ((!body && files.length === 0) || sending) return;
    setSending(true); setError(null);
    const r = await sendMessageAction(conversationId, body, files);
    setSending(false);
    if (!r.ok) { setError(r.error); return; }
    setText(''); setFiles([]); setResetPicker((n) => n + 1); stick.current = true;
    await refresh();
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
  }

  let lastDay = '';
  return (
    <div className="flex flex-col gap-3">
      {offline && <p role="status" className="alert">Sem conexão. Tentando de novo…</p>}
      {hasOlder && <button type="button" className="btn-ghost self-center" onClick={loadOlder}>Mensagens anteriores</button>}
      <ol className="flex flex-col gap-2" aria-label="Mensagens" aria-live="polite">
        {messages.map((m) => {
          const d = new Date(m.createdAt);
          const key = dayKey(d);
          const header = key !== lastDay ? <li key={`d-${m.seq}`} className="my-1 text-center text-sm text-muted first-letter:uppercase">{formatDay(d)}</li> : null;
          lastDay = key;
          return [
            header,
            <li key={m.seq} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] px-4 py-2 ${m.mine ? 'msg msg-mine' : `msg msg-theirs pastel-${pastelFor(m.senderId)}`}`}>
                {!m.mine && <p className="text-sm font-semibold">{m.senderName} <span className="font-normal opacity-80">· {m.senderRole === 'guardian' ? 'Responsável' : 'Escola'}</span></p>}
                {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                <AttachmentGallery items={m.attachments} label={`Imagem enviada por ${m.senderName}`} />
                <p className="mt-1 text-right text-xs opacity-80">{formatTime(d)}</p>
              </div>
            </li>,
          ];
        })}
      </ol>
      {messages.length === 0 && <p className="card">Nenhuma mensagem ainda. Escreva a primeira.</p>}
      <div ref={bottom} />
      {canWrite ? (
        <form onSubmit={send} className="sticky bottom-0 flex flex-col gap-2 bg-background pb-2 pt-2">
          {error && <p role="alert" className="alert">{error}</p>}
          <label className="sr-only" htmlFor="msg">Mensagem</label>
          <textarea id="msg" className="field min-h-20 py-2" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
            placeholder="Escreva sua mensagem" />
          <AttachmentPicker max={4} onChange={setFiles} resetSignal={resetPicker} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted">{text.length}/2000 · Enter envia, Shift+Enter quebra a linha</span>
            <button type="submit" className="btn" disabled={sending || (!text.trim() && files.length === 0)}>{sending ? 'Enviando…' : 'Enviar'}</button>
          </div>
        </form>
      ) : (
        <p className="card">{readOnlyReason ?? 'Você pode ler esta conversa, mas não escrever nela.'}</p>
      )}
    </div>
  );
}
