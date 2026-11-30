# Vértice: instala ou atualiza o servidor de mídias, o serviço de alertas (com a Vera pelo MCP) e o
# agente de atualização num Windows Server (2019 ou mais novo) ou Windows 10/11 sempre ligado.
#
#   powershell -ExecutionPolicy Bypass -File deploy\windows\instalar.ps1 -Dominio midias.seudominio.com.br [-Projeto vertice-7ffa0]
#
# Opções: -Atualizar (sem perguntas; volta para a versão anterior se a nova não subir), -SoConfig (só
# aplica a configuração e reinicia), -SemAgente, -Nome "Servidor da revenda X", -Tunel (máquina sem
# IP fixo: as TVs chegam pelo Cloudflare Tunnel, sem abrir portas; precisa de segredos\tunel.token).
#
# O que fica na máquina (C:\Vertice):
#   midias\  alertas\        código (serviços "Vertice Midias" e "Vertice Alertas")
#   node\  caddy\  winsw\    Node.js portátil, Caddy (HTTPS automático) e o WinSW (serviços do Windows)
#   dados\midias\            as mídias dos clientes (faça backup desta pasta)
#   config\                  midias.env, alertas.env, agente.env, conta-de-servico.json, servidor.conf
#   VERSION                  versão instalada; C:\Vertice.anterior = versão anterior
#
# Arquivos opcionais ao lado do pacote: segredos\midias.env.extra, segredos\alertas.env.extra,
# segredos\agente.env.extra, segredos\conta-de-servico.json (o instalador .exe manda).
param(
  [string]$Dominio = '',
  [string]$Projeto = '',
  [string]$Nome = '',
  [switch]$Atualizar,
  [switch]$SoConfig,
  [switch]$SemAgente,
  [switch]$Tunel
)
$ErrorActionPreference = 'Stop'
# Saída em UTF-8: o instalador .exe lê o texto (acentos) e a linha final VERTICE_OK.
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Vale para Windows Server 2019+ e Windows 10/11 (Pro ou Home), 64 bits. O build 17763 (Windows 10
# 1809 / Server 2019) é o primeiro com tar e curl no sistema e TLS 1.2 por padrão.
$build = [Environment]::OSVersion.Version.Build
if ($build -lt 17763) { throw "Este Windows é antigo demais (build $build). Use Windows 10 versão 1809 ou mais novo, Windows 11 ou Windows Server 2019 ou mais novo." }
if (-not [Environment]::Is64BitOperatingSystem) { throw 'O servidor do Vértice precisa de Windows 64 bits.' }
if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { Write-Warning 'Windows em ARM: os programas x64 rodam por emulação (funciona no Windows 11, um pouco mais lento).' }
$ehServidor = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).ProductType -ne 1
Write-Host "Windows: $(if ($ehServidor) { 'Server' } else { '10/11' }) (build $build)."

$NODE_VERSAO = '22.12.0'
$CADDY_VERSAO = '2.8.4'
$WINSW_VERSAO = '2.12.0'
$RAIZ = 'C:\Vertice'
$CFG = Join-Path $RAIZ 'config'
$SRC = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$AQUI = $PSScriptRoot
function Passo($t) { Write-Host ''; Write-Host "== $t" }
<#
  Roda um programa (icacls, WinSW, cloudflared, Caddy, npm, powercfg) sem que a saída de erro dele
  derrube a instalação: no Windows PowerShell 5.1, com 'Stop', qualquer linha que o programa escreva
  no stderr vira erro fatal, mesmo quando deu certo (cloudflared e Caddy escrevem o log todo lá).
  Quem decide se falhou é o código de saída. -Exigir: falha para a instalação; -OQue: só avisa.
