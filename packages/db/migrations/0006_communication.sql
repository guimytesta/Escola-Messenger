-- 0006 Comunicação: mural, calendário e notificações.
-- Público segmentado: escola, nível, turno, turma ou aluno (tabelas de público por item).

CREATE TABLE posts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id  uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  author_id  uuid NOT NULL REFERENCES users(id),
  title      text NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 150),
  body       text NOT NULL CHECK (btrim(body) <> '' AND char_length(body) <= 5000),
  pinned     boolean NOT NULL DEFAULT false,
  status     text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);
CREATE INDEX posts_feed_idx ON posts (school_id, status, pinned DESC, created_at DESC);

CREATE TABLE calendar_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users(id),
  post_id     uuid REFERENCES posts(id) ON DELETE SET NULL,   -- evento criado junto de um recado
  title       text NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 150),
  description text CHECK (description IS NULL OR char_length(description) <= 2000),
  location    text CHECK (location IS NULL OR char_length(location) <= 150),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz,
  all_day     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
CREATE INDEX calendar_events_time_idx ON calendar_events (school_id, starts_at);

CREATE TABLE post_audiences (
  school_id uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  post_id   uuid NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('school', 'level', 'shift', 'class', 'student')),
  ref_id    uuid,
  CHECK ((kind = 'school') = (ref_id IS NULL)),
  FOREIGN KEY (school_id, post_id) REFERENCES posts (school_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX post_audiences_uq ON post_audiences (post_id, kind, COALESCE(ref_id, '00000000-0000-0000-0000-000000000000'));
CREATE INDEX post_audiences_ref_idx ON post_audiences (kind, ref_id);

CREATE TABLE event_audiences (
  school_id uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  event_id  uuid NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('school', 'level', 'shift', 'class', 'student')),
  ref_id    uuid,
  CHECK ((kind = 'school') = (ref_id IS NULL)),
  FOREIGN KEY (school_id, event_id) REFERENCES calendar_events (school_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX event_audiences_uq ON event_audiences (event_id, kind, COALESCE(ref_id, '00000000-0000-0000-0000-000000000000'));
CREATE INDEX event_audiences_ref_idx ON event_audiences (kind, ref_id);

-- A referência do público precisa existir, no tipo certo e na mesma escola.
CREATE FUNCTION audience_ref_valid() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE ok boolean;
BEGIN
  IF NEW.kind = 'school' THEN RETURN NEW; END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1 AND school_id = $2)',
    CASE NEW.kind WHEN 'level' THEN 'education_levels' WHEN 'shift' THEN 'shifts'
                  WHEN 'class' THEN 'classes' ELSE 'students' END)
    INTO ok USING NEW.ref_id, NEW.school_id;
  IF NOT ok THEN RAISE EXCEPTION 'público inválido: % % não existe nesta escola', NEW.kind, NEW.ref_id; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER audience_ref_valid BEFORE INSERT OR UPDATE ON post_audiences FOR EACH ROW EXECUTE FUNCTION audience_ref_valid();
CREATE TRIGGER audience_ref_valid BEFORE INSERT OR UPDATE ON event_audiences FOR EACH ROW EXECUTE FUNCTION audience_ref_valid();

-- Notificações dentro do app. O texto é genérico: o conteúdo só aparece no app autenticado.
CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('post', 'event', 'message')),
  entity_id   uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

CREATE FUNCTION notifications_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'notifications: usuário de outra escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notifications_same_school BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION notifications_same_school();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON posts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calendar_events FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'calendar_events', 'post_audiences', 'event_audiences', 'notifications']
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
