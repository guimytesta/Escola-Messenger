#!/bin/sh
# Verificação pós-instalação (e de rotina): confere configuração, contêineres, aplicativo, HTTPS, banco, backup,
# disco e saída para os serviços de push. Só lê; não altera nada.
# Uso (dentro da pasta deploy):  sh scripts/verificar.sh [--sem-docker] [--estrito] [--url https://dominio/caminho]
#   --sem-docker  não consulta o Docker (use quando o banco é acessado por PGHOST/PGUSER/PGPASSWORD/PGDATABASE)
#   --estrito     trata AVISO como falha (código de saída 1)
#   --url         endereço público a testar (padrão: PUBLIC_URL do .env)
# Saída: [ OK ] passou · [AVISO] precisa de atenção · [FALHA] está errado. Código de saída 1 se houver FALHA.
set -u
SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
cd "$(dirname "$0")/.."

DOCKER=1; STRICT=0; URL_OVERRIDE=""; ENV_FILE="${ENV_FILE:-.env}"
while [ $# -gt 0 ]; do
  case "$1" in
    --sem-docker) DOCKER=0 ;;
    --estrito) STRICT=1 ;;
    --url) [ $# -ge 2 ] || { echo "--url exige um valor" >&2; exit 2; }; URL_OVERRIDE="$2"; shift ;;
    -h|--help) sed -n 2,10p "$SELF"; exit 0 ;;
    *) echo "Argumento desconhecido: $1" >&2; exit 2 ;;
  esac
  shift
done

PASS=0; WARN=0; FAIL=0
ok()   { PASS=$((PASS + 1)); printf '[ OK ] %s\n' "$1"; }
warn() { WARN=$((WARN + 1)); printf '[AVISO] %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf '[FALHA] %s\n' "$1"; }
sec()  { printf '\n== %s\n' "$1"; }
getenv() { [ -f "$ENV_FILE" ] && sed -n "s/^$1=//p" "$ENV_FILE" | head -n 1 | sed 's/^"//; s/"$//'; }
have() { command -v "$1" >/dev/null 2>&1; }

http() { # url [curl args...] -> imprime "código" ; vazio se não conectou
  u="$1"; shift
  if have curl; then curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@" "$u" 2>/dev/null
  elif have wget; then wget -q -O /dev/null --timeout=10 --server-response "$u" 2>&1 | sed -n 's/.*HTTP\/[0-9.]* \([0-9]*\).*/\1/p' | tail -n 1
  fi
}
headers() { have curl && curl -s -D - -o /dev/null --max-time 10 "$1" 2>/dev/null | tr -d '\r'; }

# ---------------------------------------------------------------- 1. configuração
sec "1. Configuração ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then
  fail "Não há $ENV_FILE nesta pasta: rode scripts/install.sh antes."
  printf '\n== Resumo: %s ok, %s aviso(s), %s falha(s)\n' "$PASS" "$WARN" "$FAIL"; exit 1
else
  mode=$(stat -c %a "$ENV_FILE" 2>/dev/null || stat -f %Lp "$ENV_FILE" 2>/dev/null || echo "")
  case "$mode" in 600|400) ok ".env com permissão restrita ($mode)" ;; "") ;; *) warn ".env legível por outros usuários (permissão $mode): rode chmod 600 $ENV_FILE" ;; esac
  for k in DB_OWNER_PASSWORD APP_DB_PASSWORD BACKUP_PASSPHRASE AUTH_SECRET PUBLIC_URL SCHOOL_ID; do
    v=$(getenv "$k")
    if [ -z "$v" ]; then fail "$k está vazio"
    elif [ "$v" = "troque-me" ]; then fail "$k ainda tem o valor de exemplo (troque-me)"
    else ok "$k definido"; fi
  done
  as=$(getenv AUTH_SECRET); [ -n "$as" ] && [ "${#as}" -lt 32 ] && fail "AUTH_SECRET curto demais (${#as} caracteres; use 32 ou mais)"
  pu=$(getenv PUBLIC_URL)
  case "$pu" in
    https://*) ok "PUBLIC_URL usa HTTPS" ;;
    http://localhost*|http://127.0.0.1*) warn "PUBLIC_URL é local (http): serve para teste, não para o piloto" ;;
    http://*) fail "PUBLIC_URL usa HTTP sem criptografia: coloque HTTPS no proxy e atualize o .env" ;;
    "") ;;
    *) fail "PUBLIC_URL inválida: $pu" ;;
  esac
  if [ -n "$(getenv VAPID_PUBLIC_KEY)" ] && [ -n "$(getenv VAPID_PRIVATE_KEY)" ]; then
    ok "chaves de push (VAPID) presentes"
    vs=$(getenv VAPID_SUBJECT)
    case "$vs" in mailto:*) warn "VAPID_SUBJECT é um e-mail ($vs): use o endereço público da escola" ;; "") warn "VAPID_SUBJECT vazio" ;; esac
  else
    warn "chaves de push (VAPID) ausentes: o aplicativo funciona, mas sem avisos no celular"
  fi
