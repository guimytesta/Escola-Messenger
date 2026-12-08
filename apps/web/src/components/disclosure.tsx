'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

// <details> que mantém o estado aberto/fechado quando a página é atualizada pelo servidor
// (um <details open={...}> controlado pelo servidor fecharia ao publicar e esconderia a confirmação).
export function Disclosure({ title, defaultOpen = false, className = 'card', children }: {
  title: string; defaultOpen?: boolean; className?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className={className} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center text-lg font-semibold">{title}</summary>
      {children}
    </details>
  );
}
