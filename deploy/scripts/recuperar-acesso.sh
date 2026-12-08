#!/bin/sh
# Recupera o acesso de uma conta (por exemplo, o único administrador que perdeu a senha ou o 2FA).
# Roda no SERVIDOR, com o dono do banco: não depende de nenhum login no aplicativo.
# Uso: sh scripts/recuperar-acesso.sh email@da-escola.com.br [--reset-2fa]
# Gera um link de definição de senha (uso único, 7 dias), encerra as sessões da conta e registra na auditoria.
set -eu
cd "$(dirname "$0")/.."
[ $# -ge 1 ] || { echo "Uso: sh scripts/recuperar-acesso.sh <email> [--reset-2fa]" >&2; exit 2; }
EMAIL="$1"; RESET=""
[ "${2:-}" = "--reset-2fa" ] && RESET=1
ADMIN_EMAIL="$EMAIL" RESET_2FA="$RESET" docker compose --profile tools run --rm -T recover
