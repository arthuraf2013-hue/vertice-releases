/**
 * IA DOS SERVIDORES: um lugar só para falar com o modelo, no formato de mensagens que a Vera já usa
 * (blocos text, image, tool_use e tool_result). Provedores:
 *  - gemini (Google AI Studio, tem camada gratuita): GEMINI_API_KEY, GEMINI_MODEL, GEMINI_FAST_MODEL;
 *  - anthropic (pago): ANTHROPIC_API_KEY, AGENT_MODEL, AI_MODEL.
 * AI_PROVIDER escolhe; sem ele, usa o Gemini quando tem a chave do Gemini.
 *
 * O Gemini devolve uma "assinatura de pensamento" junto das chamadas de ferramenta: ela vai guardada
 * no próprio bloco (campo sig) e volta na próxima chamada, como o Gemini exige.
 */

export const GEMINI_DEFAULT_MODEL = 'gemini-flash-latest';
/** Textos curtos (nomes, estimativas, resumos): o modelo "lite" é o mais rápido da camada gratuita. */
export const GEMINI_DEFAULT_FAST_MODEL = 'gemini-flash-lite-latest';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Qual provedor e modelos este servidor usa. null = sem IA configurada. */
export function llmConfig(env = {}) {
  const want = String(env.AI_PROVIDER || '').toLowerCase();
  const gemini = env.GEMINI_API_KEY ? {
    provider: 'gemini', key: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL, fast: env.GEMINI_FAST_MODEL || env.GEMINI_MODEL || GEMINI_DEFAULT_FAST_MODEL,
  } : null;
  const anthropic = env.ANTHROPIC_API_KEY ? {
    provider: 'anthropic', key: env.ANTHROPIC_API_KEY,
    model: env.AGENT_MODEL || 'claude-sonnet-5-5', fast: env.AI_MODEL || 'claude-haiku-5-5',
  } : null;
  if (want === 'anthropic') return anthropic || gemini;
  if (want === 'gemini') return gemini || anthropic;
  return gemini || anthropic;
}

/* ---------------- Formato do Gemini ---------------- */

const KEEP = ['type', 'description', 'enum', 'items', 'properties', 'required', 'minimum', 'maximum', 'minItems', 'maxItems', 'nullable', 'format'];
const FORMATS = new Set(['date-time', 'enum']);

/** JSON Schema das ferramentas → o subconjunto que o Gemini aceita (sem pattern, const etc.). */
export function geminiSchema(s) {
  if (!s || typeof s !== 'object') return s;
  const out = {};
  for (const k of KEEP) {
    if (!(k in s)) continue;
    if (k === 'properties') out.properties = Object.fromEntries(Object.entries(s.properties).map(([n, v]) => [n, geminiSchema(v)]));
    else if (k === 'items') out.items = geminiSchema(s.items);
    else if (k === 'format') { if (FORMATS.has(s.format)) out.format = s.format; }
    else if (k === 'enum') out.enum = s.enum.map(String);
    else out[k] = s[k];
  }
  if (s.pattern && !out.description) out.description = `Formato: ${s.pattern}`;
  if (out.type === 'object' && out.properties && !Object.keys(out.properties).length) delete out.properties;
  if (Array.isArray(out.required) && out.properties) out.required = out.required.filter((r) => r in out.properties);
  return out;
}

const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => (b.type === 'text' ? b.text : '')).join('\n'));

/** Mensagens no formato da Vera → contents do Gemini. */
export function geminiContents(messages = []) {
  const names = new Map(); // id da chamada → nome da ferramenta
  const out = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content || []);
    const parts = [];
    for (const b of blocks) {
      if (b.type === 'text' && b.text) parts.push({ text: b.text, ...(b.sig ? { thoughtSignature: b.sig } : {}) });
      else if (b.type === 'image' && b.source?.type === 'base64') parts.push({ inlineData: { mimeType: b.source.media_type, data: b.source.data } });
      else if (b.type === 'tool_use') {
        names.set(b.id, { name: b.name, gid: b.gid });
        parts.push({ functionCall: { name: b.name, args: b.input || {}, ...(b.gid ? { id: b.gid } : {}) }, ...(b.sig ? { thoughtSignature: b.sig } : {}) });
      } else if (b.type === 'tool_result') {
        const call = names.get(b.tool_use_id) || { name: 'ferramenta' };
        const result = textOf(b.content);
        parts.push({ functionResponse: { name: call.name, ...(call.gid ? { id: call.gid } : {}), response: b.is_error ? { error: result } : { result } } });
      }
    }
    if (!parts.length) continue;
    // O Gemini não aceita duas falas seguidas do mesmo lado: junta.
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else out.push({ role, parts });
  }
  return out;
}

