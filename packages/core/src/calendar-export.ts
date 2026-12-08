// Exportação de evento para a agenda pessoal: arquivo .ics (RFC 5545) e link do Google Agenda. Sem dependências.
export interface ExportEvent {
  id: string; title: string; description?: string | null; location?: string | null;
  startsAt: Date; endsAt?: Date | null; allDay: boolean;
}

const TZ = 'America/Sao_Paulo';
const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, ''); // 20261124T213000Z
const pad = (n: number) => String(n).padStart(2, '0');

// Dia (AAAAMMDD) no fuso da escola, para eventos de dia inteiro.
function schoolDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replaceAll('-', '');
}
function nextDay(yyyymmdd: string): string {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8) + 1));
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

// Início e fim em formato de agenda. Dia inteiro: datas sem hora, com fim no dia seguinte (exclusivo).
export function eventTimes(e: ExportEvent): { start: string; end: string; allDay: boolean } {
  if (e.allDay) {
    const s = schoolDay(e.startsAt);
    const last = e.endsAt ? schoolDay(e.endsAt) : s;
    return { start: s, end: nextDay(last < s ? s : last), allDay: true };
  }
  const end = e.endsAt && e.endsAt > e.startsAt ? e.endsAt : new Date(e.startsAt.getTime() + 3600_000); // sem término: 1 hora
  return { start: utc(e.startsAt), end: utc(end), allDay: false };
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Linhas com mais de 75 bytes continuam na seguinte, começando por espaço (sem cortar um caractere ao meio).
function fold(line: string): string {
  const out: string[] = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length === 0 ? 75 : 74)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

// Local do evento: endereço em texto ou link do Google Maps colado pela escola.
export const isLocationUrl = (loc: string): boolean => /^https?:\/\/\S+$/i.test(loc.trim());
export function mapsUrl(loc: string): string {
  const l = loc.trim();
  return isLocationUrl(l) ? l : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l)}`;
}
// Descrição levada à agenda: texto do evento + link do mapa (a agenda dos pais abre o endereço com um toque).
function withMap(e: ExportEvent): string {
  const parts = [e.description?.trim(), e.location ? `Mapa: ${mapsUrl(e.location)}` : ''].filter(Boolean);
  return parts.join('\n\n');
}

export function buildIcs(e: ExportEvent, now: Date = new Date()): string {
  const t = eventTimes(e);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//escola-messenger//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${e.id}@escola-messenger`, `DTSTAMP:${utc(now)}`,
    t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART:${t.start}`,
    t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND:${t.end}`,
    `SUMMARY:${esc(e.title)}`,
    ...(withMap(e) ? [`DESCRIPTION:${esc(withMap(e))}`] : []),
    ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function googleCalendarUrl(e: ExportEvent): string {
  const t = eventTimes(e);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${t.start}/${t.end}` });
  if (withMap(e)) q.set('details', withMap(e).slice(0, 1500));
  if (e.location) q.set('location', e.location);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

// Nome de arquivo seguro para o download.
export const icsFileName = (title: string): string =>
  `${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'evento'}.ics`;
