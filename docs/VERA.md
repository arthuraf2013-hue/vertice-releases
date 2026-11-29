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
  - consultas: listar telas, ver tela, listar mídias, unidades, leituras do QR, situação do cadastro, blocos e grades;
  - ações: reiniciar tela e foto da tela (admin), dias e horários da mídia, programar mídia, QR na mídia, alerta urgente, criar arte no Estúdio, atualizar preço, cadastrar mídia, montar bloco e montar grade (editor).
- **Matriz de permissões:** papel da pessoa × grupos que o admin libera em Empresa › Assistente de IA (Telas, Conteúdo, Alerta, Preços).
- **MCP (ChatGPT/Claude):** servidor em `servers/worker/mcp.js` (porta 8789, o Caddy repassa `/v1/mcp`).
  - O admin cria um acesso com nome e papel; só o SHA-256 do token fica no banco (`aiTokens/{hash}`).
  - O endereço secreto é `https://SEU-DOMINIO/v1/mcp/vtx_{empresa}_{segredo}`, ou `/v1/mcp` com `Authorization: Bearer`.
  - Ações em dois passos: a primeira chamada devolve o resumo e a ação só roda com `confirmado=true`. Tudo entra no registro de atividades.
- **Demonstração:** sem chave de IA, `apps/panel/src/data/demoAgent.js` entende os pedidos de exemplo por palavras-chave e roda as ferramentas de verdade nos dados de exemplo.

## Vera no cadastro: primeiros acessos e anexos

**Acompanhamento nas 10 primeiras entradas.** Em cada empresa, nas 10 primeiras entradas de cada pessoa, a Vera abre sozinha e ensina o cadastro fazendo junto. O cartão "Primeiros passos" tem cinco etapas:
1. Contar qual é o seu negócio (perfil e kit do ramo).
2. Cadastrar as mídias.
3. Montar os blocos (playlists).
4. Montar a grade (programação).
5. Conferir o que falta.

**Como cada etapa funciona:**
- O passo atual explica o que é aquilo, tem "Fazer com a Vera" (começa a conversa) e "Me mostre na tela" (o tutorial por cima do painel, abaixo), para a pessoa aprender a fazer sozinha.
- Os passos ficam prontos sozinhos, porque a Vera lê as mídias, blocos e grades em tempo real.

**Quando o acompanhamento para:**
- **"Agora não":** pausa até a próxima entrada.
- **"Não preciso de ajuda":** pede confirmação e para de vez. Sem essa interrupção, a Vera continua acompanhando a cada entrada até terminar.
- **Tudo pronto:** com mídias, blocos e grade publicada, avisa a conclusão e não abre mais sozinha.
- **Depois da 10ª entrada:** o acompanhamento acaba.
- **Guia da primeira tela:** se o guia estiver na frente, ele cuida de instalar e parear a TV. Quando o próximo passo do guia é mídia, playlist ou publicar, ele passa a vez para a Vera.

**Onde fica gravado:** `users/{uid}.vera[empresa] = { logins, dismissed, doneAt, lastAt }` (`packages/shared/src/coach.js`). A entrada conta uma vez por sessão do navegador.

**Anexos no chat** (editores e administradores):
- Clipe, arrastar para o chat ou colar. Até 10 imagens ou vídeos por vez; PDF continua em Mídias.
- Os arquivos sobem na hora para Mídias, com barra de progresso, e conferem formato, tamanho e espaço do plano. É o mesmo envio da página Mídias (`data/mediaUpload.js`).
- A Vera recebe cada anexo como `[id:...]` com nome, tipo, tamanho e duração, mais uma miniatura de até 512 px das imagens (e do quadro dos vídeos). Assim ela sugere um nome claro.
- As miniaturas só vão na mensagem do anexo; nas seguintes viram texto, para a conversa não passar de 400 KB.

**Como a Vera cadastra:** antes de cadastrar, pergunta numa mensagem só o que falta:
- para que serve cada arquivo;
- em qual bloco entra, ou se é um bloco novo;
- o tempo na tela;
- validade ou horário;
- observações.

Depois usa as ferramentas, cada uma com o cartão de confirmação:
- `cadastrar_midia`: nome, tempo na tela, validade, dias e horários, anunciante e **observações** (campo novo em Mídias › Ajustar, só para a equipe);
- `montar_bloco`: cria ou completa o bloco, com observações do bloco;
- `montar_grade`: faixas por dia e horário, bloco padrão, telas, unidade ou grupo, publicar ou rascunho. Avisa quando há faixas que se cruzam.

Consultas novas: `situacao_cadastro` (o que falta: mídias fora de bloco, blocos fora de grade, grades em rascunho, telas sem grade, mídias vencidas), `listar_blocos` e `listar_grades`. Funcionam também pelo MCP (ChatGPT e Claude).

**Vocabulário que a Vera usa com o cliente:** mídia, bloco (playlist) e grade (programação).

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

## Tutorial na tela (um plano acima do painel)

A Vera ensina por cima do próprio painel: escurece o resto, deixa aceso só o botão do passo (e ele continua clicável) e explica ao lado. Quando a pessoa clica no destaque, o tutorial avança sozinho; "Já fiz", "Voltar" e "Sair do tutorial" também valem. Esc fecha.

