# Vera no WhatsApp

A mesma Vera do painel, por mensagem: a pessoa manda foto ou vídeo ("adicione às telas Parrilha Grill e Parrilha Grill 2"), pergunta o que está no ar e pede mudanças. A Vera usa o papel da pessoa na empresa e confirma as ações ("Responda 1 para confirmar ou 2 para cancelar").

## Como liga
1. **Servidor (Vetta).** No `alertas.env`:
   - `WHATSAPP_PROVIDER`: `evolution`, `zapi` ou `uazapi`, com as chaves do provedor (veja `servers/worker/.env.example`);
   - `GEMINI_API_KEY` (ou `ANTHROPIC_API_KEY`): o instalador copia a do servidor de mídias;
   - `VERA_WA_SECRET`, `INTERNAL_TOKEN` e `MEDIA_INTERNAL_URL`: o instalador gera;
   - o `INTERNAL_TOKEN` também vai para o `midias.env`.
2. **Webhook.** Console › Configurações mostra o caminho (`/v1/whatsapp/{segredo}`). No provedor, cadastre `https://SEU-DOMINIO/v1/whatsapp/{segredo}` para mensagens recebidas.
   - Na Evolution, ligue o envio da mídia em base64 no webhook; se não ligar, o servidor busca a mídia sozinho.
   - O Caddy repassa `/v1/whatsapp/*` para a porta 8790 e bloqueia `/v1/internal/*`.
3. **Número da Vera.** Console › Configurações › WhatsApp da Vera (só o master).
4. **Empresa.** Empresa › Assistente de IA › Vera no WhatsApp (administrador). Liga a Vera para a empresa e permite receber fotos e vídeos.
5. **Cada pessoa.** No nome dela (canto de cima), abre Meu perfil e WhatsApp › Ligar meu WhatsApp.
   - O painel mostra `VERA 123456`, um código que vale 15 minutos.
   - A pessoa manda esse código do próprio celular para a Vera.
   - O servidor grava o número em `members/{uid}.whatsapp` e no índice `veraPhones/{número}`.
   - Para parar, ela desliga ali mesmo. Só o servidor muda o número; a pessoa só liga e desliga.

## O que acontece em cada mensagem
- O servidor confere tudo de novo antes de responder:
  - a pessoa continua na empresa e o número dela confere;
  - a Vera está ligada para a empresa;
  - a assinatura está em dia;
  - a empresa não passou do limite diário (`AGENT_DAILY_LIMIT`).
- Se a pessoa está em mais de uma empresa, a Vera pergunta com qual quer falar. Para mudar depois, ela manda "trocar empresa".
- **Foto ou vídeo** (editor ou acima, com a permissão Conteúdo ligada):
  - vai para Conteúdo › Mídias, até 64 MB, dentro do espaço do plano;
  - ganha um nome claro: a IA olha a imagem e a legenda, por exemplo "Promo Parrilha Domingo";
  - em seguida a Vera usa `midia_nas_telas`.
- **`midia_nas_telas`** (ferramenta nova, também no chat do painel e no MCP) põe a mídia no bloco que as telas já passam:
  - mais de um bloco: devolve a lista numerada e a pessoa responde com o número;
  - telas sem grade: a Vera oferece programar direto com `programar_midia`.
- **Ações:** o resumo vai para a pessoa. "1", "sim" ou "pode" executa; "2" ou "não" cancela; qualquer outra coisa cancela e segue a conversa. Cada ação fica na Atividade da empresa como "Vera no WhatsApp".
- **Conversa:** guardada em `veraWhatsapp/{número}` (últimas 24 mensagens), só o servidor lê.

## Segurança
- O webhook tem um caminho secreto, comparado em tempo constante.
- O upload interno só aceita o token, vindo do próprio servidor, sem proxy na frente.
- O número da pessoa é provado pelo código enviado do celular dela.
- As ações respeitam o papel da pessoa e os grupos liberados pela empresa, como no painel.
