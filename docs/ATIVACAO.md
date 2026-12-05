# Caminho até 100% e "Onde a mídia passa"

## Caminho até 100% (início do painel)

Cartão no início, depois da primeira tela pareada: o que falta para a conta ficar completa, por frente, com o próximo passo em destaque (`activationPlan` em `packages/shared/src/ativacao.js`, cartão em `apps/panel/src/ui/ActivationCard.jsx`).

| Frente | Passos |
|---|---|
| Telas | parear a primeira tela; ter uma tela no ar nas últimas 24 h; informar o horário de funcionamento |
| Conteúdo | contar qual é o negócio; enviar as mídias; colocar as mídias nos blocos; ligar uma grade a todas as telas; fazer toda mídia chegar a uma tela |
| Avisos e destaque | receber aviso quando uma TV parar; ligar um letreiro ou a logo por cima |

- O próximo passo tem **"Me mostre na tela"** (o tutorial da Vera) quando existe tutorial para ele; os outros têm **"Fazer agora"**, que abre a página certa.
- "Ver todos" abre a lista completa por frente; o cartão some quando tudo está feito e pode ser escondido (fica lembrado por pessoa).

## Onde a mídia passa (Mídias)

No Vértice a mídia passa numa TV quando está num **bloco** que uma **grade publicada** usa, e a grade vale para a tela, direto pela tela ou por um grupo. **O grupo é opcional:** dá para escolher as telas uma a uma, ou usar um grupo (ou uma unidade) para replicar em várias de uma vez.

- **Logo depois de enviar**, o painel abre "Onde a mídia passa" com as mídias que acabaram de subir.
- **Em cada mídia**, o rodapé mostra "Passa em N telas", "Bloco sem tela" ou "Não passa ainda" (em laranja); clicar abre o mesmo quadro. Com várias selecionadas, o botão "Onde passa" vale para todas.
- **Filtro** "Não passam em nenhuma tela (N)" em Mídias, também aberto pelo passo do Caminho até 100%.
- **O quadro:**
  1. *Em quais telas:* todas, unidades, grupos ou telas avulsas.
  2. *Em qual bloco:* os blocos que as grades dessas telas usam, com "Chega em X de Y telas" e o nome da grade. Pode marcar mais de um. Desmarcar tira a mídia do bloco.
  - Telas sem grade publicada aparecem num aviso, com "Me mostre como" (tutorial da grade).
  - "Outros blocos" lista os que não chegam nessas telas.
  - O rodapé diz em quantas das telas escolhidas a mídia vai passar, ou avisa que, sem bloco, ela não passa.
- Ao salvar, os blocos mudam e as telas recebem a mudança na hora (manifesto refeito).

Testes: `ativacao.test.js` (telas escolhidas direto, por grupo e unidade; blocos que chegam e telas sem grade; onde a mídia passa; entrar e sair de blocos; plano com próximo passo).

## Grupo de telas opcional (Telas › Grupos)

O grupo é opcional em tudo: grades, sobreposições, tarefas e "Onde a mídia passa" aceitam telas avulsas. Quando usado, o grupo serve para replicar sem escolher tela por tela:

- **Telas do grupo:** marcadas no próprio grupo (não precisa abrir cada tela).
- **Conteúdo:** grades, layouts, sobreposições e tarefas publicadas para o grupo valem para todas as telas dele, ao vivo.
- **Configuração da tela modelo** (opcional): escolha uma tela do grupo como modelo e o que replicar (posição na TV, horário, player na frente, som ambiente, painel de pedidos, ajustes por mídia). Ao salvar, as outras telas do grupo ficam iguais ao modelo nisso. Quem entrar no grupo depois recebe a mesma configuração ao salvar a tela.
- A tabela de grupos mostra o que cada um replica. Código: `GROUP_ASPECTS`, `groupTemplatePatch` e `groupSaveOps` em `packages/shared/src/clone.js`.

## Atualização do app sem confirmação (Android)

