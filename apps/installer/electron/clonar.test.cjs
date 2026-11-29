const { test } = require('node:test');
const assert = require('node:assert/strict');
const { exportBundle, importBundle, mergeImported } = require('./clonar.cjs');
const { TOKEN_TEMPLATE_URL, listZones } = require('./cloudflare.cjs');

test('clonar a configuração: cifrada, senha certa abre, errada não', () => {
  const cfg = { defaults: { geminiKey: 'AIza-x', cloudflareToken: 'cf', smtp: { host: 'h', pass: 'p' } }, servers: [{ id: 'a', kind: 'ssh', name: 'VPS' }, { id: 'b', kind: 'local', name: 'Notebook' }] };
  const txt = exportBundle(cfg, 'senha-forte');
  assert.doesNotMatch(txt, /AIza-x|cloudflareToken/);
  assert.deepEqual(importBundle(txt, 'senha-forte'), cfg);
  assert.throws(() => importBundle(txt, 'errada!!'), /Senha errada/);
  assert.throws(() => importBundle('{}', 'x'), /não é uma configuração/);
  assert.throws(() => exportBundle(cfg, '123'), /8 caracteres/);
});

test('importar junta sem apagar o que já existe e não traz o "Este Windows" do outro', () => {
  const here = { defaults: { geminiKey: 'minha', tz: 'America/Recife', smtp: { host: 'aqui', pass: 'x' } }, servers: [{ id: 'a', kind: 'ssh', name: 'Velho' }, { id: 'c', kind: 'local', name: 'Este' }] };
  const theirs = { defaults: { geminiKey: '', cloudflareToken: 'cf', smtp: { host: 'lá' } }, servers: [{ id: 'a', kind: 'ssh', name: 'Novo', lastResult: { ok: true } }, { id: 'b', kind: 'local', name: 'Outro' }] };
  const m = mergeImported(here, theirs);
  assert.equal(m.defaults.geminiKey, 'minha');
  assert.equal(m.defaults.cloudflareToken, 'cf');
  assert.deepEqual(m.defaults.smtp, { host: 'lá', pass: 'x' });
  assert.deepEqual(m.servers.map((s) => s.name), ['Este', 'Novo']);
  assert.equal(m.servers[1].lastResult, undefined);
});

test('Cloudflare: link do token com as permissões e lista de domínios', async () => {
  const q = decodeURIComponent(new URL(TOKEN_TEMPLATE_URL).searchParams.get('permissionGroupKeys'));
  assert.deepEqual(JSON.parse(q).map((p) => p.key), ['argotunnel', 'dns', 'zone']);
  const fake = async () => new Response(JSON.stringify({ success: true, result: [{ id: 'z1', name: 'vettati.com.br', account: { name: 'Arthur' } }] }));
  assert.deepEqual(await listZones('t', fake), [{ id: 'z1', name: 'vettati.com.br', account: 'Arthur' }]);
  await assert.rejects(listZones('', fake), /Cole o token/);
});
