import { DEFAULT_MATRIX } from './policy.ts';
import type { Role } from './policy.ts';

export const ROLE_LABELS: Record<Role, string> = {
  technical_admin: 'Administração técnica', school_admin: 'Administração da escola',
  director: 'Direção', coordinator: 'Coordenação', secretary: 'Secretaria', teacher: 'Professor(a)',
  assistant: 'Auxiliar', nurse: 'Enfermaria', kitchen: 'Cozinha', librarian: 'Biblioteca',
  guardian: 'Responsável',
};

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

// Gera SQL idempotente dos papéis padrão para uma escola.
export function roleSeedSql(schoolId: string): string {
  const out: string[] = [];
  for (const [role, cells] of Object.entries(DEFAULT_MATRIX)) {
    out.push(
      `INSERT INTO roles (school_id, key, name, is_system) VALUES (${q(schoolId)}, ${q(role)}, ${q(ROLE_LABELS[role as Role])}, true) ON CONFLICT (school_id, key) DO NOTHING;`,
    );
    for (const [resource, cell] of Object.entries(cells)) {
      if (!cell) continue;
      out.push(
        `INSERT INTO role_permissions (role_id, resource, level, scope) SELECT id, ${q(resource)}, ${q(cell[0])}, ${q(cell[1])} FROM roles WHERE school_id = ${q(schoolId)} AND key = ${q(role)} ON CONFLICT (role_id, resource) DO NOTHING;`,
      );
    }
  }
  return out.join('\n');
}

export const DEFAULT_ENVIRONMENTS = [
  ['mural', 'Mural'], ['classroom', 'Sala de aula'], ['library', 'Biblioteca'],
  ['infirmary', 'Enfermaria'], ['kitchen', 'Cozinha'], ['coordination', 'Coordenação'],
  ['secretary', 'Secretaria'],
] as const;

// SQL idempotente dos ambientes padrão de uma escola.
export function environmentSeedSql(schoolId: string): string {
  return DEFAULT_ENVIRONMENTS.map(([key, name]) =>
    `INSERT INTO environments (school_id, key, display_name) VALUES (${q(schoolId)}, ${q(key)}, ${q(name)}) ON CONFLICT (school_id, key) DO NOTHING;`,
  ).join('\n');
}