fi

BASE=$(getenv BASE_PATH); BASE="${BASE%/}"
PORT=$(getenv APP_PORT); PORT="${PORT:-3000}"
PUB="${URL_OVERRIDE:-$(getenv PUBLIC_URL)}"; PUB="${PUB%/}"
LOCAL="http://127.0.0.1:${PORT}${BASE}"

# ---------------------------------------------------------------- 2. contêineres
sec "2. Contêineres"
if [ "$DOCKER" = 1 ]; then
  if ! have docker; then fail "Docker não encontrado (use --sem-docker se o banco e o app rodam de outra forma)"
  else
    for svc in db app; do
      id=$(docker compose ps -q "$svc" 2>/dev/null | head -n 1)
      if [ -z "$id" ]; then fail "serviço $svc não está criado: rode docker compose up -d"
      else
        st=$(docker inspect -f '{{.State.Status}}' "$id" 2>/dev/null); hl=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id" 2>/dev/null)
        if [ "$st" = running ] && { [ -z "$hl" ] || [ "$hl" = healthy ]; }; then ok "serviço $svc em execução${hl:+ ($hl)}"
        else fail "serviço $svc: $st${hl:+ / $hl} (veja: docker compose logs $svc)"; fi
      fi
    done
  fi
else
  ok "verificação do Docker ignorada (--sem-docker)"
fi

# ---------------------------------------------------------------- 3. aplicativo
sec "3. Aplicativo"
code=$(http "$LOCAL/api/health")
[ "$code" = 200 ] && ok "saúde local ($LOCAL/api/health)" || fail "saúde local respondeu '${code:-sem resposta}' em $LOCAL/api/health"
if [ -n "$PUB" ]; then
  code=$(http "$PUB/api/health")
  [ "$code" = 200 ] && ok "saúde pelo endereço público ($PUB/api/health)" || fail "endereço público respondeu '${code:-sem resposta}': confira DNS, proxy e HTTPS ($PUB/api/health)"
  code=$(http "$PUB/login"); [ "$code" = 200 ] && ok "página de entrada abre" || fail "página de entrada respondeu '${code:-sem resposta}'"
  h=$(headers "$PUB/login")
  printf '%s' "$h" | grep -qi '^content-security-policy:' && ok "cabeçalho CSP presente" || warn "cabeçalho CSP ausente na página de entrada"
  printf '%s' "$h" | grep -qi '^x-content-type-options: *nosniff' && ok "cabeçalho nosniff presente" || warn "cabeçalho X-Content-Type-Options ausente"
  case "$PUB" in https://*) printf '%s' "$h" | grep -qi '^strict-transport-security:' && ok "HSTS presente" || warn "HSTS ausente (ative no proxy: ver deploy/proxy/)" ;; esac
  h=$(headers "$PUB/sw.js"); printf '%s' "$h" | grep -q '^HTTP/[0-9.]* 200' && printf '%s' "$h" | grep -qi '^service-worker-allowed:' && ok "Service Worker servido com o escopo correto" || fail "/sw.js não está sendo servido corretamente (o proxy pode estar reescrevendo)"
  code=$(http "$PUB/manifest.webmanifest"); [ "$code" = 200 ] && ok "manifesto do aplicativo (PWA) abre" || fail "manifesto respondeu '${code:-sem resposta}'"
  code=$(http "$PUB/api/stream"); [ "$code" = 401 ] && ok "fluxo de tempo real (/api/stream) alcançável e protegido" || warn "/api/stream respondeu '${code:-sem resposta}' (esperado 401 sem login): confira o proxy"
  code=$(http "$PUB/api/auth/sign-up/email" -X POST -H 'content-type: application/json' -d '{}')
  case "$code" in 4*) ok "cadastro público recusado ($code)" ;; ""|000) warn "teste de cadastro público sem resposta" ;; *) fail "cadastro público NÃO está bloqueado (respondeu $code)" ;; esac
  case "$PUB" in
    https://*)
      host=$(printf '%s' "$PUB" | sed 's#^https://##; s#[/:].*##')
      if have openssl; then
        end=$(echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | sed 's/notAfter=//')
        if [ -n "$end" ] && secs=$(date -d "$end" +%s 2>/dev/null); then
          days=$(( (secs - $(date +%s)) / 86400 ))
          if [ "$days" -lt 0 ]; then fail "certificado HTTPS vencido há $((0 - days)) dia(s)"
          elif [ "$days" -lt 15 ]; then warn "certificado HTTPS vence em $days dia(s): confira a renovação automática"
          else ok "certificado HTTPS válido por mais $days dia(s)"; fi
        else warn "não consegui ler a validade do certificado de $host"; fi
      fi ;;
  esac
