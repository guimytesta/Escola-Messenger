#!/bin/sh
# Aplica migrations em ordem, uma vez cada, dentro de transação.
# Variáveis: PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE; MIGRATIONS_DIR (padrão /migrations)
set -eu
DIR="${MIGRATIONS_DIR:-/migrations}"

psql -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
SQL

for f in "$DIR"/*.sql; do
  [ -e "$f" ] || { echo "Nenhuma migration em $DIR"; exit 1; }
  name=$(basename "$f")
  done_already=$(psql -At -v ON_ERROR_STOP=1 -c "SELECT 1 FROM schema_migrations WHERE name = '$name'")
  if [ "$done_already" = "1" ]; then
    echo "= $name (já aplicada)"
    continue
  fi
  echo "> aplicando $name"
  psql -v ON_ERROR_STOP=1 -q --single-transaction -f "$f" \
    -c "INSERT INTO schema_migrations (name) VALUES ('$name')"
done
echo "Migrations concluídas."
