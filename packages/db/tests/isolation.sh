#!/bin/sh
# Testes de banco: isolamento por escola (RLS), auditoria append-only e integridade.
# Requer as migrations já aplicadas e o papel escola_app existente.
# Variáveis: PGHOST PGPORT PGDATABASE; PGUSER/PGPASSWORD do dono (superusuário, como no Compose).
# Não deixa dados: tudo roda em transações revertidas.
set -eu
A=11111111-1111-4111-8111-111111111111
B=22222222-2222-4222-8222-222222222222
FAIL=0

owner() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
# Roda SQL como escola_app na escola $1, sobre os dados de teste, e reverte tudo.
app() {
  school="$1"; sql="$2"
  owner 2>&1 <<SQL || true
BEGIN;
INSERT INTO schools (id, name, slug) VALUES ('$A', 'A', 'teste-a'), ('$B', 'B', 'teste-b');
INSERT INTO users (id, school_id, email, display_name) VALUES ('$A', '$A', 'a@a', 'A'), ('$B', '$B', 'b@b', 'B');
INSERT INTO roles (id, school_id, key, name) VALUES ('$A', '$A', 'r', 'r'), ('$B', '$B', 'r', 'r');
INSERT INTO audit_log (school_id, action, entity_type) VALUES ('$A', 't', 't'), ('$B', 't', 't');
INSERT INTO students (id, school_id, full_name, birth_date) VALUES ('$A', '$A', 'Aluno A', '2018-01-01'), ('$B', '$B', 'Aluno B', '2018-01-01');
INSERT INTO classes (id, school_id, name, school_year) VALUES ('$A', '$A', '1A', 2026), ('$B', '$B', '1A', 2026);
INSERT INTO guardians (id, school_id, full_name) VALUES ('$A', '$A', 'Resp A'), ('$B', '$B', 'Resp B');
INSERT INTO auth_two_factor (school_id, user_id, secret, backup_codes) VALUES ('$A', '$A', 's', 'b'), ('$B', '$B', 's', 'b');
INSERT INTO posts (id, school_id, author_id, title, body) VALUES ('$A', '$A', '$A', 'T', 'B'), ('$B', '$B', '$B', 'T', 'B');
INSERT INTO notifications (school_id, user_id, kind) VALUES ('$A', '$A', 'post'), ('$B', '$B', 'post');
INSERT INTO conversations (id, school_id, kind, student_id, created_by) VALUES ('$A', '$A', 'classroom', '$A', '$A'), ('$B', '$B', 'classroom', '$B', '$B');
INSERT INTO messages (school_id, conversation_id, sender_id, body) VALUES ('$A', '$A', '$A', 'oi'), ('$B', '$B', '$B', 'oi');
INSERT INTO attachments (id, school_id, uploader_id, message_id, mime, size, storage_key) SELECT '$A', '$A', '$A', id, 'image/png', 10, 'aa/00000000000000000000000000000001' FROM messages WHERE school_id = '$A';
INSERT INTO attachments (id, school_id, uploader_id, mime, size, storage_key) VALUES ('$B', '$B', '$B', 'image/png', 10, 'bb/00000000000000000000000000000002');
INSERT INTO attendance_records (id, school_id, student_id, record_date, status, changed_by) VALUES ('$A', '$A', '$A', current_date, 'present', '$A'), ('$B', '$B', '$B', current_date, 'present', '$B');
INSERT INTO routine_entries (id, school_id, student_id, record_date, category, data, created_by) VALUES ('$A', '$A', '$A', current_date, 'note', '{"text":"a"}', '$A'), ('$B', '$B', '$B', current_date, 'note', '{"text":"b"}', '$B');
INSERT INTO books (id, school_id, title) VALUES ('$A', '$A', 'Livro A'), ('$B', '$B', 'Livro B');
INSERT INTO book_loans (id, school_id, book_id, student_id, loaned_on, due_on, loaned_by) VALUES ('$A', '$A', '$A', '$A', current_date, current_date + 7, '$A');
INSERT INTO health_alerts (id, school_id, student_id, kind, description, created_by) VALUES ('$A', '$A', '$A', 'allergy', 'Amendoim', '$A'), ('$B', '$B', '$B', 'allergy', 'Leite', '$B');
INSERT INTO medications (id, school_id, student_id, name, dose, schedule, start_date, end_date, status, submitted_by, decided_by, decided_at) VALUES ('$A', '$A', '$A', 'Med A', '1', 'x', current_date, current_date + 3, 'validated', '$A', '$A', now()), ('$B', '$B', '$B', 'Med B', '1', 'x', current_date, current_date + 3, 'pending', '$B', NULL, NULL);
INSERT INTO classes (id, school_id, name, school_year) SELECT '$A', '$A', 'Turma A', 2030 WHERE NOT EXISTS (SELECT 1 FROM classes WHERE id = '$A');
INSERT INTO classes (id, school_id, name, school_year) SELECT '$B', '$B', 'Turma B', 2030 WHERE NOT EXISTS (SELECT 1 FROM classes WHERE id = '$B');
INSERT INTO routine_class_notes (id, school_id, class_id, note_date, body, updated_by) VALUES ('$A', '$A', '$A', current_date, 'a', '$A'), ('$B', '$B', '$B', current_date, 'b', '$B');
INSERT INTO import_runs (id, school_id, area, file_name, user_id, rows_read, created, skipped, failed) VALUES ('$A', '$A', 'livros', 'a.csv', '$A', 1, 1, 0, 0), ('$B', '$B', 'livros', 'b.csv', '$B', 1, 1, 0, 0);
INSERT INTO incidents (id, school_id, student_id, occurred_on, kind, severity, description, created_by) VALUES ('$A', '$A', '$A', current_date, 'other', 'low', 'a', '$A'), ('$B', '$B', '$B', current_date, 'other', 'low', 'b', '$B');
INSERT INTO consent_requests (id, school_id, kind, title, description, created_by) VALUES ('$A', '$A', 'image', 'Fotos A', 'x', '$A'), ('$B', '$B', 'image', 'Fotos B', 'x', '$B');
INSERT INTO consent_responses (id, school_id, request_id, student_id, answer, answered_by) VALUES ('$A', '$A', '$A', '$A', 'yes', '$A');
INSERT INTO consent_requests (id, school_id, kind, title, description, created_by) VALUES ('33333333-3333-4333-8333-333333333333', '$A', 'poll', 'Enquete A', 'Qual?', '$A'), ('66666666-6666-4666-8666-666666666666', '$B', 'poll', 'Enquete B', 'Qual?', '$B');
INSERT INTO consent_options (id, school_id, request_id, position, label) VALUES ('44444444-4444-4444-8444-444444444444', '$A', '33333333-3333-4333-8333-333333333333', 1, 'Terça'), ('55555555-5555-4555-8555-555555555555', '$A', '33333333-3333-4333-8333-333333333333', 2, 'Quarta'), ('77777777-7777-4777-8777-777777777777', '$B', '66666666-6666-4666-8666-666666666666', 1, 'Sábado');
INSERT INTO consent_response_changes (id, school_id, request_id, student_id, previous_answer, proposed_answer, reason, requested_by) VALUES ('$A', '$A', '$A', '$A', 'yes', 'no', 'motivo a', '$A'), ('$B', '$B', '$B', '$B', NULL, 'yes', 'motivo b', '$B');
INSERT INTO native_push_tokens (id, school_id, user_id, platform, token, app_id) VALUES ('$A', '$A', '$A', 'ios', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'br.com.escola.a'), ('$B', '$B', '$B', 'android', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'br.com.escola.b');
INSERT INTO push_subscriptions (school_id, user_id, endpoint, p256dh, auth) VALUES ('$A', '$A', 'https://fcm.googleapis.com/fcm/send/a', 'BPaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaaaaaaaaaaaaaaaa'), ('$B', '$B', 'https://fcm.googleapis.com/fcm/send/b', 'BPaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaaaaaaaaaaaaaaaa');
INSERT INTO domain_events (school_id, type, payload) VALUES ('$A', 'post.published', '{}'), ('$B', 'post.published', '{}');
SET LOCAL ROLE escola_app;
SELECT set_config('app.school_id', '$school', true);
$sql
ROLLBACK;
SQL
}
expect() { # nome, saída, padrão esperado
  if printf '%s' "$2" | grep -Eq "$3"; then echo "ok   $1"; else echo "FALHA $1"; printf '%s\n' "$2" | sed 's/^/      /'; FAIL=1; fi
}

