-- 0003 Autenticação (Better Auth): sessões, credenciais e verificações.
-- school_id é preenchido pelo contexto da conexão (app.school_id) e conferido pelo RLS.

-- A senha passa a ficar em auth_accounts (provider 'credential'). 2FA terá tabela própria.
ALTER TABLE users
  DROP COLUMN password_hash,
  DROP COLUMN totp_secret_enc,
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN image text;
ALTER TABLE users ADD CONSTRAINT users_email_lowercase CHECK (email = lower(email));
-- O Better Auth valida o schema e não conhece school_id: o padrão vem do contexto da conexão.
ALTER TABLE users ALTER COLUMN school_id SET DEFAULT current_school_id();

CREATE TABLE auth_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);

CREATE TABLE auth_accounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id    text NOT NULL,
  provider_id   text NOT NULL,
  password      text,                 -- hash Argon2id
  access_token  text,
  refresh_token text,
  id_token      text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider_id)
);

CREATE TABLE auth_verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier);

-- Sessão e credencial pertencem a usuário da mesma escola.
CREATE FUNCTION auth_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION '%: usuário de outra escola', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER auth_same_school BEFORE INSERT OR UPDATE ON auth_sessions
  FOR EACH ROW EXECUTE FUNCTION auth_same_school();
CREATE TRIGGER auth_same_school BEFORE INSERT OR UPDATE ON auth_accounts
  FOR EACH ROW EXECUTE FUNCTION auth_same_school();

ALTER TABLE auth_sessions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_accounts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_verifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON auth_sessions
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON auth_accounts
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
CREATE POLICY tenant ON auth_verifications
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auth_sessions, auth_accounts, auth_verifications TO escola_app;
  END IF;
END
$$;
