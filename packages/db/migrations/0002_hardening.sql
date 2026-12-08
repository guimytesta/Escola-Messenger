-- 0002 Endurecimento da fundação.

-- 1) user_roles: usuário e papel precisam ser da mesma escola.
--    Trigger vale para todos os papéis do banco; a política cobre o papel da aplicação.
CREATE FUNCTION user_roles_same_school() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM users u JOIN roles r ON r.school_id = u.school_id
    WHERE u.id = NEW.user_id AND r.id = NEW.role_id
  ) THEN
    RAISE EXCEPTION 'user_roles: usuário e papel devem pertencer à mesma escola';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER user_roles_same_school BEFORE INSERT OR UPDATE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION user_roles_same_school();

DROP POLICY tenant ON user_roles;
CREATE POLICY tenant ON user_roles
  USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = user_id AND u.school_id = current_school_id())
    AND EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.school_id = current_school_id())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM users u WHERE u.id = user_id AND u.school_id = current_school_id())
    AND EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.school_id = current_school_id())
  );

-- 2) Auditoria: continua append-only, com expurgo controlado para retenção (LGPD)
--    e exclusão de escola. Só quem tem DELETE na tabela (dono do banco) consegue,
--    e precisa declarar a intenção na transação: SET LOCAL app.audit_purge = 'on'.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log é somente de inserção (append-only)';
END;
$$;

-- 3) updated_at automático.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON schools
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON school_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4) A aplicação não cria nem exclui escolas (a exclusão cascateia, inclusive a auditoria).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    REVOKE INSERT, DELETE ON schools FROM escola_app;
  END IF;
END
$$;
