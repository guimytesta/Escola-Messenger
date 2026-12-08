'use client';

import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { renderSVG } from 'uqr';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

async function api<T>(path: string, body: object): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(`${BASE}/api/auth${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, data: (await res.json().catch(() => null)) as T | null };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

function errorText(status: number, code?: string): string {
  if (status === 0) return 'Sem conexão. Verifique a internet e tente de novo.';
  if (status === 429) return 'Muitas tentativas. Aguarde um instante e tente de novo.';
  if (code === 'INVALID_PASSWORD') return 'Senha incorreta.';
  if (code === 'INVALID_CODE') return 'Código incorreto ou expirado. Confira o horário do celular e tente de novo.';
  return 'Não foi possível concluir agora. Tente de novo em instantes.';
}

type Err = { code?: string };

function Password({ label = 'Sua senha atual' }: { label?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      <input className="field" type="password" name="password" autoComplete="current-password" required />
    </label>
  );
}

function secretOf(uri: string): string {
  try { return new URL(uri).searchParams.get('secret') ?? ''; } catch { return ''; }
}

export function SecurityPanel({ enabled, required, accountName, issuer }: { enabled: boolean; required: boolean; accountName: string; issuer: string }) {
  const [step, setStep] = useState<'start' | 'scan' | 'done'>('start');
  const [uri, setUri] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const qr = useMemo(() => (uri ? `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(uri, { border: 2 }))}` : ''), [uri]);
  const form = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return new FormData(e.currentTarget); };

  async function start(e: FormEvent<HTMLFormElement>) {
    const d = form(e);
    setPending(true); setError(null);
    const r = await api<{ totpURI: string; backupCodes: string[] } & Err>('/two-factor/enable', { password: String(d.get('password')), issuer });
    setPending(false);
    if (!r.ok || !r.data?.totpURI) { setError(errorText(r.status, r.data?.code)); return; }
    setUri(r.data.totpURI); setCodes(r.data.backupCodes); setStep('scan');
  }

  async function confirm(e: FormEvent<HTMLFormElement>) {
    const d = form(e);
    setPending(true); setError(null);
    const r = await api<Err>('/two-factor/verify-totp', { code: String(d.get('code')).replace(/\s/g, '') });
    setPending(false);
    if (!r.ok) { setError(errorText(r.status, r.data?.code)); return; }
    setStep('done');
  }

  async function regenerate(e: FormEvent<HTMLFormElement>) {
    const d = form(e);
    setPending(true); setError(null); setMessage(null);
    const r = await api<{ backupCodes: string[] } & Err>('/two-factor/generate-backup-codes', { password: String(d.get('password')) });
    setPending(false);
    if (!r.ok || !r.data?.backupCodes) { setError(errorText(r.status, r.data?.code)); return; }
    setCodes(r.data.backupCodes); setSaved(false); setMessage('Novos códigos gerados. Os anteriores deixaram de valer.');
  }

  async function disable(e: FormEvent<HTMLFormElement>) {
    const d = form(e);
    if (!window.confirm('Desativar a verificação em duas etapas?')) return;
    setPending(true); setError(null);
    const r = await api<Err>('/two-factor/disable', { password: String(d.get('password')) });
    setPending(false);
    if (!r.ok) { setError(errorText(r.status, r.data?.code)); return; }
    window.location.assign(`${BASE}/seguranca`);
  }

  const alert = error && <p role="alert" className="alert">{error}</p>;
  const codeList = codes.length > 0 && (
    <div className="card">
      <p className="font-semibold">Códigos de recuperação</p>
      <p className="text-sm text-muted">Use um deles se perder o celular. Cada código vale uma vez. Guarde em local seguro; eles não serão exibidos de novo.</p>
      <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <label className="mt-3 flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-5" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>Guardei os códigos</span>
      </label>
    </div>
  );

  if (step === 'done') {
    return (
      <div className="mt-4 flex flex-col gap-4">
        <p role="status" className="alert">Verificação em duas etapas ativada.</p>
        {codeList}
        <a className="btn" href={`${BASE}/`} aria-disabled={!saved} onClick={(e) => { if (!saved) e.preventDefault(); }}>
          {saved ? 'Continuar' : 'Marque que guardou os códigos'}
        </a>
      </div>
    );
  }

  if (step === 'scan') {
    return (
      <div className="mt-4 flex flex-col gap-4">
        <p>1. No aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy…), leia o código abaixo.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="Código QR para o aplicativo autenticador" className="mx-auto size-56 rounded-token bg-white p-2" />
        <p className="text-sm text-muted">Sem câmera? Digite a chave: <code className="break-all font-mono">{secretOf(uri)}</code></p>
        {codeList}
        <p>2. Digite o código de 6 dígitos que o aplicativo mostra.</p>
        <form onSubmit={confirm} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Código</span>
            <input className="field" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required />
          </label>
          {alert}
          <button className="btn" type="submit" disabled={pending}>{pending ? 'Verificando…' : 'Ativar'}</button>
        </form>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="mt-4 flex flex-col gap-4">
        <p className="text-muted">Além da senha, o acesso passa a pedir um código do aplicativo autenticador no seu celular.</p>
        <form onSubmit={start} className="flex flex-col gap-3">
          <Password label={`Confirme a senha de ${accountName}`} />
          {alert}
          <button className="btn" type="submit" disabled={pending}>{pending ? 'Preparando…' : 'Ativar verificação em duas etapas'}</button>
        </form>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-6">
      <p role="status" className="alert">A verificação em duas etapas está ativa.</p>
      {message && <p role="status" className="alert">{message}</p>}
      {codeList}
      <form onSubmit={regenerate} className="card flex flex-col gap-3">
        <h2 className="font-semibold">Gerar novos códigos de recuperação</h2>
        <Password />
        <button className="btn-ghost self-start" type="submit" disabled={pending}>Gerar novos códigos</button>
      </form>
      {required ? (
        <p className="text-sm text-muted">Seu perfil exige a verificação em duas etapas; ela não pode ser desativada.</p>
      ) : (
        <form onSubmit={disable} className="card flex flex-col gap-3">
          <h2 className="font-semibold">Desativar</h2>
          <Password />
          <button className="btn-ghost self-start" type="submit" disabled={pending}>Desativar</button>
        </form>
      )}
      {alert}
    </div>
  );
}
