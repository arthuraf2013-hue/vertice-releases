// Monta os arquivos que vão para cada servidor a partir da configuração padrão e do que é só daquele
// servidor. Sem Electron nem rede (testado em segredos.test.cjs).

const DOMINIO = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const PROJETO = /^[a-z0-9-]{4,40}$/;

const PADRAO = {
  projectId: 'vertice-7ffa0',
  serviceAccount: '',
  // IA: Gemini (Google AI Studio, camada gratuita) é o padrão; a Anthropic fica como opção paga.
  geminiKey: '',
  geminiModel: 'gemini-flash-latest',
  anthropicKey: '',
  aiModel: 'claude-haiku-5-5',
  agentModel: 'claude-sonnet-5-5',
  aiDailyLimit: '60',
  agentDailyLimit: '300',
  maxUploadMb: '500',
  tz: 'America/Recife',
  panelUrl: 'https://vertice.vettasistemas.com.br/app/',
  vettaEmail: '',
  smtp: { host: '', port: '587', user: '', pass: '', from: 'Vértice <alertas@vettasistemas.com.br>' },
  whatsapp: { provider: '', zapiInstance: '', zapiToken: '', zapiClientToken: '', evolutionUrl: '', evolutionInstance: '', evolutionApiKey: '', webhookUrl: '', webhookToken: '' },
  asaas: { env: 'sandbox', apiKey: '', webhookToken: '' },
  agent: true,
  updateRepo: '',
  backupDestino: '',
  backupHora: '03:30',
  // Token de API da Cloudflare (túnel automático para servidores sem IP fixo), o domínio escolhido na
  // conta e o nome do servidor nele (vertice.seudominio.com.br).
  cloudflareToken: '',
  cfZone: '',
  cfSub: 'vertice',
};

/** Pelo túnel da Cloudflare (plano grátis) cada envio vai até 100 MB. */
const LIMITE_TUNEL_MB = 100;

/** Configuração completa (o que faltar vem do padrão). */
function normalizeConfig(c = {}) {
  const d = { ...PADRAO, ...(c.defaults || {}) };
  for (const k of ['smtp', 'whatsapp', 'asaas']) d[k] = { ...PADRAO[k], ...(c.defaults?.[k] || {}) };
  return { defaults: d, servers: Array.isArray(c.servers) ? c.servers : [] };
}

/** Uma linha de .env segura (sem quebra de linha). */
const linha = (k, v) => `${k}=${String(v ?? '').replace(/[\r\n]+/g, ' ').trim()}`;

