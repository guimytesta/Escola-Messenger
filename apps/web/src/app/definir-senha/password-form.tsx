'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const MIN = 10;

export function PasswordForm({ token }: { token: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    if (password.length < MIN) { setError(`A senha precisa ter ao menos ${MIN} caracteres.`); return; }
    if (password !== String(data.get('confirm') ?? '')) { setError('As senhas não conferem.'); return; }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`${BASE}/api/auth/reset-password`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ newPassword: password, token }),
      });
      if (res.ok) { setDone(true); return; }
      const body = await res.json().catch(() => null) as { code?: string } | null;
      if (res.status === 429) setError('Muitas tentativas. Aguarde alguns minutos.');
      else if (body?.code === 'INVALID_TOKEN') setError('Este link expirou ou já foi usado. Peça um novo link à escola.');
      else if (body?.code === 'PASSWORD_TOO_SHORT' || body?.code === 'PASSWORD_TOO_LONG') setError(`A senha deve ter entre ${MIN} e 128 caracteres.`);
      else setError('Não foi possível definir a senha agora. Tente de novo em instantes.');
    } catch {
      setError('Sem conexão. Verifique a internet e tente de novo.');
    }
    setPending(false);
  }

  if (done) {
    return (
      <div className="mt-6">
        <p role="status" className="alert">Senha definida.</p>
        <a className="btn mt-4" href={`${BASE}/login`}>Entrar</a>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Nova senha</span>
        <input className="field" type="password" name="password" autoComplete="new-password" required />
        <span className="text-sm text-muted">Mínimo de {MIN} caracteres.</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Repita a senha</span>
        <input className="field" type="password" name="confirm" autoComplete="new-password" required />
      </label>
      {error && <p role="alert" className="alert">{error}</p>}
      <button type="submit" className="btn" disabled={pending}>{pending ? 'Salvando…' : 'Definir senha'}</button>
    </form>
  );
}