**Tutoriais** (`packages/shared/src/tours.js`):

| Tutorial | Passos |
|---|---|
| perfil | escolher o tipo do negócio, ver o kit, clicar em "Montar o kit" |
| midias | enviar mídias; com mídias, ajustar tempo, validade e observações |
| blocos | abrir um bloco (ou criar), adicionar mídias, escolher, salvar |
| grades | abrir a grade (ou criar), faixas de horário, telas, publicar |
| conferir | ver como na tela e a lista de telas |

**Quando abre:**
- **Sozinho**, nos 10 primeiros acessos (uma vez por sessão): o tutorial do próximo passo que falta. Para quem só vê (papel leitor), abre o chat como antes.
- **"Me mostre na tela"** no cartão de primeiros passos da Vera (no lugar do antigo "Onde fica").
- **Pela Vera (IA)**: a ferramenta `mostrar_na_tela` abre o tutorial quando a pessoa pergunta "como faço" ou "onde fica".
- No fim, a Vera volta no chat com o próximo passo.

Os textos usam exemplos do ramo (perfil do negócio). Os alvos são `data-guide="..."` no painel: `profile-pick`, `profile-preview`, `profile-apply`, `media-upload`, `media-grid`, `playlist-edit`, `playlist-new`, `playlist-add`, `playlist-pick`, `playlist-save`, `schedule-edit`, `schedule-new`, `schedule-slots`, `schedule-targets`, `schedule-publish`, `schedule-preview`, `screens-list`. Se um alvo não aparece em 4 s, o balão vai para o centro e avisa.

## Perfil do negócio (Empresa › Perfil do negócio)

O tipo do negócio vira um kit (`packages/shared/src/perfil.js`), para 17 ramos (os mesmos da audiência):
- **blocos** já nomeados, com "o que colocar" em cada um (aparece no card e no editor da playlist enquanto o bloco está vazio);
- **grade em rascunho** com os horários típicos do ramo, ajustada ao expediente da empresa, para todas as telas, com bloco reserva;
- **letreiro sugerido** em Sobreposição, desligado;
- **aplicativos que combinam** (sugestão).

"Montar o kit" não duplica: reaproveita blocos com o mesmo nome e não recria grade nem letreiro. Nada vai para as TVs até a pessoa colocar as mídias e publicar a grade. O perfil fica em `companies/{id}.profile` (só admin muda) e entra no prompt da Vera, que passa a dar exemplos do ramo. Com a empresa informada, "Contar qual é o seu negócio" é o primeiro dos 5 passos do acompanhamento.

**Menu essencial:** com o perfil escolhido, o menu lateral começa só com o que o ramo usa (o essencial mais os módulos do ramo, por exemplo Price e Leituras de QR na padaria). "Mostrar todos os módulos" abre o resto e fica lembrado por pessoa. Sem perfil, o menu continua completo.

**Um guia só:** do cadastro de conteúdo em diante, o cartão "Configure sua primeira tela" sai do início e quem conduz é o acompanhamento da Vera. O cartão volta se a pessoa dispensar a Vera ou passar das 10 primeiras entradas.

**Kit de venda** (console da Vetta › Kit de venda): por ramo, o que falar, as perguntas para o cliente, o que mostrar na demonstração e o que já vem pronto, com "Copiar roteiro para o WhatsApp".

## Testes

- `npm test`:
  - shared: 26 novos (saúde da tela, energia, dias e horários, QR, emergência, ferramentas da Vera);
  - worker: 6 do MCP e da tela parada.
- `npm run test:rules`: 4 novos (diagnóstico e uptime da TV, histórico da emergência, `qrLinks`, `aiTokens`).
- Cadastro com a Vera:
  - `vera-cadastro.test.js` (8): passos e janela das 10 entradas, modo acompanhamento nas instruções, situação do cadastro, cadastro da mídia anexada pelo id (observações, anunciante, validade), bloco novo e existente, grade nas telas da unidade com aviso de faixas cruzadas, permissão do visualizador;
  - regras: progresso do acompanhamento no próprio `users/{uid}` e observações da mídia pelo editor.
- Tutorial e perfil: `perfil.test.js` (8): todo ramo tem kit coerente, faixas ajustadas ao expediente, kit sem duplicar, tutoriais com alvo e texto do ramo, perfil como primeiro passo, `mostrar_na_tela` e o prompt com o ramo; regras: só admin muda `profile`. No navegador (demonstração), o tutorial foi percorrido de ponta a ponta: perfil e kit, blocos (abrir, adicionar, escolher, salvar) e grade (abrir, faixas, telas, publicar).

## O que não foi testado de verdade

- A Vera do cadastro com a IA real: o modo demonstração simula as respostas; as ferramentas e as regras foram testadas.
- A Vera com a IA de verdade: sem chave no ambiente de teste. A conversa e as ferramentas foram testadas com o roteiro da demonstração e com testes unitários.
- Conector MCP dentro do ChatGPT e do Claude: o protocolo foi testado chamando o servidor direto.
- Detecção de tela preta e imagem parada em TV box real, e a pausa do app quando outro app abre por cima (no Android isso depende do fabricante).
