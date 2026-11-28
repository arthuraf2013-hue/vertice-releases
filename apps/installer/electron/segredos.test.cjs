// Testes do instalador sem Electron: configuração de cada servidor, comando no Linux e Firestore REST.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { normalizeConfig, validateServer, configWarnings, buildFiles, linuxCommand, parseResult, parseExtra } = require('./segredos.cjs');
const { toFs, fromFs, signJwt, createFirestore } = require('./firestore.cjs');

const cfg = normalizeConfig({ defaults: { anthropicKey: 'sk-ant-1', smtp: { host: 'smtp.x.com', pass: 's3cr3t' }, whatsapp: { provider: 'zapi', zapiInstance: 'i1', zapiToken: 't1' }, serviceAccount: '{"project_id":"vertice-7ffa0"}' } });
const srv = { id: 'a', name: "Revenda O'Brien", kind: 'ssh', host: '1.2.3.4', user: 'root', auth: 'password', password: 'x', domain: 'midias.revenda.com.br', extra: 'SMTP_HOST=smtp.revenda.com\nAI_DAILY_LIMIT=20\nlixo' };

test('arquivos de cada servidor: padrão + o que é só dele, sem valores vazios', () => {
  const f = buildFiles(srv, cfg);
  assert.match(f['midias.env.extra'], /^ANTHROPIC_API_KEY=sk-ant-1$/m);
  assert.match(f['midias.env.extra'], /^AI_DAILY_LIMIT=20$/m);
  assert.match(f['alertas.env.extra'], /^SMTP_HOST=smtp\.revenda\.com$/m);
  assert.match(f['alertas.env.extra'], /^ZAPI_TOKEN=t1$/m);
  assert.doesNotMatch(f['alertas.env.extra'], /EVOLUTION_/);
  assert.doesNotMatch(f['alertas.env.extra'], /^VETTA_EMAIL=/m); // vazio não vai
  assert.match(f['alertas.env.extra'], /^MEDIA_PUBLIC_URL=https:\/\/midias\.revenda\.com\.br$/m);
  assert.equal(f['conta-de-servico.json'], '{"project_id":"vertice-7ffa0"}');
  assert.deepEqual(parseExtra('A=1\n b = 2\nx=3'), { A: '1' });
});

test('validação e avisos', () => {
  assert.deepEqual(validateServer(srv, cfg.defaults), []);
  assert.ok(validateServer({ ...srv, domain: 'https://x.com/' }, cfg.defaults).length);
  assert.ok(validateServer({ ...srv, password: '' }, cfg.defaults).length);
  assert.deepEqual(validateServer({ name: 'Este', kind: 'local', domain: 'midias.x.com.br' }, cfg.defaults), []);
  assert.ok(configWarnings(normalizeConfig({}).defaults).length >= 3);
  assert.match(configWarnings({ ...cfg.defaults, projectId: 'outro' }).join(' '), /projeto vertice-7ffa0/);
});

test('comando no Linux escapa o nome e passa o modo', () => {
  const c = linuxCommand({ dir: '/tmp/vertice-instalar-x', server: srv, cfg, mode: 'config' });
  assert.match(c, /instalar\.sh 'midias\.revenda\.com\.br' 'vertice-7ffa0' --nome 'Revenda O'\\''Brien' --so-config$/);
  assert.match(linuxCommand({ dir: '/tmp/d', server: srv, cfg: normalizeConfig({ defaults: { agent: false } }), mode: 'atualizar' }), /--atualizar --sem-agente$/);
  assert.deepEqual(parseResult('...\nVERTICE_OK versão=0.3.9 servidor=srv-ab12 https=1\nPronto.'), { ok: true, version: '0.3.9', serverId: 'srv-ab12', https: true });
  assert.equal(parseResult('erro').ok, false);
});

test('Firestore REST: valores e login com a conta de serviço', async () => {
  const v = { a: 1, b: 1.5, c: 'x', d: true, e: null, f: [1, 'y'], g: { h: 2 } };
  assert.deepEqual(fromFs(toFs(v)), v);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const sa = { project_id: 'p1', client_email: 'svc@p1.iam.gserviceaccount.com', private_key: privateKey };
  const jwt = signJwt(sa, 1000);
  const [h, b, s] = jwt.split('.');
  assert.ok(crypto.createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')));
  assert.equal(JSON.parse(Buffer.from(b, 'base64')).scope, 'https://www.googleapis.com/auth/datastore');
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push([url, init.method || 'GET']);
    if (url.includes('oauth2')) return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    if (init.method === 'PATCH') return { ok: true, status: 200, json: async () => ({ name: 'x/platformConfig/servers', fields: JSON.parse(init.body).fields }) };
    return { ok: true, status: 200, json: async () => ({ documents: [{ name: 'x/platformServers/srv-1', fields: toFs({ version: '0.3.9' }).mapValue.fields }] }) };
  };
  const db = createFirestore(JSON.stringify(sa), { fetchImpl: fakeFetch });
  assert.deepEqual(await db.list('platformServers'), [{ id: 'srv-1', version: '0.3.9' }]);
  const r = await db.patch('platformConfig/servers', { pauseUpdates: true });
  assert.equal(r.pauseUpdates, true);
  assert.match(calls.at(-1)[0], /updateMask\.fieldPaths=pauseUpdates/);
  assert.equal(calls.filter(([u]) => u.includes('oauth2')).length, 1); // token reaproveitado
});
