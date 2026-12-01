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

export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';
export const GROQ_DEFAULT_FAST_MODEL = 'openai/gpt-oss-20b';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/**
 * Provedores disponíveis, na ordem em que são tentados. Sem AI_PROVIDER: Groq (o mais rápido, grátis),
 * depois Gemini (grátis, limite maior), depois Anthropic (pago). AI_PROVIDER escolhe quem vai primeiro.
 */
export function llmChain(env = {}) {
  const groq = env.GROQ_API_KEY ? {
    provider: 'groq', key: env.GROQ_API_KEY,
    model: env.GROQ_MODEL || GROQ_DEFAULT_MODEL, fast: env.GROQ_FAST_MODEL || env.GROQ_MODEL || GROQ_DEFAULT_FAST_MODEL,
  } : null;
  const gemini = env.GEMINI_API_KEY ? {
    provider: 'gemini', key: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL, fast: env.GEMINI_FAST_MODEL || env.GEMINI_MODEL || GEMINI_DEFAULT_FAST_MODEL,
  } : null;
  const anthropic = env.ANTHROPIC_API_KEY ? {
    provider: 'anthropic', key: env.ANTHROPIC_API_KEY,
    model: env.AGENT_MODEL || 'claude-sonnet-5-5', fast: env.AI_MODEL || 'claude-haiku-5-5',
  } : null;
  const all = { groq, gemini, anthropic };
  const want = String(env.AI_PROVIDER || '').toLowerCase();
  const order = ['groq', 'gemini', 'anthropic'];
  if (all[want]) order.splice(order.indexOf(want), 1), order.unshift(want);
  return order.map((k) => all[k]).filter(Boolean);
}

/** Qual provedor e modelos este servidor usa primeiro. null = sem IA configurada. */
export const llmConfig = (env = {}) => llmChain(env)[0] || null;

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

/* ---------------- Formato OpenAI (Groq) ---------------- */

const hasImages = (messages = []) => messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'image'));

/** Mensagens no formato da Vera → mensagens do chat completions (Groq). */
export function openaiMessages(messages = [], system = '') {
  const out = system ? [{ role: 'system', content: system }] : [];
  for (const m of messages) {
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
    const blocks = m.content || [];
    if (m.role === 'assistant') {
      const text = textOf(blocks);
      const calls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }));
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      // Resultados das ferramentas vêm logo depois da chamada; o texto da pessoa, depois deles.
      for (const b of blocks) if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: textOf(b.content) || (b.is_error ? 'Erro.' : 'ok') });
      const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

export function openaiRequest({ system = '', tools = [], messages = [], max = 1500, toolName = null, fast = false, model, stream = false } = {}) {
  return {
    model,
    messages: openaiMessages(messages, system),
    max_completion_tokens: max + 1500,
    // Os modelos gpt-oss pensam; "low" mantém as chamadas de ferramenta boas sem esperar à toa.
    reasoning_effort: 'low',
    ...(stream ? { stream: true } : {}),
    ...(tools.length ? {
      tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: String(t.description || '').slice(0, 1200), parameters: t.input_schema } })),
      tool_choice: toolName ? { type: 'function', function: { name: toolName } } : 'auto',
    } : {}),
  };
}

/** Resposta do chat completions → blocos no formato da Vera. */
export function fromOpenAI(json) {
  const ch = json?.choices?.[0];
  const msg = ch?.message || {};
  const content = [];
  if (typeof msg.content === 'string' && msg.content) content.push({ type: 'text', text: msg.content });
  for (const c of msg.tool_calls || []) {
    let input = {};
    try { input = JSON.parse(c.function?.arguments || '{}'); } catch { /* argumentos quebrados: ferramenta sem dados */ }
    content.push({ type: 'tool_use', id: c.id, name: c.function?.name, input });
  }
  const stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : ch?.finish_reason === 'length' ? 'max_tokens' : 'end_turn';
  return { content, stop_reason: stop };
}

/** Linhas "data: …" de uma resposta em fluxo (SSE). */
async function* sseData(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) { const d = line.slice(5).trim(); if (d && d !== '[DONE]') yield d; }
    }
  }
  const rest = buf.trim();
  if (rest.startsWith('data:')) { const d = rest.slice(5).trim(); if (d && d !== '[DONE]') yield d; }
}

/** Lê o fluxo do Groq: manda cada pedaço de texto para onText e devolve a resposta inteira. */
async function readOpenAIStream(res, onText) {
  let text = '';
  let finish = null;
  const calls = [];
  for await (const d of sseData(res)) {
    let j; try { j = JSON.parse(d); } catch { continue; }
    const ch = j.choices?.[0];
    if (!ch) continue;
    const delta = ch.delta || {};
    if (delta.content) { text += delta.content; onText(delta.content); }
    for (const t of delta.tool_calls || []) {
      const c = (calls[t.index ?? 0] ||= { id: '', function: { name: '', arguments: '' } });
      if (t.id) c.id = t.id;
      if (t.function?.name) c.function.name += t.function.name;
      if (t.function?.arguments) c.function.arguments += t.function.arguments;
    }
    if (ch.finish_reason) finish = ch.finish_reason;
  }
  return fromOpenAI({ choices: [{ message: { content: text, tool_calls: calls.filter(Boolean) }, finish_reason: finish }] });
}

