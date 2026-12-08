-- Aplicativos das lojas (iPhone e Android): token de push nativo de cada aparelho (APNs ou FCM).
-- O aparelho pode trocar de pessoa: o token passa a ser de quem o registrou por último.
CREATE TABLE native_push_tokens (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform        text NOT NULL CHECK (platform IN ('ios', 'android')),
  token           text NOT NULL CHECK (length(token) BETWEEN 32 AND 4096),
  app_id          text NOT NULL CHECK (length(app_id) BETWEEN 3 AND 200),
  failure_count   integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  UNIQUE (token)
);
CREATE INDEX native_push_tokens_user_idx ON native_push_tokens (user_id);

ALTER TABLE native_push_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON native_push_tokens USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON native_push_tokens TO escola_app;
  END IF;
END
$$;
