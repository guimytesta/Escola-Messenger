-- Histórico das importações por planilha (todas as áreas): quando, qual área, qual arquivo e quem importou.
-- Só se acrescenta: a aplicação não altera nem apaga entradas.
CREATE TABLE import_runs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  area       text NOT NULL CHECK (area IN ('alunos', 'responsaveis', 'turmas', 'equipe', 'livros', 'eventos')),
  file_name  text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  rows_read  integer NOT NULL CHECK (rows_read >= 0),
  created    integer NOT NULL CHECK (created >= 0),
  skipped    integer NOT NULL CHECK (skipped >= 0),   -- já existiam no sistema
  failed     integer NOT NULL CHECK (failed >= 0),    -- com erro (não entraram)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX import_runs_school_time_idx ON import_runs (school_id, created_at DESC);

ALTER TABLE import_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON import_runs USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT ON import_runs TO escola_app;
  END IF;
END
$$;
