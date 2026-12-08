'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

function codeMessage(status: number): string {
  if (status === 429) return 'Muitas tentativas. Aguarde um instante e tente de novo.';
  if (status === 401 || status === 400) return 'Código incorreto ou expirado. Confira o horário do celular.';
  return 'Não foi possível verificar agora. Tente de novo em instantes.';
}

function messageFor(status: number, code?: string): string {
  if (status === 401) return 'E-mail ou senha incorretos.';
  if (status === 403 && code !== 'INVALID_ORIGIN') return 'Conta inativa. Procure a secretaria da escola.';
  if (status === 429) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  return 'Não foi possível entrar agora. Tente de novo em instantes.';
}

export function LoginForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [second, setSecond] = useState<'totp' | 'backup' | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim().toLowerCase();
    const password = String(data.get('password') ?? '');
    if (!email || !password) { setError('Preencha e-mail e senha.'); return; }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (res.ok) {
        const ok = await res.json().catch(() => null) as { twoFactorRedirect?: boolean } | null;
        if (ok?.twoFactorRedirect) { setSecond('totp'); setPending(false); return; }
        window.location.assign(`${BASE}/`);
        return;
      }
      const body = await res.json().catch(() => null) as { code?: string } | null;
      setError(messageFor(res.status, body?.code));
    } catch {
      setError('Sem conexão. Verifique a internet e tente de novo.');
    }
    setPending(false);
  }

  async function onCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '').replace(/\s/g, '');
    if (!code) { setError('Digite o código.'); return; }
    setPending(true);
    setError(null);
    try {
      const path = second === 'backup' ? 'verify-backup-code' : 'verify-totp';
      const res = await fetch(`${BASE}/api/auth/two-factor/${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
      });
      if (res.ok) { window.location.assign(`${BASE}/`); return; }
      setError(codeMessage(res.status));
    } catch {
      setError('Sem conexão. Verifique a internet e tente de novo.');
    }
    setPending(false);
  }

  if (second) {
    const backup = second === 'backup';
    return (
      <form onSubmit={onCode} className="mt-6 flex flex-col gap-4" noValidate>
        <p className="font-medium">Verificação em duas etapas</p>
        <label className="flex flex-col gap-1">
          <span>{backup ? 'Código de recuperação' : 'Código de 6 dígitos do aplicativo autenticador'}</span>
          <input className="field" name="code" key={second} autoComplete="one-time-code" inputMode={backup ? 'text' : 'numeric'} autoFocus required />
        </label>
        {error && <p role="alert" className="alert">{error}</p>}
        <button type="submit" className="btn" disabled={pending}>{pending ? 'Verificando…' : 'Entrar'}</button>
        <button type="button" className="btn-ghost" onClick={() => { setSecond(backup ? 'totp' : 'backup'); setError(null); }}>
          {backup ? 'Usar o aplicativo autenticador' : 'Usar um código de recuperação'}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1">
        <span className="font-medium">E-mail</span>
        <input className="field" type="email" name="email" autoComplete="username" required inputMode="email" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Senha</span>
        <input className="field" type="password" name="password" autoComplete="current-password" required />
      </label>
      {error && <p role="alert" className="alert">{error}</p>}
      <button type="submit" className="btn" disabled={pending}>{pending ? 'Entrando…' : 'Entrar'}</button>
    </form>
  );
}
