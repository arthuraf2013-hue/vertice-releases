# Planos, equipe da Vetta e contas vinculadas

## Papéis na Vetta (`platformAdmins/{uid}.role`)
| Papel | O que faz |
|---|---|
| **master** (documento sem `role`, o do Arthur; existe um só) | Tudo: configurações da plataforma, servidores, Vera no WhatsApp, os outros administradores, mais tudo do adm. |
| **adm** | Clientes, planos, catálogo, financeiro, loja e Revendas. Convida e cuida de comercial e revenda; não mexe em configurações, servidores nem em outros adm. |
| **comercial** | Cria clientes, define o plano de cada um e acompanha os clientes que vendeu. Vê Clientes, Licenças, Kit de venda e Audiência. |
| **revenda** | Console próprio ("Meus clientes"): só os clientes dela (`companies.resellerId`), cria, define plano e situação dentro das licenças contratadas. Não vê o resto da Vetta. |

As regras do Firestore garantem isso:
- `platform/*`, `platformServers` e `platformConfig`: só o master. O adm pode mudar apenas `platform/settings.plans`, que é o catálogo.
- Equipe e convites: o master dá adm, comercial e revenda; o adm dá só comercial e revenda. Ninguém vira master pelo painel nem mexe no próprio acesso.
- Empresas:
  - master, adm e comercial veem e mudam todas;
  - a revenda lê e muda só as que têm o `resellerId` dela;
  - a revenda cria clientes com o `resellerId` dela e convida o dono só desses.

## Revendas (aba do console, master e adm)
- Mostra as revendas com as licenças contratadas (licença = 1 tela, editável), as licenças em uso nos clientes, a quantidade de clientes e quanto cada revenda cobra deles por mês.
- **Nova revenda**: convite por e-mail já com as licenças. A revenda entra com aquele e-mail e cai direto no console dela.
- A revenda não consegue criar um cliente nem mudar um plano que passe das licenças livres.

## Convidar alguém para a equipe
Console › **Equipe** › Convidar pessoa (nome, e-mail, papel). Grava `platformInvites/{email}`. A pessoa entra no painel com aquele e-mail (criando a conta, se não tiver); o painel cria `platformAdmins/{uid}` com o papel do convite e apaga o convite. O adm muda o papel ou tira o acesso dos outros, nunca o próprio.

## Catálogo de planos
Console › **Planos** (só adm): nome, telas, armazenamento, preço sugerido e se está à venda; dá para criar planos novos. Fica em `platform/settings.plans` por cima do padrão (`PLANS`: Start R$ 89, Pro R$ 299, Rede R$ 1.290). Quem já tem plano mantém telas e mensalidade.

## Definir o plano de um cliente
- Console › Clientes › ficha ou Novo cliente: cartões dos planos; telas, armazenamento e mensalidade vêm do plano e podem ser personalizados só para aquele cliente (aparece "Personalizado para este cliente").
- Dentro do painel do cliente (Empresa › Plano), a equipe da Vetta vê o quadro tracejado **Definir o plano desta empresa** (plano, limites, situação e vencimento). O cliente não vê esse quadro.

## Contas vinculadas
Todo cliente criado pela equipe leva `soldBy: { uid, name }` (quem vendeu). Clientes mostra a coluna **Vendido por** e o filtro **Meus clientes** (padrão para o comercial); a Equipe mostra quantos clientes e quanto de mensalidade cada pessoa vendeu. O adm pode trocar o vendedor na ficha.

## Demonstração
`?vetta` abre o console como adm; `?vetta=comercial` como comercial.

## Primeiro adm
Se a conta do Arthur ainda não tiver `platformAdmins/{uid}`, crie à mão no console do Firebase (Firestore › platformAdmins › documento com o UID dele, campo `role: "adm"`). Depois disso, o resto da equipe entra por convite.