expect 'sem contexto não vê nada' "$(app '' "SELECT 'n=' || count(*) FROM users;")" '^n=0$'
expect 'vê só a própria escola' "$(app $A "SELECT 'n=' || count(*) FROM users; SELECT 's=' || count(*) FROM schools; SELECT 'a=' || count(*) FROM audit_log;")" '^n=1$'
expect 'vê só a própria auditoria' "$(app $A "SELECT 'a=' || count(*) FROM audit_log;")" '^a=1$'
expect 'não insere usuário em outra escola' "$(app $A "INSERT INTO users (school_id, email, display_name) VALUES ('$B', 'x@x', 'X');")" 'row-level security'
expect 'não altera usuário de outra escola' "$(app $A "UPDATE users SET display_name = 'x' WHERE id = '$B' RETURNING 'alterou';" | grep -c alterou)" '^0$'
expect 'não vincula papel de outra escola' "$(app $A "INSERT INTO user_roles VALUES ('$A', '$B');")" 'mesma escola|row-level security'
expect 'vincula papel da própria escola' "$(app $A "INSERT INTO user_roles VALUES ('$A', '$A') RETURNING 'vinculou';")" 'vinculou'
expect 'app não altera auditoria' "$(app $A "UPDATE audit_log SET action = 'x';")" 'permission denied for table'
expect 'app não apaga auditoria' "$(app $A "DELETE FROM audit_log;")" 'permission denied for table'
expect 'app não exclui escola' "$(app $A "DELETE FROM schools;")" 'permission denied for table'
expect 'app não cria escola' "$(app $A "INSERT INTO schools (name, slug) VALUES ('C', 'c');")" 'permission denied for table'
expect 'app não liga o expurgo para apagar auditoria' "$(app $A "SET LOCAL app.audit_purge = 'on'; DELETE FROM audit_log;")" 'permission denied for table'
expect 'dono não altera auditoria' "$(app $A "RESET ROLE; UPDATE audit_log SET action = 'x';")" 'append-only'
expect 'dono não apaga auditoria sem declarar expurgo' "$(app $A "RESET ROLE; DELETE FROM schools WHERE id = '$B';")" 'append-only'
expect 'dono exclui escola com expurgo declarado' "$(app $A "RESET ROLE; SET LOCAL app.audit_purge = 'on'; DELETE FROM schools WHERE id = '$B' RETURNING 'excluiu';")" 'excluiu'
expect 'dono não trunca auditoria' "$(app $A "RESET ROLE; SET LOCAL app.audit_purge = 'on'; TRUNCATE audit_log;")" 'append-only'
expect 'dono não vincula papel de outra escola' "$(app $A "RESET ROLE; INSERT INTO user_roles VALUES ('$A', '$B');")" 'mesma escola'
expect 'updated_at é atualizado' "$(app $A "RESET ROLE; UPDATE users SET display_name = 'Z' WHERE id = '$A' RETURNING 'mudou=' || (updated_at >= created_at);")" 'mudou=true'

