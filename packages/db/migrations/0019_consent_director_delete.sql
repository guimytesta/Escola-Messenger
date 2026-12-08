-- Etapa 4: a direção também cria e encerra autorizações; pedidos podem ser excluídos (respostas saem em cascata).
UPDATE role_permissions SET level = 'write', scope = 'all'
 WHERE resource = 'authorizations' AND level = 'read'
   AND role_id IN (SELECT id FROM roles WHERE key = 'director');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'escola_app') THEN
    GRANT DELETE ON consent_requests TO escola_app;
  END IF;
END
$$;
