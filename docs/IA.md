# IA do Vértice: Gemini (grátis) ou Claude (pago)

A Vera (chat do painel e WhatsApp), os textos do Estúdio, o quiz, a ajuda da Academia, a estimativa de audiência e os nomes das mídias recebidas pelo WhatsApp passam todos por `packages/shared/src/llm.js`.

## Configuração (midias.env e alertas.env)
| Chave | O que é |
|---|---|
| `GEMINI_API_KEY` | Chave do Google AI Studio (aistudio.google.com › Get API key). Tem camada gratuita. |
| `GEMINI_MODEL` | Modelo. O padrão `gemini-flash-latest` sempre aponta para o Flash mais novo, então não para quando o Google desliga um modelo antigo. |
| `GEMINI_FAST_MODEL` | Opcional: modelo dos textos curtos, por exemplo um Flash-Lite. Vazio usa o `GEMINI_MODEL`. |
| `AI_PROVIDER` | `gemini` ou `anthropic`. Vazio usa o Gemini quando tem a chave dele. |
| `ANTHROPIC_API_KEY`, `AGENT_MODEL`, `AI_MODEL` | Opcional e pago: Claude no lugar do Gemini. |

No Vértice Servidor (.exe), a chave vai em Configuração › IA › Chave do Gemini e o instalador grava nos dois serviços.

## Como funciona
- O painel e a Vera continuam no mesmo formato de mensagens. O `llm.js` converte para o Gemini, que usa `systemInstruction`, `contents` e `functionDeclarations`, e converte a resposta de volta.
- Os esquemas das ferramentas são simplificados para o que o Gemini aceita (sai o `pattern`).
- A "assinatura de pensamento" que o Gemini manda junto das chamadas de ferramenta fica guardada no bloco (`sig`) e volta na próxima chamada, como ele exige. Se o provedor for o Claude, esses campos são tirados antes do envio.
- O limite de saída tem uma folga de 6.000 tokens, porque o pensamento dos modelos novos conta nesse limite.
- Os limites por empresa e por dia continuam os mesmos (`AGENT_DAILY_LIMIT`, `AI_DAILY_LIMIT`). Quando o Gemini responde 429 (limite gratuito atingido), a Vera avisa para tentar de novo em um minuto.

## Cuidados da camada gratuita
- O limite por minuto e por dia é por projeto do Google. Muitos clientes usando a Vera ao mesmo tempo podem bater nele; aí basta ligar o faturamento no AI Studio, que a mesma chave passa para os limites pagos.
- Na camada gratuita o Google pode usar o que é enviado para melhorar os produtos dele. Na camada paga, não.

## Chave criada no painel (como no GerenciaAI)
- **Empresa › Assistente de IA › Chave da IA (Gemini, grátis)**, para administradores:
  - "Abrir o Google AI Studio" leva à página oficial (aistudio.google.com/apikey), onde a pessoa cria a chave;
  - ela cola a chave no painel e clica em "Testar e salvar";
  - o servidor de mídias testa a chave no Gemini antes de guardar.
- **Console da Vetta › Configurações › Chave geral da IA**, só para o master: vale para as empresas que não criaram a própria chave.
- Onde a chave fica:
  - num arquivo do servidor por empresa, em `AI_KEYS_DIR` (padrão: pasta das mídias + `/.ia`, com permissão só do serviço);
  - nunca no Firestore nem no painel;
  - a Vera no WhatsApp lê do mesmo lugar.
- Rotas do servidor de mídias:
  - `GET /v1/ai/{empresa}/chave` diz de onde vem a chave (empresa, Vetta ou servidor) e mostra os 4 últimos caracteres;
  - `PUT` testa a chave e guarda;
  - `DELETE` apaga a chave;
  - `{empresa}` = `_vetta` é a chave geral.
- Ordem de uso: chave da empresa > chave da Vetta > `.env` do servidor.