#>
function Nativo {
  param([Parameter(Mandatory)][string]$Exe, [string[]]$Argumentos = @(), [string]$OQue = '', [switch]$Exigir, [switch]$Mostrar, [int]$Tentativas = 1)
  $antes = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  # Falha passageira (antivírus segurando o arquivo, serviço ainda parando): tenta de novo sozinho.
  for ($t = 1; $t -le $Tentativas; $t++) {
    $saida = @()
    try {
      $saida = @(& $Exe @Argumentos 2>&1 | ForEach-Object { "$_" })
      $codigo = $LASTEXITCODE
    } catch {
      $saida += $_.Exception.Message
      $codigo = -1
    }
    if ($null -eq $codigo) { $codigo = 0 }
    if ($codigo -eq 0) { break }
    if ($t -lt $Tentativas) { Write-Host "Aviso: $OQue falhou (tentativa $t de $Tentativas), tentando de novo…"; Start-Sleep -Seconds (3 * $t) }
  }
  $ErrorActionPreference = $antes
  $script:UltimoCodigo = $codigo
  if ($Mostrar) { $saida | Where-Object { $_ } | ForEach-Object { Write-Host $_ } }
  if ($codigo -ne 0) {
    $fim = (($saida | Where-Object { $_ } | Select-Object -Last 6) -join ' | ')
    if ($Exigir) { throw "$OQue falhou (código $codigo): $fim" }
    if ($OQue) { Write-Host "Aviso: $OQue não deu certo (código $codigo): $fim" }
  }
}
# Arquivos de configuração em UTF-8 sem BOM (o Node lê a primeira linha do .env literalmente).
$SEM_BOM = New-Object System.Text.UTF8Encoding($false)
function Escrever($arq, $linhas) { [IO.File]::WriteAllLines($arq, [string[]]$linhas, $SEM_BOM) }
function Ler($arq) { if (Test-Path $arq) { (Get-Content $arq -Encoding UTF8) | ForEach-Object { $_.TrimStart([char]0xFEFF) } } else { @() } }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Rode como administrador (o instalador .exe já pede isso).' }

# Instalação anterior: domínio, projeto e nome ficam guardados.
$conf = @{}
$confArq = Join-Path $CFG 'servidor.conf'
if (Test-Path $confArq) {
  foreach ($l in Ler $confArq) { if ($l -match '^([A-Z_]+)=(.*)$') { $conf[$Matches[1]] = $Matches[2].Trim('"') } }
}
if (-not $Dominio) { $Dominio = $conf['DOMINIO'] }
if (-not $Projeto) { $Projeto = if ($conf['PROJETO']) { $conf['PROJETO'] } else { 'vertice-7ffa0' } }
if (-not $Nome) { $Nome = if ($conf['NOME_SALVO']) { $conf['NOME_SALVO'] } else { $Dominio } }
if (-not $Dominio -or $Dominio -match '[/:]') { throw 'Informe só o domínio, sem https:// e sem barra (ex.: midias.seudominio.com.br).' }
$Modo = if ($SoConfig) { 'config' } elseif ($Atualizar) { 'atualizar' } else { 'instalar' }
# Modo túnel fica guardado: a atualização automática continua no túnel.
$Acesso = if ($Tunel) { 'tunel' } elseif ($conf['ACESSO']) { $conf['ACESSO'] } else { 'direto' }
$VERSAO = if (Test-Path (Join-Path $SRC 'VERSION')) { (Get-Content (Join-Path $SRC 'VERSION') -Raw).Trim().TrimStart([char]0xFEFF) } else { 'dev' }

function Baixar($url, $destino) {
  for ($i = 1; $i -le 3; $i++) {
    try { Invoke-WebRequest -Uri $url -OutFile $destino -UseBasicParsing; return } catch { if ($i -eq 3) { throw "Não consegui baixar $url : $($_.Exception.Message)" }; Start-Sleep -Seconds (3 * $i) }
  }
}

# CHAVE=valor do arquivo $de dentro do .env $para (troca se existe, acrescenta se não).
function AplicarEnv($de, $para) {
  if (-not (Test-Path $de)) { return }
  $linhas = [System.Collections.Generic.List[string]]::new()
  foreach ($x in Ler $para) { $linhas.Add($x) }
  foreach ($l in Ler $de) {
    if ($l -notmatch '^([A-Z0-9_]+)=(.*)$') { continue }
    $k = $Matches[1]; $v = $Matches[2]
    $i = $linhas.FindIndex([Predicate[string]] { param($x) $x -like "$k=*" })
    if ($i -ge 0) { $linhas[$i] = "$k=$v" } else { $linhas.Add("$k=$v") }
  }
  Escrever $para $linhas
}
function DefinirEnv($arq, $k, $v, [switch]$SoSeFaltar) {
  $linhas = [System.Collections.Generic.List[string]]::new()
  foreach ($x in Ler $arq) { $linhas.Add($x) }
  $i = $linhas.FindIndex([Predicate[string]] { param($x) $x -like "$k=*" })
  if ($i -ge 0) { if (-not $SoSeFaltar) { $linhas[$i] = "$k=$v" } } else { $linhas.Add("$k=$v") }
  Escrever $arq $linhas
}

