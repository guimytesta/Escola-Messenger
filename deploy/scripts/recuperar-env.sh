#!/bin/sh
# Reconstrói o deploy/.env a partir dos contêineres que ainda estão rodando (db e app).
# Use quando o .env foi perdido (por exemplo, a pasta da instalação foi substituída) e o sistema continua no ar.
# Uso (dentro da pasta deploy):  sh scripts/recuperar-env.sh
# Não sobrescreve um .env existente. A BACKUP_PASSPHRASE não fica nos contêineres: uma nova é gerada
# (backups antigos só abrem com a senha antiga).
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] && { echo ".env já existe; nada foi alterado." >&2; exit 1; }
command -v docker >/dev/null || { echo "Docker é necessário" >&2; exit 1; }
command -v openssl >/dev/null || { echo "openssl é necessário" >&2; exit 1; }
[ -f .env.example ] || { echo ".env.example não encontrado nesta pasta." >&2; exit 1; }

find_c() { # serviço
  id="$(docker compose ps -aq "$1" 2>/dev/null | head -n 1 || true)"
  [ -n "$id" ] || id="$(docker ps -aq --filter "name=^escola-messenger-$1-1$" | head -n 1 || true)"
  printf '%s' "$id"
}
APP="$(find_c app)"; DB="$(find_c db)"
[ -n "$APP" ] && [ -n "$DB" ] || { echo "Não encontrei os contêineres db e app desta instalação (docker ps -a)." >&2; exit 1; }
getv() { docker inspect "$1" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n "s/^$2=//p" | head -n 1; }

umask 077
cp .env.example .env
setenv() { # nome valor
  case "$2" in *'#'*|*'
'*) echo "Valor de $1 contém caractere não suportado; edite o .env à mão." >&2; return 0 ;; esac
  if grep -q "^$1=" .env; then sed "s#^$1=.*#$1=$2#" .env > .env.tmp && mv .env.tmp .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}
from_db()  { v="$(getv "$DB" "$2")";  [ -n "$v" ] && setenv "$1" "$v" || echo "AVISO: $1 não encontrado no contêiner db." >&2; }
from_app() { v="$(getv "$APP" "$1")"; [ -n "$v" ] && setenv "$1" "$v" || true; }

from_db DB_OWNER_USER POSTGRES_USER
from_db DB_OWNER_PASSWORD POSTGRES_PASSWORD
from_db APP_DB_PASSWORD APP_DB_PASSWORD
for n in AUTH_SECRET SCHOOL_ID PUBLIC_URL BASE_PATH VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT \
         SMTP_HOST SMTP_PORT SMTP_SECURE SMTP_USER SMTP_PASS SMTP_FROM \
         S3_ENDPOINT S3_REGION S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_PREFIX S3_FORCE_PATH_STYLE; do from_app "$n"; done
PORT="$(docker port "$APP" 3000 2>/dev/null | head -n 1 | sed 's/.*://' || true)"
[ -n "$PORT" ] && setenv APP_PORT "$PORT"
setenv BACKUP_PASSPHRASE "$(openssl rand -hex 24)"

for n in DB_OWNER_PASSWORD APP_DB_PASSWORD AUTH_SECRET SCHOOL_ID PUBLIC_URL; do
  v="$(sed -n "s/^$n=//p" .env | head -n 1)"
  case "$v" in ''|troque-me) echo "AVISO: $n ficou vazio ou de exemplo; confira o .env." >&2 ;; esac
done
echo ".env reconstruído (permissão 600)."
echo "Guarde uma cópia FORA deste servidor. BACKUP_PASSPHRASE é nova: backups antigos precisam da senha antiga."
echo "Agora rode: sh scripts/update.sh"
