# Servidor central de mídias e o Vértice Servidor (instalador .exe)

## Como funciona o servidor central

Um servidor só guarda as mídias de **todos** os clientes. Cada empresa tem a própria pasta e a própria cota, que vem do plano:

- **Pasta:** `/var/lib/vertice/midias/{id da empresa}/` no Linux, `C:\Vertice\dados\midias\{id}\` no Windows. Um cliente nunca vê o arquivo do outro: o envio exige o login do painel e o papel na empresa.
- **Cota pelo plano:** `companies/{id}.storageQuotaMB`.
  - Start: 1 GB.
  - Pro: 10 GB.
  - Rede: 50 GB.
  - Revenda: 300 MB por licença.
  - O console da Vetta muda a cota de um cliente e a Loja vende espaço extra.
- **Conta real:** o servidor de mídias soma o que está **no disco** da pasta da empresa antes de aceitar cada envio. Também recusa a mídia que passaria da cota, mesmo que o painel tenha deixado. Com a licença bloqueada, não aceita envio.
- **Entrega:** as TVs baixam por `https://SEU-DOMINIO/m/{empresa}/{arquivo}` uma vez e guardam no aparelho; o servidor só entrega de novo quando a mídia muda. Por isso um servidor modesto aguenta muitas telas.
- **No mesmo servidor:** leituras do QR, a Vera (IA), o serviço de alertas (tela fora do ar, tela parada, cobrança, Loja), o MCP e o agente de atualização.

### Tamanho do servidor

- **Disco:** some as cotas vendidas e conte com uso médio de 40% a 60% delas. 100 clientes Start ocupam cerca de 50 GB; deixe folga de 30%. O agente mostra o espaço livre em Instalações.
- **Memória e processador:** 2 vCPU e 4 GB atendem centenas de telas (os arquivos são servidos direto do disco).
- **Rede:** o pico é quando muitas TVs baixam uma campanha nova ao mesmo tempo. Uma VPS com 1 Gbit/s e tráfego sem cobrança por GB é o ideal.
- **Backup:** faça cópia diária de `/var/lib/vertice/midias` (snapshot do provedor ou rsync para outro lugar). O instalador ainda não faz isso.

## Instalar automaticamente com o Vértice Servidor (.exe)

`Vertice-Servidor-Instalador-X.Y.Z.exe` é um arquivo só, sem instalação. Pede administrador para poder instalar neste Windows.

1. **Configuração:** conta de serviço do Firebase (JSON), chave da Anthropic, e-mail (SMTP), WhatsApp e Asaas. Fica guardada neste PC, cifrada pelo Windows.
2. **Servidores › + VPS Linux (SSH):** IP, porta, usuário (root ou com sudo), senha ou chave e o domínio do servidor de mídias (o DNS precisa apontar para o IP). Use "Testar conexão".
   - Num Windows Server, rode o .exe no próprio servidor e use **+ Este Windows**.
3. **Instalar ou atualizar.** O .exe envia o pacote e a configuração e roda o instalador:
   - Linux: Node 22, Caddy com HTTPS, serviços systemd e firewall;
   - Windows: Node portátil, Caddy, serviços pelo WinSW e firewall.
   - Depois confere o servidor e o HTTPS. O registro de cada instalação fica salvo no PC.
4. Pronto. Em `apps/panel/.env` (e no secret `PAINEL_ENV`), `VITE_MEDIA_SERVER_URL=https://SEU-DOMINIO`.

### Os três modos

| Modo | O que faz |
|---|---|
| Instalar ou atualizar | Tudo. Pode repetir: mídias e ajustes ficam. |
| Só transmitir a configuração | Manda chaves e ajustes e reinicia os serviços, sem mexer no código. Campo vazio não apaga o que já está no servidor. |
| Atualizar com volta automática | Atualiza o código; se o servidor de mídias não subir, volta para a versão anterior (`/opt/vertice.anterior`). |

**Mais de um servidor:** por exemplo, uma revenda grande com servidor próprio. Marque os servidores e clique em "Transmitir para N servidores". O campo "Ajustes só deste servidor" (uma `CHAVE=valor` por linha) vale por cima do padrão.

## Atualização sozinha (agente)

- O serviço `vertice-agente` confere de hora em hora o `server-update.json`, publicado a cada `release:` na release, no ramo `updates` e no jsDelivr.
- Na janela da madrugada (02:00–05:00, ajustável), baixa o pacote, confere o SHA-256 e roda o instalador em `--atualizar`.
- A cada 5 minutos se apresenta em `platformServers/{id}`: versão, saúde, disco livre e o que fez.
- Atende "Atualizar agora" e "Reiniciar", e aplica as regras centrais (`platformConfig/servers`): janela, pausa, versão fixa e ajustes sem segredo.
- Onde ver: no .exe (Instalações) e no console da Vetta (Servidores).
- **Segredos** (chaves de API, senhas) não passam pelo Firestore: vão do .exe para o servidor por SSH, num arquivo que só o root lê, apagado depois.

## Arquivos

- `apps/installer`: o .exe (Electron).
  - `electron/instalar.cjs`: SSH, envio, sudo e identidade do servidor;
  - `electron/segredos.cjs`: arquivos de configuração;
  - `electron/firestore.cjs`: REST com a conta de serviço.
- `deploy/vps/instalar.sh` (`--atualizar`, `--so-config`, `--sem-agente`, `--nome`) e `deploy/windows/instalar.ps1` (`-Atualizar`, `-SoConfig`, `-SemAgente`, `-Nome`).
- `servers/worker/agente.js` (e `agente-logica.js`, testado) e `scripts/server-payload.mjs`, que gera o pacote e o manifesto.
- Publicação: jobs `servidor` e `instalador` no `player-release.yml`. A release ganha `vertice-servidor-X.Y.Z.tgz`, `server-update.json` e `Vertice-Servidor-Instalador.exe`.

## Testado e o que falta testar

- **Testado:**
  - envio por SSH com usuário sudo num sshd de verdade: pacote, configuração com permissão 600, identidade do servidor, senha errada, limpeza;
  - o instalador do Linux com comandos simulados: instalação, `--so-config` e a volta automática;
  - o app Electron de verdade abrindo e testando a conexão;
  - unidade: agente, MCP, segredos, Firestore REST, regras.
- **Falta testar de verdade:** a instalação completa numa VPS nova; o `instalar.ps1` num Windows Server (no GitHub Actions só a sintaxe é conferida); o agente aplicando uma versão publicada.
