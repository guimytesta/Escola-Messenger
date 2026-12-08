#!/bin/sh
# Atualiza uma instalação existente para a versão do código que está nesta pasta:
# 1) backup criptografado (aborta se falhar), 2) reconstrói a imagem, aplica as migrations e reinicia
# (é o próprio install.sh, que mantém segredos, escola e administrador), 3) espera o app responder.
# Uso: sh scripts/update.sh        (dentro da pasta deploy)
# Voltar atrás: restaure o backup feito no passo 1 (scripts/restore.sh) com o código da versão anterior.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Não há .env aqui: esta pasta não é uma instalação." >&2; exit 1; }
command -v docker >/dev/null || { echo "Docker é necessário" >&2; exit 1; }

getenv() { sed -n "s/^$1=//p" .env | head -n 1; }

echo "== 1/3 Backup antes de atualizar"
docker compose up -d db
sh scripts/backup.sh ./backups

echo "== 2/3 Construindo, migrando e reiniciando"
sh scripts/install.sh

echo "== 3/3 Aguardando o aplicativo"
PORT="$(getenv APP_PORT)"; BASE="$(getenv BASE_PATH)"; BASE="${BASE%/}"
i=0
until wget -qO- "http://127.0.0.1:${PORT:-3000}${BASE}/api/health" >/dev/null 2>&1 || curl -sf "http://127.0.0.1:${PORT:-3000}${BASE}/api/health" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -le 40 ] || { echo "O aplicativo não respondeu em 2 minutos. Veja: docker compose logs app" >&2; exit 1; }
  sleep 3
done
echo "Atualização concluída."
