import { describe, it, expect } from 'vitest';
import { llmConfig, geminiSchema, geminiContents, geminiRequest, fromGemini, callLLM, llmText, AGENT_TOOLS, toolSpec, AUDIENCE_AI_TOOL } from './index.js';

describe('IA dos servidores (Gemini gratuito ou Anthropic)', () => {
  it('escolhe o provedor: Gemini quando tem a chave dele', () => {
    expect(llmConfig({})).toBe(null);
    expect(llmConfig({ GEMINI_API_KEY: 'g' })).toMatchObject({ provider: 'gemini', model: 'gemini-flash-latest' });
    expect(llmConfig({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a' }).provider).toBe('gemini');
    expect(llmConfig({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a', AI_PROVIDER: 'anthropic' }).provider).toBe('anthropic');
    expect(llmConfig({ ANTHROPIC_API_KEY: 'a' }).provider).toBe('anthropic');
    expect(llmConfig({ GEMINI_API_KEY: 'g', GEMINI_MODEL: 'gemini-3.8-flash' }).fast).toBe('gemini-3.8-flash');
  });

  it('as ferramentas da Vera viram declarações que o Gemini aceita (sem pattern)', () => {
    for (const t of [...AGENT_TOOLS.map(toolSpec), AUDIENCE_AI_TOOL]) {
      const s = JSON.stringify(geminiSchema(t.input_schema));
      expect(s, t.name).not.toContain('"pattern"');
      expect(s, t.name).not.toContain('"const"');
    }
    expect(geminiSchema({ type: 'object', properties: { d: { type: 'integer', enum: [1, 2] }, h: { type: 'string', pattern: '^x$' } }, required: ['d', 'z'] }))
      .toEqual({ type: 'object', properties: { d: { type: 'integer', enum: ['1', '2'] }, h: { type: 'string', description: 'Formato: ^x$' } }, required: ['d'] });
  });

  it('conversa da Vera com ferramenta e imagem vai e volta', () => {
    const msgs = [
      { role: 'user', content: [{ type: 'text', text: 'põe nas telas' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' } }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'listar_telas', input: {}, sig: 'S1', gid: 'c1' }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '2 telas' }] },
      { role: 'assistant', content: [] },
      { role: 'user', content: 'ok' },
    ];
    const c = geminiContents(msgs);
    expect(c.map((x) => x.role)).toEqual(['user', 'model', 'user']);
    expect(c[0].parts[1]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'AAA' } });
    expect(c[1].parts[0]).toEqual({ functionCall: { name: 'listar_telas', args: {}, id: 'c1' }, thoughtSignature: 'S1' });
    expect(c[2].parts[0]).toEqual({ functionResponse: { name: 'listar_telas', id: 'c1', response: { result: '2 telas' } } });
    expect(c[2].parts[1]).toEqual({ text: 'ok' });
    const req = geminiRequest({ system: 'sis', tools: [toolSpec(AGENT_TOOLS[0])], messages: msgs, toolName: 'listar_telas' });
    expect(req.systemInstruction.parts[0].text).toBe('sis');
    expect(req.toolConfig.functionCallingConfig).toEqual({ mode: 'ANY', allowedFunctionNames: ['listar_telas'] });
  });

  it('resposta do Gemini vira blocos (texto, ferramenta com assinatura) e ignora o pensamento', () => {
    let n = 0;
    const out = fromGemini({ candidates: [{ finishReason: 'STOP', content: { parts: [
      { text: 'pensando...', thought: true },
      { text: 'Vou ver ' }, { text: 'as telas.' },
      { functionCall: { name: 'listar_telas', args: { filtro: 'todas' } }, thoughtSignature: 'SIG' },
    ] } }] }, () => `id${++n}`);
    expect(out.content).toEqual([
      { type: 'text', text: 'Vou ver as telas.' },
      { type: 'tool_use', id: 'id1', name: 'listar_telas', input: { filtro: 'todas' }, sig: 'SIG' },
    ]);
    expect(out.stop_reason).toBe('tool_use');
    expect(fromGemini({ promptFeedback: { blockReason: 'SAFETY' } }).blocked).toBe('SAFETY');
  });

  it('chama o Gemini com a chave no cabeçalho e a Anthropic sem os campos do Gemini', async () => {
    const calls = [];
    const fake = async (url, o) => { calls.push([url, o.headers, JSON.parse(o.body)]); return new Response(JSON.stringify(url.includes('google') ? { candidates: [{ content: { parts: [{ text: 'Oi' }] } }] } : { content: [{ type: 'text', text: 'Olá' }], stop_reason: 'end_turn' })); };
    const g = await callLLM({ env: { GEMINI_API_KEY: 'k' }, doFetch: fake, messages: [{ role: 'user', content: 'oi' }], fast: true });
    expect(llmText(g)).toBe('Oi');
    expect(calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent');
    expect(calls[0][2].generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(calls[0][1]['x-goog-api-key']).toBe('k');
    const a = await callLLM({ env: { ANTHROPIC_API_KEY: 'a' }, doFetch: fake, messages: [{ role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'x', input: {}, sig: 'S', gid: 'G' }] }] });
    expect(llmText(a)).toBe('Olá');
    expect(calls[1][2].messages[0].content[0]).toEqual({ type: 'tool_use', id: 't', name: 'x', input: {} });
    await expect(callLLM({ env: {}, messages: [] })).rejects.toThrow('não está configurada');
    const err = async () => new Response('quota', { status: 429 });
    await expect(callLLM({ env: { GEMINI_API_KEY: 'k' }, doFetch: err, messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ status: 429 });
  });

  it('conversa com ferramentas pensa pouco; se o modelo recusa o limite, repete sem ele', async () => {
    const bodies = [];
    const fake = async (url, o) => {
      const b = JSON.parse(o.body); bodies.push(b);
      if (b.generationConfig.thinkingConfig) return new Response('thinkingConfig não é aceito neste modelo', { status: 400 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Oi' }] } }] }));
    };
    const out = await callLLM({ env: { GEMINI_API_KEY: 'k' }, doFetch: fake, messages: [{ role: 'user', content: 'oi' }], tools: [{ name: 'x', description: 'd', input_schema: { type: 'object', properties: {} } }] });
    expect(llmText(out)).toBe('Oi');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].generationConfig.thinkingConfig).toEqual({ thinkingBudget: 512 });
    expect(bodies[1].generationConfig.thinkingConfig).toBeUndefined();
  });

  it('Groq vai primeiro quando há chave; ferramentas e resultados viram o formato OpenAI', async () => {
    let body;
    const fake = async (url, o) => {
      expect(url).toContain('groq.com');
      body = JSON.parse(o.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'listar', arguments: '{"a":1}' } }] }, finish_reason: 'tool_calls' }] }));
    };
    const env = { GROQ_API_KEY: 'gsk_x', GEMINI_API_KEY: 'g' };
    expect(llmConfig(env).provider).toBe('groq');
    const out = await callLLM({
      env, doFetch: fake, system: 'sys',
      tools: [{ name: 'listar', description: 'd', input_schema: { type: 'object', properties: {} } }],
      messages: [
        { role: 'user', content: 'oi' },
        { role: 'assistant', content: [{ type: 'text', text: 'vou ver' }, { type: 'tool_use', id: 'c0', name: 'listar', input: {} }] },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c0', content: 'ok 3 telas' }] },
      ],
    });
    expect(out.stop_reason).toBe('tool_use');
    expect(out.content[0]).toMatchObject({ type: 'tool_use', name: 'listar', input: { a: 1 } });
    expect(body.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    expect(body.messages[2].tool_calls[0].function.name).toBe('listar');
    expect(body.messages[3]).toMatchObject({ tool_call_id: 'c0', content: 'ok 3 telas' });
    expect(body.reasoning_effort).toBe('low');
  });

  it('sem limite no Groq (429), cai no Gemini; conversa com imagem pula o Groq', async () => {
    const urls = [];
    const fake = async (url) => {
      urls.push(url);
      if (url.includes('groq')) return new Response('limite', { status: 429 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Oi' }] } }] }));
    };
    const env = { GROQ_API_KEY: 'gsk_x', GEMINI_API_KEY: 'g' };
    expect(llmText(await callLLM({ env, doFetch: fake, messages: [{ role: 'user', content: 'oi' }] }))).toBe('Oi');
    expect(urls[0]).toContain('groq');
    expect(urls[1]).toContain('generativelanguage');
    urls.length = 0;
    await callLLM({ env, doFetch: fake, messages: [{ role: 'user', content: [{ type: 'text', text: 'olha' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AA' } }] }] });
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('generativelanguage');
  });

  it('texto em fluxo chega pedaço a pedaço (Groq e Gemini) e a resposta final fecha igual', async () => {
    const sse = (...objs) => new Response(objs.map((o) => `data: ${JSON.stringify(o)}\n\n`).join('') + 'data: [DONE]\n\n');
    const groq = async () => sse(
      { choices: [{ delta: { content: 'Ol' } }] }, { choices: [{ delta: { content: 'á!' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 't1', function: { name: 'x', arguments: '{"k"' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ':2}' } }] }, finish_reason: 'tool_calls' }] },
    );
    const parts = [];
    const g = await callLLM({ env: { GROQ_API_KEY: 'k' }, doFetch: groq, messages: [{ role: 'user', content: 'oi' }], onText: (t) => parts.push(t) });
    expect(parts).toEqual(['Ol', 'á!']);
    expect(g.content[0]).toEqual({ type: 'text', text: 'Olá!' });
    expect(g.content[1]).toMatchObject({ type: 'tool_use', id: 't1', name: 'x', input: { k: 2 } });

    let url;
    const gem = async (u) => { url = u; return sse({ candidates: [{ content: { parts: [{ text: 'Bom ' }] } }] }, { candidates: [{ content: { parts: [{ text: 'dia' }] }, finishReason: 'STOP' }] }); };
    const p2 = [];
    const r = await callLLM({ env: { GEMINI_API_KEY: 'k' }, doFetch: gem, messages: [{ role: 'user', content: 'oi' }], onText: (t) => p2.push(t) });
    expect(url).toContain('streamGenerateContent?alt=sse');
    expect(p2).toEqual(['Bom ', 'dia']);
    expect(llmText(r)).toBe('Bom dia');
  });
});
