-- 0010 Frequência e a trava de presença.
-- Sem registro no dia = "não registrado". Só guardamos o status, quem alterou e quando (sem hora de entrada
-- ou saída); o histórico das mudanças fica na auditoria.

CREATE TABLE attendance_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL,
  record_date   date NOT NULL CHECK (record_date <= current_date + 1),  -- 1 dia de folga por causa do fuso
  status        text NOT NULL CHECK (status IN ('present', 'absent')),
  justification text CHECK (justification IS NULL OR char_length(justification) <= 500),
  changed_by    uuid NOT NULL REFERENCES users(id),
  changed_at    timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, record_date),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX attendance_date_idx ON attendance_records (school_id, record_date);

-- Configurações da escola para frequência e biblioteca.
ALTER TABLE school_settings
  ADD COLUMN attendance jsonb NOT NULL DEFAULT '{"notifyAbsence": true}'::jsonb,
  ADD COLUMN library jsonb NOT NULL DEFAULT '{"loanDays": 7, "maxLoansPerStudent": 2}'::jsonb;

-- Novo tipo de aviso: frequência.
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance'));
ALTER TABLE notification_preferences DROP CONSTRAINT notification_preferences_kind_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance'));
ALTER TABLE domain_events DROP CONSTRAINT domain_events_type_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_type_check CHECK (type IN ('post.published', 'event.created', 'message.sent', 'attendance.absent'));

-- ---------------------------------------------------------------- a trava

-- Quais registros diários existem para o aluno no dia. Cada módulo sob a trava (rotina, empréstimos de livros,
-- medicamentos, ocorrências) acrescenta a sua tabela aqui, com CREATE OR REPLACE.
CREATE FUNCTION student_has_daily_records(p_student uuid, p_date date) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT false $$;

-- Gatilho dos registros diários: só entra se o aluno está PRESENTE naquele dia. Argumento: nome da coluna de data.
CREATE FUNCTION daily_requires_presence() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE d date := (to_jsonb(NEW) ->> TG_ARGV[0])::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM attendance_records a
                 WHERE a.student_id = NEW.student_id AND a.record_date = d AND a.status = 'present') THEN
    RAISE EXCEPTION 'presença não registrada: o aluno precisa estar presente em % para este registro', d;
  END IF;
  RETURN NEW;
END;
$$;

-- Presença com registros no dia só é desfeita pela coordenação (o serviço liga app.attendance_override
-- na transação, com justificativa e auditoria). A data e o aluno do registro nunca mudam.
CREATE FUNCTION attendance_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.student_id <> OLD.student_id OR NEW.record_date <> OLD.record_date) THEN
    RAISE EXCEPTION 'attendance_records: aluno e data não mudam';
  END IF;
  IF OLD.status = 'present' AND (TG_OP = 'DELETE' OR NEW.status <> 'present')
     AND student_has_daily_records(OLD.student_id, OLD.record_date)
     AND COALESCE(current_setting('app.attendance_override', true), '') <> 'on' THEN
    RAISE EXCEPTION 'presença com registros do dia: só a coordenação desfaz';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER attendance_guard BEFORE UPDATE OR DELETE ON attendance_records FOR EACH ROW EXECUTE FUNCTION attendance_guard();

CREATE FUNCTION touch_changed_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.changed_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER touch_changed_at BEFORE UPDATE ON attendance_records FOR EACH ROW EXECUTE FUNCTION touch_changed_at();

ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON attendance_records USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON attendance_records TO escola_app;
    GRANT EXECUTE ON FUNCTION student_has_daily_records(uuid, date) TO escola_app;
  END IF;
END
$$;
