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
