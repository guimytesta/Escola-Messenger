#!/bin/sh
# Executado pelo PostgreSQL apenas na primeira inicialização do volume.
# Cria o papel da aplicação (não é dono das tabelas, portanto sujeito ao RLS).
set -eu
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD não definido}"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v app_pw="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE escola_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE escola TO escola_app;
GRANT USAGE ON SCHEMA public TO escola_app;
SQL
