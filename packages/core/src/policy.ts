// Motor de permissões (puro, sem dependências). Negação por padrão.
export type Role =
  | 'technical_admin' | 'school_admin' | 'director' | 'coordinator' | 'secretary'
  | 'teacher' | 'assistant' | 'nurse' | 'kitchen' | 'librarian' | 'guardian';

export type Resource =
  | 'directory' | 'registry' | 'mural' | 'chat_classroom' | 'library' | 'infirmary' | 'infirmary_summary'
  | 'routine' | 'routine_meals' | 'routine_restricted' | 'attendance' | 'calendar' | 'coordination'
  | 'secretary_desk' | 'incidents' | 'authorizations' | 'audit' | 'settings';

export type Level = 'none' | 'read' | 'write' | 'admin';
export type Action = 'read' | 'write' | 'admin';
export type Scope = 'all' | 'linked';
export type Cell = readonly [Level, Scope];
export type Matrix = Record<Role, Partial<Record<Resource, Cell>>>;

const RANK: Record<Level, number> = { none: 0, read: 1, write: 2, admin: 3 };

const A: Cell = ['admin', 'all'];
const W: Cell = ['write', 'all'];
const R: Cell = ['read', 'all'];
const WL: Cell = ['write', 'linked'];
const RL: Cell = ['read', 'linked'];

// Padrão inicial. A escola pode ajustar via role_permissions.
// directory: localizar aluno (nome, turma, foto), sem dados de cadastro.
// routine: atividades, comportamento, observações. routine_meals: alimentação.
// routine_restricted: sono e higiene (mesma camada da saúde).
// mural e calendar: o escopo 'all' do responsável ainda passa pelo filtro de público do módulo.
export const DEFAULT_MATRIX: Matrix = {
  technical_admin: { settings: A },
  school_admin: {
    directory: A, registry: A, mural: A, chat_classroom: A, library: A, infirmary: A, infirmary_summary: A,
    routine: A, routine_meals: A, routine_restricted: A, attendance: A, calendar: A, coordination: A,
    secretary_desk: A, incidents: A, authorizations: A, audit: A, settings: A,
  },
  director: {
    directory: R, registry: R, mural: W, chat_classroom: R, library: R, infirmary: R, infirmary_summary: R,
    routine: R, routine_meals: R, routine_restricted: R, attendance: R, calendar: W, coordination: W,
    secretary_desk: R, incidents: W, authorizations: W, audit: R,
  },
  coordinator: {
    directory: R, registry: RL, mural: W, chat_classroom: R, routine: R, routine_meals: R, routine_restricted: R,
    attendance: A, calendar: W, coordination: W, incidents: W, authorizations: W, audit: RL,
  },
  secretary: {
    directory: R, registry: W, mural: W, attendance: W, calendar: W, secretary_desk: W,
    incidents: R, authorizations: W,
  },
  teacher: {
    directory: R, registry: RL, mural: WL, chat_classroom: WL, library: WL, infirmary_summary: RL,
    routine: WL, routine_meals: WL, routine_restricted: WL, attendance: WL, calendar: R, incidents: WL,
    authorizations: RL,
  },
  assistant: {
    directory: R, registry: RL, mural: R, chat_classroom: WL, library: RL, infirmary_summary: RL,
    routine: WL, routine_meals: WL, routine_restricted: WL, attendance: WL, calendar: R, incidents: WL,
  },
  nurse: {
    directory: R, registry: RL, mural: R, infirmary: W, infirmary_summary: W, routine: RL,
    routine_meals: RL, routine_restricted: RL, calendar: R, incidents: WL, authorizations: WL,
  },
  kitchen: {
    directory: R, mural: R, infirmary_summary: R, routine_meals: R, calendar: R,
  },
  librarian: {
    directory: R, mural: R, library: W, calendar: R,
  },
  guardian: {
    mural: R, chat_classroom: WL, library: RL, infirmary: WL, routine: RL,
    routine_meals: RL, routine_restricted: RL, attendance: RL, calendar: R, coordination: WL,
    secretary_desk: WL, incidents: RL, authorizations: WL,
  },
};