/** Lê o fluxo do Gemini (streamGenerateContent?alt=sse), juntando as partes. */
async function readGeminiStream(res, onText) {
  const parts = [];
  let finishReason; let blocked = null;
  for await (const d of sseData(res)) {
    let j; try { j = JSON.parse(d); } catch { continue; }
    const cand = j.candidates?.[0];
    if (!cand && j.promptFeedback?.blockReason) blocked = j.promptFeedback;
    for (const p of cand?.content?.parts || []) {
      parts.push(p);
      if (!p.thought && typeof p.text === 'string' && p.text) onText(p.text);
    }
    if (cand?.finishReason) finishReason = cand.finishReason;
  }
  return fromGemini({ candidates: parts.length || finishReason ? [{ content: { parts }, finishReason }] : [], promptFeedback: blocked || undefined });
}

/* ---------------- Chamada ---------------- */

const httpError = async (name, r) => {
  const detail = await r.text().catch(() => '');
  return Object.assign(new Error(`${name} respondeu ${r.status}: ${detail.slice(0, 200)}`), { status: r.status });
};
/** Vale tentar o próximo provedor? Limite, instabilidade, rede fora do ar ou modelo/ferramentas não aceitos. */
const canFallback = (e) => !e.status || e.status === 429 || e.status >= 500 || e.status === 400 || e.status === 404 || e.status === 413;

async function callGemini(cfg, { doFetch, system, tools, messages, max, fast, toolName, model, onText }) {
  const useModel = model || (fast ? cfg.fast : cfg.model);
  const method = onText ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const call = (think) => doFetch(`${GEMINI_URL}/${encodeURIComponent(useModel)}:${method}`, {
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
  if (!r.ok) throw await httpError('Gemini', r);
  const out = onText ? await readGeminiStream(r, onText) : fromGemini(await r.json());
  if (out.blocked) throw Object.assign(new Error(`Gemini recusou o pedido (${out.blocked}).`), { status: 400 });
  return out;
}

async function callGroq(cfg, { doFetch, system, tools, messages, max, fast, toolName, model, onText }) {
  const useModel = model && /^(openai|qwen|meta-llama|llama)/.test(model) ? model : (fast ? cfg.fast : cfg.model);
  const r = await doFetch(GROQ_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify(openaiRequest({ system, tools, messages, max, toolName, fast, model: useModel, stream: !!onText })),
  });
  if (!r.ok) throw await httpError('Groq', r);
  return onText ? readOpenAIStream(r, onText) : fromOpenAI(await r.json());
}

async function callAnthropic(cfg, { doFetch, system, tools, messages, max, fast, toolName, model }) {
  const useModel = model || (fast ? cfg.fast : cfg.model);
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
  if (!r.ok) throw await httpError('Anthropic', r);
  const j = await r.json();
  return { content: j.content || [], stop_reason: j.stop_reason };
}

const PROVIDERS = { groq: callGroq, gemini: callGemini, anthropic: callAnthropic };

/**
 * Chama a IA configurada. → { content, stop_reason } no formato da Vera.
 * fast = modelo rápido (textos curtos, nomes, estimativas). toolName = obriga essa ferramenta.
 * onText(pedaço) = recebe o texto conforme é escrito (a resposta inteira sai igual no fim).
 * Vários provedores: tenta na ordem de llmChain e passa para o próximo se um estiver sem limite ou fora do ar.
 */
export async function callLLM({ env = {}, doFetch = fetch, system = '', tools = [], messages, max = 1500, fast = false, toolName = null, model = null, onText = null }) {
  let chain = llmChain(env);
  if (!chain.length) throw Object.assign(new Error('A IA não está configurada neste servidor.'), { code: 'NO_AI' });
  // O Groq (gpt-oss) não lê imagens: conversa com imagem vai direto para quem lê.
  if (hasImages(messages)) chain = chain.filter((c) => c.provider !== 'groq').concat(chain.filter((c) => c.provider === 'groq' && chain.length === 1));
  let last;
  for (let i = 0; i < chain.length; i++) {
    const cfg = chain[i];
    let sent = false;
    const emit = onText ? (t) => { sent = true; onText(t); } : null;
    try {
      return await PROVIDERS[cfg.provider](cfg, { doFetch, system, tools, messages, max, fast, toolName, model: model && cfg.provider === (llmChain(env)[0]?.provider) ? model : null, onText: emit });
    } catch (e) {
      last = e;
      // Já mandou texto para a tela: trocar de provedor agora repetiria a resposta.
      if (sent || !canFallback(e) || i === chain.length - 1) throw e;
    }
  }
  throw last;
}

/** Texto da resposta (junta os blocos de texto). */
export const llmText = (out) => (out?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
