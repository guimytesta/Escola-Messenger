-- 0008 Anexos de imagem (chat e mural). O arquivo fica no armazenamento da instalação (disco ou S3);
-- aqui ficam só os metadados e o vínculo. Enviado primeiro, vinculado depois (mensagem ou recado).

CREATE TABLE attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL DEFAULT current_school_id() REFERENCES schools(id) ON DELETE CASCADE,
  uploader_id uuid NOT NULL REFERENCES users(id),
  message_id  uuid REFERENCES messages(id) ON DELETE CASCADE,
  post_id     uuid REFERENCES posts(id) ON DELETE CASCADE,
  mime        text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  size        integer NOT NULL CHECK (size > 0 AND size <= 5242880),
  storage_key text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (message_id IS NULL OR post_id IS NULL)
);
CREATE INDEX attachments_message_idx ON attachments (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX attachments_post_idx ON attachments (post_id) WHERE post_id IS NOT NULL;
CREATE INDEX attachments_orphan_idx ON attachments (uploader_id, created_at) WHERE message_id IS NULL AND post_id IS NULL;

-- Usuário, mensagem e recado precisam ser da mesma escola do anexo.
CREATE FUNCTION attachments_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.uploader_id AND u.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: usuário de outra escola';
  END IF;
  IF NEW.message_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.id = NEW.message_id AND m.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: mensagem de outra escola';
  END IF;
  IF NEW.post_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = NEW.post_id AND p.school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'attachments: recado de outra escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attachments_same_school BEFORE INSERT OR UPDATE ON attachments FOR EACH ROW EXECUTE FUNCTION attachments_same_school();

-- Depois de vinculado, o anexo não muda de dono nem de destino.
CREATE FUNCTION attachments_link_once() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.message_id IS NOT NULL OR OLD.post_id IS NOT NULL)
     AND (NEW.message_id IS DISTINCT FROM OLD.message_id OR NEW.post_id IS DISTINCT FROM OLD.post_id) THEN
    RAISE EXCEPTION 'attachments: anexo já vinculado';
  END IF;
  IF NEW.uploader_id <> OLD.uploader_id OR NEW.storage_key <> OLD.storage_key OR NEW.mime <> OLD.mime THEN
    RAISE EXCEPTION 'attachments: campos imutáveis';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attachments_link_once BEFORE UPDATE ON attachments FOR EACH ROW EXECUTE FUNCTION attachments_link_once();

ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON attachments USING (school_id = current_school_id()) WITH CHECK (school_id = current_school_id());

-- Mensagem pode ter só imagem: o texto deixa de ser obrigatório no banco (a regra "texto ou imagem" fica no serviço).
ALTER TABLE messages DROP CONSTRAINT messages_body_check;
ALTER TABLE messages ADD CONSTRAINT messages_body_len CHECK (char_length(body) <= 2000);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON attachments TO escola_app;
  END IF;
END
$$;
