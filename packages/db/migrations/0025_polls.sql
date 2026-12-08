-- Enquetes: um pedido do tipo 'poll' tem de 2 a 8 opções de resposta definidas por quem cria; a família escolhe uma
-- por aluno (pode mudar até o encerramento, como nas autorizações). Autorizações continuam com sim/não.

ALTER TABLE consent_requests DROP CONSTRAINT IF EXISTS consent_requests_kind_check;
ALTER TABLE consent_requests ADD CONSTRAINT consent_requests_kind_check CHECK (kind IN ('outing', 'image', 'general', 'poll'));

CREATE TABLE consent_options (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  position   smallint NOT NULL CHECK (position BETWEEN 1 AND 8),
  label      text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  UNIQUE (request_id, position),
  UNIQUE (request_id, id),
  FOREIGN KEY (school_id, request_id) REFERENCES consent_requests (school_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX consent_options_label_uq ON consent_options (request_id, lower(btrim(label)));

-- A resposta é sim/não (autorização) OU uma opção (enquete), nunca as duas.
ALTER TABLE consent_responses ALTER COLUMN answer DROP NOT NULL;
ALTER TABLE consent_responses DROP CONSTRAINT IF EXISTS consent_responses_answer_check;
ALTER TABLE consent_responses ADD CONSTRAINT consent_responses_answer_check CHECK (answer IS NULL OR answer IN ('yes', 'no'));
ALTER TABLE consent_responses ADD COLUMN option_id uuid;
ALTER TABLE consent_responses ADD CONSTRAINT consent_responses_option_fk FOREIGN KEY (request_id, option_id) REFERENCES consent_options (request_id, id) ON DELETE CASCADE;
ALTER TABLE consent_responses ADD CONSTRAINT consent_responses_one_kind CHECK ((answer IS NULL) <> (option_id IS NULL));

-- O pedido define o tipo de resposta: enquete exige opção; os demais exigem sim/não.
CREATE OR REPLACE FUNCTION consent_response_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r consent_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM consent_requests WHERE school_id = NEW.school_id AND id = NEW.request_id;
  IF (r.closed OR (r.deadline IS NOT NULL AND r.deadline < current_date)) AND coalesce(current_setting('app.consent_override', true), '') <> 'on' THEN
    RAISE EXCEPTION 'autorização encerrada' USING ERRCODE = 'P0001';
  END IF;
  IF (r.kind = 'poll') <> (NEW.option_id IS NOT NULL) THEN
    RAISE EXCEPTION 'resposta de tipo errado para este pedido' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.request_id <> OLD.request_id OR NEW.student_id <> OLD.student_id) THEN
    RAISE EXCEPTION 'autorização: pedido e aluno não mudam' USING ERRCODE = 'P0001';
  END IF;
  NEW.answered_at := now();
  RETURN NEW;
END $$;

-- As opções não mudam depois de criadas (só nascem junto com o pedido).
ALTER TABLE consent_options ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON consent_options USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT ON consent_options TO escola_app;
  END IF;
END
$$;
