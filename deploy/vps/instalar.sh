#!/usr/bin/env bash
# Vértice: instala ou atualiza o servidor de mídias, o serviço de alertas (com a Vera pelo MCP) e o
# agente de atualização numa VPS Linux.
#
#   sudo bash deploy/vps/instalar.sh midias.vettasistemas.com.br [id-do-projeto-firebase] [opções]
#
# Opções:
#   --atualizar    sem perguntas; lê domínio e projeto de /etc/vertice/servidor.conf. Se o servidor de
#                  mídias não subir depois, volta para a versão anterior (usado pelo agente).
#   --so-config    só aplica a configuração recebida (segredos/*.env.extra) e reinicia os serviços.
#   --sem-agente   não instala o agente de atualização automática.
#   --nome NOME    nome desta instalação no console da Vetta (padrão: o domínio).
#   --tunel        máquina sem IP fixo (escritório, casa): as TVs chegam pelo Cloudflare Tunnel, sem
#                  abrir portas; o HTTPS é da Cloudflare (precisa de segredos/tunel.token na 1ª vez).
#
# Testado para Ubuntu 22.04/24.04 e Debian 12. Pode rodar de novo quantas vezes quiser:
# atualiza o código, mantém as mídias e as configurações em /etc/vertice.
#
# O que fica na máquina:
#   /opt/vertice/midias        código do servidor de mídias   (serviço vertice-midias)
#   /opt/vertice/alertas       código do serviço de alertas   (serviço vertice-alertas)
#   /opt/vertice/VERSION       versão instalada (o agente compara com a publicada)
#   /opt/vertice.anterior      cópia da versão anterior (volta automática se a nova não subir)
#   /var/lib/vertice/midias    as mídias dos clientes (faça backup desta pasta)
#   /etc/vertice/*.env         configuração; conta-de-servico.json do Firebase; servidor.conf
#   /etc/caddy/vertice.caddy   HTTPS automático (Let's Encrypt) na frente do servidor de mídias
#
# Arquivos opcionais ao lado do pacote (o instalador .exe e o scripts/vps.ps1 mandam quando existem):
#   segredos/worker.env                 configuração inteira do serviço de alertas (substitui)
#   segredos/midias.env.extra           chaves que mudam no servidor de mídias (CHAVE=valor por linha)
#   segredos/alertas.env.extra          chaves que mudam no serviço de alertas
#   segredos/conta-de-servico.json      chave do Firebase (Admin SDK)
#   segredos/tunel.token                token do Cloudflare Tunnel (modo --tunel)
#   midias-antigas.tgz                  mídias do servidor antigo (pasta data)
set -euo pipefail

DOMINIO=""
PROJETO=""
MODO="instalar"
AGENTE=1
NOME=""
TUNEL_ARG=0
POS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --atualizar) MODO="atualizar" ;;
    --so-config) MODO="config" ;;
    --sem-agente) AGENTE=0 ;;
    --tunel) TUNEL_ARG=1 ;;
    --nome) NOME="${2:-}"; shift ;;
    *) POS+=("$1") ;;
  esac
  shift
done
[[ "$(id -u)" == 0 ]] || { echo "Rode como root (sudo bash $0 ...)." >&2; exit 1; }
# Instalação anterior: domínio, projeto e nome ficam guardados.
if [[ -f /etc/vertice/servidor.conf ]]; then
  # shellcheck disable=SC1091
  source /etc/vertice/servidor.conf
fi
# Instalação antiga (de antes do servidor.conf): domínio e projeto saem do midias.env que ela deixou.
if [[ -z "${DOMINIO:-}" && -f /etc/vertice/midias.env ]]; then
  DOMINIO="$(sed -n 's#^PUBLIC_URL=https\{0,1\}://\([^/]*\).*#\1#p' /etc/vertice/midias.env | tail -1)"
  PROJETO="${PROJETO:-$(sed -n 's#^FIREBASE_PROJECT_ID=##p' /etc/vertice/midias.env | tail -1)}"
  [[ -n "$DOMINIO" ]] && echo "Instalação antiga encontrada: $DOMINIO (projeto ${PROJETO:-?})."
