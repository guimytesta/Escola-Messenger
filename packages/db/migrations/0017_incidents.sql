-- 0017 Ocorrências do aluno. Registro do dia: sob a trava de presença. O conteúdo não muda; a coordenação pode
-- liberar ao responsável (e só então ele vê). Ocorrência liberada não volta a ser oculta.

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance', 'health', 'consent', 'incident'));
ALTER TABLE notification_preferences DROP CONSTRAINT notification_preferences_kind_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance', 'health', 'consent', 'incident'));
ALTER TABLE domain_events DROP CONSTRAINT domain_events_type_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_type_check CHECK (type IN ('post.published', 'event.created', 'message.sent', 'attendance.absent', 'health.notice', 'consent.created', 'incident.released'));

CREATE TABLE incidents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL,
  occurred_on   date NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('behavior', 'conflict', 'accident', 'health', 'other')),
  severity      text NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
  description   text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 2000),
  actions_taken text NOT NULL DEFAULT '' CHECK (length(actions_taken) <= 1000),
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  released_by   uuid REFERENCES users(id),
  released_at   timestamptz,
  CHECK ((released_by IS NULL) = (released_at IS NULL)),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX incidents_student_idx ON incidents (student_id, occurred_on DESC);

CREATE TRIGGER require_presence BEFORE INSERT ON incidents
  FOR EACH ROW EXECUTE FUNCTION daily_requires_presence('occurred_on');

-- Só a liberação muda, uma vez.
CREATE FUNCTION incidents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.school_id, NEW.student_id, NEW.occurred_on, NEW.kind, NEW.severity, NEW.description, NEW.actions_taken, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.school_id, OLD.student_id, OLD.occurred_on, OLD.kind, OLD.severity, OLD.description, OLD.actions_taken, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'ocorrência não pode ser alterada' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.released_at IS NOT NULL AND (NEW.released_at IS DISTINCT FROM OLD.released_at OR NEW.released_by IS DISTINCT FROM OLD.released_by) THEN
    RAISE EXCEPTION 'ocorrência já liberada' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE UPDATE ON incidents FOR EACH ROW EXECUTE FUNCTION incidents_guard();

CREATE OR REPLACE FUNCTION student_has_daily_records(p_student uuid, p_date date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM routine_entries r WHERE r.student_id = p_student AND r.record_date = p_date)
      OR EXISTS (SELECT 1 FROM book_loans l WHERE l.student_id = p_student AND l.loaned_on = p_date)
      OR EXISTS (SELECT 1 FROM medication_administrations a WHERE a.student_id = p_student AND a.administered_on = p_date)
      OR EXISTS (SELECT 1 FROM incidents i WHERE i.student_id = p_student AND i.occurred_on = p_date)
$$;

ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON incidents USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE ON incidents TO escola_app;   -- sem DELETE
  END IF;
END
$$;
