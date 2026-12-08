import { Check } from './action-form.tsx';

export interface AudienceOptions {
  school: boolean;
  levels: { id: string; name: string }[];
  shifts: { id: string; name: string }[];
  classes: { id: string; name: string; year: number }[];
}

// Caixas de seleção do público; os valores seguem o formato "tipo:id" lido por parseAudiences.
export function AudiencePicker({ options, idPrefix }: { options: AudienceOptions; idPrefix: string }) {
  const empty = !options.school && !options.levels.length && !options.shifts.length && !options.classes.length;
  return (
    <fieldset aria-describedby={`${idPrefix}-hint`}>
      <legend className="font-medium">Quem vai receber *</legend>
      <p id={`${idPrefix}-hint`} className="text-sm text-muted">Só essas pessoas veem e recebem o aviso.</p>
      {empty && <p className="text-sm">Você não tem turmas vinculadas para publicar.</p>}
      {options.school && <Check label="Toda a escola" name="aud" value="school:" />}
      {options.levels.length > 0 && <p className="mt-2 text-sm font-medium">Níveis de ensino</p>}
      {options.levels.map((l) => <Check key={l.id} label={l.name} name="aud" value={`level:${l.id}`} />)}
      {options.shifts.length > 0 && <p className="mt-2 text-sm font-medium">Turnos</p>}
      {options.shifts.map((l) => <Check key={l.id} label={l.name} name="aud" value={`shift:${l.id}`} />)}
      {options.classes.length > 0 && <p className="mt-2 text-sm font-medium">Turmas</p>}
      {options.classes.map((c) => <Check key={c.id} label={`${c.name} (${c.year})`} name="aud" value={`class:${c.id}`} />)}
    </fieldset>
  );
}