fi
DOMINIO="${POS[0]:-${DOMINIO:-}}"
PROJETO="${POS[1]:-${PROJETO:-vertice-7ffa0}}"
NOME="${NOME:-${NOME_SALVO:-$DOMINIO}}"
# Modo túnel fica guardado: a atualização automática (sem argumentos) continua no túnel.
ACESSO="${ACESSO:-direto}"
[[ $TUNEL_ARG == 1 ]] && ACESSO="tunel"
if [[ -z "$DOMINIO" || "$DOMINIO" == *"/"* || "$DOMINIO" == *":"* ]]; then
  echo "Uso: sudo bash instalar.sh midias.seudominio.com.br [id-do-projeto-firebase] [--atualizar|--so-config]" >&2
  echo "(só o domínio, sem https:// e sem barra)" >&2
  exit 1
fi

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
AQUI="$SRC/deploy/vps"
VERSAO="$(cat "$SRC/VERSION" 2>/dev/null || echo dev)"
# Pacote enviado de fora: a chave do Firebase não fica largada nem se der erro.
TEMPORARIO=0
if [[ "$SRC" == */vertice-vps || "$SRC" == */vertice-instalar* || "$SRC" == /tmp/vertice-* ]]; then
  TEMPORARIO=1
  trap 'rm -rf "$SRC/segredos" "${SRC%/*}/vertice-segredos.tgz"' EXIT
fi
passo() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

