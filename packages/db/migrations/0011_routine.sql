-- 0011 Rotina diária do aluno (alimentação, sono, higiene, atividades, comportamento, observações).
-- Sob a trava de presença: o banco só aceita o registro se o aluno está PRESENTE naquele dia.

CREATE TABLE routine_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL,
  record_date date NOT NULL,
  category    text NOT NULL CHECK (category IN ('meal', 'sleep', 'hygiene', 'activity', 'behavior', 'note')),
  data        jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 4096),
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX routine_entries_day_idx ON routine_entries (student_id, record_date);
CREATE INDEX routine_entries_class_day_idx ON routine_entries (school_id, record_date);

CREATE TRIGGER require_presence BEFORE INSERT ON routine_entries
  FOR EACH ROW EXECUTE FUNCTION daily_requires_presence('record_date');

-- A rotina entra na lista de registros que impedem desfazer a presença.
CREATE OR REPLACE FUNCTION student_has_daily_records(p_student uuid, p_date date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM routine_entries r WHERE r.student_id = p_student AND r.record_date = p_date)
$$;

ALTER TABLE routine_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON routine_entries USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, DELETE ON routine_entries TO escola_app;   -- sem UPDATE: corrigir é apagar e lançar de novo (auditado)
  END IF;
END
$$;
