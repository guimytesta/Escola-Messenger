-- 0012 Biblioteca: acervo e empréstimos. Empréstimo é registro do dia: sob a trava de presença
-- (só se o aluno está presente na data do empréstimo). A devolução não exige presença.

CREATE TABLE books (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  title      text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  author     text NOT NULL DEFAULT '' CHECK (length(author) <= 200),
  code       text NOT NULL DEFAULT '' CHECK (length(code) <= 60),   -- tombo, ISBN ou etiqueta
  copies     integer NOT NULL DEFAULT 1 CHECK (copies BETWEEN 1 AND 999),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);
CREATE INDEX books_title_idx ON books (school_id, lower(title));

CREATE TABLE book_loans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  book_id     uuid NOT NULL,
  student_id  uuid NOT NULL,
  loaned_on   date NOT NULL,
  due_on      date NOT NULL,
  returned_at timestamptz,
  loaned_by   uuid NOT NULL REFERENCES users(id),
  returned_by uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (due_on >= loaned_on),
  CHECK ((returned_at IS NULL) = (returned_by IS NULL)),
  FOREIGN KEY (school_id, book_id) REFERENCES books (school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);
CREATE INDEX book_loans_student_idx ON book_loans (student_id, loaned_on);
CREATE INDEX book_loans_open_idx ON book_loans (book_id) WHERE returned_at IS NULL;

CREATE TRIGGER require_presence BEFORE INSERT ON book_loans
  FOR EACH ROW EXECUTE FUNCTION daily_requires_presence('loaned_on');

-- Exemplares: o banco impede emprestar mais do que existe (trava o livro para serializar pedidos simultâneos).
CREATE FUNCTION book_loans_check_copies() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b books%ROWTYPE; open_n integer;
BEGIN
  SELECT * INTO b FROM books WHERE school_id = NEW.school_id AND id = NEW.book_id FOR UPDATE;
  IF NOT b.active THEN RAISE EXCEPTION 'livro inativo' USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO open_n FROM book_loans WHERE book_id = NEW.book_id AND returned_at IS NULL;
  IF open_n >= b.copies THEN RAISE EXCEPTION 'sem exemplar disponível' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_copies BEFORE INSERT ON book_loans FOR EACH ROW EXECUTE FUNCTION book_loans_check_copies();

-- Só a devolução pode ser gravada depois; nada mais muda, nem a devolução se desfaz.
CREATE FUNCTION book_loans_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.school_id, NEW.book_id, NEW.student_id, NEW.loaned_on, NEW.due_on, NEW.loaned_by)
     IS DISTINCT FROM (OLD.id, OLD.school_id, OLD.book_id, OLD.student_id, OLD.loaned_on, OLD.due_on, OLD.loaned_by)
  THEN RAISE EXCEPTION 'empréstimo não pode ser alterado' USING ERRCODE = 'P0001'; END IF;
  IF OLD.returned_at IS NOT NULL THEN RAISE EXCEPTION 'empréstimo já devolvido' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE UPDATE ON book_loans FOR EACH ROW EXECUTE FUNCTION book_loans_guard();

-- Empréstimos do dia também impedem desfazer a presença.
CREATE OR REPLACE FUNCTION student_has_daily_records(p_student uuid, p_date date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM routine_entries r WHERE r.student_id = p_student AND r.record_date = p_date)
      OR EXISTS (SELECT 1 FROM book_loans l WHERE l.student_id = p_student AND l.loaned_on = p_date)
$$;

ALTER TABLE books ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_loans ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON books USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON book_loans USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON books TO escola_app;
    GRANT SELECT, INSERT, UPDATE ON book_loans TO escola_app;   -- sem DELETE: o histórico fica
  END IF;
END
$$;