expect 'vê só alunos da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM students;")" '^n=1$'
expect 'não matricula aluno de outra escola em turma' "$(app $A "RESET ROLE; INSERT INTO class_students (school_id, class_id, student_id) VALUES ('$A', '$A', '$B');")" 'violates foreign key'
expect 'não vincula responsável de outra escola' "$(app $A "RESET ROLE; INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ('$A', '$A', '$B', 'mãe');")" 'violates foreign key'
expect 'app não grava aluno em outra escola' "$(app $A "INSERT INTO students (school_id, full_name, birth_date) VALUES ('$B', 'X', '2018-01-01');")" 'row-level security'
expect 'vínculo aceita só sinalizações conhecidas' "$(app $A "INSERT INTO student_guardians (student_id, guardian_id, relationship, permissions) VALUES ('$A', '$A', 'mãe', ARRAY['tudo']);")" 'violates check'
expect 'vínculo válido é gravado' "$(app $A "INSERT INTO student_guardians (student_id, guardian_id, relationship, permissions) VALUES ('$A', '$A', 'mãe', ARRAY['view_health']) RETURNING 'ok';")" '^ok$'
expect 'ano letivo vem da turma' "$(app $A "INSERT INTO class_students (class_id, student_id) VALUES ('$A', '$A') RETURNING 'ano=' || school_year;")" 'ano=2026'
expect 'excluir aluno apaga seus vínculos' "$(app $A "INSERT INTO student_guardians (student_id, guardian_id, relationship) VALUES ('$A', '$A', 'mãe'); DELETE FROM students WHERE id = '$A'; SELECT 'vinc=' || count(*) FROM student_guardians;")" 'vinc=0'

