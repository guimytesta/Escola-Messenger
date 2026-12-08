// Datas no fuso da escola. Hoje fixo em America/Sao_Paulo (UTC-3, sem horário de verão desde 2019);
// vira configuração da escola quando houver instalações em outros fusos.
export const SCHOOL_TZ = 'America/Sao_Paulo';
const OFFSET = '-03:00';

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: SCHOOL_TZ });
const dayLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: SCHOOL_TZ });
const timeOnly = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: SCHOOL_TZ });
const monthLong = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: SCHOOL_TZ });
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: SCHOOL_TZ });

export const formatDateTime = (d: Date) => dateTime.format(d);
export const formatDay = (d: Date) => dayLong.format(d);
export const formatTime = (d: Date) => timeOnly.format(d);
export const formatMonth = (d: Date) => monthLong.format(d);
export const dayKey = (d: Date) => isoDay.format(d); // AAAA-MM-DD no fuso da escola

// "2026-11-14T09:30" (campo datetime-local) ou "2026-11-14" (dia inteiro) -> Date; null se inválido.
export function parseLocal(value: string, allDay = false): Date | null {
  const v = value.trim();
  const ok = allDay ? /^\d{4}-\d{2}-\d{2}$/.test(v) : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v);
  if (!ok) return null;
  const d = new Date(allDay ? `${v}T00:00:00${OFFSET}` : `${v}:00${OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Intervalo do mês "AAAA-MM" no fuso da escola.
export function monthRange(ym: string | undefined): { from: Date; to: Date; key: string; prev: string; next: string } {
  const now = dayKey(new Date()).slice(0, 7);
  const key = /^\d{4}-(0[1-9]|1[0-2])$/.test(ym ?? '') ? ym! : now;
  const [y, m] = key.split('-').map(Number) as [number, number];
  const shift = (delta: number) => {
    const t = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const edge = (k: string) => new Date(`${k}-01T00:00:00${OFFSET}`);
  return { from: edge(key), to: edge(shift(1)), key, prev: shift(-1), next: shift(1) };
}
