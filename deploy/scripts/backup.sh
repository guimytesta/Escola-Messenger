#!/bin/sh
# Backup do PostgreSQL e dos arquivos enviados (imagens), comprimidos e criptografados.
# Uso: ./backup.sh [diretório] [dias_de_retenção]
# Criptografa com BACKUP_PASSPHRASE (ambiente ou .env). Guarde a senha fora do servidor:
# sem ela o backup não pode ser restaurado.
# Gera dois arquivos com a mesma data: escola-AAAAMMDD-HHMMSS.sql.gz[.enc] e ....files.tar.gz[.enc].
set -eu
cd "$(dirname "$0")/.."
DEST="${1:-./backups}"; KEEP="${2:-14}"
PASS="${BACKUP_PASSPHRASE:-$(sed -n 's/^BACKUP_PASSPHRASE=//p' .env 2>/dev/null || true)}"
mkdir -p "$DEST"
umask 077
BASE="$DEST/escola-$(date +%Y%m%d-%H%M%S)"
TMP="$BASE.sql.tmp"; TMPF="$BASE.files.tmp"
trap 'rm -f "$TMP" "$TMP.gz" "$TMPF" "$TMPF.gz"' EXIT

pack() { # origem_sem_compressao nome_final_sem_extensao_de_criptografia
  gzip "$1"
  if [ -n "$PASS" ]; then
    BACKUP_PASSPHRASE="$PASS" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt \
      -pass env:BACKUP_PASSPHRASE -in "$1.gz" -out "$2.enc"
    rm -f "$1.gz"; echo "Backup salvo em $2.enc"
  else
    mv "$1.gz" "$2"; echo "Backup salvo em $2"
    echo "AVISO: BACKUP_PASSPHRASE não definida; backup gravado SEM criptografia." >&2
  fi
}

docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d escola --no-owner' > "$TMP" \
  || { echo "pg_dump falhou; backup não gerado" >&2; exit 1; }
tail -n 5 "$TMP" | grep -q 'PostgreSQL database dump complete' \
  || { echo "Dump incompleto; backup não gerado" >&2; exit 1; }
pack "$TMP" "$BASE.sql.gz"

# Arquivos enviados: só se o serviço do app existir e estiver no ar.
if docker compose ps --status running --services 2>/dev/null | grep -qx app; then
  docker compose exec -T app tar -C /data -cf - files > "$TMPF" \
    || { echo "Cópia dos arquivos falhou; o dump do banco foi salvo, mas os arquivos não." >&2; exit 1; }
  [ -s "$TMPF" ] || { echo "Cópia dos arquivos vazia." >&2; exit 1; }
  pack "$TMPF" "$BASE.files.tar.gz"
else
  echo "AVISO: o app não está no ar; arquivos enviados NÃO entraram no backup." >&2
fi
find "$DEST" -name 'escola-*' -mtime +"$KEEP" -delete
