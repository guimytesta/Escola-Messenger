-- Professor registra retirada e devolução de livros dos alunos das suas turmas (escopo vinculado).
-- Cadastrar e alterar livros continua com a biblioteca e a administração (escopo total).
UPDATE role_permissions SET level = 'write', scope = 'linked'
 WHERE resource = 'library' AND level = 'read' AND scope = 'linked'
   AND role_id IN (SELECT id FROM roles WHERE key = 'teacher');
