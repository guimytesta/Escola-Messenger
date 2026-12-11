'use client';

import { useState } from 'react';
import { signOutEverywhere } from '@/lib/logout.ts';

export function LogoutButton({ plain = false, compact = false }: { plain?: boolean; compact?: boolean }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    setPending(true);
    setFailed(false);
    if (await signOutEverywhere()) return;
    setFailed(true);
    setPending(false);
  }

  return (
    <button
      type="button" onClick={logout} disabled={pending}
      className={compact ? 'min-h-11 rounded-full bg-text/10 px-4 text-sm font-bold disabled:opacity-60' : plain ? 'btn-ghost disabled:opacity-60' : 'min-h-11 rounded-full border border-on-primary px-4 text-sm font-semibold disabled:opacity-60'}
    >
      {pending ? 'Saindo…' : failed ? 'Falhou. Tentar de novo' : 'Sair'}
    </button>
  );
}
