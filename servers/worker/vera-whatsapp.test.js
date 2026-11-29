import { test } from 'node:test';
import assert from 'node:assert/strict';
import { veraTurn, trimSession } from './vera-whatsapp.js';
import { imageSize, sniffMime, downloadMedia, sendWhatsApp } from './whatsapp.js';

function memStore(seed) {
  const db = new Map(Object.entries(seed));
  return {
    db,
    async getDoc(p) { return db.has(p) ? { id: p.split('/').pop(), ...db.get(p) } : null; },
    async getCol(p) { return [...db.entries()].filter(([k]) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), ...v })); },
    async update(p, d) { db.set(p, { ...(db.get(p) || {}), ...d }); },
    async set(p, d) { db.set(p, d); },
    async add(c, d) { const id = `n${db.size}`; db.set(`${c}/${id}`, d); return id; },
    async batch() {},
  };
}
const B = 'companies/c';
const store = memStore({
  [B]: { name: 'Parrilha' },
  [`${B}/media/m1`]: { name: 'Promo Parrilha Domingo', type: 'image' },
  [`${B}/playlists/p1`]: { name: 'Almoço', items: [] },
  [`${B}/playlists/p2`]: { name: 'Noite', items: [] },
  [`${B}/screens/s1`]: { name: 'PARRILHA GRILL', code: '000006' },
  [`${B}/screens/s2`]: { name: 'Parrilha Grill 2', code: '000007' },
  [`${B}/schedules/g1`]: { name: 'Semana', status: 'published', screenIds: ['s1', 's2'], groupIds: [], slots: [{ playlistId: 'p1', days: [1], start: '11:00', end: '15:00' }, { playlistId: 'p2', days: [1], start: '18:00', end: '23:00' }] },
});
const ctx = { store, cid: 'c', role: 'editor', actor: 'Wan (WhatsApp)', now: () => 1, NOW: 'NOW', rebuild: async () => {} };

test('pedido com mídia: a Vera pergunta o bloco, recebe o número e manda o resumo para confirmar', async () => {
  const script = [
    { content: [{ type: 'tool_use', id: 't1', name: 'midia_nas_telas', input: { midia: '[id:m1]', telas: ['Parrilha Grill', 'Parrilha Grill 2'] } }] },
    { content: [{ type: 'text', text: 'A imagem ficou na Biblioteca como *Promo Parrilha Domingo*. Em qual bloco entra?\n1. Almoço\n2. Noite' }] },
  ];
  const calls = [];
  const callModel = async (a) => { calls.push(a); return script.shift(); };
  const r1 = await veraTurn({ messages: [{ role: 'user', content: 'Adicione aos dispositivos Parrilha Grill e Parrilha Grill 2\n- [id:m1]' }], system: 's', tools: [], ctx, settings: {}, callModel });
  assert.equal(r1.pending, null);
  assert.match(r1.replies[0], /Em qual bloco/);
  assert.match(calls[1].messages[2].content[0].content, /1\. Almoço/);

  script.push({ content: [{ type: 'tool_use', id: 't2', name: 'midia_nas_telas', input: { midia: '[id:m1]', telas: ['Parrilha Grill', 'Parrilha Grill 2'], bloco: '2' } }] });
  const r2 = await veraTurn({ messages: [...r1.messages, { role: 'user', content: '2' }], system: 's', tools: [], ctx, settings: {}, callModel });
  assert.equal(r2.pending.tool, 'midia_nas_telas');
  assert.match(r2.replies.at(-1), /Colocar "Promo Parrilha Domingo" no bloco "Noite"/);
  assert.match(r2.replies.at(-1), /Responda \*1\*/);
  assert.equal(r2.messages.at(-1).role, 'assistant');
  assert.equal(r2.messages.at(-2).content[0].type, 'tool_result');
});

test('consultas rodam na hora e a conversa guardada começa numa fala da pessoa', async () => {
  const script = [
    { content: [{ type: 'tool_use', id: 'a', name: 'listar_blocos', input: {} }, { type: 'tool_use', id: 'b', name: 'mostrar_na_tela', input: { tutorial: 'midias' } }] },
    { content: [{ type: 'text', text: 'Você tem 2 blocos.' }] },
  ];
  const r = await veraTurn({ messages: [{ role: 'user', content: 'quais blocos?' }], system: 's', tools: [], ctx, settings: {}, callModel: async () => script.shift() });
  assert.deepEqual(r.replies, ['Você tem 2 blocos.']);
  const res = r.messages[2].content;
  assert.equal(res[0].is_error, false);
  assert.equal(res[1].is_error, true);
  const cut = trimSession([{ role: 'user', content: [{ type: 'tool_result' }] }, { role: 'assistant', content: 'x' }, { role: 'user', content: [{ type: 'text', text: 'oi' }, { type: 'image' }] }, { role: 'assistant', content: 'y' }]);
  assert.equal(cut.length, 2);
  assert.equal(cut[0].content[1].text, '(imagem enviada antes)');
});

test('arquivos: tipo e tamanho pelo cabeçalho; download por base64 e por link; envio pelo uazapi', async () => {
  const png = Buffer.alloc(32); png[0] = 0x89; png.write('PNG', 1, 'ascii'); png.writeUInt32BE(1920, 16); png.writeUInt32BE(1080, 20);
  assert.equal(sniffMime(png), 'image/png');
  assert.deepEqual(imageSize(png), { width: 1920, height: 1080 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x04, 0x38, 0x07, 0x80, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(jpg), { width: 1920, height: 1080 });
  const mp4 = Buffer.alloc(12); mp4.write('ftyp', 4, 'ascii');
  assert.equal(sniffMime(mp4), 'video/mp4');
  const a = await downloadMedia({ base64: 'data:image/png;base64,QUJD', mime: 'image/png' });
  assert.equal(a.buf.toString(), 'ABC');
  const b = await downloadMedia({ url: 'https://x/i.jpg' }, {}, async () => new Response(Buffer.from('DEF'), { headers: { 'content-type': 'image/jpeg' } }));
  assert.deepEqual([b.buf.toString(), b.mime], ['DEF', 'image/jpeg']);
  const sent = [];
  await sendWhatsApp(['5581999990000'], 'oi', { WHATSAPP_PROVIDER: 'uazapi', UAZAPI_URL: 'https://u.x/', UAZAPI_TOKEN: 't' }, async (url, o) => { sent.push([url, o.headers.token, JSON.parse(o.body)]); return new Response('{}'); });
  assert.deepEqual(sent[0], ['https://u.x/send/text', 't', { number: '5581999990000', text: 'oi' }]);
});
