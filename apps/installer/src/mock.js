// Ponte de demonstração: a tela do instalador roda no navegador (prévia e desenvolvimento) sem o
// Electron. Instala "de mentira", com um registro parecido com o de verdade.
const now = Date.now();
const SA_DEMO = '{"type":"service_account","project_id":"vertice-7ffa0","client_email":"firebase-adminsdk-fbsvc@vertice-7ffa0.iam.gserviceaccount.com"}';
let cfg = {
  defaults: {
    projectId: 'vertice-7ffa0', serviceAccount: '{"project_id":"vertice-7ffa0","client_email":"vertice-servidor@vertice-7ffa0.iam.gserviceaccount.com"}',
    geminiKey: 'AIza••••', geminiModel: 'gemini-flash-latest', anthropicKey: '', aiModel: 'claude-haiku-5-5', agentModel: 'claude-sonnet-5-5', aiDailyLimit: '60', agentDailyLimit: '300', maxUploadMb: '500',
    tz: 'America/Recife', panelUrl: 'https://vertice.vettasistemas.com.br/app/', vettaEmail: 'arthur@vettati.com.br',
    smtp: { host: 'smtp-relay.brevo.com', port: '587', user: 'alertas@vettasistemas.com.br', pass: '••••', from: 'Vértice <alertas@vettasistemas.com.br>' },
    whatsapp: { provider: 'evolution', evolutionUrl: 'https://wa.vettasistemas.com.br', evolutionInstance: 'vertice', evolutionApiKey: '••••' },
    asaas: { env: 'production', apiKey: '••••', webhookToken: '••••' },
    agent: true, updateRepo: '', backupDestino: '', backupHora: '03:30', cloudflareToken: '••••', cfZone: 'vettati.com.br', cfSub: 'vertice',
  },
  servers: [
    { id: 's1', name: 'Vetta · principal', kind: 'ssh', host: '191.252.10.40', port: 22, user: 'root', auth: 'key', keyPath: 'C:\\Users\\Arthur\\.ssh\\vetta_ed25519', domain: 'midias.vettasistemas.com.br', fingerprint: 'SHA256:q3J1v…', lastResult: { at: now - 26 * 3600_000, ok: true, version: '0.3.8', https: true, mode: 'instalar' } },
    { id: 's2', name: 'Revenda Nordeste Telas', kind: 'ssh', host: '177.71.204.18', port: 2222, user: 'ubuntu', auth: 'password', password: '••••', domain: 'midias.nordestetelas.com.br', extra: 'SMTP_HOST=smtp.nordestetelas.com.br\nAI_DAILY_LIMIT=30', lastResult: { at: now - 3 * 86400_000, ok: true, version: '0.3.7', https: true, mode: 'instalar' } },
    { id: 's3', name: 'Servidor central de mídias', kind: 'local', access: 'tunel', domain: 'midias.vettati.com.br' },
  ],
};
if (typeof location !== 'undefined' && location.search.includes('vazio')) cfg.servers = [];
if (typeof location !== 'undefined' && location.search.includes('semfirebase')) cfg.defaults.serviceAccount = '';
const fleet = [
  { id: 'srv-a1b2c3', name: 'Vetta · principal', domain: 'midias.vettasistemas.com.br', platform: 'linux', version: '0.3.8', available: '0.3.9', status: 'ok', lastSeen: now - 3 * 60_000, health: { midias: true, https: true }, reason: 'fora da janela 02:00–05:00', freeDiskGB: 61.4, os: 'Linux 6.8.0-49-generic', lastUpdate: { from: '0.3.7', to: '0.3.8', at: now - 26 * 3600_000, ok: true } },
  { id: 'srv-d4e5f6', name: 'Revenda Nordeste Telas', domain: 'midias.nordestetelas.com.br', platform: 'linux', version: '0.3.7', available: '0.3.9', status: 'falhou', lastSeen: now - 4 * 60_000, health: { midias: true, https: true }, reason: 'a 0.3.8 falhou aqui; aguardando a próxima ou um pedido do console', freeDiskGB: 3.1, os: 'Linux 5.15.0-125-generic', lastUpdate: { from: '0.3.7', to: '0.3.8', at: now - 20 * 3600_000, ok: false } },
  { id: 'srv-0718ac', name: 'Servidor Windows da loja-modelo', domain: 'midias.boamassa.com.br', platform: 'windows', version: '0.3.8', available: '0.3.9', status: 'ok', lastSeen: now - 2 * 3600_000, health: { midias: true, https: false }, reason: 'fora da janela 02:00–05:00', freeDiskGB: 118.0, os: 'Windows_NT 10.0.20348' },
];
let central = { autoUpdate: true, pauseUpdates: false, window: { start: '02:00', end: '05:00' }, pin: '', env: { midias: { AGENT_DAILY_LIMIT: '300' }, alertas: {} } };
const logs = new Set();
const status = new Set();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LINHAS = [
  'Conectando em root@191.252.10.40:22…', 'Conectado. Identidade do servidor: SHA256:q3J1vX0…', 'Enviando o pacote do servidor (151 KB)…',
  'Configuração enviada. Rodando o instalador no servidor (pode levar alguns minutos na primeira vez)…', '', '== Pacotes do sistema',
  'Node v22.12.0 em /usr/bin/node · Vértice servidor 0.3.9', '', '== Código', '', '== Configuração', 'Chave da conta de serviço recebida.',
  '', '== Serviços', '', '== Conferindo o servidor de mídias', 'Servidor de mídias: rodando', '', '== HTTPS',
  'Agente de atualização: ligado (srv-a1b2c3)', '', '== Conferindo o HTTPS', 'HTTPS: https://midias.vettasistemas.com.br funcionando',
  'Serviço de alertas: rodando', '', 'VERTICE_OK versao=0.3.9 servidor=srv-a1b2c3 https=1', 'Pronto.',
];

