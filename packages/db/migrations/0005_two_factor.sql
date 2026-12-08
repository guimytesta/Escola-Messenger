-- 0005 Autenticação em dois fatores (TOTP) e política de segurança da escola.

ALTER TABLE users ADD COLUMN two_factor_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE auth_two_factor (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id                 uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id                   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  secret                    text NOT NULL,          -- cifrado pelo Better Auth com AUTH_SECRET
  backup_codes              text NOT NULL,          -- cifrados
  verified                  boolean NOT NULL DEFAULT true,
  failed_verification_count integer NOT NULL DEFAULT 0,
  locked_until              timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_two_factor_user_idx ON auth_two_factor (user_id);

CREATE TRIGGER auth_same_school BEFORE INSERT OR UPDATE ON auth_two_factor
  FOR EACH ROW EXECUTE FUNCTION auth_same_school();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON auth_two_factor
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE auth_two_factor ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON auth_two_factor
  USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());

-- Política por escola: perfis que precisam usar 2FA para acessar o sistema.
ALTER TABLE school_settings
  ADD COLUMN security jsonb NOT NULL
  DEFAULT '{"twoFactorRoles": ["school_admin", "director", "coordinator", "nurse"]}'::jsonb;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auth_two_factor TO escola_app;
  END IF;
END
$$;
