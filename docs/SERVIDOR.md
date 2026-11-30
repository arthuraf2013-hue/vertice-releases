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

## Servidor numa máquina sua, sem IP fixo (Cloudflare Tunnel)

Para guardar tudo num computador seu (escritório ou casa, internet comum), as TVs e o painel chegam nele pelo **túnel da Cloudflare**:

- não precisa de IP fixo nem abrir portas no roteador;
- o HTTPS é da Cloudflare;
- o endereço continua `https://SEU-DOMINIO`.

**Antes:**
1. Coloque o domínio na Cloudflare (plano grátis): adicione o site e troque os servidores de nomes no registro.br.
2. Crie um token em Cloudflare › Meu perfil › Tokens de API › Criar token personalizado, com duas permissões:
   - Conta › Cloudflare Tunnel › Editar;
   - Zona › DNS › Editar (a zona do domínio).
3. No .exe, cole o token em **Configuração › Cloudflare**.

**Instalar:**
- Em **Servidores**, escolha "Túnel da Cloudflare" em "Como as TVs e o painel chegam neste servidor". Vale para Este Windows ou para um Linux por SSH, inclusive um Linux na sua rede.
- O .exe:
  1. cria (ou reaproveita) o túnel `vertice-NOME` na sua conta;
  2. aponta `SEU-DOMINIO` para ele (CNAME com proxy; se já houver um registro A com esse nome, ele para e avisa);
  3. instala o `cloudflared` como serviço com o token do túnel.
- Sem o token de API, crie o túnel à mão no Zero Trust (Redes › Túneis), aponte o nome público para `http://127.0.0.1:8080` e cole o token do túnel no servidor.

**No servidor, em modo túnel:**
- o Caddy só escuta em `127.0.0.1:8080` (separa mídias, loja e MCP);
- o firewall não abre as portas 80 e 443;
- o modo fica gravado (`ACESSO=tunel`), e a atualização automática continua no túnel;
- no Windows, a suspensão e a hibernação ficam desligadas.

**Cuidados com a máquina em casa ou no escritório:**
- **Envio de mídia até 100 MB** por arquivo: é o limite do plano grátis da Cloudflare. O instalador já põe `MAX_UPLOAD_MB=100`.
- **Velocidade de upload da sua internet:** é o que as TVs usam para baixar. Uma campanha de 200 MB para 50 TVs são 10 GB saindo da sua casa. As TVs guardam a mídia e só baixam de novo quando ela muda, mas troca de campanha em muitas lojas pesa.
- **Ligada 24 horas, com nobreak:** se a máquina cair, as TVs continuam com o que já baixaram, mas não recebem mídia nova, alertas nem a Vera.
- **Notebook como servidor** (o da Vetta: `https://vertice.vettati.com.br`):
  - o instalador desliga a suspensão também na bateria e ao fechar a tampa, e não deixa o Windows desligar a placa de rede;
  - deixe na tomada; a bateria funciona como nobreak curto (ponha o roteador num nobreak também);
  - prefira cabo de rede ao Wi-Fi;
  - um SSD com folga para as mídias, ou um HD externo só para `C:\Vertice\dados`;
  - o Windows Update pode reiniciar de madrugada: os serviços (mídias, alertas, agente e túnel) voltam sozinhos, sem precisar de login.
- **Backup** fora da máquina (HD externo ou nuvem): o disco dela vira o único lugar das mídias de todos os clientes.
- **Termos da Cloudflare:** o plano grátis não foi feito para servir muito vídeo. Se o volume crescer, a saída é uma VPS (modo IP fixo) ou o R2 da Cloudflare.

## Instalar automaticamente com o Vértice Servidor (.exe)

`Vertice-Servidor-Instalador-X.Y.Z.exe` é um programa instalável: um clique instala em `Arquivos de Programas`, cria o atalho **Vértice Servidor** na Área de Trabalho e no Menu Iniciar, abre o programa e passa a abri-lo sozinho (minimizado) quando o Windows liga, por uma tarefa agendada com privilégio de administrador. Pede administrador para instalar. Desinstala pelo "Aplicativos instalados" do Windows (a configuração e os servidores cadastrados ficam). Atualizar o programa é rodar o instalador novo por cima.

1. **Configuração:** conta de serviço do Firebase (JSON), chave do Gemini (grátis), e-mail (SMTP), WhatsApp e Asaas. Fica guardada neste PC, cifrada pelo Windows.
2. **Servidores › + VPS Linux (SSH):** IP, porta, usuário (root ou com sudo), senha ou chave e o domínio do servidor de mídias (com IP fixo, o DNS precisa apontar para o IP; no túnel, o .exe cria o DNS). Use "Testar conexão".
   - Num Windows, rode o .exe no próprio computador e use **+ Este Windows**. Vale para Windows Server 2019 ou mais novo e para Windows 10 (versão 1809 ou mais nova) e 11, Pro ou Home, sempre 64 bits. Num Windows ARM, roda por emulação.
   - O .exe não é assinado: na primeira vez, o Windows pode mostrar "O Windows protegeu o computador". Clique em **Mais informações › Executar assim mesmo**. Ele pede administrador.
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
  - `electron/cloudflare.cjs`: túnel, rota e DNS pela API da Cloudflare;
  - `electron/firestore.cjs`: REST com a conta de serviço.
- `deploy/vps/instalar.sh` (`--atualizar`, `--so-config`, `--sem-agente`, `--nome`, `--tunel`) e `deploy/windows/instalar.ps1` (`-Atualizar`, `-SoConfig`, `-SemAgente`, `-Nome`, `-Tunel`).
- `servers/worker/agente.js` (e `agente-logica.js`, testado) e `scripts/server-payload.mjs`, que gera o pacote e o manifesto.
- Publicação: jobs `servidor` e `instalador` no `player-release.yml`. A release ganha `vertice-servidor-X.Y.Z.tgz`, `server-update.json` e `Vertice-Servidor-Instalador.exe`.

## Testado e o que falta testar

- **Testado:**
  - envio por SSH com usuário sudo num sshd de verdade: pacote, configuração com permissão 600, identidade do servidor, senha errada, limpeza;
  - o instalador do Linux com comandos simulados: instalação, `--so-config`, a volta automática e o modo `--tunel` (o modo fica gravado na reconfiguração);
  - a criação do túnel com a API da Cloudflare simulada: criar, reaproveitar, corrigir o CNAME, parar diante de um registro A;
  - o app Electron de verdade abrindo e testando a conexão;
  - unidade: agente, MCP, segredos, Firestore REST, regras.
- **Falta testar de verdade:**
  - a instalação completa numa VPS nova;
  - o `instalar.ps1` num Windows Server e num Windows 10/11 de verdade (no GitHub Actions só a sintaxe é conferida);
  - o túnel contra a conta real da Cloudflare;
  - o agente aplicando uma versão publicada.
