-- O prazo de uma autorização/enquete vale até o fim do dia NO FUSO DA ESCOLA (America/Sao_Paulo), como no aplicativo.
-- Com current_date (UTC do servidor), das 21h à meia-noite no Brasil o banco recusava respostas no último dia do prazo
-- enquanto o aplicativo ainda as mostrava abertas.
CREATE OR REPLACE FUNCTION consent_response_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r consent_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM consent_requests WHERE school_id = NEW.school_id AND id = NEW.request_id;
  IF (r.closed OR (r.deadline IS NOT NULL AND r.deadline < (now() AT TIME ZONE 'America/Sao_Paulo')::date))
     AND coalesce(current_setting('app.consent_override', true), '') <> 'on' THEN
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