export const mockBridge = {
  demo: true,
  loadConfig: async () => structuredClone(cfg),
  saveConfig: async (c) => { cfg = structuredClone(c); return true; },
  warnings: async () => [],
  payload: async () => ({ version: '0.3.9', date: new Date(now).toISOString() }),
  appInfo: async () => ({ version: '0.3.9', platform: 'win32', hostname: 'VETTA-SRV01' }),
  pickFile: async (kind) => (kind === 'json' ? { path: 'C:\\Vetta\\vertice-7ffa0-servico.json', text: cfg.defaults.serviceAccount } : { path: 'C:\\Users\\Arthur\\.ssh\\id_ed25519' }),
  testSsh: async () => { await wait(700); return { ok: true, root: true, os: 'Ubuntu 24.04.1 LTS', version: '0.3.8', services: { 'vertice-midias': 'active', 'vertice-alertas': 'active', 'vertice-agente': 'active' }, fingerprint: 'SHA256:q3J1v…' }; },
  async install(ids, mode) {
    const results = {};
    for (const id of ids) {
      status.forEach((f) => f({ id, status: 'rodando' }));
      const tunel = cfg.servers.find((s) => s.id === id)?.access === 'tunel';
      const linhas = tunel ? ['Preparando o túnel da Cloudflare…', 'Cloudflare: domínio vettati.com.br encontrado.', 'Cloudflare: túnel vertice-servidor-central-de-midias criado.', 'Cloudflare: midias.vettati.com.br → este servidor (http://127.0.0.1:8080).', 'Cloudflare: DNS de midias.vettati.com.br apontando para o túnel.', 'Extraindo o pacote do servidor…', 'Rodando o instalador do Windows Server…', '', '== Túnel da Cloudflare (sem IP fixo)', 'Túnel: Running', 'Suspensão e hibernação desligadas (o servidor precisa ficar ligado).', ...LINHAS.slice(5).map((l) => l.replace('midias.vettasistemas.com.br', 'midias.vettati.com.br'))] : LINHAS;
      for (const line of linhas) { await wait(120); logs.forEach((f) => f({ id, line: line.replace('191.252.10.40', cfg.servers.find((s) => s.id === id)?.host || 'este Windows') })); }
      results[id] = { ok: true, version: '0.3.9', https: true };
      const s = cfg.servers.find((x) => x.id === id);
      if (s) s.lastResult = { at: Date.now(), ok: true, version: '0.3.9', https: true, mode };
      status.forEach((f) => f({ id, status: 'pronto', result: results[id] }));
    }
    return { results };
  },
  openLog: async () => null,
  onLog: (f) => { logs.add(f); return () => logs.delete(f); },
  onStatus: (f) => { status.add(f); return () => status.delete(f); },
  fleet: async () => { await wait(400); return { servers: structuredClone(fleet), central: structuredClone(central), projectId: 'vertice-7ffa0' }; },
  saveCentral: async (c) => { central = structuredClone(c); return { ok: true }; },
  command: async () => ({ ok: true }),
  cfTemplate: async () => true,
  findServiceAccount: async ({ since }) => (since && Date.now() - since > 2500 ? { path: 'C:\\Users\\Arthur\\Downloads\\vertice-7ffa0-firebase-adminsdk-fbsvc-3c1a2b.json', text: SA_DEMO, email: 'firebase-adminsdk-fbsvc@vertice-7ffa0.iam.gserviceaccount.com', project: 'vertice-7ffa0' } : null),
  readServiceAccount: async () => ({ text: SA_DEMO, email: 'vertice-servidor@vertice-7ffa0.iam.gserviceaccount.com', project: 'vertice-7ffa0' }),
  pathForFile: (f) => f.name,
  cfZones: async (t) => { await wait(600); return t ? { zones: [{ id: 'z1', name: 'vettati.com.br', account: 'Arthur' }, { id: 'z2', name: 'vettasistemas.com.br', account: 'Arthur' }] } : { error: 'Cole o token da Cloudflare.' }; },
  openUrl: async () => true,
  aiTest: async (k) => { await wait(500); return k && k.length > 20 ? { ok: true } : { ok: false, error: 'O Google recusou essa chave. Confira se copiou inteira.' }; },
  exportConfig: async (pw) => { await wait(500); return pw.length < 8 ? { error: 'Use uma senha de pelo menos 8 caracteres.' } : { ok: true, file: 'C:\\Users\\Arthur\\Desktop\\vertice-configuracao.vertice' }; },
  importConfig: async (pw) => { await wait(500); return pw.length < 8 ? { error: 'Senha errada (ou o arquivo foi alterado).' } : { ok: true, cfg: structuredClone(cfg), servers: 2 }; },
};
