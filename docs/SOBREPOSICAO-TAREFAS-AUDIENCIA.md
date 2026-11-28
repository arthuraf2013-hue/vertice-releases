# Sobreposição de tela, tarefas agendadas, player na frente, cópia de configuração e audiência

## Sobreposição de tela (Conteúdo › Sobreposição)

Camadas que ficam por cima de tudo que a TV mostra, sem mexer nas playlists. Valem para qualquer programação, layout ou video wall.

**Tipos:**
- **letreiro correndo:** faixa no alto ou embaixo;
- **aviso fixo**;
- **logo ou imagem**;
- **relógio**.

**Ajustes de cada camada:**
- posição, tamanho, cores, opacidade e velocidade;
- dias, horário (pode virar a meia-noite) e validade;
- onde vale: todas as telas, unidades, grupos ou telas.

**Como chega na TV:**
- A camada vai no manifesto da tela.
- O player desenha um HTML só (`overlayHtml`), com as regras de horário dentro dele. Por isso a camada some sozinha no fim do período.
- A prévia do painel usa o mesmo HTML.
- A logo entra no cache da TV.
- O alerta de emergência fica sempre por cima.

**Por cima de outros apps (Android):**
- Quando uma tarefa agendada abre a TV normal ou um app, a sobreposição aparece por cima dele numa janela que não pega toque nem foco (`OverlayWindow.java`).
- Precisa de "Sobrepor a outros apps" liberado no aparelho.
- Cada camada pode desligar isso em "Também por cima de outros apps".

## Tarefas agendadas (Operação › Tarefas agendadas)

O player como tela inicial da TV Box troca sozinho entre a programação e o resto da TV. Há três tipos de tarefa:

| Tarefa | O que faz |
|---|---|
| Alternar player e TV | Fora do expediente da tela (ou num período fixo) vai para a tela normal da TV ou para um app. No horário, volta ao player. |
| Abrir app em horário | Abre um app (ex.: YouTube no jogo de domingo das 16h às 18h) e volta ao player no fim. |
| Manutenção | Reiniciar o player, limpar o cache ou procurar atualização em horário marcado. |

**Expediente da tela:** a tela segue o horário do cliente (o da unidade, se ligado, senão o da empresa) ou um **horário individual** (Telas › tela › Horário desta tela). Vale também para escurecer fora do expediente. A página de tarefas mostra de onde vem o horário de cada tela.

**Na TV:**
- O player calcula os eventos das próximas 48 h (`taskEvents`) e entrega ao Android.
- `TaskScheduler.java` vira cada evento em alarme, que dispara mesmo com outro app na frente ou com o player fechado. Os alarmes são refeitos quando o aparelho liga.
- Se a TV liga no meio de um período da TV ou do app, ela vai para lá uma vez (`handoffNow`). Se a pessoa voltar ao player, ela não insiste.
- A TV manda a lista de apps instalados. O painel oferece essa lista mais os apps comuns, ou o nome do pacote.
- A TV avisa os períodos fora do player (`away`). Nesses períodos, o serviço de alertas não avisa "tela fora do ar" nem "tela parada".
- No Windows e no navegador, só a manutenção funciona.

**Requisitos:**
- player Android 0.3.9 ou mais novo (APK novo: o código nativo mudou);
- "Sobrepor a outros apps" liberado no aparelho;
- no Android 12 ou mais novo, a hora exata depende de "Alarmes e lembretes" (sem ela, o alarme pode atrasar alguns minutos).

## Copiar a configuração de outra tela (Telas › tela)

"Copiar de" outra tela:
- **mantém** o nome, o código, o pareamento e a unidade (a unidade é opcional);
- **puxa** os grupos, as grades, os layouts, as sobreposições e as tarefas publicados direto para a tela, a posição na TV, os ajustes por mídia, o som ambiente, o painel de pedidos e o horário.

O que só a tela de destino tinha sai, porque ela fica igual à origem. A confirmação mostra o resumo antes. Código: `clonePlan` em `packages/shared/src/clone.js`.

## Audiência (Comercial › Audiência)

**O que mostra para cada tela:**
- passantes e clientes por dia;
- quantos veem a tela;
- perfil do público (classe A/B, C, D/E, idade);
- leituras do QR nos últimos 30 dias;
- preço sugerido de uma inserção por mês e o valor da tela.

**De onde vêm os números** (endpoint `POST /v1/audiencia/{empresa}` do servidor de mídias):
1. **OpenStreetMap (Overpass):** ao redor da unidade, conta comércios, comida, pontos de ônibus, estações, escolas, escritórios, saúde e bancos, e acha o tipo da rua (avenida, calçadão, rua residencial).
2. **Nominatim:** cidade e estado. **IBGE:** população do município (Censo 2022, tabela 4709). Cada parte pode faltar; a estimativa segue sem ela e mostra o aviso.
3. **IA:** lê esse retrato e devolve passantes, clientes, perfil, faixa de idade, público e anunciantes que combinam, com a confiança. A resposta é saída estruturada e os números são limitados.
4. **Modelo base** (sem IA e sem rede, em `audience.js`): pesa o tipo da rua e o entorno pelo tamanho da cidade. O resultado da IA entra misturado pela confiança declarada: baixa 30%, média 50%, alta 70%.