expect '2FA: vê só o da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM auth_two_factor;")" '^n=1$'
expect '2FA: não grava segredo para usuário de outra escola' "$(app $A "INSERT INTO auth_two_factor (user_id, secret, backup_codes) VALUES ('$B', 's', 'b');")" 'row-level security|outra escola'

expect 'mural: vê só os recados da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM posts;")" '^n=1$'
expect 'notificações: vê só as da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM notifications;")" '^n=1$'
expect 'público: referência precisa existir na escola' "$(app $A "INSERT INTO post_audiences (post_id, kind, ref_id) VALUES ('$A', 'class', '$B');")" 'não existe nesta escola'
expect 'público: turma da própria escola é aceita' "$(app $A "INSERT INTO post_audiences (post_id, kind, ref_id) VALUES ('$A', 'class', '$A') RETURNING 'ok';")" '^ok$'
expect 'público: escola não leva referência' "$(app $A "INSERT INTO post_audiences (post_id, kind, ref_id) VALUES ('$A', 'school', '$A');")" 'violates check'
expect 'público: sem referência só para escola' "$(app $A "INSERT INTO post_audiences (post_id, kind) VALUES ('$A', 'class');")" 'violates check|não existe nesta escola'
expect 'público do recado de outra escola é recusado' "$(app $A "RESET ROLE; INSERT INTO post_audiences (school_id, post_id, kind) VALUES ('$A', '$B', 'school');")" 'violates foreign key'
expect 'notificação não vai a usuário de outra escola' "$(app $A "RESET ROLE; INSERT INTO notifications (school_id, user_id, kind) VALUES ('$A', '$B', 'post');")" 'outra escola'
expect 'evento não termina antes de começar' "$(app $A "INSERT INTO calendar_events (author_id, title, starts_at, ends_at) VALUES ('$A', 'E', now(), now() - interval '1 hour');")" 'violates check'

expect 'chat: vê só as conversas e mensagens da própria escola' "$(app $A "SELECT 'c=' || count(*) FROM conversations; SELECT 'm=' || count(*) FROM messages;")" '^c=1$'
expect 'chat: mensagem não pode ser alterada pelo app' "$(app $A "UPDATE messages SET body = 'x';")" 'permission denied for table'
expect 'chat: mensagem não pode ser apagada pelo app' "$(app $A "DELETE FROM messages;")" 'permission denied for table'
expect 'chat: nem o dono altera mensagem' "$(app $A "RESET ROLE; UPDATE messages SET body = 'x';")" 'somente de inserção'
expect 'chat: nem o dono apaga mensagem diretamente' "$(app $A "RESET ROLE; DELETE FROM messages;")" 'somente de inserção'
expect 'chat: excluir o aluno leva a conversa e as mensagens' "$(app $A "RESET ROLE; DELETE FROM students WHERE id = '$A'; SELECT 'm=' || count(*) FROM messages WHERE school_id = '$A';")" 'm=0'
expect 'chat: sala de aula é única por aluno' "$(app $A "INSERT INTO conversations (kind, student_id, created_by) VALUES ('classroom', '$A', '$A');")" 'duplicate key'
expect 'chat: coordenação exige assunto' "$(app $A "INSERT INTO conversations (kind, student_id, created_by) VALUES ('coordination', '$A', '$A');")" 'violates check'
expect 'chat: conversa não aceita aluno de outra escola' "$(app $A "RESET ROLE; INSERT INTO conversations (school_id, kind, student_id, subject, created_by) VALUES ('$A', 'coordination', '$B', 'x', '$A');")" 'violates foreign key'
expect 'chat: mensagem não aceita remetente de outra escola' "$(app $A "RESET ROLE; INSERT INTO messages (school_id, conversation_id, sender_id, body) VALUES ('$A', '$A', '$B', 'x');")" 'outra escola'
expect 'chat: mensagem de 2001 caracteres é recusada' "$(app $A "INSERT INTO messages (conversation_id, sender_id, body) VALUES ('$A', '$A', repeat('a', 2001));")" 'violates check'