// Recursos que exigem sinalização explícita no vínculo do responsável.
const GUARDIAN_FLAG: Partial<Record<Resource, string>> = {
  infirmary: 'view_health',
  routine_restricted: 'view_health',
};

export interface GuardianLink { studentId: string; permissions: readonly string[] }
export interface Grant {
  resource: Resource; level: Level; classId?: string; studentId?: string; expiresAt?: Date;
}
export interface Subject {
  userId: string;
  schoolId: string;
  roles: readonly Role[];
  classIds?: ReadonlySet<string>;
  studentIds?: ReadonlySet<string>;
  guardianLinks?: readonly GuardianLink[];
  grants?: readonly Grant[];
}
export interface Target {
  schoolId: string; classId?: string; studentId?: string; visibleToGuardian?: boolean;
}
export interface Options { matrix?: Matrix; now?: Date }

function inStaffScope(s: Subject, t: Target): boolean {
  return (t.classId !== undefined && !!s.classIds?.has(t.classId)) ||
    (t.studentId !== undefined && !!s.studentIds?.has(t.studentId));
}

function guardianLinkAllows(s: Subject, resource: Resource, t: Target): boolean {
  if (t.studentId === undefined) return false;
  const link = s.guardianLinks?.find((l) => l.studentId === t.studentId);
  if (!link) return false;
  const flag = GUARDIAN_FLAG[resource];
  if (flag && !link.permissions.includes(flag)) return false;
  if (resource === 'incidents' && t.visibleToGuardian !== true) return false;
  return true;
}

export function can(
  subject: Subject, action: Action, resource: Resource, target: Target, opts: Options = {},
): boolean {
  if (subject.schoolId !== target.schoolId) return false;
  const matrix = opts.matrix ?? DEFAULT_MATRIX;
  const now = opts.now ?? new Date();
  const need = RANK[action];

  for (const role of subject.roles) {
    const cell = matrix[role]?.[resource];
    if (!cell || RANK[cell[0]] < need) continue;
    const scope = cell[1];
    if (role === 'guardian') {
      if (scope === 'all' || guardianLinkAllows(subject, resource, target)) return true;
      continue;
    }
    if (scope === 'all' || inStaffScope(subject, target)) return true;
  }

  for (const g of subject.grants ?? []) {
    if (g.resource !== resource || RANK[g.level] < need) continue;
    if (g.expiresAt && g.expiresAt <= now) continue;
    if (g.classId === undefined && g.studentId === undefined) return true;
    if ((g.classId !== undefined && g.classId === target.classId) ||
        (g.studentId !== undefined && g.studentId === target.studentId)) return true;
  }
  return false;
}

export type ScopeFilter = 'all' | 'none' | { classIds: string[]; studentIds: string[] };

// Para montar consultas de listagem: quais classes/alunos o sujeito pode alcançar.
export function scopeFilter(
  subject: Subject, action: Action, resource: Resource, opts: Options = {},
): ScopeFilter {
  const matrix = opts.matrix ?? DEFAULT_MATRIX;
  const now = opts.now ?? new Date();
  const need = RANK[action];
  const classIds = new Set<string>();
  const studentIds = new Set<string>();

  for (const role of subject.roles) {
    const cell = matrix[role]?.[resource];
    if (!cell || RANK[cell[0]] < need) continue;
    if (cell[1] === 'all') return 'all';
    if (role === 'guardian') {
      const flag = GUARDIAN_FLAG[resource];
      for (const l of subject.guardianLinks ?? []) {
        if (!flag || l.permissions.includes(flag)) studentIds.add(l.studentId);
      }
    } else {
      subject.classIds?.forEach((c) => classIds.add(c));
      subject.studentIds?.forEach((s) => studentIds.add(s));
    }
  }
  for (const g of subject.grants ?? []) {
    if (g.resource !== resource || RANK[g.level] < need) continue;
    if (g.expiresAt && g.expiresAt <= now) continue;
    if (g.classId === undefined && g.studentId === undefined) return 'all';
    if (g.classId !== undefined) classIds.add(g.classId);
    if (g.studentId !== undefined) studentIds.add(g.studentId);
  }
  if (classIds.size === 0 && studentIds.size === 0) return 'none';
  return { classIds: [...classIds], studentIds: [...studentIds] };
}
