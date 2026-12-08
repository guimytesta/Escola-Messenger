-- 0016 Autorizações digitais (passeios e uso de imagem). A escola cria o pedido para uma turma ou para todos;
-- o responsável responde por aluno (sim/não), pode mudar de ideia até o prazo; tudo fica auditado.

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance', 'health', 'consent'));
ALTER TABLE notification_preferences DROP CONSTRAINT notification_preferences_kind_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind IN ('post', 'event', 'message', 'attendance', 'health', 'consent'));
ALTER TABLE domain_events DROP CONSTRAINT domain_events_type_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_type_check CHECK (type IN ('post.published', 'event.created', 'message.sent', 'attendance.absent', 'health.notice', 'consent.created'));

CREATE TABLE consent_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('outing', 'image')),
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 2000),
  event_date  date,
  deadline    date,
  class_id    uuid,                       -- nulo = todos os alunos ativos
  closed      boolean NOT NULL DEFAULT false,
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id) ON DELETE CASCADE
);

CREATE TABLE consent_responses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  request_id  uuid NOT NULL,
  student_id  uuid NOT NULL,
  answer      text NOT NULL CHECK (answer IN ('yes', 'no')),
  answered_by uuid NOT NULL REFERENCES users(id),
  answered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, student_id),
  FOREIGN KEY (school_id, request_id) REFERENCES consent_requests (school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);

-- O banco não aceita resposta a pedido encerrado ou vencido.
CREATE FUNCTION consent_response_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r consent_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM consent_requests WHERE school_id = NEW.school_id AND id = NEW.request_id;
  IF r.closed OR (r.deadline IS NOT NULL AND r.deadline < current_date) THEN
    RAISE EXCEPTION 'autorização encerrada' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.request_id <> OLD.request_id OR NEW.student_id <> OLD.student_id) THEN
    RAISE EXCEPTION 'autorização: pedido e aluno não mudam' USING ERRCODE = 'P0001';
  END IF;
  NEW.answered_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER check_open BEFORE INSERT OR UPDATE ON consent_responses FOR EACH ROW EXECUTE FUNCTION consent_response_check();

-- Conteúdo do pedido não muda depois de criado (só encerrar).
CREATE FUNCTION consent_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.kind, NEW.title, NEW.description, NEW.event_date, NEW.deadline, NEW.class_id, NEW.created_by)
     IS DISTINCT FROM (OLD.kind, OLD.title, OLD.description, OLD.event_date, OLD.deadline, OLD.class_id, OLD.created_by) THEN
    RAISE EXCEPTION 'autorização: o pedido não pode ser alterado (crie outro)' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE UPDATE ON consent_requests FOR EACH ROW EXECUTE FUNCTION consent_request_guard();

ALTER TABLE consent_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_responses ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON consent_requests USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON consent_responses USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE ON consent_requests TO escola_app;
    GRANT SELECT, INSERT, UPDATE ON consent_responses TO escola_app;
  END IF;
END
$$;
