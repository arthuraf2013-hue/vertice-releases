// Testes do instalador sem Electron: configuração de cada servidor, comando no Linux e Firestore REST.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { normalizeConfig, validateServer, configWarnings, buildFiles, linuxCommand, parseResult, parseExtra } = require('./segredos.cjs');
const { toFs, fromFs, signJwt, createFirestore } = require('./firestore.cjs');

const cfg = normalizeConfig({ defaults: { geminiKey: 'AIza-1', anthropicKey: 'sk-ant-1', smtp: { host: 'smtp.x.com', pass: 's3cr3t' }, whatsapp: { provider: 'zapi', zapiInstance: 'i1', zapiToken: 't1' }, serviceAccount: '{"project_id":"vertice-7ffa0"}' } });
const srv = { id: 'a', name: "Revenda O'Brien", kind: 'ssh', host: '1.2.3.4', user: 'root', auth: 'password', password: 'x', domain: 'midias.revenda.com.br', extra: 'SMTP_HOST=smtp.revenda.com\nAI_DAILY_LIMIT=20\nlixo' };

test('arquivos de cada servidor: padrão + o que é só dele, sem valores vazios', () => {
  const f = buildFiles(srv, cfg);
  assert.match(f['midias.env.extra'], /^ANTHROPIC_API_KEY=sk-ant-1$/m);
  assert.match(f['midias.env.extra'], /^GEMINI_API_KEY=AIza-1$/m);
  assert.match(f['midias.env.extra'], /^AI_PROVIDER=gemini$/m);
  assert.match(f['alertas.env.extra'], /^GEMINI_API_KEY=AIza-1$/m);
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

const { ensureTunnel, tunnelName, validTunnelToken } = require('./cloudflare.cjs');

test('modo túnel: token vai para o servidor, upload até 100 MB e flag no comando', () => {
  const t = { ...srv, access: 'tunel' };
  const f = buildFiles(t, normalizeConfig({ defaults: { maxUploadMb: '500' } }), { tunnelToken: 'eyJ'.padEnd(120, 'a') });
  assert.match(f['midias.env.extra'], /^MAX_UPLOAD_MB=100$/m);
  assert.equal(f['tunel.token'].trim().length, 120);
  assert.equal(buildFiles(srv, cfg)['tunel.token'], null);
  assert.match(linuxCommand({ dir: '/tmp/d', server: t, cfg }), /--tunel$/);
  assert.match(validateServer(t, normalizeConfig({}).defaults).join(' '), /Cloudflare/);
  assert.deepEqual(validateServer(t, normalizeConfig({ defaults: { cloudflareToken: 'x' } }).defaults), []);
  assert.equal(tunnelName('Servidor central de mídias'), 'vertice-servidor-central-de-midias');
  assert.equal(validTunnelToken('curto'), false);
});

function fakeCloudflare({ existingTunnel = null, records = [] } = {}) {
  const calls = [];
  const db = { records: [...records] };
  const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
  const fetchImpl = async (url, init = {}) => {
    const u = url.replace('https://api.cloudflare.com/client/v4', '');
    const m = init.method || 'GET';
    calls.push(`${m} ${u}`);
    if (u.startsWith('/zones?name=midias.vettati.com.br')) return ok([]);
    if (u.startsWith('/zones?name=vettati.com.br')) return ok([{ id: 'z1', name: 'vettati.com.br', account: { id: 'acc1' } }]);
    if (u.startsWith('/accounts/acc1/cfd_tunnel?name=')) return ok(existingTunnel ? [existingTunnel] : []);
    if (m === 'POST' && u === '/accounts/acc1/cfd_tunnel') return ok({ id: 't-new', token: 'TOKEN-NOVO' });
    if (m === 'PUT' && u.endsWith('/configurations')) return ok({});
    if (m === 'GET' && u.startsWith('/zones/z1/dns_records?name=')) return ok(db.records);
    if (m === 'POST' && u === '/zones/z1/dns_records') { db.records.push(JSON.parse(init.body)); return ok({}); }
    if (m === 'PUT' && u.startsWith('/zones/z1/dns_records/')) return ok({});
    if (m === 'GET' && u.endsWith('/token')) return ok('TOKEN-EXISTENTE');
    return { ok: false, status: 404, json: async () => ({ success: false, errors: [{ code: 1, message: `não esperado: ${m} ${u}` }] }) };
  };
  return { calls, db, fetchImpl };
}

test('túnel automático: cria, aponta o domínio e devolve o token', async () => {
  const f = fakeCloudflare();
  const r = await ensureTunnel({ apiToken: 'cf', hostname: 'midias.vettati.com.br', name: 'Servidor central', fetchImpl: f.fetchImpl });
  assert.equal(r.token, 'TOKEN-NOVO');
  assert.deepEqual(f.db.records[0], { type: 'CNAME', name: 'midias.vettati.com.br', content: 't-new.cfargotunnel.com', proxied: true, comment: 'Vértice (túnel do servidor)' });
  assert.ok(f.calls.includes('PUT /accounts/acc1/cfd_tunnel/t-new/configurations'));
});

test('túnel automático: reaproveita o túnel e corrige o CNAME; para se houver registro A', async () => {
  const f = fakeCloudflare({ existingTunnel: { id: 't-old' }, records: [{ id: 'r1', type: 'CNAME', content: 'outro.cfargotunnel.com', proxied: true }] });
  const r = await ensureTunnel({ apiToken: 'cf', hostname: 'midias.vettati.com.br', name: 'Servidor central', fetchImpl: f.fetchImpl });
  assert.equal(r.token, 'TOKEN-EXISTENTE');
  assert.ok(f.calls.some((c) => c.startsWith('PUT /zones/z1/dns_records/r1')));
  assert.ok(!f.calls.includes('POST /accounts/acc1/cfd_tunnel'));
  const g = fakeCloudflare({ records: [{ id: 'r2', type: 'A', content: '200.1.2.3' }] });
  await assert.rejects(ensureTunnel({ apiToken: 'cf', hostname: 'midias.vettati.com.br', name: 'x', fetchImpl: g.fetchImpl }), /registro A/);
  await assert.rejects(ensureTunnel({ apiToken: '', hostname: 'midias.vettati.com.br' }), /token de API/);
});

test('backup das mídias vai para o agente, vazio não manda destino', () => {
  const a = buildFiles(srv, normalizeConfig({ defaults: { backupDestino: 'D:\\Backup\\Vertice', backupHora: '04:00' } }))['agente.env.extra'];
  assert.match(a, /^BACKUP_DESTINO=/m);
  assert.match(a, /^BACKUP_HORA=04:00$/m);
  assert.doesNotMatch(buildFiles(srv, cfg)['agente.env.extra'], /BACKUP_DESTINO/);
});
