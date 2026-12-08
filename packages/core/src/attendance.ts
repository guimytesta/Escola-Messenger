// Regra central: presença é pré-requisito para registros diários.
export type AttendanceStatus = 'not_recorded' | 'present' | 'absent';

export type DailyBlockedReason = 'not_recorded' | 'absent';
export type DailyCheck = { ok: true } | { ok: false; reason: DailyBlockedReason };

// Sob a trava: rotina diária, medicamentos, retirada de livros e ocorrências.
export function checkDailyRecordAllowed(status: AttendanceStatus | undefined): DailyCheck {
  if (status === 'present') return { ok: true };
  return { ok: false, reason: status === 'absent' ? 'absent' : 'not_recorded' };
}

export interface StatusChange {
  from: AttendanceStatus;
  to: AttendanceStatus;
  hasDailyRecords: boolean;
  actorCanOverride: boolean; // coordenação
  isPastDay?: boolean; // data do registro anterior ao dia corrente da escola
  actorCanCorrectPast?: boolean; // coordenação ou secretaria
  justification?: string;
}
export type ChangeCheck =
  | { ok: true }
  | { ok: false; reason: 'has_records' | 'past_day_forbidden' | 'justification_required' };

export function checkStatusChange(c: StatusChange): ChangeCheck {
  if (c.from === c.to) return { ok: true };
  const removesPresence = c.from === 'present' && c.to !== 'present';
  const overriding = removesPresence && c.hasDailyRecords;
  if (overriding && !c.actorCanOverride) return { ok: false, reason: 'has_records' };
  if (c.isPastDay && !c.actorCanCorrectPast) return { ok: false, reason: 'past_day_forbidden' };
  if ((overriding || c.isPastDay) && !c.justification?.trim()) {
    return { ok: false, reason: 'justification_required' };
  }
  return { ok: true };
}
