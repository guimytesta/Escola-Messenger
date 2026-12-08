-- 0014 Alertas de saúde do aluno (alergias, restrições alimentares, condições). Visíveis à enfermaria, à cozinha
-- (só estes alertas, não a ficha) e à equipe da turma. O responsável informa; a enfermaria valida.

CREATE TABLE health_alerts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id    uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  student_id   uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('allergy', 'food_restriction', 'condition')),
  severity     text NOT NULL DEFAULT 'attention' CHECK (severity IN ('attention', 'severe')),
  description  text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  active       boolean NOT NULL DEFAULT true,
  created_by   uuid NOT NULL REFERENCES users(id),
  validated_by uuid REFERENCES users(id),
  validated_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((validated_by IS NULL) = (validated_at IS NULL)),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX health_alerts_student_idx ON health_alerts (student_id) WHERE active;
CREATE INDEX health_alerts_school_idx ON health_alerts (school_id) WHERE active;

ALTER TABLE health_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON health_alerts USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE ON health_alerts TO escola_app;   -- sem DELETE: arquivar (active = false), auditado
  END IF;
END
$$;
