-- 0015 Medicamentos: autorização (receita enviada pelo responsável, validada pela enfermaria) e administração
-- (registro do dia, sob a trava de presença). Aviso ao responsável por evento de domínio.

-- Aviso de saúde ao responsável
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance', 'health'));
ALTER TABLE notification_preferences DROP CONSTRAINT notification_preferences_kind_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance', 'health'));
ALTER TABLE domain_events DROP CONSTRAINT domain_events_type_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_type_check CHECK (type IN ('post.published', 'event.created', 'message.sent', 'attendance.absent', 'health.notice'));

CREATE TABLE medications (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL,
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  dose          text NOT NULL CHECK (length(btrim(dose)) BETWEEN 1 AND 120),
  schedule      text NOT NULL CHECK (length(btrim(schedule)) BETWEEN 1 AND 300),   -- horários e orientações da receita
  start_date    date NOT NULL,
  end_date      date NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'validated', 'rejected', 'cancelled')),
  reject_reason text CHECK (reject_reason IS NULL OR length(reject_reason) BETWEEN 1 AND 300),
  submitted_by  uuid NOT NULL REFERENCES users(id),
  decided_by    uuid REFERENCES users(id),
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date AND end_date <= start_date + 366),
  CHECK (NOT (status IN ('validated', 'rejected')) OR decided_by IS NOT NULL),   -- cancelar uma validada mantém quem validou
  CHECK (status <> 'pending' OR decided_by IS NULL),
  CHECK ((status = 'rejected') = (reject_reason IS NOT NULL)),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX medications_student_idx ON medications (student_id, status);

-- Documento (foto da receita) vinculado à autorização
ALTER TABLE attachments ADD COLUMN medication_id uuid REFERENCES medications(id) ON DELETE CASCADE;
ALTER TABLE attachments DROP CONSTRAINT attachments_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_one_parent CHECK (num_nonnulls(message_id, post_id, medication_id) <= 1);
CREATE INDEX attachments_medication_idx ON attachments (medication_id) WHERE medication_id IS NOT NULL;
DROP INDEX attachments_orphan_idx;
CREATE INDEX attachments_orphan_idx ON attachments (uploader_id, created_at) WHERE message_id IS NULL AND post_id IS NULL AND medication_id IS NULL;

CREATE OR REPLACE FUNCTION attachments_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.uploader_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: usuário de outra escola';
  END IF;
  IF NEW.message_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.id = NEW.message_id AND m.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: mensagem de outra escola';
  END IF;
  IF NEW.post_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = NEW.post_id AND p.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: recado de outra escola';
  END IF;
  IF NEW.medication_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM medications m WHERE m.id = NEW.medication_id AND m.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: medicamento de outra escola';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION attachments_link_once() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.message_id IS NOT NULL OR OLD.post_id IS NOT NULL OR OLD.medication_id IS NOT NULL)
     AND (NEW.message_id IS DISTINCT FROM OLD.message_id OR NEW.post_id IS DISTINCT FROM OLD.post_id OR NEW.medication_id IS DISTINCT FROM OLD.medication_id) THEN
    RAISE EXCEPTION 'attachments: anexo já vinculado';
  END IF;
  IF NEW.uploader_id <> OLD.uploader_id OR NEW.storage_key <> OLD.storage_key OR NEW.mime <> OLD.mime THEN
    RAISE EXCEPTION 'attachments: campos imutáveis';
  END IF;
  RETURN NEW;
END;
$$;

-- Depois de decidida, a autorização não muda de conteúdo; só transições permitidas.
CREATE FUNCTION medications_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.student_id, NEW.name, NEW.dose, NEW.schedule, NEW.start_date, NEW.end_date, NEW.submitted_by)
     IS DISTINCT FROM (OLD.student_id, OLD.name, OLD.dose, OLD.schedule, OLD.start_date, OLD.end_date, OLD.submitted_by) THEN
    RAISE EXCEPTION 'medicamento: conteúdo não pode ser alterado (envie nova autorização)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('pending', 'validated', 'rejected', 'cancelled'))
       OR (OLD.status = 'validated' AND NEW.status IN ('validated', 'cancelled'))
       OR (OLD.status = NEW.status)) THEN
    RAISE EXCEPTION 'medicamento: mudança de situação não permitida' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE UPDATE ON medications FOR EACH ROW EXECUTE FUNCTION medications_guard();

CREATE TABLE medication_administrations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  medication_id   uuid NOT NULL,
  student_id      uuid NOT NULL,
  administered_on date NOT NULL,
  administered_at timestamptz NOT NULL DEFAULT now(),
  dose_given      text NOT NULL CHECK (length(btrim(dose_given)) BETWEEN 1 AND 120),
  note            text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  administered_by uuid NOT NULL REFERENCES users(id),
  FOREIGN KEY (school_id, medication_id) REFERENCES medications (school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX medication_admin_day_idx ON medication_administrations (student_id, administered_on);

CREATE TRIGGER require_presence BEFORE INSERT ON medication_administrations
  FOR EACH ROW EXECUTE FUNCTION daily_requires_presence('administered_on');

-- Só se administra medicamento validado, do próprio aluno e dentro do período.
CREATE FUNCTION medication_admin_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m medications%ROWTYPE;
BEGIN
  SELECT * INTO m FROM medications WHERE school_id = NEW.school_id AND id = NEW.medication_id;
  IF m.student_id IS DISTINCT FROM NEW.student_id THEN RAISE EXCEPTION 'medicamento de outro aluno' USING ERRCODE = 'P0001'; END IF;
  IF m.status <> 'validated' THEN RAISE EXCEPTION 'medicamento sem autorização validada' USING ERRCODE = 'P0001'; END IF;
  IF NEW.administered_on < m.start_date OR NEW.administered_on > m.end_date THEN RAISE EXCEPTION 'medicamento fora do período autorizado' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_authorization BEFORE INSERT ON medication_administrations FOR EACH ROW EXECUTE FUNCTION medication_admin_check();

CREATE OR REPLACE FUNCTION student_has_daily_records(p_student uuid, p_date date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM routine_entries r WHERE r.student_id = p_student AND r.record_date = p_date)
      OR EXISTS (SELECT 1 FROM book_loans l WHERE l.student_id = p_student AND l.loaned_on = p_date)
      OR EXISTS (SELECT 1 FROM medication_administrations a WHERE a.student_id = p_student AND a.administered_on = p_date)
$$;

ALTER TABLE medications ENABLE ROW LEVEL SECURITY;
ALTER TABLE medication_administrations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON medications USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON medication_administrations USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE ON medications TO escola_app;
    GRANT SELECT, INSERT ON medication_administrations TO escola_app;   -- histórico imutável
  END IF;
END
$$;
