import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { parseList, s3ConfigFromEnv, signRequest } from '@escola/core';
import type { S3Config } from '@escola/core';
import { env } from './env.ts';

// Armazenamento de arquivos. Hoje em disco (um volume do Docker); a interface permite
// trocar por S3 sem mexer nos serviços. Nunca servido direto: sempre por rota autenticada.
export interface Storage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>; // para conferência entre disco e banco
  age(key: string): Promise<number>; // idade em ms
}

const KEY = /^[0-9a-f]{2}\/[0-9a-f]{32}$/;
export const newKey = (): string => { const h = randomBytes(16).toString('hex'); return `${h.slice(0, 2)}/${h}`; };
const check = (key: string) => { if (!KEY.test(key)) throw new Error('Chave de arquivo inválida.'); };

class LocalStorage implements Storage {
  private root: string;
  constructor(root: string) { this.root = root; }
  private path(key: string) { check(key); return join(this.root, key); }

  async put(key: string, data: Uint8Array) {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, file); // gravação atômica: nunca fica arquivo pela metade
  }
  async get(key: string) { return readFile(this.path(key)); }
  async delete(key: string) { await rm(this.path(key), { force: true }); }
  async age(key: string) { return Date.now() - (await stat(this.path(key))).mtimeMs; }
  async keys() {
    const out: string[] = [];
    let dirs: string[] = [];
    try { dirs = await readdir(this.root); } catch { return out; }
    for (const d of dirs) {
      if (!/^[0-9a-f]{2}$/.test(d)) continue;
      for (const f of await readdir(join(this.root, d))) if (/^[0-9a-f]{32}$/.test(f)) out.push(`${d}/${f}`);
    }
    return out;
  }
}

// Armazenamento em S3 (AWS, MinIO, Backblaze B2, Wasabi, R2…): mesma interface, objetos com a mesma chave `ab/<32 hex>`.
// O bucket deve ser PRIVADO: os arquivos só saem pela rota autenticada do aplicativo.
class S3Storage implements Storage {
  private cfg: S3Config;
  constructor(cfg: S3Config) { this.cfg = cfg; }

  private async call(method: string, opts: { key?: string; query?: Record<string, string>; body?: Uint8Array; headers?: Record<string, string> } = {}) {
    if (opts.key !== undefined) check(opts.key);
    const r = signRequest(this.cfg, { method, ...opts });
    const res = await fetch(r.url, { method: r.method, headers: r.headers, body: r.body as BodyInit | undefined, signal: AbortSignal.timeout(30_000) });
    return res;
  }
  private async fail(res: Response, what: string): Promise<never> {
    const detail = (await res.text().catch(() => '')).match(/<Code>([^<]+)<\/Code>/)?.[1] ?? '';
    throw new Error(`S3 ${what}: HTTP ${res.status}${detail ? ` (${detail})` : ''}`);
  }

  async put(key: string, data: Uint8Array) {
    const res = await this.call('PUT', { key, body: data, headers: { 'content-type': 'application/octet-stream' } });
    if (!res.ok) await this.fail(res, 'gravar');
    await res.arrayBuffer();
  }
  async get(key: string) {
    const res = await this.call('GET', { key });
    if (!res.ok) await this.fail(res, 'ler');
    return Buffer.from(await res.arrayBuffer());
  }
  async delete(key: string) {
    const res = await this.call('DELETE', { key });
    if (!res.ok && res.status !== 404) await this.fail(res, 'apagar');
    await res.arrayBuffer();
  }
  async age(key: string) {
    const res = await this.call('HEAD', { key });
    if (!res.ok) throw new Error(`S3 idade: HTTP ${res.status}`);
    const lm = Date.parse(res.headers.get('last-modified') ?? '');
    return Number.isFinite(lm) ? Date.now() - lm : 0;
  }
  async keys() {
    const out: string[] = [];
    let token: string | undefined;
    do {
      const query: Record<string, string> = { 'list-type': '2', prefix: this.cfg.prefix, 'max-keys': '1000' };
      if (token) query['continuation-token'] = token;
      const res = await this.call('GET', { query });
      if (!res.ok) await this.fail(res, 'listar');
      const page = parseList(await res.text(), this.cfg.prefix);
      out.push(...page.keys.filter((k) => KEY.test(k)));
      token = page.truncated ? page.next : undefined;
    } while (token);
    return out;
  }
}

export const storageKind = (): 'disk' | 's3' => (s3ConfigFromEnv(process.env) ? 's3' : 'disk');

const g = globalThis as unknown as { __escolaStorage?: Storage };
export function storage(): Storage {
  if (g.__escolaStorage) return g.__escolaStorage;
  const s3 = s3ConfigFromEnv(process.env);
  return (g.__escolaStorage = s3 ? new S3Storage(s3) : new LocalStorage(env().storageDir));
}
