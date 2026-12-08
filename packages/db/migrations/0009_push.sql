-- 0009 Notificações push (Web Push) e fila de eventos (outbox).
-- O push nunca leva conteúdo: o texto é genérico e o conteúdo só existe dentro do app autenticado.

CREATE TABLE push_subscriptions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint        text NOT NULL UNIQUE CHECK (char_length(endpoint) <= 2048 AND endpoint ~ '^https://'),
  p256dh          text NOT NULL CHECK (char_length(p256dh) BETWEEN 80 AND 128),
  auth            text NOT NULL CHECK (char_length(auth) BETWEEN 16 AND 64),
  user_agent      text CHECK (user_agent IS NULL OR char_length(user_agent) <= 300),
  failure_count   integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

CREATE TABLE notification_preferences (
  school_id uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind      text NOT NULL CHECK (kind IN ('post', 'event', 'message')),
  push      boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, kind)
);

-- Fila de eventos de domínio, gravada na mesma transação da mudança que a originou.
CREATE TABLE domain_events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  type            text NOT NULL CHECK (type IN ('post.published', 'event.created', 'message.sent')),
  payload         jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  processed_at    timestamptz,
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text
);
CREATE INDEX domain_events_pending_idx ON domain_events (next_attempt_at) WHERE processed_at IS NULL;

CREATE FUNCTION push_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION '%: usuário de outra escola', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER push_same_school BEFORE INSERT OR UPDATE ON push_subscriptions FOR EACH ROW EXECUTE FUNCTION push_same_school();
CREATE TRIGGER push_same_school BEFORE INSERT OR UPDATE ON notification_preferences FOR EACH ROW EXECUTE FUNCTION push_same_school();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['push_subscriptions', 'notification_preferences', 'domain_events']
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
