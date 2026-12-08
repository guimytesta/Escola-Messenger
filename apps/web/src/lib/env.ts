// Variáveis de ambiente validadas na primeira leitura (não no import, para o build não exigi-las).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Env {
  databaseUrl: string;
  schoolId: string;
  authSecret: string;
  publicOrigin: string; // https://dominio (sem caminho)
  basePath: string; // '' ou '/messenger'
  secureCookies: boolean;
  storageDir: string; // onde ficam os arquivos enviados (volume do Docker)
  vapid: { publicKey: string; privateKey: string; subject: string } | null; // push desligado se ausente
}

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const problems: string[] = [];
  const get = (name: string) => {
    const v = process.env[name]?.trim();
    if (!v) problems.push(`${name} não definida`);
    return v ?? '';
  };
  const databaseUrl = get('DATABASE_URL');
  const schoolId = get('SCHOOL_ID');
  const authSecret = get('AUTH_SECRET');
  const publicUrl = get('PUBLIC_URL');
  if (schoolId && !UUID.test(schoolId)) problems.push('SCHOOL_ID deve ser um UUID');
  if (authSecret && authSecret.length < 32) problems.push('AUTH_SECRET deve ter ao menos 32 caracteres');
  let publicOrigin = '';
  let secureCookies = true;
  try {
    const u = new URL(publicUrl);
    publicOrigin = u.origin;
    secureCookies = u.protocol === 'https:';
    if (!secureCookies && process.env.NODE_ENV === 'production' && u.hostname !== 'localhost') {
      problems.push('PUBLIC_URL deve usar https em produção');
    }
  } catch {
    if (publicUrl) problems.push('PUBLIC_URL inválida');
  }
  if (problems.length) throw new Error(`Configuração inválida: ${problems.join('; ')}`);
  cached = {
    databaseUrl, schoolId, authSecret, publicOrigin, secureCookies,
    basePath: process.env.NEXT_PUBLIC_BASE_PATH ?? '',
    storageDir: process.env.STORAGE_DIR?.trim() || `${process.cwd()}/.data/files`,
    vapid: process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ? { publicKey: process.env.VAPID_PUBLIC_KEY.trim(), privateKey: process.env.VAPID_PRIVATE_KEY.trim(), subject: (process.env.VAPID_SUBJECT?.trim() || publicOrigin) }
      : null,
  };
  return cached;
}