O fluxo informado pelo cliente (Empresa › Unidades › Pessoas por dia) vale mais que qualquer estimativa.

**Quem vê a tela** depende de onde ela está (Telas › tela › Audiência):

| Posição | Público e atenção |
|---|---|
| Caixa ou balcão (fila) | Clientes, 70% olham, cerca de 2 min |
| Sala de espera | Clientes, 80%, cerca de 10 min |
| Salão ou corredor | Clientes, 40% |
| Entrada | Clientes, 45% |
| Vitrine para a rua | 20% dos passantes + parte dos clientes |
| Fachada ou área externa | 30% dos passantes |

**Preço:**
1. Exibições vistas de um anúncio no mês = espectadores × dias abertos × chance de a inserção passar enquanto a pessoa olha (permanência + inserção ÷ volta da programação).
2. Preço da inserção = exibições ÷ 1000 × CPM.
3. O CPM base (padrão R$ 12, em "Preço por mil") é ajustado:
   - pelo perfil (A/B vale mais);
   - pelo tipo de comércio (clínica, academia e shopping valem mais);
   - pela posição (sala de espera vale mais, fachada menos).
4. Valor da tela = preço × inserções à venda (pela parte da volta que vai para anunciantes, padrão 50%).

O painel sugere uma faixa de ±20% para negociar.

**Resumo e rede:**
- Ao estimar, o painel grava o resumo na tela (`screens/{id}.audience`).
- O console da Vetta tem a aba **Audiência da rede**: todas as telas dos clientes com espectadores, perfil, CPM e valor, com filtro por cliente, cidade e comércio, e o valor de uma inserção em todas.
- O painel da revenda não está neste repositório. Quando entrar, a mesma lista filtrada pelos clientes dela vale para a revenda.

**Limites e cuidados:**
- É estimativa. Mostre ao anunciante como "audiência estimada" e use as leituras do QR como prova de engajamento.
- O servidor guarda o entorno de cada ponto por 7 dias (não consulta o OpenStreetMap de novo à toa) e limita a 200 estimativas por dia por empresa (`AUDIENCE_DAILY_LIMIT`).
- Overpass e Nominatim são serviços públicos com limite de uso. Para muitas telas, use `OVERPASS_URL` com um servidor próprio ou pago.
- Sem `ANTHROPIC_API_KEY` no servidor de mídias, fica só o modelo base.

## Manter o player na frente e tela inicial padrão (Telas › tela)

**Manter o player na frente** é uma configuração de cada tela, ligada e desligada **só pelo painel**: na TV não tem botão para desligar. Ligada, se alguém apertar o botão de início do controle, abrir outro app ou minimizar, o player volta sozinho depois do tempo escolhido (10 s, 30 s, 1, 2 ou 5 min).

- **Android:** um alarme reabre o player quando ele sai da frente (`StayFront.java`). Precisa de "Sobrepor a outros apps" liberado no aparelho; o painel avisa quando falta.
- **Windows:** se a janela for minimizada, escondida ou perder o foco, volta por cima em N segundos.
- **Exceções:**
  - as tarefas agendadas (TV ou app em horário) continuam tirando o player da frente de propósito;
  - abrir as configurações do aparelho pelo menu do operador (Wi-Fi, data) ou instalar uma atualização dá 15 minutos livres;
  - "Abrir outra tela inicial" e "Fechar o player" não pausam: com a opção ligada, o player volta.
- Vai no manifesto (`stayFront: { on, sec }`) e é copiado junto com a configuração da tela. A TV não consegue mudar o campo (regras).
- Precisa do player 0.3.10 (APK 0.3.10 no Android; o conteúdo novo num APK antigo só ignora a opção).

**Tela inicial padrão (launcher)**, no menu do operador do player:
- **Android:** mostra se o Vértice é a tela inicial. O botão "Usar o Vértice como tela inicial" faz o pedido do jeito de cada versão:
  - Android 10 ou mais novo: o pedido oficial de app de início;
  - mais antigo, ou TV Box sem esse pedido: a tela "Tela inicial" das configurações;
  - sem ela: um "Abrir com" de tela inicial (escolha Vértice Player › Sempre).
- **Windows:** mostra se o player abre junto com o Windows e religa com um botão.
- O aparelho informa no sinal de vida (`home`) e o painel mostra na tela: "O Vértice é a tela inicial" ou qual é a atual.

## Testes

- `packages/shared/src/operacao.test.js` (24): sobreposição, horário, tarefas, períodos fora do player, player na frente, cópia, audiência, leitura do OpenStreetMap, QR por tela.
- Regras do Firestore: sobreposição (editor), tarefas (admin), audiência e preço (admin), sinal da TV com `away`, `apps` (listas curtas) e `home`; a TV não muda o `stayFront`.
- Servidor de mídias: endpoint de audiência com um Overpass simulado (403, 400, entorno contado).
- Serviço de alertas: tela fora do player de propósito não gera aviso de queda.
- Android: o Java compila e o manifesto é válido (`compileDebugJavaWithJavac` e `processDebugMainManifest`).

**Falta testar de verdade:**
- alarmes, troca de app, sobreposição, player na frente e o pedido de tela inicial numa TV Box real (Android 7 a 14);
- o player na frente no Windows (o Windows pode limitar a volta do foco);
- a estimativa contra o OpenStreetMap, o IBGE e a IA reais.
