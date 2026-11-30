// Vértice: agente de atualização automática e configuração central (um por servidor).
//
// Roda como serviço (Linux: vertice-agente, como root; Windows: serviço "Vertice Agente") e:
//   - a cada hora (e quando o console pede): procura a versão publicada do servidor (server-update.json
//     na release, no ramo updates e no jsDelivr), baixa, confere o SHA-256 e aplica com o script de
//     instalação no modo --atualizar, que volta para a versão anterior se a nova não subir;
//   - ouve a configuração central da Vetta (platformConfig/servers) e aplica as chaves permitidas nos .env;
//   - a cada 5 minutos se apresenta ao console (platformServers/{id}): versão, saúde e o que fez.
//
// Configuração (agente.env, escrito pelo instalador): SERVER_ID, SERVER_NAME, SERVER_DOMAIN,
// SERVER_PLATFORM (linux|windows), INSTALL_ROOT, ENV_MIDIAS, ENV_ALERTAS, GOOGLE_APPLICATION_CREDENTIALS,
// FIREBASE_PROJECT_ID e, opcionais, UPDATE_URLS (espelhos separados por vírgula) e UPDATE_REPO.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  manifestUrls, newestManifest, shouldUpdate, normalizeCentral, filterEnv, mergeEnvText,
} from './agente-logica.js';
import { backupConfig, backupDevido, destinoSeguro, copiarIncremental } from './backup.js';

const run = promisify(execFile);
const E = process.env;
const ID = E.SERVER_ID || `srv-${os.hostname()}`;
const PLATFORM = E.SERVER_PLATFORM === 'windows' || process.platform === 'win32' ? 'windows' : 'linux';
const ROOT = E.INSTALL_ROOT || (PLATFORM === 'windows' ? 'C:/Vertice' : '/opt/vertice');
const STATE_DIR = PLATFORM === 'windows' ? path.join(ROOT, 'agente') : '/var/lib/vertice-agente';
const STATE_FILE = path.join(STATE_DIR, 'estado.json');
const TZ = E.TZ_LOJAS || 'America/Recife';
const AGENT_VERSION = '1.0.0';
const URLS = manifestUrls(E.UPDATE_REPO, E.UPDATE_URLS);
const log = (...a) => console.log(new Date().toISOString(), '[agente]', ...a);

fs.mkdirSync(STATE_DIR, { recursive: true });
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } };
const writeState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
const installed = () => { try { return fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').replace(/^\uFEFF/, '').trim() || 'dev'; } catch { return 'dev'; } };
const hhmm = () => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(/^24/, '00');

/* ---------- Firebase (opcional: sem a chave, o agente só atualiza) ---------- */
let db = null;
try {
  const cred = E.GOOGLE_APPLICATION_CREDENTIALS && fs.existsSync(E.GOOGLE_APPLICATION_CREDENTIALS)
    ? cert(JSON.parse(fs.readFileSync(E.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'))) : applicationDefault();
  initializeApp({ credential: cred, projectId: E.FIREBASE_PROJECT_ID });
  db = getFirestore();
} catch (e) {
  log('sem Firebase (só atualização automática):', e.message);
}
const me = () => db?.doc(`platformServers/${ID}`);
let central = normalizeCentral();
let busy = false;

async function report(patch) {
  if (!db) return;
  try { await me().set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true }); } catch (e) { log('relatório', e.message); }
}

/* ---------- Backup das mídias ---------- */
const MIDIAS_DIR = E.MEDIA_DIR || (PLATFORM === 'windows' ? path.join(ROOT, 'dados', 'midias') : '/var/lib/vertice/midias');
const dia = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
let backupRodando = false;

async function backup({ force = false } = {}) {
  const c = backupConfig(E, { root: ROOT, platform: PLATFORM });
  if (!c.ligado || backupRodando) return;
  const s = readState();
  if (!force && !backupDevido({ hora: c.hora, agora: hhmm(), hoje: dia(), ultimoDia: s.backup?.dia })) return;
  backupRodando = true;
  const ini = Date.now();
  let res;
  try {
    if (!fs.existsSync(MIDIAS_DIR)) throw new Error('pasta das mídias não existe ainda');
    if (!destinoSeguro(MIDIAS_DIR, c.destino)) throw new Error('o destino do backup não pode ficar dentro da pasta das mídias');
    const r = await copiarIncremental(MIDIAS_DIR, c.destino);
    res = { ok: r.erros.length === 0, dia: dia(), at: new Date().toISOString(), destino: c.destino, copiados: r.copiados, mb: Math.round(r.bytes / 1e5) / 10,
      iguais: r.iguais, segundos: Math.round((Date.now() - ini) / 1000), erro: r.erros.slice(0, 3).join('; ') };
  } catch (e) {
    res = { ok: false, dia: dia(), at: new Date().toISOString(), destino: c.destino, erro: e.message };
  } finally { backupRodando = false; }
  writeState({ ...readState(), backup: res });
  log('backup das mídias:', res.ok ? `${res.copiados} arquivo(s), ${res.mb} MB` : `FALHOU: ${res.erro}`);
  await heartbeat();
}

/* ---------- Saúde ---------- */
async function health() {
  const get = async (url) => {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); return r.ok; } catch { return false; }
  };
  return {
    midias: await get('http://127.0.0.1:8787/health'),
    https: E.SERVER_DOMAIN ? await get(`https://${E.SERVER_DOMAIN}/health`) : null,
  };
}

async function heartbeat() {
  const s = readState();
  await report({
    id: ID, name: E.SERVER_NAME || E.SERVER_DOMAIN || ID, domain: E.SERVER_DOMAIN || '', platform: PLATFORM,
    version: installed(), agentVersion: AGENT_VERSION, node: process.version, os: `${os.type()} ${os.release()}`,
    hostname: os.hostname(), lastSeen: FieldValue.serverTimestamp(), health: await health(),
    available: s.available || null, status: s.status || 'ok', lastCheck: s.lastCheck || null, lastUpdate: s.lastUpdate || null,
    reason: s.reason || '', freeDiskGB: await freeDisk(), backup: s.backup || null,
  });
}

async function freeDisk() {
  try {
    const st = await fsp.statfs(PLATFORM === 'windows' ? 'C:/' : '/var/lib');
    return Math.round((st.bavail * st.bsize) / 1e8) / 10;
  } catch { return null; }
}

/* ---------- Atualização ---------- */
async function fetchJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'VerticeAgente', 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function download(m) {
  const file = path.join(STATE_DIR, `vertice-servidor-${m.version}.tgz`);
  for (const url of m.urls) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000), headers: { 'user-agent': 'VerticeAgente' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (sha !== m.sha256) throw new Error('SHA-256 não confere (arquivo corrompido ou adulterado)');
      await fsp.writeFile(file, buf);
      return file;
    } catch (e) {
      log('download falhou em', url, e.message);
    }
  }
  throw new Error('não consegui baixar o pacote de nenhum espelho');
}

