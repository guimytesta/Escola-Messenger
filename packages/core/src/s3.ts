import { createHash, createHmac } from 'node:crypto';

// Cliente S3 mínimo (AWS Signature V4) sem dependências: serve AWS, MinIO, Backblaze B2, Wasabi, Cloudflare R2 e similares.
// Só o necessário para guardar imagens: PUT, GET, DELETE, HEAD e listagem. Este arquivo é puro (sem rede): monta e assina
// as requisições; quem envia é o adaptador em apps/web/src/lib/storage.ts.
export interface S3Config {
  endpoint?: string;      // ex.: https://s3.us-east-005.backblazeb2.com ; vazio = AWS
  region: string;         // ex.: us-east-1
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle: boolean;     // https://endpoint/bucket/chave (padrão com endpoint próprio)
  prefix: string;         // pasta dentro do bucket ('' ou 'escola/'), sempre terminada em '/' quando não vazia
}

const sha256 = (d: string | Uint8Array) => createHash('sha256').update(d).digest('hex');
const hmac = (key: string | Buffer, d: string) => createHmac('sha256', key).update(d).digest();
// Codificação de URI da AWS: tudo exceto A-Z a-z 0-9 - _ . ~ ; a barra só é mantida no caminho.
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encPath = (p: string) => p.split('/').map(enc).join('/');

export interface SignedRequest { url: string; method: string; headers: Record<string, string>; body?: Uint8Array }

export function signRequest(cfg: S3Config, req: { method: string; key?: string; query?: Record<string, string>; body?: Uint8Array; headers?: Record<string, string>; now?: Date }): SignedRequest {
  const now = req.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''); // 20130524T000000Z
  const date = amzDate.slice(0, 8);
  let host: string, path: string, scheme: string;
  const objPath = req.key === undefined ? '' : `/${encPath(cfg.prefix + req.key)}`;
  if (cfg.endpoint) {
    const u = new URL(cfg.endpoint);
    scheme = u.protocol; host = u.host;
    path = cfg.pathStyle ? `${u.pathname.replace(/\/$/, '')}/${enc(cfg.bucket)}${objPath}` : `${u.pathname.replace(/\/$/, '')}${objPath}`;
    if (!cfg.pathStyle) host = `${cfg.bucket}.${u.host}`;
  } else {
    scheme = 'https:';
    host = cfg.pathStyle ? `s3.${cfg.region}.amazonaws.com` : `${cfg.bucket}.s3.${cfg.region}.amazonaws.com`;
    path = cfg.pathStyle ? `/${enc(cfg.bucket)}${objPath}` : (objPath || '/');
  }
  if (path === '') path = '/';
  const query = Object.entries(req.query ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const canonicalQuery = query.map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&');
  const payloadHash = sha256(req.body ?? '');
  const headers: Record<string, string> = { ...(req.headers ?? {}), host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]));
  const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join('');
  const signedHeaders = names.join(';');
  const canonical = [req.method, path, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${cfg.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, date);
  const kSigning = hmac(hmac(hmac(kDate, cfg.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  delete headers.host; // o fetch define o Host sozinho
  return { url: `${scheme}//${host}${path}${canonicalQuery ? `?${canonicalQuery}` : ''}`, method: req.method, headers, body: req.body };
}

// ---- respostas

const unescapeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function parseList(xml: string, prefix: string): { keys: string[]; truncated: boolean; next?: string } {
  const keys = [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((m) => unescapeXml(m[1]!)).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];
  return { keys, truncated, next: next ? unescapeXml(next) : undefined };
}

// Lê a configuração do ambiente. Sem bucket e credenciais, devolve null (usa o disco).
export function s3ConfigFromEnv(e: Record<string, string | undefined>): S3Config | null {
  const bucket = e.S3_BUCKET?.trim(), accessKeyId = e.S3_ACCESS_KEY_ID?.trim(), secretAccessKey = e.S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  const endpoint = e.S3_ENDPOINT?.trim() || undefined;
  if (endpoint && !/^https?:\/\/[^\s/]+(\/.*)?$/.test(endpoint)) throw new Error('S3_ENDPOINT inválido.');
  const style = e.S3_FORCE_PATH_STYLE?.trim().toLowerCase();
  const prefixRaw = (e.S3_PREFIX ?? '').trim().replace(/^\/+/, '');
  return {
    endpoint, region: e.S3_REGION?.trim() || 'us-east-1', bucket, accessKeyId, secretAccessKey,
    pathStyle: style ? style === 'true' : Boolean(endpoint), prefix: prefixRaw && !prefixRaw.endsWith('/') ? `${prefixRaw}/` : prefixRaw,
  };
}
