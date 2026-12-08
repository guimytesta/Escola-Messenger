-- 0018 Observação geral da turma no dia (rotina). Uma por turma e dia, editável no mesmo dia por quem lança a rotina.
-- Não é dado de um aluno: não está sob a trava de presença.

CREATE TABLE routine_class_notes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  class_id   uuid NOT NULL,
  note_date  date NOT NULL,
  body       text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
  updated_by uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, class_id, note_date),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id) ON DELETE CASCADE
);

ALTER TABLE routine_class_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON routine_class_notes USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON routine_class_notes TO escola_app;
  END IF;
END
$$;
