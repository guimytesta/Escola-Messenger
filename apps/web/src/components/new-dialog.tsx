'use client';

import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';

// Botão "+ Novo …" que abre o formulário num pop-up (<dialog> nativo: foco preso, Esc fecha, leitor de tela ok).
// Os formulários de dentro chamam useCloseDialog() quando salvam com sucesso: o pop-up fecha e o formulário é zerado.
const CloseCtx = createContext<() => void>(() => {});
export const useCloseDialog = () => useContext(CloseCtx);

export function NewDialog({ label, title, children, ghost = false, link = false, bare = false, className = '' }: {
  label: string; title: string; children: ReactNode; ghost?: boolean; link?: boolean; bare?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [round, setRound] = useState(0);
  const close = useCallback(() => ref.current?.close(), []);
  // Ao salvar, o formulário volta em branco (remonta); fechar sem salvar mantém o que a pessoa digitou.
  const done = useCallback(() => { ref.current?.close(); setRound((n) => n + 1); }, []);
  return (
    <>
      <button type="button" className={`${bare ? '' : link ? 'inline-flex min-h-11 items-center underline' : ghost ? 'btn-ghost' : 'btn'} ${className}`} onClick={() => ref.current?.showModal()}>{label}</button>
      <dialog
        ref={ref}
        aria-labelledby={`dlg-${title.replace(/\W+/g, '-')}`}
        className="m-auto max-h-[90dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl border-0 bg-surface p-0 text-left text-text backdrop:bg-black/50"
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      >
        <div className="p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id={`dlg-${title.replace(/\W+/g, '-')}`} className="text-xl font-extrabold">{title}</h2>
            <button type="button" className="btn-ghost size-11 shrink-0 p-0" onClick={close} aria-label="Fechar">✕</button>
          </div>
          <CloseCtx.Provider value={done} key={round}>{children}</CloseCtx.Provider>
        </div>
      </dialog>
    </>
  );
}
