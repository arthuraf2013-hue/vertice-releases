# Vera e as novidades de novembro (28/11/2026)

## Vera, a assistente de IA do Vértice

- **Quem é:** "V" de Vértice e, em latim, "verdadeira", porque a primeira regra dela é nunca inventar nada. É calma, direta e prática, como quem cuida de uma sala de controle. Faz humor leve só quando está tudo bem, nunca em emergência. Identidade em `AGENT_PERSONA` (`packages/shared/src/agent.js`) e avatar em `packages/shared/src/brand/vera-avatar.svg`: o chevron dourado com o ponto de luz no vértice.
- **Onde aparece:**
  - botão "Fale com a Vera" em todas as páginas (`apps/panel/src/ui/Assistant.jsx`);
  - no guia da primeira tela: é ela quem guia, e cada passo tem o botão "Travou? Pergunte para a Vera";
  - no primeiro acesso de cada pessoa: um balão com o que ela faz para aquele perfil (`AGENT_ROLE_INTRO`);
  - em Empresa › Usuários, com o que ela faz em cada permissão.
- **Como funciona:** o painel manda a conversa e as ferramentas que a pessoa pode usar para `POST /v1/ai/{empresa}/agente` (servidor de mídias, com a mesma `ANTHROPIC_API_KEY`, modelo em `AGENT_MODEL`). Consultas rodam direto. Ações mostram um cartão com o resumo e só rodam no "Confirmar", com o login de quem pediu, e as regras do Firestore conferem o papel de novo.
- **Ferramentas:**
  - consultas: listar telas, ver tela, listar mídias, unidades, leituras do QR;
  - ações: reiniciar tela e foto da tela (admin), dias e horários da mídia, programar mídia, QR na mídia, alerta urgente, criar arte no Estúdio e atualizar preço (editor).
- **Matriz de permissões:** papel da pessoa × grupos que o admin libera em Empresa › Assistente de IA (Telas, Conteúdo, Alerta, Preços).
- **MCP (ChatGPT/Claude):** servidor em `servers/worker/mcp.js` (porta 8789, o Caddy repassa `/v1/mcp`).
  - O admin cria um acesso com nome e papel; só o SHA-256 do token fica no banco (`aiTokens/{hash}`).
  - O endereço secreto é `https://SEU-DOMINIO/v1/mcp/vtx_{empresa}_{segredo}`, ou `/v1/mcp` com `Authorization: Bearer`.
  - Ações em dois passos: a primeira chamada devolve o resumo e a ação só roda com `confirmado=true`. Tudo entra no registro de atividades.
- **Demonstração:** sem chave de IA, `apps/panel/src/data/demoAgent.js` entende os pedidos de exemplo por palavras-chave e roda as ferramentas de verdade nos dados de exemplo.

## Emergência

- Modelos: Evacuação, Incêndio, Criança perdida, Aviso importante (e Loja fechando e Sem sistema).
- Onde aparece: todas as telas, uma unidade ou telas escolhidas.
- Aviso de alcance: "3 de 6 telas mostram o alerta", pela versão do player (`ALERT_MIN_VERSION` = 0.3.9).
- Histórico em `alertHistory`.

## Alerta de tela parada

- **A TV confere a cada minuto** (`apps/player/src/services/health.js` + `createHealthTracker` em `packages/shared/src/health.js`):
  - **Tela preta:** a foto da tela reduzida a 32×18 está quase toda preta enquanto passa imagem ou aplicativo.
  - **Imagem parada:** a programação trocou de mídia e a imagem não mudou; ou o vídeo não anda; ou a mesma mídia ficou além do tempo dela.
  - **Outro aplicativo por cima:** o player saiu da frente.
- No Android a foto da tela não pega vídeo; para vídeo vale o tempo do vídeo andando.
- O diagnóstico vai no sinal de vida (`screens.health`). O serviço de alertas (`runHealth`) avisa por e-mail e WhatsApp e no sino do painel, só no horário de funcionamento, depois do tempo mínimo de cada problema (5/5/10 min) e sem repetir antes de 6 h. Tudo ajustável em Empresa › Alertas.

## QR na tela (rastreável)

- Em Mídias › Ajustar: link ou WhatsApp, canto, tamanho e texto. A TV desenha o QR por cima da mídia (`MediaQr`).
- O QR aponta para `https://SEU-DOMINIO/q/{empresa}/{mídia}?t={tela}`. O servidor de mídias lê o destino em `qrLinks/{empresa}_{mídia}` (leitura pública), conta a leitura e redireciona.
- As leituras ficam em `/var/lib/vertice/midias/.qr/{empresa}.json`: por mídia, tela, dia e hora, sem IP nem dado pessoal. Pré-visualização do WhatsApp não conta.
- Painel: Comercial › Leituras de QR.

## Energia das telas

- A TV conta os minutos ligada no dia, separando os de fora do horário de funcionamento, e manda em `playStats.uptime`.
- Consumo = horas × potência (W da tela ou padrão da empresa) × tarifa. CO₂ usa o fator ajustável. CSV.
- Painel: Gestão › Energia das telas.

## Dias e horários da mídia

`media.daypart = { days, start, end }`: a mídia só passa nesses dias e horários, em todas as playlists (`itemIsValid`).

## Para colocar no ar (nesta ordem)

1. `npm run deploy:rules`. **Antes do release:** o player novo manda `health` e `uptime`, e as regras antigas recusariam o sinal de vida.
2. `npm run deploy:hosting`.
3. `npm run vps …`. Atualiza mídias (QR, leituras, Vera), alertas (tela parada e MCP) e o Caddy (`/v1/mcp`). O instalador copia o pacote shared para o serviço de alertas e acrescenta `MEDIA_PUBLIC_URL`, `QR_STATS_DIR`, `MCP_PORT`, `AGENT_MODEL` e `AGENT_DAILY_LIMIT` nos `.env`.
4. Preencher `ANTHROPIC_API_KEY` em `/etc/vertice/midias.env`, se ainda não estiver, e reiniciar `vertice-midias`.
5. Commit `release:` (player 0.3.9: tela parada, QR por cima da mídia, minutos ligada).

## Testes

- `npm test`:
  - shared: 26 novos (saúde da tela, energia, dias e horários, QR, emergência, ferramentas da Vera);
  - worker: 6 do MCP e da tela parada.
- `npm run test:rules`: 4 novos (diagnóstico e uptime da TV, histórico da emergência, `qrLinks`, `aiTokens`).

## O que não foi testado de verdade

- A Vera com a IA de verdade: sem chave no ambiente de teste. A conversa e as ferramentas foram testadas com o roteiro da demonstração e com testes unitários.
- Conector MCP dentro do ChatGPT e do Claude: o protocolo foi testado chamando o servidor direto.
- Detecção de tela preta e imagem parada em TV box real, e a pausa do app quando outro app abre por cima (no Android isso depende do fabricante).