expect 'anexos: vê só os da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM attachments;")" '^n=1$'
expect 'anexos: só imagem JPEG, PNG ou WebP' "$(app $A "INSERT INTO attachments (uploader_id, mime, size, storage_key) VALUES ('$A', 'image/svg+xml', 10, 'cc/00000000000000000000000000000003');")" 'violates check'
expect 'anexos: tamanho máximo de 5 MB' "$(app $A "INSERT INTO attachments (uploader_id, mime, size, storage_key) VALUES ('$A', 'image/png', 5242881, 'cc/00000000000000000000000000000003');")" 'violates check'
expect 'anexos: chave de arquivo é única' "$(app $A "INSERT INTO attachments (uploader_id, mime, size, storage_key) VALUES ('$A', 'image/png', 10, 'aa/00000000000000000000000000000001');")" 'duplicate key'
expect 'anexos: não vincula a mensagem de outra escola' "$(app $A "RESET ROLE; INSERT INTO attachments (school_id, uploader_id, message_id, mime, size, storage_key) SELECT '$A', '$A', id, 'image/png', 10, 'dd/00000000000000000000000000000004' FROM messages WHERE school_id = '$B';")" 'outra escola'
expect 'anexos: não pertence a mensagem e recado ao mesmo tempo' "$(app $A "INSERT INTO attachments (uploader_id, message_id, post_id, mime, size, storage_key) SELECT '$A', id, '$A', 'image/png', 10, 'dd/00000000000000000000000000000005' FROM messages WHERE school_id = '$A';")" 'violates check'
expect 'anexos: depois de vinculado não muda de destino' "$(app $A "UPDATE attachments SET message_id = NULL, post_id = '$A' WHERE id = '$A';")" 'já vinculado'
expect 'anexos: não troca o dono nem o arquivo' "$(app $A "UPDATE attachments SET storage_key = 'ee/00000000000000000000000000000006' WHERE id = '$A';")" 'imutáveis'
expect 'anexos: excluir o aluno leva os anexos' "$(app $A "RESET ROLE; DELETE FROM students WHERE id = '$A'; SELECT 'n=' || count(*) FROM attachments WHERE school_id = '$A';")" 'n=0'

expect 'push: vê só as inscrições da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM push_subscriptions;")" '^n=1$'
expect 'push: endereço precisa ser https' "$(app $A "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ('$A', 'http://fcm.googleapis.com/x', repeat('a', 87), repeat('a', 22));")" 'violates check'
expect 'push: endereço é único' "$(app $A "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ('$A', 'https://fcm.googleapis.com/fcm/send/a', repeat('a', 87), repeat('a', 22));")" 'duplicate key'
expect 'push: chaves com tamanho absurdo são recusadas' "$(app $A "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ('$A', 'https://fcm.googleapis.com/fcm/send/z', 'x', 'y');")" 'violates check'
expect 'push: não inscreve usuário de outra escola' "$(app $A "RESET ROLE; INSERT INTO push_subscriptions (school_id, user_id, endpoint, p256dh, auth) VALUES ('$A', '$B', 'https://fcm.googleapis.com/fcm/send/y', repeat('a', 87), repeat('a', 22));")" 'outra escola'
expect 'push: preferência só dos tipos conhecidos' "$(app $A "INSERT INTO notification_preferences (user_id, kind, push) VALUES ('$A', 'outro', false);")" 'violates check'
expect 'push: preferência de outra escola é recusada' "$(app $A "RESET ROLE; INSERT INTO notification_preferences (school_id, user_id, kind) VALUES ('$A', '$B', 'post');")" 'outra escola'
expect 'fila: vê só os eventos da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM domain_events;")" '^n=1$'
expect 'fila: só tipos de evento conhecidos' "$(app $A "INSERT INTO domain_events (type, payload) VALUES ('qualquer.coisa', '{}');")" 'violates check'
expect 'fila: o app reserva eventos (atualiza tentativas)' "$(app $A "UPDATE domain_events SET attempts = attempts + 1 RETURNING 'ok';")" '^ok$'

