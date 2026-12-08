-- 0007 Chat: sala de aula (um por aluno) e coordenação (um por assunto, com situação).
-- Quem acessa é calculado na hora pela matriz de permissões (responsáveis do aluno, equipe da turma,
-- gestão); não há lista de participantes que fique desatualizada. Famílias de alunos diferentes nunca
-- compartilham uma conversa, pois toda conversa pertence a um único aluno.

CREATE TABLE conversations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('classroom', 'coordination')),
  student_id      uuid NOT NULL,
  subject         text CHECK (subject IS NULL OR (btrim(subject) <> '' AND char_length(subject) <= 100)),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'done')),
  created_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id) ON DELETE CASCADE,
  -- Sala de aula não tem assunto nem situação; coordenação tem assunto.
  CHECK ((kind = 'coordination') = (subject IS NOT NULL)),
  CHECK (kind = 'coordination' OR status = 'open')
);
CREATE UNIQUE INDEX conversations_classroom_uq ON conversations (student_id) WHERE kind = 'classroom';
CREATE INDEX conversations_student_idx ON conversations (student_id);
CREATE INDEX conversations_recent_idx ON conversations (school_id, last_message_at DESC);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,   -- ordem global; cursor de leitura
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  sender_id       uuid NOT NULL REFERENCES users(id),
  body            text NOT NULL CHECK (btrim(body) <> '' AND char_length(body) <= 2000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, conversation_id) REFERENCES conversations (school_id, id) ON DELETE CASCADE
);
CREATE INDEX messages_conversation_idx ON messages (conversation_id, seq);

-- Mensagens são imutáveis para a aplicação (sem edição nem exclusão): o registro da escola é o histórico.
CREATE FUNCTION messages_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_purge', true) = 'on' THEN RETURN OLD; END IF;
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;   -- exclusão em cascata (aluno, escola)
  RAISE EXCEPTION 'messages é somente de inserção';
END;
$$;
CREATE TRIGGER messages_no_update BEFORE UPDATE ON messages FOR EACH ROW EXECUTE FUNCTION messages_immutable();
CREATE TRIGGER messages_no_delete BEFORE DELETE ON messages FOR EACH ROW EXECUTE FUNCTION messages_immutable();

CREATE TABLE conversation_reads (
  school_id       uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_seq   bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id),
  FOREIGN KEY (school_id, conversation_id) REFERENCES conversations (school_id, id) ON DELETE CASCADE
);

CREATE FUNCTION messages_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.sender_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'messages: usuário de outra escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION reads_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'conversation_reads: usuário de outra escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER messages_same_school BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION messages_same_school();
CREATE TRIGGER reads_same_school BEFORE INSERT ON conversation_reads FOR EACH ROW EXECUTE FUNCTION reads_same_school();
CREATE FUNCTION conversations_creator_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.created_by AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'conversations: usuário de outra escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER conversations_creator_same_school BEFORE INSERT ON conversations FOR EACH ROW EXECUTE FUNCTION conversations_creator_same_school();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON conversations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['conversations', 'messages', 'conversation_reads']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant ON %I USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE ON conversations TO escola_app;
    GRANT SELECT, INSERT ON messages TO escola_app;                 -- sem UPDATE nem DELETE
    GRANT SELECT, INSERT, UPDATE ON conversation_reads TO escola_app;
  END IF;
END
$$;
