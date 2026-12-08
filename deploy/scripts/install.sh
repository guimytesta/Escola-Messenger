#!/bin/sh
# Instala ou atualiza: gera o .env, sobe o banco, aplica migrations, cria a primeira
# escola e o primeiro administrador, constrói a imagem com o caminho base e sobe o app.
# Uso:
#   ./install.sh --public-url https://escola.com.br/messenger --base-path /messenger \
#     --school-name "Nome da Escola" --school-slug nome-da-escola \
#     --admin-name "Nome" --admin-email admin@escola.com.br
# Reexecutar é seguro: segredos, escola e administrador existentes são mantidos.
# --no-start apenas gera o .env.
set -eu
cd "$(dirname "$0")/.."

START=1; PUBLIC_URL=""; BASE_PATH=""; SCHOOL_NAME=""; SCHOOL_SLUG=""; ADMIN_NAME=""; ADMIN_EMAIL=""
val() { [ $# -ge 2 ] || { echo "$1 exige um valor" >&2; exit 2; }; }
while [ $# -gt 0 ]; do
  case "$1" in
    --no-start) START=0 ;;
    --public-url) val "$@"; PUBLIC_URL="$2"; shift ;;
    --base-path) val "$@"; BASE_PATH="$2"; shift ;;
    --school-name) val "$@"; SCHOOL_NAME="$2"; shift ;;
    --school-slug) val "$@"; SCHOOL_SLUG="$2"; shift ;;
    --admin-name) val "$@"; ADMIN_NAME="$2"; shift ;;
    --admin-email) val "$@"; ADMIN_EMAIL="$2"; shift ;;
    *) echo "Argumento desconhecido: $1" >&2; exit 2 ;;
  esac
  shift
done

if [ -n "$BASE_PATH" ]; then
  printf '%s' "$BASE_PATH" | grep -Eq '^/([a-z0-9-]+(/[a-z0-9-]+)*)?$' \
    || { echo "--base-path inválido: use / ou /caminho (minúsculas, números e hífens)" >&2; exit 2; }
fi
if [ -n "$PUBLIC_URL" ]; then
  printf '%s' "$PUBLIC_URL" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._/-]*)?$' \
    || { echo "--public-url inválida: use https://dominio[/caminho]" >&2; exit 2; }
fi

command -v openssl >/dev/null || { echo "openssl é necessário" >&2; exit 1; }

getenv() { sed -n "s/^$1=//p" .env | head -n 1; }
setenv() { # nome valor (valor já validado, sem '#')
  if grep -q "^$1=" .env; then
    sed "s#^$1=.*#$1=$2#" .env > .env.tmp && mv .env.tmp .env
  else
    printf '%s=%s\n' "$1" "$2" >> .env
  fi
}

umask 077
if [ -f .env ]; then
  echo ".env já existe; mantendo os segredos atuais."
else
  cp .env.example .env
  for name in DB_OWNER_PASSWORD APP_DB_PASSWORD BACKUP_PASSPHRASE AUTH_SECRET; do
    setenv "$name" "$(openssl rand -hex 24)"
  done
  echo ".env criado com segredos aleatórios (permissão 600)."
  echo "Guarde uma cópia de BACKUP_PASSPHRASE fora deste servidor: sem ela os backups não são restauráveis."
fi
# Instalações anteriores à autenticação não tinham estes segredos.
for name in BACKUP_PASSPHRASE AUTH_SECRET; do
  v="$(getenv "$name")"
  if [ -z "$v" ] || [ "$v" = "troque-me" ]; then setenv "$name" "$(openssl rand -hex 24)"; fi
done
if [ -n "$PUBLIC_URL" ]; then setenv PUBLIC_URL "$PUBLIC_URL"; fi
if [ -n "$BASE_PATH" ]; then setenv BASE_PATH "$BASE_PATH"; fi

# Chaves VAPID (avisos push): geradas aqui, na instalação, e guardadas só no .env desta escola.
gen_vapid() {
  tmp="$(mktemp)"
  openssl ecparam -name prime256v1 -genkey -noout -out "$tmp" 2>/dev/null || { rm -f "$tmp"; return 1; }
  pub="$(openssl ec -in "$tmp" -pubout -outform DER 2>/dev/null | tail -c 65 | base64 | tr '+/' '-_' | tr -d '=\n')"
  priv="$(openssl ec -in "$tmp" -outform DER 2>/dev/null | dd bs=1 skip=7 count=32 2>/dev/null | base64 | tr '+/' '-_' | tr -d '=\n')"
  rm -f "$tmp"
  [ "${#pub}" -eq 87 ] && [ "${#priv}" -eq 43 ] || return 1
  setenv VAPID_PUBLIC_KEY "$pub"; setenv VAPID_PRIVATE_KEY "$priv"
}
if [ -z "$(getenv VAPID_PUBLIC_KEY)" ] || [ -z "$(getenv VAPID_PRIVATE_KEY)" ]; then
  if gen_vapid; then echo "Chaves de avisos push geradas (VAPID)."; else echo "AVISO: não foi possível gerar as chaves de avisos push; o app funciona sem elas." >&2; fi
fi
if [ -z "$(getenv VAPID_SUBJECT)" ]; then setenv VAPID_SUBJECT "$(getenv PUBLIC_URL)"; fi

[ "$START" = 1 ] || exit 0

command -v docker >/dev/null || { echo "Docker é necessário" >&2; exit 1; }
docker compose up -d db
docker compose run --rm migrate
docker compose build app

if [ -z "$(getenv SCHOOL_ID)" ]; then
  for pair in "--school-name:$SCHOOL_NAME" "--school-slug:$SCHOOL_SLUG" "--admin-name:$ADMIN_NAME" "--admin-email:$ADMIN_EMAIL"; do
    [ -n "${pair#*:}" ] || { echo "Primeira instalação: informe ${pair%%:*}" >&2; exit 2; }
  done
  # A senha inicial do administrador é gerada e exibida uma única vez (saída de erro).
  OUT="$(SCHOOL_NAME="$SCHOOL_NAME" SCHOOL_SLUG="$SCHOOL_SLUG" ADMIN_NAME="$ADMIN_NAME" ADMIN_EMAIL="$ADMIN_EMAIL" \
    docker compose --profile tools run --rm bootstrap)"
  ID="$(printf '%s\n' "$OUT" | sed -n 's/^SCHOOL_ID=\([0-9a-f-]\{36\}\).*$/\1/p' | head -n 1)"
  [ -n "$ID" ] || { echo "Bootstrap não retornou SCHOOL_ID" >&2; exit 1; }
  setenv SCHOOL_ID "$ID"
  echo "Escola criada (SCHOOL_ID gravado no .env)."
fi

docker compose up -d app
echo "Instalação concluída. Aponte o proxy reverso para 127.0.0.1:$(getenv APP_PORT)."
