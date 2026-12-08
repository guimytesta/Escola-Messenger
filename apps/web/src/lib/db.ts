import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@escola/db';
import { env } from './env.ts';

// Toda conexão do pool já nasce com app.school_id definido: o RLS do PostgreSQL
// limita o papel da aplicação à escola desta instalação, inclusive nas consultas do Better Auth.
const g = globalThis as unknown as { __escolaPool?: Pool };

export function pool(): Pool {
  if (!g.__escolaPool) {
    const e = env();
    g.__escolaPool = new Pool({
      connectionString: e.databaseUrl,
      options: `-c app.school_id=${e.schoolId}`,
      max: 10,
    });
  }
  return g.__escolaPool;
}

export function db() {
  return drizzle(pool(), { schema });
}
export { schema };