# Serviço do Windows pelo WinSW: um .exe e um .xml com o mesmo nome.
function Servico($id, $nome, $exe, $argumentos, $pasta, $envArq) {
  $winsw = Join-Path $RAIZ 'winsw'
  $base = Join-Path $winsw $id
  $envs = ''
  if ($envArq -and (Test-Path $envArq)) {
    foreach ($l in Ler $envArq) {
      if ($l -match '^([A-Z0-9_]+)=(.*)$') { $envs += "  <env name=`"$($Matches[1])`" value=`"$([Security.SecurityElement]::Escape($Matches[2]))`"/>`n" }
    }
  }
  @"
<service>
  <id>$id</id>
  <name>$nome</name>
  <description>$nome (Vértice, Vetta Sistemas)</description>
  <executable>$exe</executable>
  <arguments>$([Security.SecurityElement]::Escape($argumentos))</arguments>
  <workingdirectory>$pasta</workingdirectory>
  <startmode>Automatic</startmode>
  <onfailure action="restart" delay="10 sec"/>
  <resetfailure>1 hour</resetfailure>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>5</keepFiles></log>
  <logpath>$RAIZ\logs</logpath>
$envs</service>
"@ | Set-Content "$base.xml" -Encoding UTF8
  $s = Get-Service -Name $id -ErrorAction SilentlyContinue
  # Reinstala para valer o .xml novo (configuração e caminhos).
  if ($s) {
    if ($s.Status -ne 'Stopped') {
      Nativo "$base.exe" @('stop')
      Stop-Service -Name $id -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 2
    }
    Nativo "$base.exe" @('uninstall')
    Start-Sleep -Seconds 1
  }
  # O .exe do serviço não pode ser trocado enquanto roda: se ainda estiver preso, encerra o processo e tenta de novo.
  $origem = Join-Path $winsw 'WinSW-x64.exe'
  for ($t = 1; $t -le 5; $t++) {
    try { Copy-Item $origem "$base.exe" -Force -ErrorAction Stop; break }
    catch {
      if ($t -eq 5) {
        # Última saída: se o conteúdo já é igual, não precisa copiar.
        if ((Test-Path "$base.exe") -and ((Get-FileHash $origem).Hash -eq (Get-FileHash "$base.exe").Hash)) { break }
        throw "Não consegui atualizar $base.exe (em uso por outro programa): $($_.Exception.Message)"
      }
      Get-Process -Name $id -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds (2 * $t)
    }
  }
  Nativo "$base.exe" @('install') -OQue "Instalar o serviço $nome" -Exigir -Tentativas 3
  Nativo "$base.exe" @('start') -OQue "Ligar o serviço $nome" -Tentativas 3
  # Conferência: serviço que não subiu é religado (3 vezes) antes de a instalação seguir.
  for ($t = 1; $t -le 3; $t++) {
    Start-Sleep -Seconds 2
    $sv = Get-Service -Name $id -ErrorAction SilentlyContinue
    if ($sv -and $sv.Status -eq 'Running') { break }
    Start-Service -Name $id -ErrorAction SilentlyContinue
  }
  $sv = Get-Service -Name $id -ErrorAction SilentlyContinue
  if (-not $sv -or $sv.Status -ne 'Running') { Write-Host "Aviso: o serviço $nome não ficou rodando (estado: $($sv.Status)). Veja C:\Vertice\logs." }
}
function PararServico($id) {
  $s = Get-Service -Name $id -ErrorAction SilentlyContinue
  if ($s -and $s.Status -ne 'Stopped') { Stop-Service -Name $id -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }
}

Passo "Pastas ($Modo, versão $VERSAO)"
foreach ($p in @($RAIZ, $CFG, "$RAIZ\midias", "$RAIZ\alertas", "$RAIZ\node", "$RAIZ\caddy", "$RAIZ\winsw", "$RAIZ\dados\midias", "$RAIZ\logs", "$RAIZ\agente")) {
  New-Item -ItemType Directory -Force -Path $p | Out-Null
}
# Configuração com a chave do Firebase: só administradores e o sistema leem.
# Pelos SIDs (S-1-5-18 = SYSTEM, S-1-5-32-544 = Administradores): o nome muda com o idioma do Windows.
Nativo 'icacls' @($CFG, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F') -OQue 'Restringir a pasta de configuração'

$NODE = Join-Path $RAIZ 'node\node.exe'
$NPM = Join-Path $RAIZ 'node\npm.cmd'
if ($Modo -ne 'config') {
  if (-not (Test-Path $NODE) -or -not ((& $NODE -v) -like "v22.*")) {
    Passo "Node.js $NODE_VERSAO (portátil)"
    $zip = Join-Path $env:TEMP "node-$NODE_VERSAO.zip"
    Baixar "https://nodejs.org/dist/v$NODE_VERSAO/node-v$NODE_VERSAO-win-x64.zip" $zip
    $tmp = Join-Path $env:TEMP 'vertice-node'
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Expand-Archive $zip $tmp -Force
    Remove-Item "$RAIZ\node\*" -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item "$tmp\node-v$NODE_VERSAO-win-x64\*" "$RAIZ\node" -Recurse -Force
    Remove-Item $tmp, $zip -Recurse -Force -ErrorAction SilentlyContinue
  }
  if (-not (Test-Path "$RAIZ\caddy\caddy.exe")) {
    Passo "Caddy $CADDY_VERSAO (HTTPS automático)"
    $zip = Join-Path $env:TEMP 'caddy.zip'
    Baixar "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSAO/caddy_${CADDY_VERSAO}_windows_amd64.zip" $zip
    Expand-Archive $zip "$RAIZ\caddy" -Force
    Remove-Item $zip -Force
  }
  if (-not (Test-Path "$RAIZ\winsw\WinSW-x64.exe")) {
    Passo "WinSW $WINSW_VERSAO (serviços do Windows)"
    Baixar "https://github.com/winsw/winsw/releases/download/v$WINSW_VERSAO/WinSW-x64.exe" "$RAIZ\winsw\WinSW-x64.exe"
  }
}
Write-Host "Node $(& $NODE -v) em $NODE"

if ($Modo -ne 'config') {
  Passo 'Código'
  PararServico 'vertice-agente'
  PararServico 'vertice-alertas'
  PararServico 'vertice-midias'
  # Cópia da versão que está rodando: se a nova não subir, volta para ela.
  if (Test-Path "$RAIZ\midias\server.js") {
    Remove-Item "$RAIZ.anterior" -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path "$RAIZ.anterior" | Out-Null
    foreach ($d in 'midias', 'alertas', 'deploy') { if (Test-Path "$RAIZ\$d") { Copy-Item "$RAIZ\$d" "$RAIZ.anterior\$d" -Recurse -Force } }
    if (Test-Path "$RAIZ\VERSION") { Copy-Item "$RAIZ\VERSION" "$RAIZ.anterior\VERSION" -Force }
  }
  Copy-Item "$SRC\servers\media\server.js", "$SRC\servers\media\package.json" "$RAIZ\midias" -Force
  Get-ChildItem "$SRC\servers\worker" -File | Where-Object { $_.Name -match '\.(js|mjs|json)$' -and $_.Name -notmatch '\.test\.|emulator|package-lock' } |
    ForEach-Object { Copy-Item $_.FullName "$RAIZ\alertas" -Force }
  $env:Path = "$RAIZ\node;$env:Path"
  foreach ($pasta in 'midias', 'alertas') {
    Push-Location "$RAIZ\$pasta"
    try { Nativo $NPM @('install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error') -OQue "Instalar as dependências ($pasta)" -Exigir -Mostrar } finally { Pop-Location }
  }
  # Regras compartilhadas com o painel (o pacote shared não está no registro do npm).
  # O servidor de mídias também usa (audiência das telas).
  foreach ($svc in @('alertas', 'midias')) {
    $shared = "$RAIZ\$svc\node_modules\@vertice\shared"
    Remove-Item $shared -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path "$shared\src" | Out-Null
    Copy-Item "$SRC\packages\shared\package.json" $shared -Force
    Get-ChildItem "$SRC\packages\shared\src" -Filter *.js -File | Where-Object { $_.Name -notmatch '\.test\.js$' } | ForEach-Object { Copy-Item $_.FullName "$shared\src" -Force }
  }
  # Scripts de instalação ficam na máquina (o agente usa nas próximas atualizações).
  Remove-Item "$RAIZ\deploy" -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force -Path "$RAIZ\deploy" | Out-Null
  Copy-Item "$SRC\deploy\windows" "$RAIZ\deploy\windows" -Recurse -Force
  Escrever "$RAIZ\VERSION" @($VERSAO)
}

Passo 'Configuração'
$midiasEnv = Join-Path $CFG 'midias.env'
$alertasEnv = Join-Path $CFG 'alertas.env'
$agenteEnv = Join-Path $CFG 'agente.env'
$dados = ($RAIZ + '\dados\midias').Replace('\', '/')
if (-not (Test-Path $midiasEnv)) {
  Escrever $midiasEnv @(
    "FIREBASE_PROJECT_ID=$Projeto", "PUBLIC_URL=https://$Dominio", 'HOST=127.0.0.1', 'PORT=8787', "DATA_DIR=$dados",
    'MAX_UPLOAD_MB=500', 'PUBLIC_MAX_MB=6', 'GEMINI_API_KEY=', 'GEMINI_MODEL=gemini-flash-latest', 'ANTHROPIC_API_KEY=', 'AI_MODEL=claude-haiku-5-5', 'AI_DAILY_LIMIT=60',
    'AGENT_MODEL=claude-sonnet-5-5', 'AGENT_DAILY_LIMIT=300', 'ALLOWED_ORIGINS=*'
  )
} else {
  DefinirEnv $midiasEnv 'PUBLIC_URL' "https://$Dominio"
}
AplicarEnv "$SRC\segredos\midias.env.extra" $midiasEnv
if (-not (Test-Path $alertasEnv)) { Escrever $alertasEnv @("FIREBASE_PROJECT_ID=$Projeto", 'TZ_LOJAS=America/Recife') }
AplicarEnv "$SRC\segredos\alertas.env.extra" $alertasEnv
if (Test-Path "$SRC\segredos\conta-de-servico.json") {
  Copy-Item "$SRC\segredos\conta-de-servico.json" "$CFG\conta-de-servico.json" -Force
  Write-Host 'Chave da conta de serviço recebida.'
}
$chave = ($CFG + '\conta-de-servico.json').Replace('\', '/')
DefinirEnv $alertasEnv 'GOOGLE_APPLICATION_CREDENTIALS' $chave
DefinirEnv $alertasEnv 'MEDIA_PUBLIC_URL' "https://$Dominio" -SoSeFaltar
DefinirEnv $alertasEnv 'QR_STATS_DIR' "$dados/.qr" -SoSeFaltar
# Chaves de IA criadas no painel (o servidor de mídias grava, a Vera no WhatsApp lê).
DefinirEnv $midiasEnv 'AI_KEYS_DIR' "$dados/.ia" -SoSeFaltar
DefinirEnv $alertasEnv 'AI_KEYS_DIR' "$dados/.ia" -SoSeFaltar
DefinirEnv $alertasEnv 'MCP_PORT' '8789' -SoSeFaltar
# Vera no WhatsApp: segredo do envio interno de mídias (igual nos dois serviços), endereço secreto do
# webhook e a chave da IA (a mesma do servidor de mídias).
function LerEnv($arq, $k) { foreach ($x in Ler $arq) { if ($x -like "$k=*") { return $x.Substring($k.Length + 1) } }; return '' }
$novoSegredo = { -join ((1..40) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) }) }
$interno = LerEnv $midiasEnv 'INTERNAL_TOKEN'
if (-not $interno) { $interno = LerEnv $alertasEnv 'INTERNAL_TOKEN' }
if (-not $interno) { $interno = & $novoSegredo }
DefinirEnv $midiasEnv 'INTERNAL_TOKEN' $interno
DefinirEnv $alertasEnv 'INTERNAL_TOKEN' $interno
DefinirEnv $alertasEnv 'MEDIA_INTERNAL_URL' 'http://127.0.0.1:8787' -SoSeFaltar
DefinirEnv $alertasEnv 'VERA_WA_PORT' '8790' -SoSeFaltar
if (-not (LerEnv $alertasEnv 'VERA_WA_SECRET')) { DefinirEnv $alertasEnv 'VERA_WA_SECRET' (& $novoSegredo) }
foreach ($k in @('GEMINI_API_KEY', 'GEMINI_MODEL', 'AI_PROVIDER', 'ANTHROPIC_API_KEY')) {
  $v = LerEnv $midiasEnv $k
  if ($v -and -not (LerEnv $alertasEnv $k)) { DefinirEnv $alertasEnv $k $v }
}

$serverId = if ($conf['SERVER_ID']) { $conf['SERVER_ID'] } else { 'srv-' + -join ((1..12) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) }) }
Escrever $confArq @("DOMINIO=$Dominio", "PROJETO=$Projeto", "ACESSO=$Acesso", "NOME_SALVO=`"$($Nome -replace '["$`]', '')`"", "SERVER_ID=$serverId")
Escrever $agenteEnv @(
  "SERVER_ID=$serverId", "SERVER_NAME=$Nome", "SERVER_DOMAIN=$Dominio", 'SERVER_PLATFORM=windows', "INSTALL_ROOT=$($RAIZ.Replace('\','/'))",
  "ENV_MIDIAS=$($midiasEnv.Replace('\','/'))", "ENV_ALERTAS=$($alertasEnv.Replace('\','/'))", "GOOGLE_APPLICATION_CREDENTIALS=$chave", "FIREBASE_PROJECT_ID=$Projeto"
)
AplicarEnv "$SRC\segredos\agente.env.extra" $agenteEnv

Passo 'Serviços'
Servico 'vertice-midias' 'Vertice Midias' $NODE 'server.js' "$RAIZ\midias" $midiasEnv
$alertas = Test-Path "$CFG\conta-de-servico.json"
if ($alertas) { Servico 'vertice-alertas' 'Vertice Alertas' $NODE 'worker.js' "$RAIZ\alertas" $alertasEnv }
else { PararServico 'vertice-alertas'; Write-Host 'Serviço de alertas: desligado (falta a conta de serviço do Firebase).' }

Passo 'Conferindo o servidor de mídias'
$ok = $false
for ($i = 0; $i -lt 20; $i++) {
  try { Invoke-WebRequest 'http://127.0.0.1:8787/health' -UseBasicParsing -TimeoutSec 3 | Out-Null; $ok = $true; break } catch { Start-Sleep -Seconds 1 }
}
if ($ok) { Write-Host 'Servidor de mídias: rodando' }
elseif ($Modo -eq 'atualizar' -and (Test-Path "$RAIZ.anterior\midias\server.js")) {
  Write-Warning 'A versão nova não subiu. Voltando para a anterior.'
  PararServico 'vertice-alertas'; PararServico 'vertice-midias'
  foreach ($d in 'midias', 'alertas', 'deploy') {
    if (Test-Path "$RAIZ.anterior\$d") { Remove-Item "$RAIZ\$d" -Recurse -Force -ErrorAction SilentlyContinue; Copy-Item "$RAIZ.anterior\$d" "$RAIZ\$d" -Recurse -Force }
  }
  Copy-Item "$RAIZ.anterior\VERSION" "$RAIZ\VERSION" -Force -ErrorAction SilentlyContinue
  Start-Service 'vertice-midias'; if ($alertas) { Start-Service 'vertice-alertas' }
  Write-Host "Voltou para $(Get-Content "$RAIZ\VERSION" -ErrorAction SilentlyContinue). Veja $RAIZ\logs."
  exit 3
} else { throw "Servidor de mídias NÃO respondeu. Veja os registros em $RAIZ\logs." }

if ($Acesso -eq 'tunel') {
  Passo 'Túnel da Cloudflare (sem IP fixo)'
  $tokArq = Join-Path $CFG 'tunel.token'
  if (Test-Path "$SRC\segredos\tunel.token") { Escrever $tokArq @(((Get-Content "$SRC\segredos\tunel.token" -Raw).Trim())) }
  if (-not (Test-Path $tokArq)) { throw 'Falta o token do túnel. Rode pelo instalador com o túnel configurado.' }
  # Só os caracteres do base64: tira BOM, aspas, espaços e quebras de linha que o arquivo possa ter.
  $bruto = [IO.File]::ReadAllText($tokArq)
  $tokenTunel = ($bruto -replace '[^A-Za-z0-9+/=]', '')
  $tokOk = $false
  try { $tokOk = (([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($tokenTunel))) -match '"t"\s*:') } catch { }
  Write-Host "Token do túnel: $($tokenTunel.Length) caracteres, formato $(if ($tokOk) { 'ok' } else { 'INVÁLIDO' })."
  if (-not $tokOk) { throw "O token do túnel não está no formato da Cloudflare (recebi $($bruto.Length) caracteres, começando com: $($bruto.Substring(0, [Math]::Min(6, $bruto.Length)) -replace '[^ -~]', '?')). Apague o túnel vertice-* na Cloudflare (Zero Trust › Redes › Túneis) e instale de novo." }
  [IO.File]::WriteAllText($tokArq, $tokenTunel + "`n", $SEM_BOM)
  $cf = "$RAIZ\cloudflared\cloudflared.exe"
  New-Item -ItemType Directory -Force -Path "$RAIZ\cloudflared" | Out-Null
  if (-not (Test-Path $cf)) { Baixar 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' $cf }
  # Serviço com o token atual (troca se o túnel mudou).
  $temTunel = (Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue) -or (Get-Service -Name 'vertice-tunel' -ErrorAction SilentlyContinue)
  if ((Test-Path "$SRC\segredos\tunel.token") -or -not $temTunel) {
    Nativo $cf @('service', 'uninstall')
    $velho = Get-Service -Name 'vertice-tunel' -ErrorAction SilentlyContinue
    if ($velho) { PararServico 'vertice-tunel'; Nativo "$RAIZ\winsw\vertice-tunel.exe" @('uninstall') }
    Start-Sleep -Seconds 2
    $feito = $false
    try {
      Nativo $cf @('service', 'install', $tokenTunel) -OQue 'Instalar o serviço do túnel (cloudflared)' -Exigir -Tentativas 2
      Start-Service 'cloudflared' -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 4
      $feito = ((Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue).Status -eq 'Running')
    } catch { Write-Host "Aviso: $($_.Exception.Message)" }
    if (-not $feito) {
      # Plano B: o túnel roda como serviço do próprio Vértice (WinSW), com o token em variável de ambiente.
      Write-Host 'O serviço nativo do cloudflared não subiu. Instalando o túnel pelo serviço do Vértice…'
      Nativo $cf @('service', 'uninstall')
      Remove-Item "$env:ProgramData\cloudflared" -Recurse -Force -ErrorAction SilentlyContinue
      $envTun = Join-Path $CFG 'tunel.env'
      Escrever $envTun @("TUNNEL_TOKEN=$tokenTunel")
      Servico 'vertice-tunel' 'Vertice Tunel (cloudflared)' $cf 'tunnel --no-autoupdate run' "$RAIZ\cloudflared" $envTun
    }
  }
  Start-Service 'cloudflared' -ErrorAction SilentlyContinue
  Start-Service 'vertice-tunel' -ErrorAction SilentlyContinue
  $stT = if (Get-Service -Name 'vertice-tunel' -ErrorAction SilentlyContinue) { (Get-Service -Name 'vertice-tunel').Status } else { (Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue).Status }
  Write-Host "Túnel: $stT"
  # Servidor em casa ou no escritório: não pode dormir.
  Nativo 'powercfg' @('/change', 'standby-timeout-ac', '0')
  Nativo 'powercfg' @('/change', 'hibernate-timeout-ac', '0')
  Nativo 'powercfg' @('/hibernate', 'off')
  # Notebook como servidor: fechar a tampa não suspende, e na bateria (falta de luz) continua servindo.
  Nativo 'powercfg' @('/change', 'standby-timeout-dc', '0')
  Nativo 'powercfg' @('/setacvalueindex', 'SCHEME_CURRENT', 'SUB_BUTTONS', 'LIDACTION', '0')
  Nativo 'powercfg' @('/setdcvalueindex', 'SCHEME_CURRENT', 'SUB_BUTTONS', 'LIDACTION', '0')
  Nativo 'powercfg' @('/setactive', 'SCHEME_CURRENT')
  # A placa de rede não pode ser desligada "para economizar energia".
  Get-NetAdapter -Physical -ErrorAction SilentlyContinue | ForEach-Object {
    Disable-NetAdapterPowerManagement -Name $_.Name -NoRestart -ErrorAction SilentlyContinue *> $null
  }
  Write-Host 'Suspensão, hibernação e suspensão ao fechar a tampa desligadas (o servidor precisa ficar ligado).'
}

if ($Modo -ne 'config' -or $Acesso -eq 'tunel') {
  Passo 'HTTPS'
  $caddy = (Get-Content "$AQUI\vertice.caddy" -Raw)
  # Atrás do túnel o HTTPS é da Cloudflare: o Caddy só separa mídias, loja e MCP, ouvindo neste computador.
  $caddy = if ($Acesso -eq 'tunel') { $caddy.Replace('@DOMINIO@ {', "http://:8080 {`n`tbind 127.0.0.1") } else { $caddy.Replace('@DOMINIO@', $Dominio) }
  [IO.File]::WriteAllText("$RAIZ\caddy\Caddyfile", $caddy, $SEM_BOM)
  Nativo "$RAIZ\caddy\caddy.exe" @('validate', '--config', "$RAIZ\caddy\Caddyfile", '--adapter', 'caddyfile') -OQue 'Conferir a configuração do HTTPS (Caddy)' -Exigir
  Servico 'vertice-caddy' 'Vertice HTTPS (Caddy)' "$RAIZ\caddy\caddy.exe" "run --config `"$RAIZ\caddy\Caddyfile`" --adapter caddyfile" "$RAIZ\caddy" $null
  if ($Modo -eq 'instalar' -and $Acesso -ne 'tunel') {
    Passo 'Firewall'
    foreach ($porta in 80, 443) {
      if (-not (Get-NetFirewallRule -DisplayName "Vertice $porta" -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName "Vertice $porta" -Direction Inbound -Protocol TCP -LocalPort $porta -Action Allow | Out-Null
      }
    }
    Write-Host 'Portas 80 e 443 liberadas no Firewall do Windows.'
  }
}

if (-not $SemAgente -and $alertas -and (Test-Path "$RAIZ\alertas\agente.js")) {
  Servico 'vertice-agente' 'Vertice Agente de atualizacao' $NODE 'agente.js' "$RAIZ\alertas" $agenteEnv
  Write-Host "Agente de atualização: ligado ($serverId)"
} elseif ($SemAgente) {
  PararServico 'vertice-agente'; Write-Host 'Agente de atualização: desligado (-SemAgente)'
}

Passo 'Conferindo o HTTPS'
$https = 0
for ($i = 0; $i -lt 30; $i++) {
  try { Invoke-WebRequest "https://$Dominio/health" -UseBasicParsing -TimeoutSec 5 | Out-Null; $https = 1; break } catch { Start-Sleep -Seconds 3 }
}
if ($https) { Write-Host "HTTPS: https://$Dominio funcionando" }
elseif ($Acesso -eq 'tunel') { Write-Warning "HTTPS ainda não respondeu pelo túnel. O DNS da Cloudflare pode levar alguns minutos; confira o serviço cloudflared." }
else { Write-Warning "HTTPS ainda não respondeu. Confira se o DNS de $Dominio aponta para este servidor e se as portas 80 e 443 estão liberadas no provedor." }
Write-Host ''
$instalada = if (Test-Path "$RAIZ\VERSION") { (Get-Content "$RAIZ\VERSION" -Raw).Trim().TrimStart([char]0xFEFF) } else { $VERSAO }
Write-Host "VERTICE_OK versao=$instalada servidor=$serverId https=$https"
Write-Host 'Pronto.'