# CHAVE=valor do arquivo $1 dentro do .env $2 (troca se existe, acrescenta se não).
aplicar_env() {
  local de="$1" para="$2" linha chave valor
  [[ -f "$de" ]] || return 0
  touch "$para"
  while IFS= read -r linha || [[ -n "$linha" ]]; do
    linha="${linha%$'\r'}"
    [[ -z "$linha" || "$linha" == \#* || "$linha" != *=* ]] && continue
    chave="${linha%%=*}"
    valor="${linha#*=}"
    [[ "$chave" =~ ^[A-Z0-9_]+$ ]] || continue
    if grep -q "^$chave=" "$para"; then
      # Troca a linha inteira sem interpretar o valor (chaves de API têm / e &).
      awk -v k="$chave" -v v="$valor" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$para" > "$para.novo" && mv "$para.novo" "$para"
    else
      printf '%s=%s\n' "$chave" "$valor" >> "$para"
    fi
  done < "$de"
}

if [[ "$MODO" != "config" ]]; then
  passo "Pacotes do sistema"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates gnupg ufw tar >/dev/null

  node_ok() { command -v node >/dev/null && [[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]]; }
  if ! node_ok; then
    passo "Node.js 22"
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y -qq nodejs >/dev/null
  fi

  if ! command -v caddy >/dev/null; then
    passo "Caddy (HTTPS automático)"
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy >/dev/null
  fi
fi
NODE="$(command -v node)"
echo "Node $("$NODE" -v) em $NODE · Vértice servidor $VERSAO"

passo "Usuário e pastas"
id vertice >/dev/null 2>&1 || useradd --system --home-dir /var/lib/vertice --shell /usr/sbin/nologin vertice
install -d -o vertice -g vertice -m 750 /var/lib/vertice /var/lib/vertice/midias
install -d -o root -g vertice -m 750 /etc/vertice
install -d -m 755 /opt/vertice /opt/vertice/midias /opt/vertice/alertas

if [[ "$MODO" != "config" ]]; then
  passo "Código"
  # Cópia da versão que está rodando: se a nova não subir, volta para ela.
  if [[ -f /opt/vertice/midias/server.js ]]; then
    rm -rf /opt/vertice.anterior
    cp -a /opt/vertice /opt/vertice.anterior
  fi
  install -m 644 "$SRC/servers/media/server.js" "$SRC/servers/media/package.json" /opt/vertice/midias/
  for f in "$SRC"/servers/worker/*.js "$SRC"/servers/worker/*.mjs "$SRC/servers/worker/package.json"; do
    [[ "$f" == *.test.* || "$f" == *emulator* || ! -f "$f" ]] && continue
    install -m 644 "$f" /opt/vertice/alertas/
  done
  (cd /opt/vertice/midias && npm install --omit=dev --no-audit --no-fund --loglevel=error)
  (cd /opt/vertice/alertas && npm install --omit=dev --no-audit --no-fund --loglevel=error)
  # Regras compartilhadas com o painel (saúde da tela, horário, assistente de IA): o pacote shared vai
  # junto, copiado depois do npm install (ele não está no registro do npm).
  # O servidor de mídias também usa (audiência das telas).
  for svc in alertas midias; do
    rm -rf /opt/vertice/$svc/node_modules/@vertice/shared
    install -d -m 755 /opt/vertice/$svc/node_modules/@vertice/shared/src
    install -m 644 "$SRC/packages/shared/package.json" /opt/vertice/$svc/node_modules/@vertice/shared/
    install -m 644 "$SRC"/packages/shared/src/*.js /opt/vertice/$svc/node_modules/@vertice/shared/src/
    rm -f /opt/vertice/$svc/node_modules/@vertice/shared/src/*.test.js
  done
  # Scripts de instalação ficam na máquina: o agente usa para as próximas atualizações.
  rm -rf /opt/vertice/deploy && install -d -m 755 /opt/vertice/deploy
  cp -a "$AQUI" /opt/vertice/deploy/vps
  echo "$VERSAO" > /opt/vertice/VERSION
fi

passo "Configuração"
# Servidor de mídias: cria na primeira vez; depois só acerta o endereço público.
if [[ ! -f /etc/vertice/midias.env ]]; then
  cat > /etc/vertice/midias.env <<EOF
FIREBASE_PROJECT_ID=$PROJETO
PUBLIC_URL=https://$DOMINIO
HOST=127.0.0.1
PORT=8787
DATA_DIR=/var/lib/vertice/midias
MAX_UPLOAD_MB=500
# Foto no telão: tamanho máximo da foto do público (MB).
PUBLIC_MAX_MB=6
# Textos com IA no Estúdio e a Vera. Gemini (grátis em aistudio.google.com) ou, opcional e pago, a
# Anthropic. A chave fica só aqui no servidor; vazio = IA desligada.
GEMINI_API_KEY=
GEMINI_MODEL=gemini-flash-latest
ANTHROPIC_API_KEY=
AI_MODEL=claude-haiku-5-5
AI_DAILY_LIMIT=60
AGENT_MODEL=claude-sonnet-5-5
AGENT_DAILY_LIMIT=300
# O envio exige o login do painel (token), então * é seguro. Para restringir:
# ALLOWED_ORIGINS=https://vertice.vettasistemas.com.br,app://vertice
ALLOWED_ORIGINS=*
EOF
else
  sed -i "s#^PUBLIC_URL=.*#PUBLIC_URL=https://$DOMINIO#" /etc/vertice/midias.env
  grep -q '^AGENT_MODEL=' /etc/vertice/midias.env || printf 'AGENT_MODEL=claude-sonnet-5-5\nAGENT_DAILY_LIMIT=300\n' >> /etc/vertice/midias.env
fi
aplicar_env "$SRC/segredos/midias.env.extra" /etc/vertice/midias.env

# Serviço de alertas: o worker.env inteiro (scripts/vps.ps1) substitui; o .extra (instalador) só muda chaves.
if [[ -f "$SRC/segredos/worker.env" ]]; then
  tr -d '\r' < "$SRC/segredos/worker.env" > /etc/vertice/alertas.env
  echo "Configuração dos alertas recebida do PC."
elif [[ ! -f /etc/vertice/alertas.env ]]; then
  if [[ -f "$SRC/servers/worker/.env.example" ]]; then tr -d '\r' < "$SRC/servers/worker/.env.example" > /etc/vertice/alertas.env
  else : > /etc/vertice/alertas.env; fi
  sed -i "s#^FIREBASE_PROJECT_ID=.*#FIREBASE_PROJECT_ID=$PROJETO#" /etc/vertice/alertas.env
  grep -q '^FIREBASE_PROJECT_ID=' /etc/vertice/alertas.env || echo "FIREBASE_PROJECT_ID=$PROJETO" >> /etc/vertice/alertas.env
fi
aplicar_env "$SRC/segredos/alertas.env.extra" /etc/vertice/alertas.env
if [[ -f "$SRC/segredos/conta-de-servico.json" ]]; then
  install -o root -g vertice -m 640 "$SRC/segredos/conta-de-servico.json" /etc/vertice/conta-de-servico.json
  echo "Chave da conta de serviço recebida."
fi
# Caminho da chave sempre absoluto (no PC era relativo à pasta do worker).
if grep -q '^GOOGLE_APPLICATION_CREDENTIALS=' /etc/vertice/alertas.env; then
  sed -i 's#^GOOGLE_APPLICATION_CREDENTIALS=.*#GOOGLE_APPLICATION_CREDENTIALS=/etc/vertice/conta-de-servico.json#' /etc/vertice/alertas.env
else
  echo 'GOOGLE_APPLICATION_CREDENTIALS=/etc/vertice/conta-de-servico.json' >> /etc/vertice/alertas.env
fi
# Assistente pelo ChatGPT/Claude: o MCP precisa do endereço público (link do QR) e das leituras do QR.
grep -q '^MEDIA_PUBLIC_URL=' /etc/vertice/alertas.env || echo "MEDIA_PUBLIC_URL=https://$DOMINIO" >> /etc/vertice/alertas.env
grep -q '^QR_STATS_DIR=' /etc/vertice/alertas.env || echo "QR_STATS_DIR=/var/lib/vertice/midias/.qr" >> /etc/vertice/alertas.env
# Chaves de IA criadas no painel (o servidor de mídias grava, a Vera no WhatsApp lê; mesmo grupo vertice).
grep -q '^AI_KEYS_DIR=' /etc/vertice/midias.env || echo "AI_KEYS_DIR=/var/lib/vertice/midias/.ia" >> /etc/vertice/midias.env
grep -q '^AI_KEYS_DIR=' /etc/vertice/alertas.env || echo "AI_KEYS_DIR=/var/lib/vertice/midias/.ia" >> /etc/vertice/alertas.env
grep -q '^MCP_PORT=' /etc/vertice/alertas.env || echo "MCP_PORT=8789" >> /etc/vertice/alertas.env
# Vera no WhatsApp: segredo do envio interno de mídias (igual nos dois serviços), endereço secreto do
# webhook e a chave da IA (a mesma do servidor de mídias).
ler_env() { grep -m1 "^$2=" "$1" 2>/dev/null | cut -d= -f2- ; }
INTERNO="$(ler_env /etc/vertice/midias.env INTERNAL_TOKEN)"
[[ -n "$INTERNO" ]] || INTERNO="$(ler_env /etc/vertice/alertas.env INTERNAL_TOKEN)"
[[ -n "$INTERNO" ]] || INTERNO="$(head -c 20 /dev/urandom | od -An -tx1 | tr -d ' \n')"
for f in /etc/vertice/midias.env /etc/vertice/alertas.env; do
  if grep -q '^INTERNAL_TOKEN=' "$f"; then sed -i "s#^INTERNAL_TOKEN=.*#INTERNAL_TOKEN=$INTERNO#" "$f"; else echo "INTERNAL_TOKEN=$INTERNO" >> "$f"; fi
done
grep -q '^MEDIA_INTERNAL_URL=' /etc/vertice/alertas.env || echo "MEDIA_INTERNAL_URL=http://127.0.0.1:8787" >> /etc/vertice/alertas.env
grep -q '^VERA_WA_PORT=' /etc/vertice/alertas.env || echo "VERA_WA_PORT=8790" >> /etc/vertice/alertas.env
[[ -n "$(ler_env /etc/vertice/alertas.env VERA_WA_SECRET)" ]] || echo "VERA_WA_SECRET=$(head -c 20 /dev/urandom | od -An -tx1 | tr -d ' \n')" >> /etc/vertice/alertas.env
for K in GEMINI_API_KEY GEMINI_MODEL AI_PROVIDER ANTHROPIC_API_KEY; do
  V="$(ler_env /etc/vertice/midias.env "$K")"
  if [[ -n "$V" && -z "$(ler_env /etc/vertice/alertas.env "$K")" ]]; then
    sed -i "/^$K=/d" /etc/vertice/alertas.env; echo "$K=$V" >> /etc/vertice/alertas.env
  fi
done

# Identidade desta instalação (o agente se apresenta ao console da Vetta com ela).
SERVER_ID="${SERVER_ID:-}"
[[ -n "$SERVER_ID" ]] || SERVER_ID="srv-$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cat > /etc/vertice/servidor.conf <<EOF
DOMINIO=$DOMINIO
PROJETO=$PROJETO
ACESSO=$ACESSO
NOME_SALVO="$(printf '%s' "$NOME" | tr -d '"$`\\')"
SERVER_ID=$SERVER_ID
EOF
cat > /etc/vertice/agente.env <<EOF
SERVER_ID=$SERVER_ID
SERVER_NAME=$(printf '%s' "$NOME" | tr -d '\n')
SERVER_DOMAIN=$DOMINIO
SERVER_PLATFORM=linux
INSTALL_ROOT=/opt/vertice
ENV_MIDIAS=/etc/vertice/midias.env
ENV_ALERTAS=/etc/vertice/alertas.env
GOOGLE_APPLICATION_CREDENTIALS=/etc/vertice/conta-de-servico.json
FIREBASE_PROJECT_ID=$PROJETO
EOF
aplicar_env "$SRC/segredos/agente.env.extra" /etc/vertice/agente.env
chown root:vertice /etc/vertice/*.env /etc/vertice/servidor.conf
chmod 640 /etc/vertice/*.env /etc/vertice/servidor.conf

if [[ -f "$SRC/midias-antigas.tgz" ]]; then
  passo "Mídias do servidor antigo"
  tar -xzf "$SRC/midias-antigas.tgz" -C /var/lib/vertice/midias --no-same-owner
  find /var/lib/vertice/midias -name '*.part' -delete
  chown -R vertice:vertice /var/lib/vertice/midias
  echo "$(find /var/lib/vertice/midias -type f | wc -l) arquivos em /var/lib/vertice/midias"
fi

passo "Serviços"
SERVICOS="/opt/vertice/deploy/vps"
[[ -f "$SERVICOS/vertice-midias.service" ]] || SERVICOS="$AQUI"
sed "s#@NODE@#$NODE#" "$SERVICOS/vertice-midias.service" > /etc/systemd/system/vertice-midias.service
sed "s#@NODE@#$NODE#" "$SERVICOS/vertice-alertas.service" > /etc/systemd/system/vertice-alertas.service
sed "s#@NODE@#$NODE#" "$SERVICOS/vertice-agente.service" > /etc/systemd/system/vertice-agente.service
systemctl daemon-reload
systemctl enable vertice-midias >/dev/null 2>&1
systemctl restart vertice-midias
ALERTAS=0
if [[ -f /etc/vertice/conta-de-servico.json ]]; then
  systemctl enable vertice-alertas >/dev/null 2>&1
  systemctl restart vertice-alertas
  ALERTAS=1
else
  systemctl disable --now vertice-alertas >/dev/null 2>&1 || true
fi

passo "Conferindo o servidor de mídias"
ok_local=0
for _ in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:8787/health >/dev/null 2>&1; then ok_local=1; break; fi
  sleep 1
done
if [[ $ok_local == 1 ]]; then
  echo "Servidor de mídias: rodando"
elif [[ "$MODO" == "atualizar" && -d /opt/vertice.anterior ]]; then
  echo "A versão nova não subiu. Voltando para a anterior." >&2
  rm -rf /opt/vertice.falhou && mv /opt/vertice /opt/vertice.falhou && cp -a /opt/vertice.anterior /opt/vertice
  systemctl restart vertice-midias
  [[ $ALERTAS == 1 ]] && systemctl restart vertice-alertas
  echo "Voltou para $(cat /opt/vertice/VERSION 2>/dev/null || echo 'a versão anterior'). Veja: journalctl -u vertice-midias -n 50" >&2
  exit 3
else
  echo "Servidor de mídias NÃO respondeu. Veja: journalctl -u vertice-midias -n 50" >&2
  exit 1
fi

if [[ "$ACESSO" == "tunel" ]]; then
  passo "Túnel da Cloudflare (sem IP fixo)"
  if [[ -f "$SRC/segredos/tunel.token" ]]; then
    install -m 600 /dev/null /etc/vertice/tunel.token
    tr -d '\r\n ' < "$SRC/segredos/tunel.token" > /etc/vertice/tunel.token
  fi
  if [[ ! -s /etc/vertice/tunel.token ]]; then
    echo "Falta o token do túnel (segredos/tunel.token). Rode pelo instalador com o túnel configurado." >&2
    exit 1
  fi
  if ! command -v cloudflared >/dev/null; then
    ARQ="$(dpkg --print-architecture 2>/dev/null || echo amd64)"
    curl -fsSL -o /tmp/cloudflared.deb "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$ARQ.deb"
    dpkg -i /tmp/cloudflared.deb >/dev/null && rm -f /tmp/cloudflared.deb
  fi
  # Serviço com o token atual (troca se o túnel mudou).
  if [[ -f "$SRC/segredos/tunel.token" ]] || ! systemctl is-enabled --quiet cloudflared 2>/dev/null; then
    cloudflared service uninstall >/dev/null 2>&1 || true
    cloudflared service install "$(cat /etc/vertice/tunel.token)" >/dev/null
  fi
  systemctl enable --now cloudflared >/dev/null 2>&1 || true
  echo "Túnel: $(systemctl is-active cloudflared 2>/dev/null || echo '?')"
fi

if [[ "$MODO" != "config" || "$ACESSO" == "tunel" ]]; then
  passo "HTTPS"
  install -d /etc/caddy
  if [[ "$ACESSO" == "tunel" ]]; then
    # Atrás do túnel o HTTPS é da Cloudflare: o Caddy só separa mídias, loja e MCP, ouvindo neste computador.
    sed -e "s#^@DOMINIO@ {#http://:8080 {\n\tbind 127.0.0.1#" "$SERVICOS/vertice.caddy" > /etc/caddy/vertice.caddy
  else
    sed "s#@DOMINIO@#$DOMINIO#" "$SERVICOS/vertice.caddy" > /etc/caddy/vertice.caddy
  fi
  # Caddyfile padrão do pacote (só a página de boas-vindas): troca pelo do Vértice.
  # Se já houver outros sites configurados, só acrescenta o import.
  if [[ ! -f /etc/caddy/Caddyfile ]] || grep -q '/usr/share/caddy' /etc/caddy/Caddyfile; then
    echo 'import /etc/caddy/vertice.caddy' > /etc/caddy/Caddyfile
  elif ! grep -q 'import /etc/caddy/vertice.caddy' /etc/caddy/Caddyfile; then
    printf '\nimport /etc/caddy/vertice.caddy\n' >> /etc/caddy/Caddyfile
  fi
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  systemctl enable caddy >/dev/null 2>&1
  systemctl reload caddy 2>/dev/null || systemctl restart caddy

  if [[ "$MODO" == "instalar" ]]; then
    passo "Firewall"
    # Mantém o SSH aberto na porta em que ele está ouvindo antes de ligar o firewall.
    SSH_PORTAS="22 $(sshd -T 2>/dev/null | awk '$1=="port" {print $2}') $(ss -Htlnp 2>/dev/null | awk '/sshd/ {n=split($4,a,":"); print a[n]}')"
    for p in $(echo "$SSH_PORTAS" | tr ' ' '\n' | grep -E '^[0-9]+$' | sort -u); do
      ufw allow "$p/tcp" >/dev/null
    done
    # No túnel nada entra de fora: só o SSH fica aberto.
    if [[ "$ACESSO" != "tunel" ]]; then
      ufw allow 80/tcp >/dev/null
      ufw allow 443/tcp >/dev/null
    fi
    ufw --force enable >/dev/null
    ufw status | sed -n '1,12p'
  fi
fi

# Agente: confere versão nova e a configuração central da Vetta (precisa da conta de serviço).
if [[ $AGENTE == 1 && -f /etc/vertice/conta-de-servico.json && -f /opt/vertice/alertas/agente.js ]]; then
  systemctl enable vertice-agente >/dev/null 2>&1
  # Numa atualização pelo próprio agente, ele é reiniciado no fim (já está fora desta unidade).
  systemctl restart vertice-agente
  echo "Agente de atualização: ligado ($SERVER_ID)"
elif [[ $AGENTE == 0 ]]; then
  systemctl disable --now vertice-agente >/dev/null 2>&1 || true
  echo "Agente de atualização: desligado (--sem-agente)"
else
  echo "Agente de atualização: aguardando a conta de serviço do Firebase"
fi

passo "Conferindo o HTTPS"
ok_https=0
for _ in $(seq 1 30); do
  if curl -fsS "https://$DOMINIO/health" >/dev/null 2>&1; then ok_https=1; break; fi
  sleep 3
done
if [[ $ok_https == 1 ]]; then
  echo "HTTPS: https://$DOMINIO funcionando"
else
  echo "HTTPS ainda não respondeu em https://$DOMINIO." >&2
  if [[ "$ACESSO" == "tunel" ]]; then
    echo "Confira o túnel: journalctl -u cloudflared -n 50 (o DNS da Cloudflare pode levar alguns minutos)." >&2
  else
    echo "Confira se o DNS de $DOMINIO aponta para o IP desta máquina e se as portas 80 e 443" >&2
    echo "estão liberadas no painel do provedor. O Caddy tenta de novo sozinho; veja: journalctl -u caddy -n 50" >&2
  fi
fi
if [[ $ALERTAS == 1 ]]; then
  sleep 2
  if systemctl is-active --quiet vertice-alertas; then echo "Serviço de alertas: rodando"
  else echo "Serviço de alertas parou. Veja: journalctl -u vertice-alertas -n 50" >&2; fi
else
  echo "Serviço de alertas: desligado (falta /etc/vertice/conta-de-servico.json; veja docs/VPS.md)"
fi

# Pacote enviado de fora (tem a chave do Firebase): não fica largado.
if [[ $TEMPORARIO == 1 ]]; then rm -rf "$SRC" "$SRC.tgz" "${SRC%/*}/vertice-segredos.tgz" "${SRC%/*}/vertice-midias.tgz"; fi
echo
echo "VERTICE_OK versao=$(cat /opt/vertice/VERSION 2>/dev/null || echo "$VERSAO") servidor=$SERVER_ID https=$ok_https"
echo "Pronto."
