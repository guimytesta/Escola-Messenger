// Rotina diária: categorias, validação dos dados de cada uma e texto para exibir. Sem dependências.
export type RoutineCategory = 'meal' | 'sleep' | 'hygiene' | 'activity' | 'behavior' | 'note';
export const ROUTINE_CATEGORIES: RoutineCategory[] = ['meal', 'sleep', 'hygiene', 'activity', 'behavior', 'note'];

// Cada categoria pertence a um recurso da matriz de permissões. Sono e higiene são dados restritos
// (mesma camada da saúde): o responsável só vê com a sinalização view_health no vínculo.
export type RoutineResource = 'routine_meals' | 'routine_restricted' | 'routine';
export const CATEGORY_RESOURCE: Record<RoutineCategory, RoutineResource> = {
  meal: 'routine_meals', sleep: 'routine_restricted', hygiene: 'routine_restricted',
  activity: 'routine', behavior: 'routine', note: 'routine',
};

export const CATEGORY_LABEL: Record<RoutineCategory, string> = {
  meal: 'Alimentação', sleep: 'Sono', hygiene: 'Higiene', activity: 'Atividades', behavior: 'Comportamento', note: 'Observações',
};

export const MEALS = { breakfast: 'Café da manhã', lunch: 'Almoço', snack: 'Lanche', dinner: 'Jantar' } as const;
export const AMOUNTS = { nothing: 'não comeu', little: 'comeu pouco', half: 'comeu metade', all: 'comeu tudo' } as const;
export const HYGIENE = { diaper: 'Troca de fralda', bath: 'Banho', toilet: 'Uso do banheiro', teeth: 'Escovação dos dentes', hands: 'Lavagem das mãos' } as const;
export const MOODS = { happy: 'Alegre', calm: 'Tranquilo', agitated: 'Agitado', sad: 'Triste', tired: 'Cansado' } as const;

export type RoutineData = Record<string, string>;
export type Validation = { ok: true; data: RoutineData } | { ok: false; errors: string[] };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const oneOf = (obj: Record<string, string>, v: unknown): v is string => typeof v === 'string' && Object.hasOwn(obj, v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

// Remove campos desconhecidos e confere cada valor; nada além do esperado vai para o banco.
export function validateRoutine(category: RoutineCategory, raw: Record<string, unknown>): Validation {
  const errors: string[] = [];
  const out: RoutineData = {};
  const note = (max: number, key = 'note') => {
    const n = text(raw[key]);
    if (n.length > max) errors.push(`Texto longo demais (máximo ${max} caracteres).`);
    else if (n) out[key] = n;
  };
  switch (category) {
    case 'meal':
      if (oneOf(MEALS, raw.meal)) out.meal = raw.meal; else errors.push('Escolha a refeição.');
      if (oneOf(AMOUNTS, raw.amount)) out.amount = raw.amount; else errors.push('Informe quanto o aluno comeu.');
      note(200);
      break;
    case 'sleep': {
      const from = text(raw.from), to = text(raw.to);
      if (!TIME.test(from) || !TIME.test(to)) errors.push('Informe o horário de início e de fim do sono (HH:MM).');
      else if (to <= from) errors.push('O fim do sono precisa ser depois do início.');
      else { out.from = from; out.to = to; }
      note(200);
      break;
    }
    case 'hygiene':
      if (oneOf(HYGIENE, raw.kind)) out.kind = raw.kind; else errors.push('Escolha o tipo de cuidado.');
      note(200);
      break;
    case 'behavior':
      if (oneOf(MOODS, raw.mood)) out.mood = raw.mood; else errors.push('Escolha como o aluno estava.');
      note(300);
      break;
    case 'activity':
    case 'note': {
      const t = text(raw.text);
      if (!t) errors.push(category === 'activity' ? 'Descreva a atividade.' : 'Escreva a observação.');
      else if (t.length > (category === 'activity' ? 500 : 1000)) errors.push('Texto longo demais.');
      else out.text = t;
      break;
    }
    default: errors.push('Categoria inválida.');
  }
  return errors.length ? { ok: false, errors } : { ok: true, data: out };
}

// Texto curto para a linha do tempo.
export function describeRoutine(category: RoutineCategory, d: RoutineData): string {
  const extra = d.note ? ` — ${d.note}` : '';
  switch (category) {
    case 'meal': return `${MEALS[d.meal as keyof typeof MEALS] ?? 'Refeição'}: ${AMOUNTS[d.amount as keyof typeof AMOUNTS] ?? ''}${extra}`;
    case 'sleep': return `Dormiu das ${d.from} às ${d.to}${extra}`;
    case 'hygiene': return `${HYGIENE[d.kind as keyof typeof HYGIENE] ?? 'Higiene'}${extra}`;
    case 'behavior': return `${MOODS[d.mood as keyof typeof MOODS] ?? ''}${extra}`;
    default: return d.text ?? '';
  }
}

export function isRoutineCategory(v: unknown): v is RoutineCategory {
  return typeof v === 'string' && (ROUTINE_CATEGORIES as string[]).includes(v);
}