async function extract(tgz, version) {
  const dir = path.join(STATE_DIR, `pacote-${version}`);
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  await run('tar', ['-xzf', tgz, '-C', dir]);
  const root = path.join(dir, 'vertice-servidor');
  if (!fs.existsSync(path.join(root, 'VERSION'))) throw new Error('pacote sem VERSION');
  return root;
}

/**
 * Roda o script de instalação FORA deste serviço (ele reinicia o agente no fim):
 * Linux com systemd-run; Windows com uma tarefa agendada como SYSTEM.
 */
async function launch(scriptArgs, label) {
  if (PLATFORM === 'linux') {
    await run('systemd-run', ['--unit', `vertice-${label}-${Date.now()}`, '--collect', '--property=Type=oneshot', '/bin/bash', ...scriptArgs]);
  } else {
    const logFile = path.join(ROOT, 'logs', `${label}.log`).replace(/\//g, '\\');
    const cmd = `cmd /c powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptArgs[0].replace(/\//g, '\\')}" ${scriptArgs.slice(1).join(' ')} > "${logFile}" 2>&1`;
    await run('schtasks', ['/Create', '/F', '/RU', 'SYSTEM', '/SC', 'ONCE', '/ST', '23:59', '/TN', `Vertice\\${label}`, '/TR', cmd]);
    await run('schtasks', ['/Run', '/TN', `Vertice\\${label}`]);
  }
}

async function checkUpdate({ force = false } = {}) {
  if (busy) return;
  busy = true;
  const state = readState();
  try {
    const found = (await Promise.allSettled(URLS.map(fetchJson))).filter((r) => r.status === 'fulfilled').map((r) => r.value);
    const m = newestManifest(found);
    const now = installed();
    // A última tentativa terminou? Se a versão não mudou, ela falhou (o script voltou para a anterior).
    if (state.attempt && Date.now() - state.attempt.at > 15 * 60_000) {
      const ok = now === state.attempt.version;
      state.lastUpdate = { from: state.attempt.from, to: state.attempt.version, at: state.attempt.at, ok };
      if (!ok) state.failedVersion = state.attempt.version;
      state.attempt = null;
      state.status = ok ? 'ok' : 'falhou';
    }
    const d = shouldUpdate({ installed: now, manifest: m, central, hhmm: hhmm(), force, failedVersion: state.failedVersion });
    Object.assign(state, { lastCheck: Date.now(), available: m?.version || state.available || null, reason: d.reason });
    if (!d.update) { writeState(state); return; }
    log(`atualizando ${now} → ${m.version} (${d.reason})`);
    state.status = 'atualizando';
    writeState(state);
    await heartbeat();
    const root = await extract(await download(m), m.version);
    const script = PLATFORM === 'linux' ? [path.join(root, 'deploy/vps/instalar.sh'), '--atualizar'] : [path.join(root, 'deploy/windows/instalar.ps1'), '-Atualizar'];
    state.attempt = { version: m.version, from: now, at: Date.now() };
    writeState(state);
    await launch(script, 'atualizacao');
  } catch (e) {
    log('atualização', e.message);
    Object.assign(state, { status: 'falhou', reason: e.message.slice(0, 200), lastCheck: Date.now() });
    writeState(state);
  } finally {
    busy = false;
  }
}

/* ---------- Configuração central ---------- */
async function applyCentralEnv() {
  const files = { midias: E.ENV_MIDIAS, alertas: E.ENV_ALERTAS };
  const changed = [];
  for (const [svc, file] of Object.entries(files)) {
    const values = filterEnv(svc, central.env[svc]);
    if (!file || !Object.keys(values).length || !fs.existsSync(file)) continue;
    const r = mergeEnvText(await fsp.readFile(file, 'utf8'), values);
    if (r.changed) { await fsp.writeFile(file, r.text); changed.push(svc); }
  }
  if (!changed.length) return;
  log('configuração central aplicada:', changed.join(', '));
  if (PLATFORM === 'linux') {
    for (const svc of changed) await run('systemctl', ['restart', `vertice-${svc}`]).catch((e) => log('reiniciar', svc, e.message));
  } else {
    await launch([path.join(ROOT, 'deploy/windows/instalar.ps1'), '-SoConfig'], 'configuracao').catch((e) => log('configuração', e.message));
  }
  await report({ lastConfig: { at: Date.now(), services: changed } });
}

/* ---------- Comandos do console (platformServers/{id}.command) ---------- */
async function onCommand(cmd) {
  const s = readState();
  if (!cmd?.id || s.lastCommand === cmd.id) return;
  s.lastCommand = cmd.id;
  writeState(s);
  log('comando do console:', cmd.type);
  if (cmd.type === 'update') await checkUpdate({ force: true });
  else if (cmd.type === 'check') await checkUpdate();
  else if (cmd.type === 'backup') await backup({ force: true });
  else if (cmd.type === 'config') await applyCentralEnv();
  else if (cmd.type === 'restart') {
    if (PLATFORM === 'linux') await run('systemctl', ['restart', 'vertice-midias', 'vertice-alertas']).catch(() => {});
    else await launch([path.join(ROOT, 'deploy/windows/instalar.ps1'), '-SoConfig'], 'reinicio').catch(() => {});
  }
  await report({ commandAck: { id: cmd.id, type: cmd.type, at: Date.now() } });
  await heartbeat();
}

/** Pacotes de versões antigas baixados pelo agente não ficam ocupando disco. */
async function cleanup() {
  const keep = installed();
  for (const f of await fsp.readdir(STATE_DIR).catch(() => [])) {
    const m = /^(?:pacote-|vertice-servidor-)(\d+\.\d+\.\d+)/.exec(f);
    if (m && m[1] !== keep) await fsp.rm(path.join(STATE_DIR, f), { recursive: true, force: true }).catch(() => {});
  }
}

/* ---------- Início ---------- */
cleanup();
log(`agente ${AGENT_VERSION} · servidor ${ID} (${PLATFORM}) · versão instalada ${installed()} · espelhos: ${URLS.length}`);
if (db) {
  db.doc('platformConfig/servers').onSnapshot((snap) => {
    central = normalizeCentral(snap.data());
    applyCentralEnv().catch((e) => log('configuração', e.message));
  }, (e) => log('configuração central', e.message));
  me().onSnapshot((snap) => { const c = snap.data()?.command; if (c) onCommand(c).catch((e) => log('comando', e.message)); }, (e) => log('comandos', e.message));
}
setTimeout(() => { heartbeat(); checkUpdate(); }, 20_000);
setInterval(heartbeat, 5 * 60_000);
// Procura versão nova a cada 10 minutos: com "assim que sair", o servidor fica em dia logo depois da publicação.
setInterval(() => checkUpdate(), 10 * 60_000);
// Backup das mídias: uma vez por dia, depois da hora marcada (padrão 03:30).
setTimeout(() => backup().catch((e) => log('backup', e.message)), 90_000);
setInterval(() => backup().catch((e) => log('backup', e.message)), 10 * 60_000);
