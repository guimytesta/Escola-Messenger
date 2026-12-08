-- 0013 Excluir aluno (ou expurgar escola) precisa levar a frequência junto, mesmo com rotina/empréstimos do dia.
-- A trava continua valendo para DELETE direto; a exclusão em cascata (disparada por outra tabela) passa.
CREATE OR REPLACE FUNCTION attendance_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.student_id <> OLD.student_id OR NEW.record_date <> OLD.record_date) THEN
    RAISE EXCEPTION 'attendance_records: aluno e data não mudam';
  END IF;
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;  -- cascata de chave estrangeira (exclusão do aluno ou da escola)
  END IF;
  IF OLD.status = 'present' AND (TG_OP = 'DELETE' OR NEW.status <> 'present')
     AND student_has_daily_records(OLD.student_id, OLD.record_date)
     AND COALESCE(current_setting('app.attendance_override', true), '') <> 'on' THEN
    RAISE EXCEPTION 'presença com registros do dia: só a coordenação desfaz';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
