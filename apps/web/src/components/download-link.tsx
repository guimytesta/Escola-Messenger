'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { downloadAndShare, isNative } from '@/lib/native.ts';

// Link de download. No navegador, é um link comum (download). Dentro do aplicativo, o WebView não baixa arquivos:
// o arquivo é buscado com a sessão aberta e a folha de compartilhamento deixa salvar ou enviar.
export function DownloadLink({ href, filename, className, role, children }: { href: string; filename: string; className?: string; role?: string; children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <a href={href} download={filename} className={className} role={role} aria-busy={busy}
        onClick={(e) => {
          if (!isNative()) return;
          e.preventDefault(); setError(null); setBusy(true);
          downloadAndShare(href, filename).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Não foi possível baixar.')).finally(() => setBusy(false));
        }}>{children}</a>
      {error && <span role="alert" className="block text-sm font-medium">{error}</span>}
    </>
  );
}
