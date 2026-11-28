// Testes do servidor MCP e do alerta de tela parada, sem Firebase nem rede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseToken, sha256, mcpTool, handleRpc } from './mcp.js';
import { healthDecisions, zonedDate } from './rules.js';
import { AGENT_TOOLS } from '@vertice/shared';

function memStore(seed) {
  const db = new Map(Object.entries(seed));
  let n = 0;
  const parent = (p) => p.split('/').slice(0, -1).join('/');
  const s = {
    db,
    async getDoc(p) { return db.has(p) ? { id: p.split('/').pop(), ...db.get(p) } : null; },
    async getCol(p) { return [...db].filter(([k]) => parent(k) === p).map(([k, v]) => ({ id: k.split('/').pop(), ...v })); },
    async set(p, d, merge) { db.set(p, merge ? { ...(db.get(p) || {}), ...d } : d); },
    async update(p, d) { db.set(p, { ...(db.get(p) || {}), ...d }); },
    async add(c, d) { const id = `n${n++}`; db.set(`${c}/${id}`, d); return id; },
    async batch(ops) { for (const o of ops) await s[o.op](o.path, o.data); },
  };
  return s;
}

const NOW = Date.now();
const seed = () => ({
  'companies/c1': { name: 'Academia Forte' },
  'companies/c1/screens/s1': { name: 'TV Caixa', code: 'VTX-0001', lastSeen: NOW - 20_000 },
  'companies/c1/screens/s2': { name: 'TV Entrada', code: 'VTX-0002', lastSeen: NOW - 5 * 3600_000 },
});
const authFor = (role, store = memStore(seed())) => ({
  cid: 'c1', role, name: 'ChatGPT da recepção', company: { name: 'Academia Forte' }, settings: { mcp: true }, tz: 'America/Recife', tokenId: 'abc',
  ctx: { store, cid: 'c1', role, actor: 'Assistente (ChatGPT)', now: () => NOW, NOW: 'T', mediaServerUrl: '', rebuild: async () => 0 },
});
const call = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });

test('token: empresa no token e só o hash guardado', () => {
  const tok = `vtx_c1_${'a'.repeat(40)}`;
  assert.deepEqual(parseToken(tok), { cid: 'c1', hash: sha256(tok) });
  assert.equal(parseToken('vtx_c1_curto'), null);
  assert.equal(parseToken('Bearer x'), null);
});

test('initialize e tools/list respeitam o papel do token', async () => {
  const init = await handleRpc(call(1, 'initialize', { protocolVersion: '2025-03-26' }), authFor('viewer'));
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'vertice');
  assert.equal(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, authFor('viewer')), null);
  const viewer = await handleRpc(call(2, 'tools/list'), authFor('viewer'));
  assert.ok(viewer.result.tools.every((t) => t.annotations.readOnlyHint));
  const admin = await handleRpc(call(3, 'tools/list'), authFor('admin'));
  const restart = admin.result.tools.find((t) => t.name === 'reiniciar_tela');
  assert.equal(restart.annotations.destructiveHint, true);
  assert.ok(restart.inputSchema.properties.confirmado);
  assert.equal(mcpTool(AGENT_TOOLS[0]).inputSchema.properties.confirmado, undefined);
});

test('consulta roda direto; ação só com confirmado=true', async () => {
  const store = memStore(seed());
  const auth = authFor('admin', store);
  const list = await handleRpc(call(1, 'tools/call', { name: 'listar_telas', arguments: { filtro: 'fora_do_ar' } }), auth);
  assert.match(list.result.content[0].text, /TV Entrada/);
  const first = await handleRpc(call(2, 'tools/call', { name: 'reiniciar_tela', arguments: { telas: ['caixa'] } }), auth);
  assert.match(first.result.content[0].text, /nada foi feito ainda/);
  assert.equal(store.db.has('companies/c1/screens/s1/live/command'), false);
  const done = await handleRpc(call(3, 'tools/call', { name: 'reiniciar_tela', arguments: { telas: ['caixa'], confirmado: true } }), auth);
  assert.equal(done.result.isError, false);
  assert.equal(store.db.get('companies/c1/screens/s1/live/command').type, 'restart');
  // Registro de atividades da empresa.
  assert.ok([...store.db.keys()].some((k) => k.startsWith('companies/c1/audit/')));
});

test('papel insuficiente e grupo desligado são recusados', async () => {
  const r = await handleRpc(call(1, 'tools/call', { name: 'reiniciar_tela', arguments: { telas: ['caixa'], confirmado: true } }), authFor('editor'));
  assert.equal(r.result.isError, true);
  const auth = { ...authFor('admin'), settings: { mcp: true, groups: { telas: false } } };
  const r2 = await handleRpc(call(2, 'tools/call', { name: 'reiniciar_tela', arguments: { telas: ['caixa'] } }), auth);
  assert.match(r2.result.content[0].text, /desligou/);
  const r3 = await handleRpc(call(3, 'nada/existe'), auth);
  assert.equal(r3.error.code, -32601);
});

test('tela parada: avisa uma vez e só repete depois de 6 h', () => {
  const now = 10 * 3600_000;
  const x = { screen: { id: 's1' }, issue: { kind: 'frozen', since: now - 6 * 60_000 } };
  const a = healthDecisions([x], {}, { now });
  assert.equal(a.send.length, 1);
  const b = healthDecisions([x], a.next, { now: now + 2 * 60_000 });
  assert.equal(b.send.length, 0);
  // Melhorou e voltou em 1 h: não repete.
  const c = healthDecisions([], b.next, { now: now + 30 * 60_000 });
  const d = healthDecisions([{ ...x, issue: { kind: 'frozen', since: now + 50 * 60_000 } }], c.next, { now: now + 60 * 60_000 });
  assert.equal(d.send.length, 0);
  // Outro tipo de problema avisa; depois de 6 h, avisa de novo.
  assert.equal(healthDecisions([{ ...x, issue: { kind: 'black', since: now } }], b.next, { now: now + 60_000 }).send.length, 1);
  assert.equal(healthDecisions([x], b.next, { now: now + 7 * 3600_000 }).send.length, 1);
});

test('hora da loja no fuso certo', () => {
  const d = zonedDate('America/Recife', Date.UTC(2026, 10, 28, 12, 30));
  assert.equal(d.getHours(), 9);
  assert.equal(d.getMinutes(), 30);
  assert.equal(d.getDay(), 6);
});
