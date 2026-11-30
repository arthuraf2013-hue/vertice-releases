// Contas do agente de atualização, sem rede nem Firebase (testadas em agente.test.js).

export const REPO_PADRAO = 'arthuraf2013-hue/vertice-releases';

/** Onde o agente procura a versão publicada: release, ramo updates pelo raw e pelo jsDelivr. */
export function manifestUrls(repo = REPO_PADRAO, extra = '') {
  const lista = String(extra || '').split(/[\s,]+/).filter((u) => /^https:\/\//.test(u));
  return lista.length ? lista : [
    `https://github.com/${repo}/releases/latest/download/server-update.json`,
    `https://raw.githubusercontent.com/${repo}/updates/server-update.json`,
    `https://cdn.jsdelivr.net/gh/${repo}@updates/server-update.json`,
  ];
}

/** "0.3.10" > "0.3.9". "dev" é sempre a mais antiga. */
export function compareVersions(a = '0', b = '0') {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Manifesto válido: versão, arquivo .tgz com sha256 e pelo menos um link https. */
export function validManifest(m) {
  return !!(m && /^\d+\.\d+\.\d+$/.test(m.version || '') && /^[0-9a-f]{64}$/.test(m.sha256 || '')
    && Array.isArray(m.urls) && m.urls.some((u) => /^https:\/\//.test(u)) && Number(m.size) > 0);
}

/** O mais novo entre os espelhos (um espelho atrasado não faz voltar de versão). */
export function newestManifest(list = []) {
  return list.filter(validManifest).sort((a, b) => compareVersions(b.version, a.version))[0] || null;
}

const toMin = (t) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Dentro da janela de atualização (ex.: 02:00–05:00, pode virar a noite)? Sem janela = qualquer hora (assim que sair). */
export function inWindow(win, hhmm) {
  const a = toMin(win?.start);
  const b = toMin(win?.end);
  const t = toMin(hhmm);
  if (a == null || b == null || t == null || a === b) return true;
  return a < b ? t >= a && t < b : t >= a || t < b;
}

export const CENTRAL_DEFAULTS = { autoUpdate: true, pauseUpdates: false, window: null, env: { midias: {}, alertas: {} }, pin: '' };

/** Configuração central da Vetta (platformConfig/servers), com os padrões. */
export function normalizeCentral(c = {}) {
  const x = c || {};
  return {
    autoUpdate: x.autoUpdate !== false,
    pauseUpdates: !!x.pauseUpdates,
    // Padrão: atualiza assim que sai uma versão nova (sem janela). Com janela, só nela.
    window: x.window?.start && x.window?.end ? { start: x.window.start, end: x.window.end } : null,
    env: { midias: { ...(x.env?.midias || {}) }, alertas: { ...(x.env?.alertas || {}) } },
    // Versão fixa (ex.: segurar todos numa versão enquanto testa a nova). Vazio = a mais nova.
    pin: /^\d+\.\d+\.\d+$/.test(x.pin || '') ? x.pin : '',
  };
}

/**
 * Atualizar agora? reason explica (vai para o console).
 * force = pedido do console ("Atualizar agora"): ignora janela e pausa automática.
 */
export function shouldUpdate({ installed, manifest, central, hhmm, force = false, failedVersion = '' }) {
  const c = normalizeCentral(central);
  if (!manifest) return { update: false, reason: 'sem manifesto' };
  const target = c.pin || manifest.version;
  if (c.pin && c.pin !== manifest.version) return { update: false, reason: `fixado na ${c.pin}, publicada ${manifest.version}` };
  if (compareVersions(target, installed) <= 0) return { update: false, reason: 'em dia' };
  if (!force && failedVersion === target) return { update: false, reason: `a ${target} falhou aqui; aguardando a próxima ou um pedido do console` };
  if (force) return { update: true, reason: 'pedido do console' };
  if (!c.autoUpdate || c.pauseUpdates) return { update: false, reason: 'atualização automática pausada' };
  if (!inWindow(c.window, hhmm)) return { update: false, reason: `fora da janela ${c.window.start}–${c.window.end}` };
  return { update: true, reason: 'versão nova' };
}

/**
 * Chaves que a configuração central pode mudar em cada serviço. Chaves secretas (API, senhas, tokens)
 * não passam pelo Firestore: vão pelo instalador, por SSH, direto para o servidor.
 */
export const ENV_PERMITIDAS = {
  midias: ['AI_PROVIDER', 'GEMINI_MODEL', 'GEMINI_FAST_MODEL', 'AI_MODEL', 'AI_DAILY_LIMIT', 'AGENT_MODEL', 'AGENT_DAILY_LIMIT', 'MAX_UPLOAD_MB', 'PUBLIC_MAX_MB', 'ALLOWED_ORIGINS', 'TZ_LOJAS'],
  alertas: ['TZ_LOJAS', 'PANEL_URL', 'VETTA_EMAIL', 'MAIL_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'WHATSAPP_PROVIDER', 'EVOLUTION_URL', 'EVOLUTION_INSTANCE', 'ZAPI_INSTANCE', 'UAZAPI_URL', 'AI_PROVIDER', 'GEMINI_MODEL', 'GEMINI_FAST_MODEL', 'AGENT_MODEL', 'AI_MODEL', 'AGENT_DAILY_LIMIT', 'ASAAS_ENV'],
};

/** Só as chaves permitidas, com valor de uma linha. */
export function filterEnv(service, env = {}) {
  const ok = new Set(ENV_PERMITIDAS[service] || []);
  const out = {};
  for (const [k, v] of Object.entries(env || {})) {
    if (!ok.has(k) || v == null) continue;
    const s = String(v);
    if (/[\r\n]/.test(s) || s.length > 300) continue;
    out[k] = s;
  }
  return out;
}

/** Aplica CHAVE=valor num texto de .env. Devolve { text, changed }. */
export function mergeEnvText(text = '', values = {}) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  let changed = false;
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}=`));
    if (i >= 0) {
      if (lines[i] !== `${k}=${v}`) { lines[i] = `${k}=${v}`; changed = true; }
    } else { lines.push(`${k}=${v}`); changed = true; }
  }
  return { text: `${lines.join('\n')}\n`, changed };
}
