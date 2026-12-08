#!/bin/sh
# Restaura um backup. Uso: ./restore.sh arquivo.sql.gz[.enc] [arquivo.files.tar.gz[.enc]] --confirm
# O segundo arquivo (imagens) é opcional; se omitido, procura o par com a mesma data.
# ATENÇÃO: recria o schema public e substitui os arquivos enviados; todos os dados atuais serão perdidos.
set -eu
cd "$(dirname "$0")/.."
CONFIRM=""; FILE=""; FILES=""
for a in "$@"; do
  case "$a" in
    --confirm) CONFIRM=1 ;;
    *.files.tar.gz|*.files.tar.gz.enc) FILES="$a" ;;
    *) [ -z "$FILE" ] && FILE="$a" ;;
  esac
done
[ -f "$FILE" ] || { echo "Uso: $0 arquivo.sql.gz[.enc] [arquivo.files.tar.gz[.enc]] --confirm" >&2; exit 2; }
[ -n "$CONFIRM" ] || { echo "Adicione --confirm para prosseguir (apaga os dados atuais)." >&2; exit 2; }
if [ -z "$FILES" ]; then
  STEM="${FILE%.sql.gz*}"
  for c in "$STEM.files.tar.gz.enc" "$STEM.files.tar.gz"; do [ -f "$c" ] && { FILES="$c"; break; }; done
fi
umask 077
TMP="$(mktemp)"; TMPF="$(mktemp)"
trap 'rm -f "$TMP" "$TMP.gz" "$TMPF" "$TMPF.gz"' EXIT

unpack() { # arquivo destino
  case "$1" in
    *.enc)
      PASS="${BACKUP_PASSPHRASE:-$(sed -n 's/^BACKUP_PASSPHRASE=//p' .env 2>/dev/null || true)}"
      [ -n "$PASS" ] || { echo "Defina BACKUP_PASSPHRASE para restaurar um backup criptografado." >&2; exit 1; }
      BACKUP_PASSPHRASE="$PASS" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 \
        -pass env:BACKUP_PASSPHRASE -in "$1" -out "$2.gz" \
        || { echo "Não foi possível decifrar $1 (senha incorreta ou arquivo corrompido)." >&2; exit 1; }
      gunzip -c "$2.gz" > "$2" || { echo "Arquivo corrompido: $1" >&2; exit 1; }
      rm -f "$2.gz" ;;
    *) gunzip -c "$1" > "$2" || { echo "Arquivo corrompido: $1" >&2; exit 1; } ;;
  esac
}

# Decifra e confere tudo antes de tocar em qualquer dado atual.
unpack "$FILE" "$TMP"
tail -n 5 "$TMP" | grep -q 'PostgreSQL database dump complete' \
  || { echo "Dump incompleto; nada foi alterado." >&2; exit 1; }
if [ -n "$FILES" ]; then
  unpack "$FILES" "$TMPF"
  tar -tf "$TMPF" >/dev/null 2>&1 || { echo "Arquivo de imagens inválido; nada foi alterado." >&2; exit 1; }
fi

# Banco: tudo em uma transação; se a carga falhar, os dados atuais permanecem.
{
  echo 'BEGIN;'
  echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT USAGE ON SCHEMA public TO escola_app;'
  cat "$TMP"
  echo 'COMMIT;'
} | docker compose exec -T db sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d escola'

if [ -n "$FILES" ]; then
  docker compose exec -T app sh -c 'rm -rf /data/files/* /data/files/.[!.]* 2>/dev/null; tar -C /data -xf -' < "$TMPF"
  echo "Imagens restauradas."
else
  echo "AVISO: nenhum arquivo de imagens informado; as imagens atuais foram mantidas e podem não corresponder ao banco restaurado." >&2
fi
echo "Restauração concluída."