/** "CHAVE=valor" por linha → objeto (o que for só deste servidor). */
function parseExtra(text = '') {
  const out = {};
  for (const l of String(text).split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=(.*)$/.exec(l);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

/** Erros que impedem instalar neste servidor (vazio = pode). */
function validateServer(s, defaults) {
  const e = [];
  if (!s.name?.trim()) e.push('Dê um nome ao servidor.');
  if (!DOMINIO.test(s.domain || '')) e.push('Domínio inválido (ex.: midias.suaempresa.com.br, sem https://).');
  const proj = s.projectId || defaults.projectId;
  if (!PROJETO.test(proj || '')) e.push('Id do projeto Firebase inválido.');
  if (s.kind !== 'local') {
    if (!s.host?.trim()) e.push('Informe o IP ou o endereço do servidor.');
    const port = Number(s.port || 22);
    if (!(port > 0 && port < 65536)) e.push('Porta SSH inválida.');
    if (!s.user?.trim()) e.push('Informe o usuário SSH (ex.: root).');
    if (s.auth === 'key' ? !s.keyPath : !s.password) e.push(s.auth === 'key' ? 'Escolha o arquivo da chave SSH.' : 'Informe a senha SSH.');
  }
  if (s.access === 'tunel' && !defaults.cloudflareToken && !s.tunnelToken) {
    e.push('Túnel da Cloudflare: informe o token de API em Configuração (automático) ou cole o token do túnel neste servidor.');
  }
  return e;
}

/** Problemas da configuração padrão (avisos: dá para instalar, mas algo fica desligado). */
function configWarnings(d) {
  const w = [];
  let sa = null;
  if (!d.serviceAccount) w.push('Sem a conta de serviço do Firebase: alertas, a Vera no WhatsApp e o agente de atualização ficam desligados.');
  else {
    try { sa = JSON.parse(d.serviceAccount); } catch { w.push('A conta de serviço não é um JSON válido.'); }
    if (sa && sa.project_id && sa.project_id !== d.projectId) w.push(`A conta de serviço é do projeto ${sa.project_id}, mas a configuração diz ${d.projectId}.`);
  }
  if (!d.geminiKey && !d.anthropicKey) w.push('Sem a chave do Gemini: a Vera e os textos com IA ficam desligados (a chave é grátis em aistudio.google.com).');
  if (!d.smtp.host && !d.whatsapp.provider) w.push('Sem e-mail e sem WhatsApp: os alertas não têm por onde sair.');
  return w;
}

/**
 * Arquivos de configuração deste servidor:
 *   midias.env.extra, alertas.env.extra, agente.env.extra (CHAVE=valor) e conta-de-servico.json.
 * O que é só deste servidor (s.extra) vale por cima do padrão, nos dois serviços.
 */
function buildFiles(server, cfg, { tunnelToken = '' } = {}) {
  const d = normalizeConfig(cfg).defaults;
  const extra = parseExtra(server.extra);
  const proj = server.projectId || d.projectId;
  const tunel = server.access === 'tunel';
  const midias = {
    FIREBASE_PROJECT_ID: proj,
    GEMINI_API_KEY: d.geminiKey,
    GEMINI_MODEL: d.geminiModel,
    AI_PROVIDER: d.geminiKey ? 'gemini' : d.anthropicKey ? 'anthropic' : '',
    ANTHROPIC_API_KEY: d.anthropicKey,
    AI_MODEL: d.aiModel,
    AI_DAILY_LIMIT: d.aiDailyLimit,
    AGENT_MODEL: d.agentModel,
    AGENT_DAILY_LIMIT: d.agentDailyLimit,
    MAX_UPLOAD_MB: tunel ? String(Math.min(Number(d.maxUploadMb) || LIMITE_TUNEL_MB, LIMITE_TUNEL_MB)) : d.maxUploadMb,
    TZ_LOJAS: d.tz,
  };
  const w = d.whatsapp;
  const alertas = {
    FIREBASE_PROJECT_ID: proj,
    TZ_LOJAS: d.tz,
    PANEL_URL: d.panelUrl,
    VETTA_EMAIL: d.vettaEmail,
    SMTP_HOST: d.smtp.host, SMTP_PORT: d.smtp.port, SMTP_USER: d.smtp.user, SMTP_PASS: d.smtp.pass, MAIL_FROM: d.smtp.from,
    WHATSAPP_PROVIDER: w.provider,
    ...(w.provider === 'zapi' ? { ZAPI_INSTANCE: w.zapiInstance, ZAPI_TOKEN: w.zapiToken, ZAPI_CLIENT_TOKEN: w.zapiClientToken } : {}),
    ...(w.provider === 'evolution' ? { EVOLUTION_URL: w.evolutionUrl, EVOLUTION_INSTANCE: w.evolutionInstance, EVOLUTION_APIKEY: w.evolutionApiKey } : {}),
    ...(w.provider === 'webhook' ? { WHATSAPP_WEBHOOK_URL: w.webhookUrl, WHATSAPP_WEBHOOK_TOKEN: w.webhookToken } : {}),
    ASAAS_ENV: d.asaas.env, ASAAS_API_KEY: d.asaas.apiKey, ASAAS_WEBHOOK_TOKEN: d.asaas.webhookToken,
    MEDIA_PUBLIC_URL: `https://${server.domain}`,
    // A Vera no WhatsApp roda no serviço de alertas e usa a mesma IA.
    GEMINI_API_KEY: d.geminiKey, GEMINI_MODEL: d.geminiModel, AI_PROVIDER: d.geminiKey ? 'gemini' : d.anthropicKey ? 'anthropic' : '',
    ANTHROPIC_API_KEY: d.anthropicKey,
  };
  const agente = { ...(d.updateRepo ? { UPDATE_REPO: d.updateRepo } : {}), TZ_LOJAS: d.tz, BACKUP_DESTINO: d.backupDestino, BACKUP_HORA: d.backupHora };
  // Vazio não vai: o que já está no servidor continua (dá para pôr uma chave à mão lá e não perder).
  const txt = (o) => `${Object.entries(o).filter(([, v]) => String(v ?? '').trim() !== '').map(([k, v]) => linha(k, v)).join('\n')}\n`;
  return {
    'midias.env.extra': txt({ ...midias, ...extra }),
    'alertas.env.extra': txt({ ...alertas, ...extra }),
    'agente.env.extra': txt(agente),
    'conta-de-servico.json': d.serviceAccount ? d.serviceAccount : null,
    // Só no modo túnel: o cloudflared do servidor entra com ele.
    'tunel.token': tunel && (tunnelToken || server.tunnelToken) ? `${String(tunnelToken || server.tunnelToken).trim()}\n` : null,
  };
}

/** Aspas simples para o shell do Linux. */
const sh = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

/** Comando que roda no Linux depois de enviar o pacote e os segredos para `dir`. */
function linuxCommand({ dir, server, cfg, mode = 'instalar' }) {
  const d = normalizeConfig(cfg).defaults;
  const flags = [
    mode === 'config' ? '--so-config' : mode === 'atualizar' ? '--atualizar' : '',
    d.agent === false ? '--sem-agente' : '',
    server.access === 'tunel' ? '--tunel' : '',
  ].filter(Boolean);
  return [
    'set -e',
    `cd ${sh(dir)}`,
    'tar -xzf pacote.tgz',
    'mkdir -p vertice-servidor/segredos && chmod 700 vertice-servidor/segredos',
    'if ls segredos/* >/dev/null 2>&1; then mv segredos/* vertice-servidor/segredos/; fi',
    `bash vertice-servidor/deploy/vps/instalar.sh ${sh(server.domain)} ${sh(server.projectId || d.projectId)} --nome ${sh(server.name)} ${flags.join(' ')}`.trim(),
  ].join(' && ');
}

/** Resultado do script ("VERTICE_OK versão=0.3.9 servidor=srv-x https=1"). */
function parseResult(output = '') {
  const m = /VERTICE_OK vers(?:a|ã|Ã£)o=(\S+) servidor=(\S+) https=(\d)/.exec(output);
  return m ? { ok: true, version: m[1], serverId: m[2], https: m[3] === '1' } : { ok: false };
}

module.exports = { LIMITE_TUNEL_MB, PADRAO, normalizeConfig, parseExtra, validateServer, configWarnings, buildFiles, linuxCommand, parseResult, sh };