O conteúdo do player (telas, apps, correções) sempre atualiza sozinho, sem perguntar nada.
O APK (a parte nativa) depende do Android:

- **Android 12 ou mais novo:** a partir da versão 0.3.43 o player tem a permissão
  `UPDATE_PACKAGES_WITHOUT_USER_ACTION`. A atualização que instala essa versão ainda pede um toque
  em "Atualizar" (o app antigo não tinha a permissão). Depois disso, as próximas atualizações
  entram sozinhas.
- **Android 11 ou mais antigo (comum em TV box):** o Android só deixa instalar sem perguntar se o
  player for o "dono do aparelho". Faz-se uma vez, com o aparelho ligado no computador por cabo ou
  na rede (ADB) e **sem contas Google cadastradas** nele:

  ```
  adb shell dpm set-device-owner br.com.vettasistemas.vertice.player/.AdminReceiver
  ```

  Se responder "Success", todas as atualizações do APK passam a ser silenciosas, em qualquer versão.

Em Telas › abrir a TV › Controle remoto › diagnóstico, a linha "Atualiza sozinho" mostra se aquela
TV já instala sem perguntar. O botão "Atualizar agora" do painel não abre mais a tela "Atualizar?"
na TV; o do menu do operador, na própria TV, ainda abre (para quando alguém está lá para tocar).

## Player como tela inicial, abrindo ao ligar e voltando para a frente (Android)

No menu do operador da TV › **Tela inicial (launcher)**:

1. **Usar o Vértice como tela inicial**: o Android pergunta a tela inicial; escolha *Vértice Player* e **Sempre**.
   Assim o ligar da TV Box e o botão início caem direto no player.
2. **Liberar sobrepor**: ative *Permitir sobrepor a outros apps*. Sem isso, desde o Android 10, o
   player não consegue voltar sozinho para a frente ("Manter o player na frente") nem abrir ao ligar
   quando não é a tela inicial.

Algumas TV Box (principalmente Google TV) não deixam fazer isso pela tela. Aí, uma vez pelo ADB:

```
adb shell dpm set-device-owner br.com.vettasistemas.vertice.player/.AdminReceiver
```

Como dono do dispositivo o player fica fixo como tela inicial, abre ao ligar, volta sozinho e se
atualiza sem confirmação. Só funciona em aparelho sem conta Google adicionada; com conta, use:

```
adb shell cmd package set-home-activity br.com.vettasistemas.vertice.player/.HomeLauncher
adb shell appops set br.com.vettasistemas.vertice.player SYSTEM_ALERT_WINDOW allow
```

O painel mostra em Telas › (tela) se o aparelho já está com tela inicial, sobrepor ou dono do dispositivo.


### Google TV / Android TV

Nessas TVs a tela inicial do sistema não pode ser trocada por nenhum app (sem ADB), e a TV quase
nunca "liga" de verdade: ela sai do modo de espera e mostra a tela inicial da Google. O player se
adapta sozinho, sem comando nenhum: a tela de permissões nem pede "Tela inicial", e com
**Sobrepor a outros apps** liberado o player abre quando a TV liga **e** quando sai do modo de espera
(serviço "Player ativo"). Com "Manter o player na frente" ligado no painel, volta também quando
alguém aperta o botão início.

## Tela em veículo: localização em tempo real

Telas › (tela) › **Localização em tempo real**: ligue "Tela em veículo" e escolha de quanto em quanto
tempo a posição atualiza (10, 15, 30 s ou 1 min). Na TV/tablet, a tela de permissões pede
**Localização** e **GPS ligado**. O painel mostra a situação (em rota com a velocidade, parado,
sem posição recente, GPS desligado) e o **Mapa de telas** mostra os veículos ao vivo, com o trajeto
do dia e os quilômetros rodados. Posição em `screens/{id}/live/position`; trajeto em
`tracks/{tela}_{data}` (até 3.000 pontos, um a cada 40 m ou 2 min).