/** Pedido completo do Gemini. toolName = obriga a usar essa ferramenta. */
export function geminiRequest({ system = '', tools = [], messages = [], max = 1500, toolName = null, think = true } = {}) {
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: geminiContents(messages),
    ...(tools.length ? {
      tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: String(t.description || '').slice(0, 1200), parameters: geminiSchema(t.input_schema) })) }],
      toolConfig: { functionCallingConfig: toolName ? { mode: 'ANY', allowedFunctionNames: [toolName] } : { mode: 'AUTO' } },
    } : {}),
    // Os modelos novos pensam antes de responder, e pensar é o que mais demora. Texto curto: sem pensar.
    // Conversa com ferramentas: um pouco de pensamento (qualidade das chamadas), sem exagero.
    generationConfig: { maxOutputTokens: max + (think ? 1500 : 200), ...(think === true ? { thinkingConfig: { thinkingBudget: 512 } } : think === false ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
  };
}

/** Resposta do Gemini → blocos no formato da Vera. */
export function fromGemini(json, newId = () => `g${Math.random().toString(36).slice(2, 10)}`) {
  const cand = json?.candidates?.[0];
  const parts = cand?.content?.parts || [];
  const content = [];
  for (const p of parts) {
    if (p.thought) continue;
    if (p.functionCall) {
      content.push({ type: 'tool_use', id: newId(), name: p.functionCall.name, input: p.functionCall.args || {}, ...(p.functionCall.id ? { gid: p.functionCall.id } : {}), ...(p.thoughtSignature ? { sig: p.thoughtSignature } : {}) });
    } else if (typeof p.text === 'string' && p.text) {
      const prev = content[content.length - 1];
      if (prev?.type === 'text' && !p.thoughtSignature) prev.text += p.text;
      else content.push({ type: 'text', text: p.text, ...(p.thoughtSignature ? { sig: p.thoughtSignature } : {}) });
    }
  }
  const stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : cand?.finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn';
  return { content, stop_reason: stop, blocked: !cand && json?.promptFeedback?.blockReason ? json.promptFeedback.blockReason : null };
}

/* ---------------- Chamada ---------------- */

/**
 * Chama a IA configurada. → { content, stop_reason } no formato da Vera.
 * fast = modelo rápido (textos curtos, nomes, estimativas). toolName = obriga essa ferramenta.
 */
export async function callLLM({ env = {}, doFetch = fetch, system = '', tools = [], messages, max = 1500, fast = false, toolName = null, model = null }) {
  const cfg = llmConfig(env);
  if (!cfg) throw Object.assign(new Error('A IA não está configurada neste servidor.'), { code: 'NO_AI' });
  const useModel = model || (fast ? cfg.fast : cfg.model);
  if (cfg.provider === 'gemini') {
    const call = (think) => doFetch(`${GEMINI_URL}/${encodeURIComponent(useModel)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify(geminiRequest({ system, tools, messages, max, toolName, think })),
    });
    let r = await call(fast && !tools.length ? false : true);
    // Alguns modelos não aceitam limitar o pensamento (400): repete como antes, sem o limite.
    if (r.status === 400) {
      const first = await r.clone().text().catch(() => '');
      if (/think/i.test(first)) r = await call(null);
    }
    if (!r.ok) {
      const detail = await r.text().catch(() => '');
      throw Object.assign(new Error(`Gemini respondeu ${r.status}: ${detail.slice(0, 200)}`), { status: r.status });
    }
    const out = fromGemini(await r.json());
    if (out.blocked) throw Object.assign(new Error(`Gemini recusou o pedido (${out.blocked}).`), { status: 400 });
    return out;
  }
  const r = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: useModel, max_tokens: max, ...(system ? { system } : {}), ...(tools.length ? { tools } : {}),
      ...(toolName ? { tool_choice: { type: 'tool', name: toolName } } : {}),
      // Campos do Gemini (sig, gid) não vão para a Anthropic.
      messages: messages.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map(({ sig, gid, ...b }) => b) } : m)),
    }),
  });
  if (!r.ok) {
    const detail = await r.text().catch(() => '');
    throw Object.assign(new Error(`Anthropic respondeu ${r.status}: ${detail.slice(0, 200)}`), { status: r.status });
  }
  const j = await r.json();
  return { content: j.content || [], stop_reason: j.stop_reason };
}

/** Texto da resposta (junta os blocos de texto). */
export const llmText = (out) => (out?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