expect 'frequência: vê só os registros da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM attendance_records;")" '^n=1$'
expect 'frequência: só presente ou ausente' "$(app $A "INSERT INTO attendance_records (student_id, record_date, status, changed_by) VALUES ('$A', current_date - 1, 'atrasado', '$A');")" 'violates check'
expect 'frequência: um registro por aluno e dia' "$(app $A "INSERT INTO attendance_records (student_id, record_date, status, changed_by) VALUES ('$A', current_date, 'absent', '$A');")" 'duplicate key'
expect 'frequência: não registra aluno de outra escola' "$(app $A "RESET ROLE; INSERT INTO attendance_records (school_id, student_id, record_date, status, changed_by) VALUES ('$A', '$B', current_date - 1, 'present', '$A');")" 'outra escola|violates foreign key'
expect 'frequência: aluno e data não mudam' "$(app $A "UPDATE attendance_records SET record_date = current_date - 1;")" 'não mudam'
expect 'frequência: com rotina do dia, não vira ausente' "$(app $A "UPDATE attendance_records SET status = 'absent';")" 'registros do dia'
expect 'rotina: vê só os registros da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM routine_entries;")" '^n=1$'
expect 'rotina: aluno ausente ou sem presença não recebe registro' "$(app $A "RESET ROLE; INSERT INTO routine_entries (school_id, student_id, record_date, category, data, created_by) VALUES ('$A', '$A', current_date - 1, 'note', '{\"text\":\"x\"}', '$A');")" 'presença não registrada'
expect 'rotina: categoria desconhecida é recusada' "$(app $A "INSERT INTO routine_entries (student_id, record_date, category, data, created_by) VALUES ('$A', current_date, 'xyz', '{}', '$A');")" 'violates check'
expect 'rotina: não se altera (só apagar e lançar de novo)' "$(app $A "UPDATE routine_entries SET data = '{}';")" 'permission denied'
expect 'biblioteca: vê só o acervo da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM books;")" '^n=1$'
expect 'biblioteca: empréstimo não vai para livro de outra escola' "$(app $A "RESET ROLE; INSERT INTO book_loans (school_id, book_id, student_id, loaned_on, due_on, loaned_by) VALUES ('$A', '$B', '$A', current_date, current_date, '$A');")" 'violates foreign key|outra escola'
expect 'biblioteca: sem exemplar disponível' "$(app $A "INSERT INTO book_loans (book_id, student_id, loaned_on, due_on, loaned_by) VALUES ('$A', '$A', current_date, current_date, '$A');")" 'sem exemplar'
expect 'biblioteca: empréstimo não é alterado, só devolvido' "$(app $A "UPDATE book_loans SET due_on = due_on + 1;")" 'não pode ser alterado'
expect 'biblioteca: empréstimo não é apagado' "$(app $A "DELETE FROM book_loans;")" 'permission denied'
expect 'biblioteca: devolução não se desfaz' "$(app $A "UPDATE book_loans SET returned_at = now(), returned_by = '$A'; UPDATE book_loans SET returned_at = NULL, returned_by = NULL;")" 'já devolvido'

expect 'alertas de saúde: vê só os da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM health_alerts;")" '^n=1$'
expect 'alertas de saúde: tipo desconhecido é recusado' "$(app $A "INSERT INTO health_alerts (student_id, kind, description, created_by) VALUES ('$A', 'xyz', 'x', '$A');")" 'violates check'
expect 'alertas de saúde: não vincula aluno de outra escola' "$(app $A "RESET ROLE; INSERT INTO health_alerts (school_id, student_id, kind, description, created_by) VALUES ('$A', '$B', 'allergy', 'x', '$A');")" 'violates foreign key'
expect 'alertas de saúde: não se apaga (arquiva)' "$(app $A "DELETE FROM health_alerts;")" 'permission denied'
expect 'medicamentos: vê só os da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM medications;")" '^n=1$'
expect 'medicamentos: conteúdo não muda depois de criado' "$(app $A "UPDATE medications SET dose = '99';")" 'não pode ser alterado'
expect 'medicamentos: autorização validada não vira recusada' "$(app $A "UPDATE medications SET status = 'rejected', decided_by = '$A', reject_reason = 'x';")" 'mudança de situação não permitida'
expect 'medicamentos: administração não se altera nem se apaga' "$(app $A "UPDATE medication_administrations SET dose_given = 'x';")" 'permission denied'
expect 'medicamentos: administração fora do período é recusada' "$(app $A "INSERT INTO medication_administrations (medication_id, student_id, administered_on, dose_given, administered_by) VALUES ('$A', '$A', current_date - 1, '1', '$A');")" 'fora do período autorizado'

