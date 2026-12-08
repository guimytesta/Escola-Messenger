-- 0001 Fundação: escolas, usuários, papéis/permissões, auditoria e isolamento por escola.
-- Requer PostgreSQL 13+ (gen_random_uuid nativo).

CREATE TABLE schools (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE school_settings (
  school_id     uuid PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
  theme         jsonb NOT NULL DEFAULT '{}'::jsonb,   -- ThemeConfig (design tokens)
  institutional jsonb NOT NULL DEFAULT '{}'::jsonb,   -- textos, contatos, nomes de ambientes
  pwa           jsonb NOT NULL DEFAULT '{}'::jsonb,   -- nome curto, ícones
  domain        text,
  base_path     text NOT NULL DEFAULT '/',
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  email         text NOT NULL,
  password_hash text,
  display_name  text NOT NULL,
  status        text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'suspended')),
  totp_secret_enc text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_school_email_uq ON users (school_id, lower(email));

CREATE TABLE roles (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  key        text NOT NULL,
  name       text NOT NULL,
  is_system  boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, key)
);

-- Matriz configurável por escola (mesmo modelo do motor de permissões).
CREATE TABLE role_permissions (
  role_id  uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  resource text NOT NULL,
  level    text NOT NULL CHECK (level IN ('none', 'read', 'write', 'admin')),
  scope    text NOT NULL CHECK (scope IN ('all', 'linked')),
  PRIMARY KEY (role_id, resource)
);

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

-- Concessões individuais (escopo por turma ou aluno; classes/alunos ganham FK na E2).
CREATE TABLE permission_grants (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resource   text NOT NULL,
  level      text NOT NULL CHECK (level IN ('read', 'write', 'admin')),
  class_id   uuid,
  student_id uuid,
  expires_at timestamptz,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX permission_grants_user_idx ON permission_grants (user_id);

-- Auditoria append-only.
CREATE TABLE audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  actor_user_id uuid,
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     uuid,
  student_id    uuid,
  before        jsonb,
  after         jsonb,
  ip            inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_school_time_idx ON audit_log (school_id, created_at DESC);
CREATE INDEX audit_log_student_idx ON audit_log (student_id, created_at DESC) WHERE student_id IS NOT NULL;

CREATE FUNCTION audit_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log é somente de inserção (append-only)';
END;
$$;

CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();

-- Isolamento por escola (defesa em profundidade). A aplicação define
-- SET app.school_id = '<uuid>' em cada transação. O papel da aplicação não é dono
-- das tabelas, portanto as políticas se aplicam a ele.
CREATE FUNCTION current_school_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.school_id', true), '')::uuid
$$;

ALTER TABLE schools          ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_settings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles       ENABLE ROW LEVEL SECURITY;
ALTER TABLE permission_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log        ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON schools
  USING (id = current_school_id()) WITH CHECK (id = current_school_id());
CREATE POLICY tenant ON school_settings
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON users
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON roles
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON permission_grants
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON audit_log
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON role_permissions
  USING (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.school_id = current_school_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.school_id = current_school_id()));
CREATE POLICY tenant ON user_roles
  USING (EXISTS (SELECT 1 FROM users u WHERE u.id = user_id AND u.school_id = current_school_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM users u WHERE u.id = user_id AND u.school_id = current_school_id()));

-- Privilégios do papel da aplicação (criado em deploy/db-init na primeira subida).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      schools, school_settings, users, roles, role_permissions, user_roles, permission_grants
      TO escola_app;
    GRANT SELECT, INSERT ON audit_log TO escola_app;
    GRANT EXECUTE ON FUNCTION current_school_id() TO escola_app;
  END IF;
END
$$;
