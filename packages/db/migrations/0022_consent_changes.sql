-- Correção de resposta de autorização já encerrada pela direção, com confirmação do responsável.
-- A alteração fica "pendente" (vale a resposta anterior) até o responsável confirmar; só então a resposta muda.

CREATE TABLE consent_response_changes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  request_id      uuid NOT NULL,
  student_id      uuid NOT NULL,
  previous_answer text CHECK (previous_answer IN ('yes', 'no')),          -- nulo = sem resposta
  proposed_answer text NOT NULL CHECK (proposed_answer IN ('yes', 'no')),
  reason          text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  requested_by    uuid NOT NULL REFERENCES users(id),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined')),
  decided_by      uuid REFERENCES users(id),
  decided_at      timestamptz,
  FOREIGN KEY (school_id, request_id) REFERENCES consent_requests (school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE,
  CHECK (previous_answer IS DISTINCT FROM proposed_answer),
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX consent_changes_one_pending ON consent_response_changes (request_id, student_id) WHERE status = 'pending';
CREATE INDEX consent_changes_student_idx ON consent_response_changes (student_id, requested_at DESC);

-- Só se decide uma vez (pendente -> confirmada ou recusada); o conteúdo do pedido nunca muda.
CREATE FUNCTION consent_change_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'alteração de resposta já decidida' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.request_id, NEW.student_id, NEW.previous_answer, NEW.proposed_answer, NEW.reason, NEW.requested_by, NEW.requested_at)
     IS DISTINCT FROM (OLD.request_id, OLD.student_id, OLD.previous_answer, OLD.proposed_answer, OLD.reason, OLD.requested_by, OLD.requested_at) THEN
    RAISE EXCEPTION 'alteração de resposta: o pedido não pode ser alterado' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE UPDATE ON consent_response_changes FOR EACH ROW EXECUTE FUNCTION consent_change_guard();

-- Resposta a pedido encerrado só com a confirmação de uma alteração (o serviço liga app.consent_override na transação).
CREATE OR REPLACE FUNCTION consent_response_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r consent_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM consent_requests WHERE school_id = NEW.school_id AND id = NEW.request_id;
  IF (r.closed OR (r.deadline IS NOT NULL AND r.deadline < current_date)) AND coalesce(current_setting('app.consent_override', true), '') <> 'on' THEN
    RAISE EXCEPTION 'autorização encerrada' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.request_id <> OLD.request_id OR NEW.student_id <> OLD.student_id) THEN
    RAISE EXCEPTION 'autorização: pedido e aluno não mudam' USING ERRCODE = 'P0001';
  END IF;
  NEW.answered_at := now();
  RETURN NEW;
END $$;

ALTER TABLE consent_response_changes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON consent_response_changes USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT ON consent_response_changes TO escola_app;
    GRANT UPDATE (status, decided_by, decided_at) ON consent_response_changes TO escola_app;
  END IF;
END
$$;
