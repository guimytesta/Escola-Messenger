'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { isNative, takePhotoFile } from '@/lib/native.ts';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

interface Item { key: string; name: string; preview: string; status: 'sending' | 'ok' | 'error'; id?: string; error?: string }

// Seleciona imagens e as envia na hora. Os identificadores seguem como campos "attachment" do formulário
// (ou por onChange, no chat). O servidor valida de verdade; aqui é só para avisar cedo.
export function AttachmentPicker({ max = 4, name = 'attachment', onChange, resetSignal }: {
  max?: number; name?: string; onChange?: (ids: string[]) => void; resetSignal?: number;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [native, setNative] = useState(false);
  useEffect(() => setNative(isNative()), []);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const ids = items.filter((i) => i.status === 'ok').map((i) => i.id!);
  useEffect(() => { onChange?.(ids); }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const clear = () => { setItems((cur) => { cur.forEach((i) => URL.revokeObjectURL(i.preview)); return []; }); if (input.current) input.current.value = ''; };
  useEffect(() => { if (resetSignal !== undefined) clear(); }, [resetSignal]);
  // Quando o formulário é limpo depois de um envio com sucesso, a seleção também.
  useEffect(() => {
    const form = root.current?.closest('form');
    form?.addEventListener('reset', clear);
    return () => form?.removeEventListener('reset', clear);
  }, []);

  async function upload(item: Item, file: File) {
    const body = new FormData();
    body.append('file', file);
    try {
      const r = await fetch(`${BASE}/api/uploads`, { method: 'POST', body });
      const data = (await r.json().catch(() => null)) as { id?: string; error?: string } | null;
      setItems((cur) => cur.map((i) => i.key === item.key
        ? (r.ok && data?.id ? { ...i, status: 'ok', id: data.id } : { ...i, status: 'error', error: data?.error ?? 'Não foi possível enviar.' }) : i));
    } catch {
      setItems((cur) => cur.map((i) => i.key === item.key ? { ...i, status: 'error', error: 'Sem conexão.' } : i));
    }
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    addFiles(files);
  }

  // Dentro do aplicativo: câmera nativa (a foto vai direto para o envio, como as escolhidas da galeria).
  async function takePhoto() {
    const file = await takePhotoFile();
    if (file) addFiles([file]);
  }

  function addFiles(files: File[]) {
    const room = max - items.length;
    files.slice(0, Math.max(room, 0)).forEach((file) => {
      const item: Item = { key: `${file.name}-${file.size}-${Math.random()}`, name: file.name, preview: URL.createObjectURL(file), status: 'sending' };
      if (!TYPES.includes(file.type)) { setItems((c) => [...c, { ...item, status: 'error', error: 'Use JPEG, PNG ou WebP.' }]); return; }
      if (file.size > MAX_BYTES) { setItems((c) => [...c, { ...item, status: 'error', error: 'Máximo de 5 MB.' }]); return; }
      setItems((c) => [...c, item]);
      void upload(item, file);
    });
  }

  function remove(key: string) {
    setItems((cur) => { cur.filter((i) => i.key === key).forEach((i) => URL.revokeObjectURL(i.preview)); return cur.filter((i) => i.key !== key); });
  }

  return (
    <div ref={root} className="flex flex-col gap-2">
      {items.length < max && (
        <div className="flex flex-wrap gap-2 self-start">
          {native && <button type="button" className="btn-ghost" onClick={() => void takePhoto()}>Tirar foto</button>}
          <label className="btn-ghost cursor-pointer">
            <span>{native ? 'Escolher da galeria' : 'Anexar imagem'}</span>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={onPick} />
          </label>
        </div>
      )}
      {items.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {items.map((i) => (
            <li key={i.key} className="relative rounded-token border border-line p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={i.preview} alt={`Prévia de ${i.name}`} className="h-24 w-full rounded-token object-cover" />
              <p className="mt-1 text-xs" role={i.status === 'error' ? 'alert' : 'status'}>
                {i.status === 'sending' ? 'Enviando…' : i.status === 'ok' ? 'Pronta' : i.error}
              </p>
              <button type="button" className="btn-ghost mt-1 min-h-9 w-full text-xs" onClick={() => remove(i.key)}>Remover</button>
              {i.status === 'ok' && <input type="hidden" name={name} value={i.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Imagens já enviadas, em mensagens e recados.
export function AttachmentGallery({ items, label }: { items: { id: string; mime: string }[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
      {items.map((a) => (
        <li key={a.id}>
          <a href={`${BASE}/api/files/${a.id}`} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${BASE}/api/files/${a.id}`} alt={label} loading="lazy" className="max-h-72 w-full rounded-token border border-line object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}