expect 'push nativo: vê só os tokens da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM native_push_tokens;")" '^n=1$'
expect 'push nativo: plataforma desconhecida é recusada' "$(app $A "INSERT INTO native_push_tokens (user_id, platform, token, app_id) VALUES ('$A', 'windows', 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', 'br.com.x');")" 'violates check'
expect 'push nativo: o mesmo token não se repete' "$(app $A "INSERT INTO native_push_tokens (user_id, platform, token, app_id) VALUES ('$A', 'ios', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'br.com.x');")" 'duplicate key'
expect 'push nativo: token de outra escola não é alterado' "$(app $A "UPDATE native_push_tokens SET failure_count = 9 WHERE id = '$B'; SELECT 'n=' || count(*) FROM native_push_tokens WHERE failure_count = 9;")" '^n=0$'
expect 'autorizações: vê só os pedidos da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM consent_requests;")" '^n=2$'
expect 'autorizações: tipo desconhecido é recusado' "$(app $A "INSERT INTO consent_requests (kind, title, description, created_by) VALUES ('xyz', 'x', 'x', '$A');")" 'violates check'
expect 'autorizações: pedido não muda de conteúdo' "$(app $A "UPDATE consent_requests SET title = 'outro';")" 'não pode ser alterado'
expect 'autorizações: resposta só sim ou não' "$(app $A "UPDATE consent_responses SET answer = 'talvez';")" 'violates check'
expect 'autorizações: resposta de aluno de outra escola é recusada' "$(app $A "RESET ROLE; INSERT INTO consent_responses (school_id, request_id, student_id, answer, answered_by) VALUES ('$A', '$A', '$B', 'yes', '$A');")" 'violates foreign key'
expect 'enquetes: vê só as opções da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM consent_options;")" '^n=2$'
expect 'enquetes: resposta sim/não a uma enquete é recusada' "$(app $A "INSERT INTO consent_responses (request_id, student_id, answer, answered_by) VALUES ('33333333-3333-4333-8333-333333333333', '$A', 'yes', '$A');")" 'tipo errado'
expect 'enquetes: opção em pedido que não é enquete é recusada' "$(app $A "INSERT INTO consent_responses (request_id, student_id, option_id, answered_by) VALUES ('$A', '$A', '44444444-4444-4444-8444-444444444444', '$A');")" 'violates foreign key|tipo errado'
expect 'enquetes: opção de outra enquete é recusada' "$(app $A "RESET ROLE; INSERT INTO consent_responses (school_id, request_id, student_id, option_id, answered_by) VALUES ('$A', '33333333-3333-4333-8333-333333333333', '$A', '77777777-7777-4777-8777-777777777777', '$A');")" 'violates foreign key'
expect 'enquetes: resposta com opção válida é aceita' "$(app $A "INSERT INTO consent_responses (request_id, student_id, option_id, answered_by) VALUES ('33333333-3333-4333-8333-333333333333', '$A', '44444444-4444-4444-8444-444444444444', '$A'); SELECT 'ok';")" 'ok'
expect 'enquetes: no máximo 8 opções' "$(app $A "INSERT INTO consent_options (request_id, position, label) VALUES ('33333333-3333-4333-8333-333333333333', 9, 'Nona');")" 'violates check'
expect 'enquetes: opção repetida é recusada' "$(app $A "INSERT INTO consent_options (request_id, position, label) VALUES ('33333333-3333-4333-8333-333333333333', 3, ' terça ');")" 'duplicate key'
expect 'enquetes: opções não mudam' "$(app $A "UPDATE consent_options SET label = 'Outra';")" 'permission denied'
expect 'correção de resposta: vê só as da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM consent_response_changes;")" '^n=1$'
expect 'correção de resposta: proposta igual à anterior é recusada' "$(app $A "INSERT INTO consent_response_changes (request_id, student_id, previous_answer, proposed_answer, reason, requested_by) VALUES ('$A', '$A', 'no', 'no', 'x x x', '$A');")" 'violates check'
expect 'correção de resposta: motivo curto é recusado' "$(app $A "INSERT INTO consent_response_changes (request_id, student_id, proposed_answer, reason, requested_by) VALUES ('$A', '$A', 'no', 'x', '$A');")" 'violates check'
expect 'correção de resposta: só uma pendente por aluno e pedido' "$(app $A "INSERT INTO consent_response_changes (request_id, student_id, previous_answer, proposed_answer, reason, requested_by) VALUES ('$A', '$A', 'yes', 'no', 'outra tentativa', '$A');")" 'consent_changes_one_pending'
expect 'correção de resposta: não se apaga' "$(app $A "DELETE FROM consent_response_changes;")" 'permission denied'
expect 'correção de resposta: o pedido não se altera, só a decisão' "$(app $A "UPDATE consent_response_changes SET reason = 'outro motivo';")" 'permission denied'
expect 'correção de resposta: decide uma vez e não se refaz' "$(app $A "UPDATE consent_response_changes SET status = 'confirmed', decided_by = '$A', decided_at = now(); UPDATE consent_response_changes SET status = 'declined', decided_by = '$A', decided_at = now();")" 'já decidida'
expect 'autorizações: pedido encerrado não recebe resposta' "$(app $A "UPDATE consent_requests SET closed = true; UPDATE consent_responses SET answer = 'no';")" 'autorização encerrada'
expect 'autorizações: excluir o pedido leva as respostas' "$(app $A "DELETE FROM consent_requests; SELECT 'n=' || (SELECT count(*) FROM consent_requests) || ',' || (SELECT count(*) FROM consent_responses);")" '^n=0,0$'
expect 'autorizações: excluir não alcança pedido de outra escola' "$(app $A "DELETE FROM consent_requests WHERE id = '$B';")" 'DELETE 0'

expect 'ocorrências: vê só as da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM incidents;")" '^n=1$'
expect 'ocorrências: tipo e gravidade conhecidos' "$(app $A "INSERT INTO incidents (student_id, occurred_on, kind, severity, description, created_by) VALUES ('$A', current_date, 'xyz', 'low', 'x', '$A');")" 'violates check'
expect 'ocorrências: exige presença no dia' "$(app $A "INSERT INTO incidents (student_id, occurred_on, kind, severity, description, created_by) VALUES ('$A', current_date - 1, 'other', 'low', 'x', '$A');")" 'presença não registrada'
expect 'ocorrências: conteúdo não muda' "$(app $A "UPDATE incidents SET description = 'outra';")" 'não pode ser alterada'
expect 'ocorrências: liberação acontece uma vez' "$(app $A "UPDATE incidents SET released_by = '$A', released_at = now(); UPDATE incidents SET released_at = now() + interval '1 day';")" 'já liberada'
expect 'ocorrências: não se apaga' "$(app $A "DELETE FROM incidents;")" 'permission denied'
expect 'ocorrências: aluno de outra escola é recusado' "$(app $A "RESET ROLE; INSERT INTO incidents (school_id, student_id, occurred_on, kind, severity, description, created_by) VALUES ('$A', '$B', current_date, 'other', 'low', 'x', '$A');")" 'violates foreign key'

expect 'importações: vê só o histórico da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM import_runs;")" '^n=1$'
expect 'importações: o histórico não se altera' "$(app $A "UPDATE import_runs SET created = 99;")" 'permission denied'
expect 'importações: o histórico não se apaga' "$(app $A "DELETE FROM import_runs;")" 'permission denied'
expect 'importações: área desconhecida é recusada' "$(app $A "INSERT INTO import_runs (area, file_name, rows_read, created, skipped, failed) VALUES ('xyz', 'a', 0, 0, 0, 0);")" 'violates check'
expect 'importações: não grava em nome de outra escola' "$(app $A "INSERT INTO import_runs (school_id, area, file_name, rows_read, created, skipped, failed) VALUES ('$B', 'livros', 'a', 0, 0, 0, 0);")" 'row-level security'
expect 'observação da turma: vê só a da própria escola' "$(app $A "SELECT 'n=' || count(*) FROM routine_class_notes;")" '^n=1$'
expect 'observação da turma: uma por turma e dia' "$(app $A "INSERT INTO routine_class_notes (class_id, note_date, body, updated_by) VALUES ('$A', current_date, 'outra', '$A');")" 'duplicate key'
expect 'observação da turma: texto vazio ou longo demais é recusado' "$(app $A "INSERT INTO routine_class_notes (class_id, note_date, body, updated_by) VALUES ('$A', current_date - 1, repeat('a', 1001), '$A');")" 'violates check'
expect 'observação da turma: não vale para turma de outra escola' "$(app $A "RESET ROLE; INSERT INTO routine_class_notes (school_id, class_id, note_date, body, updated_by) VALUES ('$A', '$B', current_date - 2, 'x', '$A');")" 'violates foreign key'

[ "$FAIL" = 0 ] && echo "Banco: todos os testes passaram." || { echo "Banco: há falhas." >&2; exit 1; }
