#!/usr/bin/env bash
# Vértice: atualiza um servidor (VPS Linux) para a última versão publicada, inclusive instalações
# antigas, de antes do agente de atualização automática. Depois desta vez o agente cuida sozinho.
#
#   curl -fsSL https://raw.githubusercontent.com/arthuraf2013-hue/vertice-releases/main/deploy/vps/atualizar.sh | sudo bash
#
# O que faz:
#   1. lê o server-update.json nos três endereços (release do GitHub, ramo "updates" e jsDelivr) e
#      fica com a versão mais nova;
#   2. baixa o pacote e confere o SHA-256;
#   3. roda o instalador em modo atualização: mantém mídias e configurações, migra a instalação
#      antiga (lê domínio e projeto de /etc/vertice/midias.env), instala o agente e volta para a
#      versão anterior sozinho se o servidor de mídias não subir.
# Opções repassadas ao instalador: --sem-agente, --nome "Nome no console".
set -euo pipefail

REPO="arthuraf2013-hue/vertice-releases"
MANIFESTOS=(
  "https://github.com/$REPO/releases/latest/download/server-update.json"
  "https://raw.githubusercontent.com/$REPO/updates/server-update.json"
  "https://cdn.jsdelivr.net/gh/$REPO@updates/server-update.json"
)

[[ "$(id -u)" == 0 ]] || { echo "Rode como root: ... | sudo bash" >&2; exit 1; }
command -v curl >/dev/null || { apt-get update -qq && apt-get install -y -qq curl >/dev/null; }

TMP="$(mktemp -d /tmp/vertice-atualizar-XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

# Valor de um campo do JSON (sem depender de jq): "version", "sha256", "file" e a lista "urls".
campo() { tr -d '\n\r' < "$1" | sed -n "s/.*\"$2\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p"; }
urls() { tr -d '\n\r' < "$1" | sed -n 's/.*"urls"[[:space:]]*:[[:space:]]*\[\([^]]*\)\].*/\1/p' | tr ',' '\n' | tr -d ' "'; }

MELHOR=""
MELHOR_V="0"
i=0
for u in "${MANIFESTOS[@]}"; do
  i=$((i + 1))
  if curl -fsSL --max-time 30 "$u?t=$(date +%s)" -o "$TMP/m$i.json" 2>/dev/null; then
    v="$(campo "$TMP/m$i.json" version)"
    if [[ -n "$v" && "$(printf '%s\n%s\n' "$MELHOR_V" "$v" | sort -V | tail -1)" == "$v" && "$v" != "$MELHOR_V" ]]; then
      MELHOR="$TMP/m$i.json"; MELHOR_V="$v"
    fi
  fi
done
[[ -n "$MELHOR" ]] || { echo "Nenhum endereço de atualização respondeu. Confira a internet do servidor." >&2; exit 1; }

ATUAL="$(cat /opt/vertice/VERSION 2>/dev/null || echo 'antiga (sem número)')"
echo "Versão instalada: $ATUAL. Publicada: $MELHOR_V."
if [[ "$ATUAL" == "$MELHOR_V" && "${FORCAR:-0}" != "1" ]]; then
  echo "Já está na última versão. Para reinstalar mesmo assim: ... | sudo FORCAR=1 bash"
  exit 0
fi

SHA="$(campo "$MELHOR" sha256)"
ARQ="$(campo "$MELHOR" file)"
ok=0
for u in $(urls "$MELHOR"); do
  echo "Baixando $ARQ de ${u%%/releases*}…"
  if curl -fsSL --max-time 600 "$u" -o "$TMP/pacote.tgz" && echo "$SHA  $TMP/pacote.tgz" | sha256sum -c --status; then
    ok=1; break
  fi
  echo "  não deu certo (ou o arquivo veio diferente); tentando o próximo endereço."
done
[[ $ok == 1 ]] || { echo "Não consegui baixar o pacote com o SHA-256 certo." >&2; exit 1; }

mkdir -p "$TMP/x"
tar -xzf "$TMP/pacote.tgz" -C "$TMP/x"
DIR="$(find "$TMP/x" -maxdepth 3 -name instalar.sh -path '*deploy/vps/*' | head -1)"
[[ -n "$DIR" ]] || { echo "Pacote sem o instalador." >&2; exit 1; }

# Instalação antiga sem servidor.conf: o instalador descobre o domínio pelo midias.env.
if [[ ! -f /etc/vertice/servidor.conf && ! -f /etc/vertice/midias.env ]]; then
  echo "Não achei uma instalação do Vértice nesta máquina. Para instalar do zero use o Vértice Servidor (.exe) ou:" >&2
  echo "  sudo bash deploy/vps/instalar.sh SEU-DOMINIO" >&2
  exit 1
fi
bash "$DIR" --atualizar "$@"
