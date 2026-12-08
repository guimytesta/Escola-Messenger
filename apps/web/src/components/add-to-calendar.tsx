import { googleCalendarUrl } from '@escola/core';
import type { ExportEvent } from '@escola/core';
import { DownloadLink } from '@/components/download-link.tsx';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// "Adicionar ao meu calendário": link do Google Agenda e arquivo .ics (Apple, Outlook e outros).
export function AddToCalendar({ event }: { event: ExportEvent }) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <a className="btn-ghost text-sm" href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer">Google Agenda ↗</a>
      <DownloadLink className="btn-ghost text-sm" href={`${BASE}/api/calendar/${event.id}/ics`} filename="evento.ics">Apple, Outlook e outros (.ics)</DownloadLink>
    </div>
  );
}
