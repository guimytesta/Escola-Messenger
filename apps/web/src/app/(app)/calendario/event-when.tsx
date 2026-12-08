'use client';

import { useState } from 'react';

// Quando: com "Dia inteiro" pede só datas; sem ele, data e hora.
export function EventWhen() {
  const [allDay, setAllDay] = useState(false);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="font-medium">Quando *</legend>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" name="allDay" className="size-5" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        <span>Dia inteiro</span>
      </label>
      {allDay ? (
        <>
          <label className="flex flex-col gap-1"><span>Data</span><input className="field" type="date" name="startDate" required /></label>
          <label className="flex flex-col gap-1"><span>Última data (se durar mais de um dia)</span><input className="field" type="date" name="endDate" /></label>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1"><span>Início</span><input className="field" type="datetime-local" name="startsAt" required /></label>
          <label className="flex flex-col gap-1"><span>Término (opcional)</span><input className="field" type="datetime-local" name="endsAt" /></label>
        </>
      )}
    </fieldset>
  );
}