fi

# ---------------------------------------------------------------- 4. banco
sec "4. Banco de dados"
OWNER=$(getenv DB_OWNER_USER); OWNER="${OWNER:-escola_owner}"; OPW=$(getenv DB_OWNER_PASSWORD)
sql() {
  if [ "$DOCKER" = 1 ] && have docker; then docker compose exec -T -e PGPASSWORD="$OPW" db psql -U "$OWNER" -d escola -v ON_ERROR_STOP=1 -Atc "$1" 2>/dev/null
  elif have psql && [ -n "${PGHOST:-}" ]; then psql -v ON_ERROR_STOP=1 -Atc "$1" 2>/dev/null
  else return 99; fi
}
n=$(sql "select 1"); rc=$?
if [ "$rc" = 99 ]; then warn "banco não verificado (sem Docker nem variáveis PGHOST/PGUSER/PGPASSWORD/PGDATABASE)"
elif [ "$n" != 1 ]; then fail "não consegui consultar o banco (confira DB_OWNER_PASSWORD e o serviço db)"
else
  ok "banco responde"
  applied=$(sql "select count(*) from schema_migrations")
  files=$(ls ../packages/db/migrations/*.sql 2>/dev/null | wc -l | tr -d ' ')
  if [ -n "$files" ] && [ "$files" != 0 ]; then
    [ "$applied" = "$files" ] && ok "migrations aplicadas: $applied de $files" || fail "migrations aplicadas: ${applied:-?} de $files (rode docker compose run --rm migrate)"
  else ok "migrations aplicadas: ${applied:-?}"; fi
  sid=$(getenv SCHOOL_ID)
  [ "$(sql "select count(*) from schools where id = '$sid'")" = 1 ] && ok "escola do SCHOOL_ID existe" || fail "SCHOOL_ID não corresponde a nenhuma escola"
  nors=$(sql "select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity and exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'school_id')")
  [ -z "$nors" ] && ok "toda tabela com school_id tem isolamento por escola (RLS)" || fail "tabelas sem RLS: $nors"
  [ "$(sql "select rolsuper from pg_roles where rolname = 'escola_app'")" = f ] && ok "usuário do aplicativo (escola_app) não é superusuário" || fail "escola_app é superusuário ou não existe (o isolamento por escola não vale)"
  adm=$(sql "select count(*) from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = 'school_admin' and u.status = 'active'")
  [ "${adm:-0}" -ge 2 ] && ok "$adm administradores ativos" || warn "só ${adm:-0} administrador ativo: crie um segundo (sem ele, perder o acesso exige scripts/recuperar-acesso.sh)"
  no2fa=$(sql "select count(*) from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = 'school_admin' and u.status = 'active' and not u.two_factor_enabled")
  [ "${no2fa:-0}" = 0 ] && ok "todos os administradores ativos usam 2FA" || warn "${no2fa} administrador(es) sem 2FA ativado"
fi

# ---------------------------------------------------------------- 5. backup e disco
sec "5. Backup e disco"
newest=$(ls -t backups/*.enc backups/*.sql.gz 2>/dev/null | head -n 1)
if [ -z "$newest" ]; then warn "nenhum backup encontrado em deploy/backups: rode sh scripts/backup.sh ./backups"
else
  age=$(( ($(date +%s) - $(stat -c %Y "$newest" 2>/dev/null || stat -f %m "$newest" 2>/dev/null || echo 0)) / 3600 ))
  [ "$age" -le 36 ] && ok "backup recente ($age h): $(basename "$newest")" || warn "último backup tem $age horas: agende scripts/backup.sh no cron"
fi
if have crontab; then crontab -l 2>/dev/null | grep -q 'backup.sh' && ok "backup agendado no cron" || warn "não há backup.sh no cron deste usuário"; fi
use=$(df -P . 2>/dev/null | awk 'NR==2 {gsub("%",""); print $5}')
if [ -n "$use" ]; then
  if [ "$use" -ge 90 ]; then fail "disco com $use% de uso"; elif [ "$use" -ge 80 ]; then warn "disco com $use% de uso"; else ok "disco com $use% de uso"; fi
fi

# ---------------------------------------------------------------- 6. saída de rede e opcionais
sec "6. Saída de rede e opcionais"
if have curl; then
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 https://fcm.googleapis.com 2>/dev/null)
  [ -n "$c" ] && [ "$c" != 000 ] && ok "saída HTTPS para o serviço de push do Google" || warn "sem saída HTTPS para fcm.googleapis.com: o aplicativo funciona, mas os avisos no celular não chegam"
fi
if [ -n "$(getenv SMTP_HOST)" ]; then
  if [ -z "$(getenv SMTP_FROM)" ]; then warn "SMTP_HOST definido sem SMTP_FROM: e-mail de convites desligado"
  elif have nc; then nc -z -w 5 "$(getenv SMTP_HOST)" "$(getenv SMTP_PORT)" >/dev/null 2>&1 && ok "servidor SMTP alcançável" || warn "não alcancei $(getenv SMTP_HOST):$(getenv SMTP_PORT)"
  else ok "SMTP configurado (alcance não testado: sem nc)"; fi
else ok "e-mail de convites desligado (opcional)"; fi
if [ -n "$(getenv S3_BUCKET)" ]; then
  for k in S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do [ -n "$(getenv $k)" ] || fail "S3_BUCKET definido sem $k"; done
  warn "arquivos em S3: confirme que o bucket é PRIVADO e que há plano de backup dele (o backup.sh cobre só o banco)"
else ok "arquivos no disco (volume files)"; fi

# Aplicativo nas lojas (opcional): avisos nativos do Android (FCM) e do iPhone (APNs).
SECRETS_DIR=${SECRETS_DIR:-secrets}
fcm=$(getenv FCM_SERVICE_ACCOUNT_FILE); apk=$(getenv APNS_KEY_FILE)
if [ -n "$fcm" ]; then
  f="$SECRETS_DIR/$(basename "$fcm")"
  if [ ! -f "$f" ]; then fail "FCM_SERVICE_ACCOUNT_FILE aponta para $fcm, mas $f não existe"
  elif ! grep -q '"type"[[:space:]]*:[[:space:]]*"service_account"' "$f"; then fail "$f não é uma conta de serviço do Firebase"
  else ok "avisos do aplicativo Android (FCM) configurados"; fi
fi
if [ -n "$apk" ]; then
  f="$SECRETS_DIR/$(basename "$apk")"
  if [ ! -f "$f" ]; then fail "APNS_KEY_FILE aponta para $apk, mas $f não existe"
  elif ! grep -q 'BEGIN PRIVATE KEY' "$f"; then fail "$f não parece uma chave .p8 da Apple"
  elif [ -z "$(getenv APNS_KEY_ID)" ] || [ -z "$(getenv APNS_TEAM_ID)" ] || [ -z "$(getenv APNS_BUNDLE_ID)" ]; then fail "APNS_KEY_FILE definido sem APNS_KEY_ID, APNS_TEAM_ID ou APNS_BUNDLE_ID"
  else
    ok "avisos do aplicativo iPhone (APNs) configurados"
    if have curl; then
      c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 https://api.push.apple.com 2>/dev/null)
      [ -n "$c" ] && [ "$c" != 000 ] && ok "saída HTTPS para o serviço de push da Apple" || warn "sem saída HTTPS para api.push.apple.com: avisos do iPhone não chegam"
    fi
  fi
fi
[ -z "$fcm$apk" ] && ok "aplicativo nas lojas: avisos nativos desligados (opcional; o site e o PWA funcionam normalmente)"

# ---------------------------------------------------------------- resumo
printf '\n== Resumo: %s ok, %s aviso(s), %s falha(s)\n' "$PASS" "$WARN" "$FAIL"
cat <<'MSG'

Confira à mão (não dá para automatizar):
  [ ] O primeiro administrador ativou o 2FA e guardou os códigos de recuperação
  [ ] BACKUP_PASSPHRASE guardada FORA deste servidor
  [ ] Uma restauração foi testada em OUTRA máquina (scripts/restore.sh)
  [ ] Aviso de push chegou num Android e num iPhone (app na tela inicial), sem nome nem texto de aluno
  [ ] Conversa em tempo real entre dois aparelhos, sem recarregar a página
MSG
[ "$FAIL" -eq 0 ] || exit 1
[ "$STRICT" = 1 ] && [ "$WARN" -gt 0 ] && exit 1
exit 0
