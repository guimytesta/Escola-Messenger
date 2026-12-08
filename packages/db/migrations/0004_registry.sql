-- 0004 Cadastros: estrutura escolar, alunos, responsáveis, equipe e ambientes.
-- Tabelas de ligação usam chaves compostas (school_id, id): o banco recusa vínculo entre escolas.

CREATE TABLE education_levels (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (btrim(name) <> ''),
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name)
);

CREATE TABLE shifts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (btrim(name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name)
);

CREATE TABLE classes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id          uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  name               text NOT NULL CHECK (btrim(name) <> ''),
  school_year        integer NOT NULL CHECK (school_year BETWEEN 2000 AND 2100),
  education_level_id uuid,
  shift_id           uuid,
  active             boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name, school_year),
  FOREIGN KEY (school_id, education_level_id) REFERENCES education_levels (school_id, id),
  FOREIGN KEY (school_id, shift_id) REFERENCES shifts (school_id, id)
);

CREATE TABLE students (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  full_name     text NOT NULL CHECK (btrim(full_name) <> ''),
  birth_date    date NOT NULL CHECK (birth_date <= current_date),
  registration  text,                     -- matrícula, se a escola usar
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);
CREATE UNIQUE INDEX students_registration_uq ON students (school_id, registration) WHERE registration IS NOT NULL;
CREATE INDEX students_name_idx ON students (school_id, lower(full_name));

-- Responsável: pessoa de contato; user_id liga ao acesso (conta) quando houver.
CREATE TABLE guardians (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id    uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  full_name  text NOT NULL CHECK (btrim(full_name) <> ''),
  email      text CHECK (email IS NULL OR email = lower(email)),
  phone      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);
CREATE UNIQUE INDEX guardians_email_uq ON guardians (school_id, email) WHERE email IS NOT NULL;

CREATE TABLE student_guardians (
  school_id    uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  student_id   uuid NOT NULL,
  guardian_id  uuid NOT NULL,
  relationship text NOT NULL CHECK (btrim(relationship) <> ''),
  -- Sinalizações por vínculo. Hoje: view_health (enfermaria, sono e higiene).
  permissions  text[] NOT NULL DEFAULT '{}' CHECK (permissions <@ ARRAY['view_health']::text[]),
  emergency_contact boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, guardian_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, guardian_id) REFERENCES guardians (school_id, id) ON DELETE CASCADE
);
CREATE INDEX student_guardians_guardian_idx ON student_guardians (guardian_id);

-- Equipe: dados funcionais ligados à conta de acesso.
CREATE TABLE staff (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  job_title  text,
  phone      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE class_staff (
  school_id uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  class_id  uuid NOT NULL,
  user_id   uuid NOT NULL REFERENCES staff(user_id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, user_id),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id) ON DELETE CASCADE
);

-- Um aluno ocupa no máximo uma turma por ano letivo.
CREATE TABLE class_students (
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  class_id    uuid NOT NULL,
  student_id  uuid NOT NULL,
  school_year integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (class_id, student_id),
  UNIQUE (student_id, school_year),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE
);

CREATE FUNCTION class_students_year() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  SELECT school_year INTO NEW.school_year FROM classes WHERE id = NEW.class_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER class_students_year BEFORE INSERT OR UPDATE ON class_students
  FOR EACH ROW EXECUTE FUNCTION class_students_year();

-- Funcionário e usuário precisam ser da mesma escola.
CREATE FUNCTION staff_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION '%: usuário de outra escola', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER staff_same_school BEFORE INSERT OR UPDATE ON staff
  FOR EACH ROW EXECUTE FUNCTION staff_same_school();

CREATE FUNCTION guardians_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id = NEW.school_id
  ) THEN
    RAISE EXCEPTION 'guardians: usuário de outra escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guardians_same_school BEFORE INSERT OR UPDATE ON guardians
  FOR EACH ROW EXECUTE FUNCTION guardians_same_school();

-- Ambientes (mural, sala de aula, biblioteca...): ativação e nome exibido por escola.
CREATE TABLE environments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id    uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  key          text NOT NULL CHECK (key IN ('mural', 'classroom', 'library', 'infirmary', 'kitchen', 'coordination', 'secretary')),
  display_name text NOT NULL CHECK (btrim(display_name) <> ''),
  enabled      boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, key)
);

-- updated_at automático.
CREATE TRIGGER set_updated_at BEFORE UPDATE ON education_levels FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON shifts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON classes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON students FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON guardians FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON staff FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON environments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Isolamento por escola.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['education_levels', 'shifts', 'classes', 'students', 'guardians',
    'student_guardians', 'staff', 'class_staff', 'class_students', 'environments']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant ON %I USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id())', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO escola_app', t);
    END IF;
  END LOOP;
END
$$;

-- As concessões individuais passam a apontar para turmas e alunos reais.
ALTER TABLE permission_grants
  ADD FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id) ON DELETE CASCADE,
  ADD FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE;
