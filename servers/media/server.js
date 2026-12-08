// Vértice — servidor de mídias.
//
// Guarda os arquivos que o painel envia e entrega para as TVs.
// Não precisa de chave de serviço do Firebase: quem envia manda o próprio token de login
// (ID token do Firebase Auth). O servidor confere a assinatura do token com as chaves públicas
// do Google e pergunta ao Firestore, com o mesmo token, qual é o papel da pessoa na empresa.
//
//   PUT    /v1/files/companies/{empresa}/media/{arquivo}   envia (editor, admin ou proprietário)
//   DELETE /v1/files/companies/{empresa}/media/{arquivo}   apaga
//   GET    /m/{empresa}/{arquivo}                          baixa (TVs e painel; aceita Range)
//   PUT    /v1/public/{empresa}/{mural}/{arquivo}           foto do público (Foto no telão; login anônimo)
//   POST   /v1/ai/{empresa}/texto                           textos de oferta com IA (editor; precisa de ANTHROPIC_API_KEY)
//   POST   /v1/ai/{empresa}/agente                          assistente de IA do painel (qualquer pessoa da empresa)
//   GET    /q/{empresa}/{mídia}?t={tela}                    QR na tela: conta a leitura e leva ao destino
//   GET    /v1/qr/{empresa}                                 leituras do QR (qualquer pessoa da empresa)
//   PUT    /v1/internal/files/companies/{empresa}/media/{arquivo}  envio do próprio servidor (Vera no WhatsApp; INTERNAL_TOKEN, só de 127.0.0.1)
//   GET    /health                                         verificação rápida
//
// Configuração por variáveis de ambiente (ou arquivo .env ao lado deste):
//   FIREBASE_PROJECT_ID   id do projeto Firebase do Vértice (obrigatório)
//   PUBLIC_URL            endereço público, ex.: https://midias.vettasistemas.com.br
//                         (vazio = IP deste PC na rede local, ex.: http://192.168.0.10:8787)
//   PORT                  porta (padrão 8787)
//   HOST                  interface (padrão todas; na VPS 127.0.0.1, atrás do Caddy com HTTPS)
//   DATA_DIR              pasta das mídias (padrão ./data)
//   MAX_UPLOAD_MB         tamanho máximo por arquivo (padrão 500)
//   ALLOWED_ORIGINS       origens do painel separadas por vírgula (padrão *)
//   PUBLIC_MAX_MB         tamanho máximo da foto do público (padrão 6)
//   GEMINI_API_KEY        chave do Gemini (Google AI Studio, tem camada gratuita): textos, Vera e estimativas
//   GEMINI_MODEL          modelo do Gemini (padrão gemini-flash-latest); GEMINI_FAST_MODEL para os textos curtos
//   AI_PROVIDER           gemini ou anthropic (vazio = Gemini quando tem a chave dele)
//   ANTHROPIC_API_KEY     chave da API da Anthropic (opcional, paga)
//   AI_MODEL              modelo (padrão claude-haiku-5-5)
//   AI_DAILY_LIMIT        pedidos de IA por empresa por dia (padrão 60)
//   AGENT_MODEL           modelo do assistente (padrão claude-sonnet-5-5)
//   AGENT_DAILY_LIMIT     mensagens do assistente por empresa por dia (padrão 300)
//   INTERNAL_TOKEN        segredo do serviço de alertas para gravar mídias recebidas pelo WhatsApp (vazio = desligado)
//   FIREBASE_AUTH_EMULATOR_HOST / FIRESTORE_EMULATOR_HOST  só para testes locais
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { createRemoteJWKSet, jwtVerify, decodeJwt } from 'jose';
import { audienceQuery, parseAudienceOsm, audiencePrompt, normalizeAudienceAi, AUDIENCE_AI_TOOL } from '@vertice/shared/audience';
import { llmConfig, llmChain, callLLM, llmText } from '@vertice/shared/llm';
import { densityQuery, parseDensity, densityKey, packDensity, splitBbox, mergeDensity, bboxSideKm, overpassFailed, DENSITY_MIRRORS, DENSITY_FRESH_DAYS } from '@vertice/shared/density';
import { soundtrackToken, soundtrackZones, soundtrackNowPlaying, soundtrackAction } from '@vertice/shared/soundtrack';

const HERE = path.dirname(fileURLToPath(import.meta.url));
loadDotEnv(path.join(HERE, '.env'));

const PROJECT = process.env.FIREBASE_PROJECT_ID;
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || undefined;
const DATA_DIR = path.resolve(HERE, process.env.DATA_DIR || 'data');
const MAX_BYTES = Number(process.env.MAX_UPLOAD_MB || 500) * 1024 * 1024;
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://${lanAddress()}:${PORT}`).replace(/\/$/, '');
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
const AUTH_EMU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN || '';
const FS_EMU = process.env.FIRESTORE_EMULATOR_HOST;

if (!PROJECT) {
  console.error('[midias] Defina FIREBASE_PROJECT_ID (no .env ou no ambiente).');
  process.exit(1);
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const FILE = /^[A-Za-z0-9_-]{1,80}\.(jpe?g|png|webp|gif|mp4|webm)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };
const WRITERS = new Set(['editor', 'admin', 'owner']);
const PUBLIC_MAX = Number(process.env.PUBLIC_MAX_MB || 6) * 1024 * 1024;
const PUBLIC_FILE = /^[A-Za-z0-9_-]{1,80}\.jpg$/;
// IA: Gemini (camada gratuita do Google AI Studio) ou Anthropic. A chave pode vir do .env do servidor,
// da Vetta (criada no console) ou da própria empresa (criada em Empresa › Assistente de IA): fica em
// AI_KEYS_DIR, um arquivo por empresa, nunca no Firestore. Ordem: empresa > Vetta > .env.
const AI_KEYS_DIR = path.resolve(process.env.AI_KEYS_DIR || path.join(DATA_DIR, '.ia'));
function readKeyFile(name) {
  try { return JSON.parse(fs.readFileSync(path.join(AI_KEYS_DIR, `${name}.json`), 'utf8')); } catch { return null; }
}
/** Variáveis de IA para esta empresa (com as chaves dela ou da Vetta por cima do .env). Groq e Gemini juntos: um é reserva do outro. */
function aiEnv(cid) {
  const pick = (suffix) => {
    const own = cid && readKeyFile(`${cid}${suffix}`);
    const vetta = readKeyFile(`_vetta${suffix}`);
    return own?.key ? own : vetta?.key ? vetta : null;
  };
  const g = pick('');
  const q = pick('.groq');
  if (!g && !q) return process.env;
  return {
    ...process.env,
    ...(g ? { GEMINI_API_KEY: g.key, ...(g.model ? { GEMINI_MODEL: g.model, GEMINI_FAST_MODEL: g.model } : {}) } : {}),
    ...(q ? { GROQ_API_KEY: q.key, ...(q.model ? { GROQ_MODEL: q.model, GROQ_FAST_MODEL: q.model } : {}) } : {}),
    // Sem chave de Groq guardada, vale o que o painel escolheu antes (Gemini).
    ...(q ? {} : { AI_PROVIDER: 'gemini' }),
  };
}
const aiSource = (cid) => (readKeyFile(cid)?.key || readKeyFile(`${cid}.groq`)?.key ? 'empresa' : readKeyFile('_vetta')?.key || readKeyFile('_vetta.groq')?.key ? 'vetta' : llmConfig(process.env) ? 'servidor' : null);
const AI_DAILY = Number(process.env.AI_DAILY_LIMIT || 60);
const AGENT_DAILY = Number(process.env.AGENT_DAILY_LIMIT || 300);
const MEMBERS = new Set(['viewer', 'editor', 'admin', 'owner']);
const ADMINS = new Set(['admin', 'owner']);
const AUDIENCE_DAILY = Number(process.env.AUDIENCE_DAILY_LIMIT || 200);
const OVERPASS = (process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',').map((s) => s.trim()).filter(Boolean);
const UA = 'VerticeSignage/1.0 (+https://vettati.com.br)';

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

/** Confere o token de login e devolve o uid. */
async function verifyToken(token) {
  if (AUTH_EMU) {
    // O emulador do Auth emite tokens sem assinatura; só aceitamos isso com o emulador ligado.
    const p = decodeJwt(token);
    if (p.aud !== PROJECT) throw new Error('token de outro projeto');
    return p.user_id || p.sub;
  }
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${PROJECT}`,
    audience: PROJECT,
    algorithms: ['RS256'],
  });
  if (!payload.sub) throw new Error('token sem usuário');
  return payload.sub;
}

/** Papel da pessoa na empresa, lido do Firestore com o próprio token (as regras decidem). */
const roleCache = new Map();
async function roleOf(token, uid, cid) {
  const key = `${uid}:${cid}`;
  const hit = roleCache.get(key);
  if (hit && hit.until > Date.now()) return hit.role;
  const base = FS_EMU ? `http://${FS_EMU}` : 'https://firestore.googleapis.com';
  const url = `${base}/v1/projects/${PROJECT}/databases/(default)/documents/companies/${cid}/members/${uid}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  let role = null;
  if (res.ok) role = (await res.json())?.fields?.role?.stringValue || null;
  else if (res.status !== 403 && res.status !== 404) throw new Error(`Firestore respondeu ${res.status}`);
  roleCache.set(key, { role, until: Date.now() + 60_000 });
  return role;
}

/** Campo do Firestore REST → valor JS (só os tipos que a empresa usa). */
function fsValue(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('nullValue' in v) return null;
  return undefined;
}

/** Plano da empresa (cota e licença), lido com o token de quem envia. Cache de 1 minuto. */
const companyCache = new Map();
async function companyOf(token, cid) {
  const hit = companyCache.get(cid);
  if (hit && hit.until > Date.now()) return hit.data;
  const base = FS_EMU ? `http://${FS_EMU}` : 'https://firestore.googleapis.com';
  const res = await fetch(`${base}/v1/projects/${PROJECT}/databases/(default)/documents/companies/${cid}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const f = (await res.json())?.fields || {};
  const data = Object.fromEntries(['status', 'trialEndsAt', 'paidUntil', 'graceDays', 'storageQuotaMB'].map((k) => [k, fsValue(f[k])]));
  companyCache.set(cid, { data, until: Date.now() + 60_000 });
  return data;
}

/** Mesma conta de packages/shared/src/license.js (o servidor é instalado sozinho, sem o pacote). */
function licenseBlocked(c, now = Date.now()) {
  const status = c.status || 'active';
  if (status === 'suspended' || status === 'canceled') return true;
  if (status === 'trial') return !c.trialEndsAt || c.trialEndsAt <= now;
  if (!c.paidUntil) return false;
  const grace = Number.isFinite(c.graceDays) ? c.graceDays : 5;
  return now >= c.paidUntil + grace * 86400000;
}

/** Espaço usado de verdade pela empresa (soma dos arquivos na pasta dela), com cache. */
const usageCache = new Map();
async function usageOf(cid) {
  if (usageCache.has(cid)) return usageCache.get(cid);
  let total = 0;
  try {
    for (const f of await fsp.readdir(path.join(DATA_DIR, cid), { withFileTypes: true })) {
      if (f.isFile() && !f.name.endsWith('.part')) total += (await fsp.stat(path.join(DATA_DIR, cid, f.name))).size;
    }
  } catch { /* pasta ainda não existe */ }
  usageCache.set(cid, total);
  return total;
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (ORIGINS.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin && ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function send(res, status, body) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json' });
  res.end(data);
}

function filePath(cid, name) {
  if (!ID.test(cid) || !FILE.test(name)) return null;
  return path.join(DATA_DIR, cid, name);
}

async function authorize(req, cid, allowed = WRITERS) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return { status: 401, error: 'Faça login no painel.' };
  let uid;
  try {
    uid = await verifyToken(m[1]);
  } catch {
    return { status: 401, error: 'Sessão inválida ou expirada.' };
  }
  const role = await roleOf(m[1], uid, cid);
  if (!allowed.has(role)) return { status: 403, error: allowed === WRITERS ? 'Sem permissão para mídias desta empresa.' : 'Você não faz parte desta empresa.' };
  return { uid, role, token: m[1] };
}

async function handleUpload(req, res, cid, name) {
  const dest = filePath(cid, name);
  if (!dest) return send(res, 400, { error: 'Nome de arquivo inválido.' });
  const auth = await authorize(req, cid);
  if (auth.error) return send(res, auth.status, { error: auth.error });

  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BYTES) return send(res, 413, { error: `Arquivo acima de ${MAX_BYTES / 1048576} MB.` });
  // Plano: licença em dia e espaço disponível, conferidos aqui (o painel também avisa antes).
  const company = await companyOf(auth.token, cid);
  if (company && licenseBlocked(company)) return send(res, 402, { error: 'A assinatura desta empresa está bloqueada. Regularize com a Vetta Sistemas para enviar mídias.' });
  const quota = (company?.storageQuotaMB || 0) * 1048576;
  const room = quota ? quota - (await usageOf(cid)) : Infinity;
  if (declared && declared > room) return send(res, 413, { error: 'Sem espaço no plano. Exclua mídias antigas ou amplie o plano.' });
  const ext = name.split('.').pop().toLowerCase();
  const type = (req.headers['content-type'] || '').split(';')[0];
  if (type && type !== MIME[ext] && !(ext === 'jpg' && type === 'image/jpeg')) {
    return send(res, 415, { error: 'Tipo de arquivo não confere com a extensão.' });
  }

  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = `${dest}.${crypto.randomBytes(4).toString('hex')}.part`;
  let received = 0;
  try {
    await pipeline(
      req,
      async function* limit(src) {
        for await (const chunk of src) {
          received += chunk.length;
          if (received > MAX_BYTES) throw Object.assign(new Error('grande demais'), { code: 'TOO_BIG' });
          if (received > room) throw Object.assign(new Error('sem espaço'), { code: 'NO_ROOM' });
          yield chunk;
        }
      },
      fs.createWriteStream(part),
    );
    if (!received) throw Object.assign(new Error('vazio'), { code: 'EMPTY' });
    await fsp.rename(part, dest);
    usageCache.delete(cid);
  } catch (e) {
    await fsp.rm(part, { force: true });
    if (e.code === 'TOO_BIG') return send(res, 413, { error: `Arquivo acima de ${MAX_BYTES / 1048576} MB.` });
    if (e.code === 'EMPTY') return send(res, 400, { error: 'Arquivo vazio.' });
    if (e.code === 'NO_ROOM') return send(res, 413, { error: 'Sem espaço no plano. Exclua mídias antigas ou amplie o plano.' });
    throw e;
  }
  log('upload', cid, name, received, auth.uid);
  send(res, 201, { url: `${PUBLIC_URL}/m/${cid}/${name}`, sizeBytes: received });
}

/**
 * Envio do próprio servidor (o serviço de alertas, com a Vera no WhatsApp). Ele já conferiu a pessoa,
 * a assinatura e o espaço do plano; aqui só o segredo, a origem local, o tipo e o tamanho.
 */
async function handleInternalUpload(req, res, cid, name) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1] || '';
  // Local de verdade: nem Caddy nem túnel na frente (eles mandam X-Forwarded-For / Cf-Connecting-Ip).
  const local = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '')
    && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'] && !req.headers['x-real-ip'];
  const good = INTERNAL_TOKEN && token.length === INTERNAL_TOKEN.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(INTERNAL_TOKEN));
  if (!good || !local) return send(res, 403, { error: 'Sem permissão.' });
  const dest = filePath(cid, name);
  if (!dest || !ID.test(cid)) return send(res, 400, { error: 'Nome de arquivo inválido.' });
  const ext = name.split('.').pop().toLowerCase();
  const type = (req.headers['content-type'] || '').split(';')[0];
  if (type !== MIME[ext] && !(ext === 'jpg' && type === 'image/jpeg')) return send(res, 415, { error: 'Tipo de arquivo não confere com a extensão.' });
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = `${dest}.${crypto.randomBytes(4).toString('hex')}.part`;
  let received = 0;
  try {
    await pipeline(req, async function* limit(src) {
      for await (const chunk of src) {
        received += chunk.length;
        if (received > MAX_BYTES) throw Object.assign(new Error('grande demais'), { code: 'TOO_BIG' });
        yield chunk;
      }
    }, fs.createWriteStream(part));
    if (!received) throw Object.assign(new Error('vazio'), { code: 'EMPTY' });
    await fsp.rename(part, dest);
    usageCache.delete(cid);
  } catch (e) {
    await fsp.rm(part, { force: true });
    if (e.code === 'TOO_BIG') return send(res, 413, { error: 'Arquivo grande demais.' });
    if (e.code === 'EMPTY') return send(res, 400, { error: 'Arquivo vazio.' });
    throw e;
  }
  log('upload-interno', cid, name, received);
  send(res, 201, { url: `${PUBLIC_URL}/m/${cid}/${name}`, sizeBytes: received });
}

async function handleDelete(req, res, cid, name) {
  const dest = filePath(cid, name);
  if (!dest) return send(res, 400, { error: 'Nome de arquivo inválido.' });
  const auth = await authorize(req, cid);
  if (auth.error) return send(res, auth.status, { error: auth.error });
  await fsp.rm(dest, { force: true });
  usageCache.delete(cid);
  log('delete', cid, name, 0, auth.uid);
  res.writeHead(204);
  res.end();
}

async function handleGet(req, res, cid, name) {
  const file = filePath(cid, name);
  if (!file) return send(res, 404, 'Não encontrado');
  let st;
  try {
    st = await fsp.stat(file);
  } catch {
    return send(res, 404, 'Não encontrado');
  }
  const type = MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
  // O id do arquivo nunca é reaproveitado: pode guardar em cache para sempre.
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Last-Modified': st.mtime.toUTCString(),
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  if (range) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), st.size - 1);
    } else if (range[2]) {
      start = Math.max(0, st.size - Number(range[2]));
    }
    if (start >= st.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = String(end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  await pipeline(fs.createReadStream(file, { start, end }), res).catch(() => {});
}

/** Mural público (leitura pública nas regras do Firestore), lido com o token de quem envia. */
async function boardOf(token, cid, bid) {
  const base = FS_EMU ? `http://${FS_EMU}` : 'https://firestore.googleapis.com';
  const res = await fetch(`${base}/v1/projects/${PROJECT}/databases/(default)/documents/companies/${cid}/commentBoards/${bid}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const f = (await res.json())?.fields || {};
  return { open: fsValue(f.open), kind: fsValue(f.kind) };
}

/** Limite simples por aparelho (memória): 3 fotos a cada 10 minutos, como os comentários. */
const publicHits = new Map();
function publicAllowed(uid, now = Date.now()) {
  const list = (publicHits.get(uid) || []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 3) return false;
  list.push(now);
  publicHits.set(uid, list);
  return true;
}

/**
 * Foto do público (Foto no telão). Quem envia é um usuário anônimo do Firebase; o mural precisa
 * existir, ser de fotos e estar aberto. O nome do arquivo começa com "p-{mural}-" (as regras do
 * Firestore só aceitam fotos desse mural) e a foto conta no espaço da empresa.
 */
async function handlePublicUpload(req, res, cid, bid, name) {
  if (!ID.test(cid) || !ID.test(bid) || !PUBLIC_FILE.test(name)) return send(res, 400, { error: 'Envio inválido.' });
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return send(res, 401, { error: 'Abra a página do mural de novo.' });
  let uid;
  try { uid = await verifyToken(m[1]); } catch { return send(res, 401, { error: 'Abra a página do mural de novo.' }); }
  if ((req.headers['content-type'] || '').split(';')[0] !== 'image/jpeg') return send(res, 415, { error: 'Envie uma foto.' });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > PUBLIC_MAX) return send(res, 413, { error: 'Foto grande demais.' });
  const board = await boardOf(m[1], cid, bid);
  if (!board || board.kind !== 'photos') return send(res, 404, { error: 'Mural não encontrado.' });
  if (board.open !== true) return send(res, 403, { error: 'O mural está fechado.' });
  if (!publicAllowed(uid)) return send(res, 429, { error: 'Você já mandou 3 fotos. Espere alguns minutos.' });
  const file = `p-${bid}-${name.replace(/\.jpg$/, '').slice(-40)}.jpg`;
  const dest = filePath(cid, file);
  if (!dest) return send(res, 400, { error: 'Envio inválido.' });
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = `${dest}.${crypto.randomBytes(4).toString('hex')}.part`;
  let received = 0;
  let head = null;
  try {
    await pipeline(req, async function* limit(src) {
      for await (const chunk of src) {
        received += chunk.length;
        if (!head) head = chunk.subarray(0, 3);
        if (received > PUBLIC_MAX) throw Object.assign(new Error('grande'), { code: 'TOO_BIG' });
        yield chunk;
      }
    }, fs.createWriteStream(part));
    // Confere que é mesmo um JPEG (FF D8 FF), não só o cabeçalho dizendo que é.
    if (!head || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) throw Object.assign(new Error('tipo'), { code: 'NOT_JPEG' });
    await fsp.rename(part, dest);
    usageCache.delete(cid);
  } catch (e) {
    await fsp.rm(part, { force: true });
    if (e.code === 'TOO_BIG') return send(res, 413, { error: 'Foto grande demais.' });
    if (e.code === 'NOT_JPEG') return send(res, 415, { error: 'Envie uma foto.' });
    throw e;
  }
  log('foto-publico', cid, bid, received, uid);
  send(res, 201, { url: `${PUBLIC_URL}/m/${cid}/${file}` });
}

/** Lê o corpo JSON (pequeno). */
async function readJson(req, max = 8192) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > max) throw Object.assign(new Error('grande'), { code: 'TOO_BIG' });
  }
  return JSON.parse(body || '{}');
}

const aiUse = new Map();
/**
 * Sugestões de texto para peças do Estúdio (oferta, aviso). A chave da IA fica só aqui no servidor;
 * cada empresa tem um limite por dia. Devolve 3 opções curtas em JSON.
 */
async function handleAi(req, res, cid) {
  if (!llmConfig(aiEnv(cid))) return send(res, 503, { error: 'A IA não está ligada. Um administrador cria a chave grátis em Empresa › Assistente de IA.' });
  if (!ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  const auth = await authorize(req, cid);
  if (auth.error) return send(res, auth.status, { error: auth.error });
  const company = await companyOf(auth.token, cid);
  if (company && licenseBlocked(company)) return send(res, 402, { error: 'A assinatura desta empresa está bloqueada.' });
  const day = new Date().toISOString().slice(0, 10);
  const key = `${cid}:${day}`;
  const used = aiUse.get(key) || 0;
  if (used >= AI_DAILY) return send(res, 429, { error: `Limite de ${AI_DAILY} sugestões por dia atingido. Amanhã libera de novo.` });
  let input;
  try { input = await readJson(req, 24576); } catch { return send(res, 400, { error: 'Pedido inválido.' }); }
  const clip = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
  // Usos: textos de peça (padrão), quiz, ajuda da Academia, campanha inteira e tradução.
  const mode = ['quiz', 'help', 'campaign', 'translate'].includes(input.mode) ? input.mode : 'text';
  let prompt;
  let maxTokens = 600;
  if (mode === 'campaign') {
    maxTokens = 1800;
    const brief = {
      objetivo: clip(input.goal, 200), loja: clip(input.store, 60), segmento: clip(input.segment, 40),
      produtos: clip(input.products, 600), periodo: clip(input.period, 80), tom: clip(input.tone, 30), horario: clip(input.hours, 60),
    };
    prompt = [
      'Você monta campanhas para TVs de lojas pequenas no Brasil (digital signage), lidas de longe em poucos segundos.',
      'Monte uma campanha em português do Brasil, sem emojis e sem exagero. Não invente preço, desconto, prazo ou condição: use só o que estiver no pedido; se faltar preço, deixe o preço vazio.',
      'Peças (3 a 5) usam um destes modelos e campos:',
      'offer: badge (até 16), product (até 40), detail (até 60), oldPrice e price (só números com vírgula, ex.: 38,00), unit (até 10), footnote (até 60)',
      'notice: icon (clock, info, star, heart, gift, alert), overline (até 24), title (até 50), text (até 160)',
      'event: overline (até 24), title (até 50), date (até 30), time (até 30), place (até 40)',
      'welcome: overline (até 30), title (até 40), text (até 120)',
      'Também: um nome curto para a campanha, uma frase para a faixa de letreiro (até 90) e as faixas de horário em que ela deve passar (dias 0=dom … 6=sáb, horas HH:MM).',
      'Responda só com JSON: {"name":"","ticker":"","slots":[{"days":[1,2,3,4,5],"start":"08:00","end":"18:00"}],"pieces":[{"template":"offer","seconds":12,"fields":{}}]}.',
      `Pedido: ${JSON.stringify(brief)}`,
    ].join('\n');
  } else if (mode === 'translate') {
    maxTokens = 1800;
    const langs = (Array.isArray(input.langs) ? input.langs : []).filter((l) => ['en', 'es', 'fr', 'it', 'de'].includes(l)).slice(0, 3);
    const texts = Object.fromEntries(Object.entries(input.texts || {}).slice(0, 20).map(([k, v]) => [clip(k, 30), clip(v, 300)]).filter(([, v]) => v.trim()));
    if (!langs.length || !Object.keys(texts).length) return send(res, 400, { error: 'Nada para traduzir.' });
    input._langs = langs;
    input._keys = Object.keys(texts);
    prompt = [
      'Traduza os textos curtos de uma TV de loja (digital signage) do português do Brasil para os idiomas pedidos.',
      'Mantenha o sentido e o tamanho parecido; preços, números, horários e nomes próprios ficam iguais. Sem emojis.',
      `Idiomas: ${langs.join(', ')}.`,
      'Responda só com JSON: {"en":{"chave":"texto"},"es":{"chave":"texto"}} (as mesmas chaves do pedido).',
      `Textos: ${JSON.stringify(texts)}`,
    ].join('\n');
  } else if (mode === 'quiz') {
    const count = Math.max(3, Math.min(15, Number(input.count) || 10));
    maxTokens = 1500;
    prompt = [
      'Você cria perguntas de quiz para TVs de empresas no Brasil (lidas de longe, em poucos segundos).',
      `Crie ${count} perguntas de múltipla escolha em português do Brasil sobre: ${JSON.stringify(clip(input.topic, 80) || 'conhecimentos gerais')}.`,
      'Só fatos certos e estáveis, que não mudam com o tempo; nada de política, religião, tragédias ou temas sensíveis.',
      'Cada pergunta com 1 resposta certa e 3 erradas plausíveis. Pergunta até 110 letras; respostas até 40.',
      'Responda só com JSON: {"questions":[["pergunta","certa","errada","errada","errada"]]}.',
    ].join('\n');
  } else if (mode === 'help') {
    maxTokens = 700;
    prompt = [
      'Você é o assistente de ajuda do Vértice, um sistema de digital signage (TVs com propaganda e avisos) da Vetta Sistemas.',
      'Responda em português do Brasil, em até 6 frases curtas, dizendo em que menu do painel clicar.',
      'Use só o que está no mapa do painel abaixo e o bom senso; se não souber, diga que não sabe e sugira falar com a Vetta Sistemas.',
      'Não trate de pagamentos, senhas ou dados de outras empresas. Texto simples, sem markdown.',
      `Mapa do painel:\n${clip(input.context, 6000)}`,
      `Pergunta: ${JSON.stringify(clip(input.question, 300))}`,
    ].join('\n');
  } else {
    const kind = ['offer', 'notice', 'event', 'welcome', 'menu'].includes(input.kind) ? input.kind : 'offer';
    const brief = {
      tipo: kind, produto: clip(input.product, 80), preco: clip(input.price, 20), loja: clip(input.store, 60),
      segmento: clip(input.segment, 40), tom: clip(input.tone, 30), detalhes: clip(input.details, 240),
    };
    prompt = [
      'Você escreve textos curtos para TVs de lojas pequenas no Brasil (digital signage), lidos de longe em poucos segundos.',
      'Escreva 3 opções diferentes em português do Brasil, sem emojis, sem exagero e sem prometer o que o pedido não diz.',
      'Não invente preço, desconto, prazo ou condição: use só o que estiver no pedido.',
      'Responda só com JSON: {"options":[{"badge":"","title":"","detail":"","footnote":""}]}.',
      'Limites: badge até 16 letras (ex.: SÓ HOJE), title até 32, detail até 70, footnote até 60 (pode ficar vazio).',
      `Pedido: ${JSON.stringify(brief)}`,
    ].join('\n');
  }
  aiUse.set(key, used + 1);
  let text;
  try {
    text = llmText(await callLLM({ env: aiEnv(cid), fast: true, max: maxTokens, messages: [{ role: 'user', content: prompt }] }));
  } catch (e) {
    log('ia-erro', cid, e.status || 'rede', String(e.message).slice(0, 160));
    return send(res, 502, { error: 'A IA não respondeu agora. Tente de novo em instantes.' });
  }
  if (mode === 'help') {
    const answer = text.replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 1500);
    if (!answer) return send(res, 502, { error: 'O assistente não respondeu agora. Tente de novo.' });
    log('ia-ajuda', cid, auth.uid, used + 1);
    return send(res, 200, { answer, left: AI_DAILY - used - 1 });
  }
  const asJson = () => { try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return null; } };
  if (mode === 'campaign') {
    const j = asJson() || {};
    const LIMITS = {
      offer: { badge: 16, product: 40, detail: 60, oldPrice: 12, price: 12, unit: 10, footnote: 60 },
      notice: { icon: 12, overline: 24, title: 50, text: 160 },
      event: { overline: 24, title: 50, date: 30, time: 30, place: 40 },
      welcome: { overline: 30, title: 40, text: 120 },
    };
    const pieces = (Array.isArray(j.pieces) ? j.pieces : []).slice(0, 5).map((p) => {
      const t = LIMITS[p?.template] ? p.template : null;
      if (!t) return null;
      const fields = Object.fromEntries(Object.entries(LIMITS[t]).map(([k, n]) => [k, clip(p.fields?.[k], n)]).filter(([, v]) => v));
      return { template: t, seconds: Math.max(6, Math.min(30, Number(p.seconds) || 12)), fields };
    }).filter((p) => p && Object.keys(p.fields).length);
    const hhmm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v) ? v : d);
    const slots = (Array.isArray(j.slots) ? j.slots : []).slice(0, 4).map((x) => ({
      days: [...new Set((Array.isArray(x?.days) ? x.days : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort(),
      start: hhmm(x?.start, '08:00'), end: hhmm(x?.end, '18:00'),
    })).filter((x) => x.days.length && x.start < x.end);
    if (!pieces.length) return send(res, 502, { error: 'A IA respondeu fora do formato. Tente de novo.' });
    log('ia-campanha', cid, auth.uid, used + 1);
    return send(res, 200, { name: clip(j.name, 60) || 'Campanha', ticker: clip(j.ticker, 90), slots: slots.length ? slots : [{ days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '18:00' }], pieces, left: AI_DAILY - used - 1 });
  }
  if (mode === 'translate') {
    const j = asJson() || {};
    const out = {};
    for (const l of input._langs) {
      const t = j[l] && typeof j[l] === 'object' ? j[l] : null;
      if (t) out[l] = Object.fromEntries(input._keys.map((k) => [k, clip(t[k], 300)]).filter(([, v]) => v));
    }
    if (!Object.keys(out).length) return send(res, 502, { error: 'A IA respondeu fora do formato. Tente de novo.' });
    log('ia-traducao', cid, auth.uid, used + 1);
    return send(res, 200, { translations: out, left: AI_DAILY - used - 1 });
  }
  if (mode === 'quiz') {
    let qs = [];
    try { qs = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).questions || []; } catch { qs = []; }
    qs = qs.filter((q) => Array.isArray(q) && q.length >= 3).slice(0, 15).map((q) => q.slice(0, 5).map((x, i) => clip(x, i ? 40 : 110).replace(/\|/g, '/')));
    if (!qs.length) return send(res, 502, { error: 'A IA respondeu fora do formato. Tente de novo.' });
    log('ia-quiz', cid, auth.uid, used + 1);
    return send(res, 200, { questions: qs, left: AI_DAILY - used - 1 });
  }
  let options = [];
  try { options = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).options || []; } catch { options = []; }
  options = options.slice(0, 3).map((o) => ({ badge: clip(o.badge, 16), title: clip(o.title, 32), detail: clip(o.detail, 70), footnote: clip(o.footnote, 60) })).filter((o) => o.title);
  if (!options.length) return send(res, 502, { error: 'A IA respondeu fora do formato. Tente de novo.' });
  log('ia', cid, auth.uid, used + 1);
  send(res, 200, { options, left: AI_DAILY - used - 1 });
}


/* ---------------- QR na tela: leituras ---------------- */

// Leituras por empresa num arquivo JSON (fora da pasta das mídias, não conta no espaço do plano).
// Nada de IP ou dado pessoal: só a contagem por mídia, tela, dia e hora (LGPD). "Aparelhos" é uma
// estimativa de pessoas diferentes no dia, com um resumo embaralhado que muda todo dia.
const QR_DIR = path.join(DATA_DIR, '.qr');
const qrMem = new Map(); // cid → { data, dirty }
const qrSalt = crypto.randomBytes(16).toString('hex');
const qrSeen = new Map(); // `${dia}` → Set(resumos)

async function qrLoad(cid) {
  if (qrMem.has(cid)) return qrMem.get(cid);
  let data = { media: {} };
  try { data = JSON.parse(await fsp.readFile(path.join(QR_DIR, `${cid}.json`), 'utf8')); } catch { /* ainda sem leituras */ }
  const entry = { data, dirty: false };
  qrMem.set(cid, entry);
  return entry;
}

async function qrFlush() {
  for (const [cid, e] of qrMem) {
    if (!e.dirty) continue;
    e.dirty = false;
    try {
      await fsp.mkdir(QR_DIR, { recursive: true });
      const file = path.join(QR_DIR, `${cid}.json`);
      await fsp.writeFile(`${file}.tmp`, JSON.stringify(e.data));
      await fsp.rename(`${file}.tmp`, file);
    } catch (err) {
      e.dirty = true;
      console.error('[midias] leituras do QR', err.message);
    }
  }
}
setInterval(qrFlush, 15_000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => qrFlush().finally(() => process.exit(0)));

/** Hora local das lojas (as contas por hora e por dia seguem o fuso do Brasil). */
const QR_TZ = process.env.TZ_LOJAS || 'America/Recife';
function localParts(now = Date.now()) {
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: QR_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).format(new Date(now));
  return { day: p.slice(0, 10), hour: Number(p.slice(11, 13)) % 24 };
}

async function qrRecord(cid, mid, screenId, req) {
  const e = await qrLoad(cid);
  const now = Date.now();
  const { day, hour } = localParts(now);
  const m = e.data.media[mid] || (e.data.media[mid] = { total: 0, unique: 0, last: 0, days: {}, hours: Array(24).fill(0), screens: {} });
  m.total += 1;
  m.last = now;
  m.days[day] = (m.days[day] || 0) + 1;
  m.hours[hour] = (m.hours[hour] || 0) + 1;
  if (screenId && ID.test(screenId)) {
    const sc = m.screens[screenId] || (m.screens[screenId] = { n: 0, last: 0 });
    sc.n += 1;
    sc.last = now;
    // Por dia também (audiência da tela nos últimos 30 dias); guarda 120 dias.
    sc.days = sc.days || {};
    sc.days[day] = (sc.days[day] || 0) + 1;
    for (const k of Object.keys(sc.days).sort().slice(0, Math.max(0, Object.keys(sc.days).length - 120))) delete sc.days[k];
  }
  // Pessoas diferentes no dia (sem guardar quem): resumo de IP + navegador + dia, só na memória.
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const digest = crypto.createHash('sha256').update(`${qrSalt}|${day}|${ip}|${req.headers['user-agent'] || ''}|${mid}`).digest('hex').slice(0, 20);
  if (!qrSeen.has(day)) { qrSeen.clear(); qrSeen.set(day, new Set()); }
  const seen = qrSeen.get(day);
  if (!seen.has(digest)) { seen.add(digest); m.unique += 1; }
  // Guarda só os últimos 120 dias.
  const keys = Object.keys(m.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete m.days[k];
  e.dirty = true;
}

/** Para onde o QR leva (qrLinks/{empresa}_{mídia}, leitura pública). Cache de 1 minuto. */
const linkCache = new Map();
async function qrLinkOf(cid, mid) {
  const key = `${cid}_${mid}`;
  const hit = linkCache.get(key);
  if (hit && hit.until > Date.now()) return hit.data;
  const base = FS_EMU ? `http://${FS_EMU}` : 'https://firestore.googleapis.com';
  const res = await fetch(`${base}/v1/projects/${PROJECT}/databases/(default)/documents/qrLinks/${key}`).catch(() => null);
  let data = null;
  if (res?.ok) {
    const f = (await res.json())?.fields || {};
    data = { active: fsValue(f.active) === true, destination: fsValue(f.destination) || '' };
  } else if (res && res.status !== 404 && res.status !== 403) {
    return hit?.data || null; // Firestore fora do ar: usa o último que soube
  }
  linkCache.set(key, { data, until: Date.now() + 60_000 });
  return data;
}

function htmlPage(res, status, title, text) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font-family:Arial,sans-serif;background:#0E1A2B;color:#F4F1EA;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">
<div><p style="color:#E3A72F;font-weight:700;letter-spacing:.12em">VÉRTICE</p><h1 style="font-size:22px">${title}</h1><p>${text}</p></div></body></html>`);
}

async function handleQr(req, res, cid, mid, screenId) {
  if (!ID.test(cid) || !ID.test(mid)) return htmlPage(res, 404, 'QR não encontrado', 'Este código não leva a lugar nenhum.');
  const link = await qrLinkOf(cid, mid);
  if (!link?.active || !/^https?:\/\//.test(link.destination)) return htmlPage(res, 410, 'Esta promoção acabou', 'O QR desta mídia não está mais ativo.');
  // Pré-visualização de aplicativos de mensagem não conta como leitura.
  const ua = String(req.headers['user-agent'] || '');
  if (req.method === 'GET' && !/bot|crawler|spider|facebookexternalhit|WhatsApp|TelegramBot|Slackbot|preview/i.test(ua)) {
    await qrRecord(cid, mid, screenId, req).catch((e) => console.error('[midias] qr', e.message));
  }
  res.writeHead(302, { Location: link.destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.end();
}

async function handleQrStats(req, res, cid) {
  if (!ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  const auth = await authorize(req, cid, MEMBERS);
  if (auth.error) return send(res, auth.status, { error: auth.error });
  const e = await qrLoad(cid);
  send(res, 200, { media: e.data.media, tz: QR_TZ });
}

/* ---------------- Audiência das telas (dados abertos + IA) ---------------- */

const audienceUse = new Map();
const placeCache = new Map(); // "lat,lon" arredondado → { at, data } (o entorno muda pouco: 7 dias)
const PLACE_TTL = 7 * 86400_000;
const UF = /^[A-Z]{2}$/;

async function getJson(url, init = {}, ms = 25000) {
  const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Entorno (OpenStreetMap), cidade (Nominatim) e população (IBGE). Cada parte pode faltar. */
async function placeData(lat, lon) {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.at < PLACE_TTL) return hit.data;
  const data = { poi: null, city: '', state: '', uf: '', population: null, errors: [] };
  const q = audienceQuery(lat, lon);
  for (const url of OVERPASS) {
    try {
      data.poi = parseAudienceOsm(await getJson(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(q)}` }, 40000));
      break;
    } catch (e) { data.errors.push(`OpenStreetMap (${new URL(url).host}): ${e.message}`); }
  }
  try {
    const r = await getJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${lat}&lon=${lon}`);
    const a = r.address || {};
    data.city = a.city || a.town || a.municipality || a.village || '';
    data.state = a.state || '';
    data.uf = String(a['ISO3166-2-lvl4'] || '').replace(/^BR-/, '');
  } catch (e) { data.errors.push(`Endereço (Nominatim): ${e.message}`); }
  if (data.city && UF.test(data.uf)) {
    try {
      const list = await getJson(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${data.uf}/municipios`);
      const mun = (Array.isArray(list) ? list : []).find((m) => plain(m.nome) === plain(data.city));
      if (mun?.id) {
        const r = await getJson(`https://servicodados.ibge.gov.br/api/v3/agregados/4709/periodos/2022/variaveis/93?localidades=N6[${mun.id}]`);
        const serie = r?.[0]?.resultados?.[0]?.series?.[0]?.serie || {};
        const pop = Number(Object.values(serie)[0]);
        if (Number.isFinite(pop) && pop > 0) data.population = pop;
      }
    } catch (e) { data.errors.push(`População (IBGE): ${e.message}`); }
  }
  if (data.poi) placeCache.set(key, { at: Date.now(), data });
  return data;
}

/**
 * O painel manda a posição da unidade e como a tela está (tipo de comércio, posição da TV,
 * expediente). Volta o entorno, a população e a estimativa da IA; a conta do preço é do painel.
 */
async function handleAudience(req, res, cid) {
  if (!ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  const auth = await authorize(req, cid, WRITERS);
  if (auth.error) return send(res, auth.status, { error: auth.error });
  const company = await companyOf(auth.token, cid);
  if (company && licenseBlocked(company)) return send(res, 402, { error: 'A assinatura desta empresa está bloqueada.' });
  let input;
  try { input = await readJson(req, 20000); } catch { return send(res, 400, { error: 'Pedido inválido.' }); }
  const lat = Number(input.lat);
  const lon = Number(input.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return send(res, 400, { error: 'A unidade não tem localização. Marque no Mapa das telas.' });
  }
  const day = new Date().toISOString().slice(0, 10);
  const key = `${cid}:${day}`;
  const used = audienceUse.get(key) || 0;
  if (used >= AUDIENCE_DAILY) return send(res, 429, { error: `Limite de ${AUDIENCE_DAILY} estimativas por dia atingido.` });
  audienceUse.set(key, used + 1);

  const place = await placeData(lat, lon);
  const setup = input.setup && typeof input.setup === 'object' ? input.setup : {};
  let ai = null;
  const errors = [...place.errors];
  if (llmConfig(aiEnv(cid)) && input.ai !== false) {
    try {
      const prompt = audiencePrompt({
        name: String(input.name || '').slice(0, 60), unitName: String(input.unitName || '').slice(0, 60),
        city: place.city, state: place.state, population: place.population,
        setup: { segment: String(setup.segment || 'outro'), placement: String(setup.placement || 'interna'), visitorsDay: Number(setup.visitorsDay) || null },
        poi: place.poi || {}, hours: input.hours && typeof input.hours === 'object' ? input.hours : null,
      });
      const out = await callLLM({
        env: aiEnv(cid), fast: true, max: 800,
        system: 'Você é analista de mídia exterior e indoor (DOOH) no Brasil. Estime com cautela, a partir dos dados recebidos, sem inventar fatos sobre o lugar.',
        tools: [AUDIENCE_AI_TOOL], toolName: AUDIENCE_AI_TOOL.name,
        messages: [{ role: 'user', content: prompt }],
      });
      const use = out.content.find((c) => c.type === 'tool_use');
      if (!use) throw new Error('a IA não devolveu a estimativa');
      ai = normalizeAudienceAi(use.input);
    } catch (e) { errors.push(`IA: ${e.message}`); }
  }
  send(res, 200, {
    at: Date.now(),
    poi: place.poi, city: place.city, state: place.state, population: place.population,
    ai, errors,
    sources: { osm: !!place.poi, ibge: !!place.population, ia: !!ai },
  });
}

/* ---------------- Densidade de pessoas (mapa) ----------------
 * O painel pede a área; o servidor consulta o OpenStreetMap (sem a trava do navegador), tenta
 * vários servidores públicos, divide a área em 4 se a inteira for recusada e guarda tudo em disco.
 * Se nenhum responder, devolve a última medição guardada da área, mesmo antiga. Um pedido igual
 * que chega durante a consulta espera a mesma resposta. */
const DENS_DIR = path.join(DATA_DIR, '.densidade');
const DENS_FRESH = DENSITY_FRESH_DAYS * 86400_000;
const densInFlight = new Map();
// DENSITY_URLS (separados por vírgula) troca a lista; OVERPASS_URL entra na frente dos públicos.
const DENS_MIRRORS = process.env.DENSITY_URLS ? process.env.DENSITY_URLS.split(',').map((u) => u.trim()).filter(Boolean)
  : process.env.OVERPASS_URL ? [...new Set([...OVERPASS, ...DENSITY_MIRRORS])] : DENSITY_MIRRORS;

async function densReadDisk(key) {
  try { return JSON.parse(await fsp.readFile(path.join(DENS_DIR, `${key}.json`), 'utf8')); } catch { return null; }
}

// Todos os servidores disputam: um começa a cada 2 s; o primeiro que responder vale e os outros
// são cancelados. Tempo máximo de 30 s por área (as 4 partes correm juntas depois, se precisar).
function overpassAny(bbox) {
  const body = `data=${encodeURIComponent(densityQuery(bbox))}`;
  const ctrls = []; const timers = [];
  const runs = DENS_MIRRORS.map((url, i) => new Promise((resolve, reject) => {
    timers.push(setTimeout(async () => {
      const c = new AbortController(); ctrls.push(c);
      const to = setTimeout(() => c.abort(), 30000 - i * 2000);
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: c.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (overpassFailed(j)) throw new Error(j?.remark || 'resposta vazia');
        resolve(parseDensity(j));
      } catch (e) { reject(e); } finally { clearTimeout(to); }
    }, i * 2000));
  }));
  return Promise.any(runs).finally(() => { timers.forEach(clearTimeout); ctrls.forEach((c) => c.abort()); });
}

async function densMeasure(bbox) {
  try { return { points: await overpassAny(bbox), partial: 0 }; } catch { /* tenta em partes */ }
  const parts = await Promise.allSettled(splitBbox(bbox).map(overpassAny));
  const ok = parts.filter((p) => p.status === 'fulfilled').map((p) => p.value);
  if (!ok.length) throw new Error('OpenStreetMap indisponível');
  return { points: mergeDensity(ok), partial: parts.length - ok.length };
}

async function handleDensity(req, res, cid) {
  if (!ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  const auth = await authorize(req, cid, MEMBERS);
  if (auth.error) return send(res, auth.status, { error: auth.error });
  let input;
  try { input = await readJson(req, 2000); } catch { return send(res, 400, { error: 'Pedido inválido.' }); }
  const bbox = Array.isArray(input.bbox) ? input.bbox.map(Number) : [];
  if (bbox.length !== 4 || bbox.some((v) => !Number.isFinite(v)) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]
    || Math.abs(bbox[0]) > 90 || Math.abs(bbox[2]) > 90 || Math.abs(bbox[1]) > 180 || Math.abs(bbox[3]) > 180) {
    return send(res, 400, { error: 'Área inválida.' });
  }
  if (bboxSideKm(bbox) > 13) return send(res, 400, { error: 'Área grande demais. Aproxime o mapa.' });
  const key = densityKey(bbox);
  const disk = await densReadDisk(key);
  if (disk && Date.now() - disk.at < DENS_FRESH && !disk.partial) return send(res, 200, { ...disk, src: 'servidor' });
  let job = densInFlight.get(key);
  if (!job) {
    job = densMeasure(bbox).finally(() => densInFlight.delete(key));
    densInFlight.set(key, job);
  }
  try {
    const { points, partial } = await job;
    const out = { at: Date.now(), bbox, pts: packDensity(points), n: points.length, partial };
    // Uma medição parcial não apaga uma completa mais antiga com mais pontos.
    if (!(partial && disk && !disk.partial && disk.n > points.length)) {
      await fsp.mkdir(DENS_DIR, { recursive: true });
      await fsp.writeFile(path.join(DENS_DIR, `${key}.json.part`), JSON.stringify(out));
      await fsp.rename(path.join(DENS_DIR, `${key}.json.part`), path.join(DENS_DIR, `${key}.json`));
    }
    return send(res, 200, { ...out, src: 'osm' });
  } catch (e) {
    if (disk) return send(res, 200, { ...disk, src: 'servidor', stale: true });
    log('[densidade]', key, e.message);
    return send(res, 503, { error: 'OpenStreetMap indisponível agora.' });
  }
}

/* ---------------- Assistente de IA do painel ---------------- */

const agentUse = new Map();
const TOOL_NAME = /^[a-z_]{3,40}$/;

/**
 * O painel manda a conversa e as ferramentas que a pessoa pode usar; o servidor põe as instruções,
 * chama a IA (a chave fica só aqui) e devolve a resposta. As ações quem executa é o painel, com o
 * login da pessoa (as regras do Firestore conferem de novo), e só depois do "Confirmar".
 */
async function handleAgent(req, res, cid) {
  if (!llmConfig(aiEnv(cid))) return send(res, 503, { error: 'A Vera precisa de uma chave de IA. Um administrador cria a chave grátis em Empresa › Assistente de IA.' });
  if (!ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  const auth = await authorize(req, cid, MEMBERS);
  if (auth.error) return send(res, auth.status, { error: auth.error });
  const company = await companyOf(auth.token, cid);
  if (company && licenseBlocked(company)) return send(res, 402, { error: 'A assinatura desta empresa está bloqueada.' });
  const day = new Date().toISOString().slice(0, 10);
  const key = `${cid}:${day}`;
  const used = agentUse.get(key) || 0;
  if (used >= AGENT_DAILY) return send(res, 429, { error: `Limite de ${AGENT_DAILY} mensagens do assistente por dia atingido. Amanhã libera de novo.` });
  let input;
  try { input = await readJson(req, 400_000); } catch { return send(res, 400, { error: 'Conversa grande demais. Comece uma nova.' }); }
  const tools = (Array.isArray(input.tools) ? input.tools : []).slice(0, 30).filter((t) => t && TOOL_NAME.test(t.name) && t.input_schema?.type === 'object')
    .map((t) => ({ name: t.name, description: String(t.description || '').slice(0, 1200), input_schema: t.input_schema }));
  const messages = (Array.isArray(input.messages) ? input.messages : []).slice(-40);
  if (!messages.length || messages[0].role !== 'user') return send(res, 400, { error: 'Conversa inválida.' });
  const system = ['Regra do servidor: responda só sobre o Vértice e a operação das telas desta empresa; recuse outros assuntos com educação.', String(input.system || '').slice(0, 6000)].join('\n');
  agentUse.set(key, used + 1);
  // stream: o texto sai conforme é escrito (uma linha JSON por evento); sem stream, uma resposta só.
  const stream = input.stream === true;
  let started = false;
  const line = (o) => {
    if (!started) {
      started = true;
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    }
    res.write(`${JSON.stringify(o)}\n`);
  };
  let out;
  try {
    out = await callLLM({ env: aiEnv(cid), max: 1500, system, tools, messages, ...(stream ? { onText: (d) => line({ t: 'text', d }) } : {}) });
  } catch (e) {
    log('agente-erro', cid, e.status || 'rede', String(e.message).slice(0, 200));
    const error = e.status === 429 ? 'A IA atingiu o limite de uso agora. Tente de novo em um minuto.' : 'O assistente não respondeu agora. Tente de novo em instantes.';
    if (started) { line({ t: 'error', error }); return res.end(); }
    return send(res, 502, { error });
  }
  log('agente', cid, auth.uid, used + 1, out.stop_reason);
  const body = { content: out.content || [], stop_reason: out.stop_reason, left: AGENT_DAILY - used - 1 };
  if (stream) { line({ t: 'done', ...body }); return res.end(); }
  send(res, 200, body);
}

/* ---------------- Chave da IA criada no painel ---------------- */

const KEY_RE = /^[A-Za-z0-9_-]{30,80}$/;
const GROQ_KEY_RE = /^gsk_[A-Za-z0-9]{30,80}$/;
const MODEL_RE = /^[a-z0-9.-]{3,60}$/;

/** A Vetta (master) cuida da chave de todas as empresas: confere pelo documento platformAdmins. */
async function isVettaMaster(token, uid) {
  const base = FS_EMU ? `http://${FS_EMU}` : 'https://firestore.googleapis.com';
  const r = await fetch(`${base}/v1/projects/${PROJECT}/databases/(default)/documents/platformAdmins/${uid}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return false;
  const role = (await r.json())?.fields?.role?.stringValue || 'master';
  return role === 'master';
}

/**
 * GET mostra de onde vem a chave (empresa, Vetta ou servidor) e o final dela; PUT testa a chave no
 * Gemini e guarda; DELETE apaga. {empresa} = "_vetta" é a chave da Vetta para todas (só o master).
 */
async function handleAiKey(req, res, cid) {
  const vetta = cid === '_vetta';
  if (!vetta && !ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  let auth;
  if (vetta) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return send(res, 401, { error: 'Faça login no painel.' });
    let uid;
    try { uid = await verifyToken(m[1]); } catch { return send(res, 401, { error: 'Sessão inválida ou expirada.' }); }
    if (!(await isVettaMaster(m[1], uid))) return send(res, 403, { error: 'Só o master da Vetta mexe na chave geral.' });
    auth = { uid };
  } else {
    auth = await authorize(req, cid, req.method === 'GET' ? MEMBERS : ADMINS);
    if (auth.error) return send(res, auth.status, { error: auth.error === 'Sem permissão para mídias desta empresa.' ? 'Só administradores mexem na chave da IA.' : auth.error });
  }
  const file = path.join(AI_KEYS_DIR, `${cid}.json`);
  if (req.method === 'GET') {
    const first = (name) => (readKeyFile(name)?.key ? readKeyFile(name) : readKeyFile(`${name}.groq`));
    const own = first(cid);
    const src = vetta ? (own?.key ? 'vetta' : llmConfig(process.env) ? 'servidor' : null) : aiSource(cid);
    const k = src === 'empresa' || (vetta && src === 'vetta') ? own : src === 'vetta' ? first('_vetta') : null;
    const chain = llmChain(aiEnv(vetta ? null : cid)).map((c) => c.provider);
    return send(res, 200, { source: src, last4: k?.key ? k.key.slice(-4) : '', model: k?.model || '', at: k?.at || null, provider: chain[0] || null, providers: chain });
  }
  if (req.method === 'DELETE') {
    await fsp.rm(file, { force: true });
    await fsp.rm(path.join(AI_KEYS_DIR, `${cid}.groq.json`), { force: true });
    log('ia-chave-apagada', cid, auth.uid);
    return send(res, 200, { ok: true, source: vetta ? (llmConfig(process.env) ? 'servidor' : null) : aiSource(cid) });
  }
  if (req.method !== 'PUT') return send(res, 405, { error: 'Use GET, PUT ou DELETE.' });
  let input;
  try { input = await readJson(req, 4000); } catch { return send(res, 400, { error: 'Pedido inválido.' }); }
  const key = String(input.key || '').trim();
  const model = String(input.model || '').trim();
  const groq = GROQ_KEY_RE.test(key);
  if (!groq && !KEY_RE.test(key)) return send(res, 400, { error: 'Não reconheci essa chave. Copie a chave inteira: a do Groq começa com gsk_ e a do Gemini com AIza.' });
  if (model && !MODEL_RE.test(model.replace('/', '-'))) return send(res, 400, { error: 'Nome de modelo inválido.' });
  // Testa antes de guardar: uma pergunta curtinha.
  try {
    const env = groq
      ? { PATH: process.env.PATH, GROQ_API_KEY: key, ...(model ? { GROQ_MODEL: model } : {}) }
      : { ...process.env, AI_PROVIDER: 'gemini', GEMINI_API_KEY: key, GROQ_API_KEY: '', ...(model ? { GEMINI_MODEL: model } : {}) };
    const out = await callLLM({ env, max: 20, messages: [{ role: 'user', content: 'Responda só: ok' }] });
    if (!llmText(out).trim()) throw new Error('resposta vazia');
  } catch (e) {
    const quem = groq ? 'O Groq' : 'O Google';
    const msg = e.status === 400 || e.status === 401 || e.status === 403 ? `${quem} recusou essa chave. Confira se copiou inteira e se ela está ativa.`
      : e.status === 404 ? 'Esse modelo não existe para essa chave. Deixe o modelo em branco para usar o padrão.'
        : e.status === 429 ? 'A chave funciona, mas o limite gratuito dela acabou por agora. Tente de novo em alguns minutos.'
          : `Não consegui testar a chave agora (${String(e.message).slice(0, 120)}).`;
    log('ia-chave-recusada', cid, e.status || 'rede');
    return send(res, 400, { error: msg });
  }
  await fsp.mkdir(AI_KEYS_DIR, { recursive: true, mode: 0o700 });
  await fsp.writeFile(groq ? path.join(AI_KEYS_DIR, `${cid}.groq.json`) : file, JSON.stringify({ provider: groq ? 'groq' : 'gemini', key, model, at: Date.now(), by: auth.uid }), { mode: 0o600 });
  log('ia-chave-salva', cid, auth.uid);
  send(res, 200, { ok: true, source: vetta ? 'vetta' : 'empresa', last4: key.slice(-4), model });
}

/* ---------------- Música licenciada (Soundtrack) ---------------- */
// O token da Soundtrack fica só aqui (pasta das chaves), nunca no Firestore. O painel liga e
// controla; a TV lê só o que está tocando.

const stZones = new Map(); // cid → { until, zones }
const stNow = new Map(); // `${cid}:${zone}` → { until, now }
const stKey = (cid) => readKeyFile(`${cid}.soundtrack`)?.token || '';
const stError = (e) => (e.status === 401 ? 'A Soundtrack recusou o token. Gere um novo e cole de novo.' : e.message || 'Não consegui falar com a Soundtrack.');

/** Tela (aparelho) desta empresa: pode ler o que está tocando. */
async function screenOf(req, cid) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  let uid;
  try { uid = await verifyToken(m[1]); } catch { return false; }
  const base = FS_EMU ? `http://${FS_EMU}` : 'https://firestore.googleapis.com';
  const res = await fetch(`${base}/v1/projects/${PROJECT}/databases/(default)/documents/devices/${uid}`, { headers: { Authorization: `Bearer ${m[1]}` } });
  if (!res.ok) return false;
  const f = (await res.json())?.fields || {};
  return fsValue(f.companyId) === cid && fsValue(f.kind) === 'screen';
}

async function handleSoundtrack(req, res, cid) {
  if (!ID.test(cid)) return send(res, 400, { error: 'Empresa inválida.' });
  const allowed = req.method === 'GET' ? MEMBERS : req.method === 'POST' ? WRITERS : ADMINS;
  const auth = await authorize(req, cid, allowed);
  if (auth.error) return send(res, auth.status, { error: auth.status === 403 && req.method !== 'GET' ? (req.method === 'POST' ? 'Só editores controlam a música.' : 'Só administradores ligam a Soundtrack.') : auth.error });
  const file = path.join(AI_KEYS_DIR, `${cid}.soundtrack.json`);
  const token = stKey(cid);
  try {
    if (req.method === 'GET') {
      if (!token) return send(res, 200, { connected: false, zones: [] });
      const hit = stZones.get(cid);
      const zones = hit && hit.until > Date.now() ? hit.zones : await soundtrackZones(token);
      stZones.set(cid, { until: Date.now() + 5 * 60_000, zones });
      const k = readKeyFile(`${cid}.soundtrack`);
      return send(res, 200, { connected: true, last4: token.slice(-4), at: k?.at || null, zones });
    }
    if (req.method === 'DELETE') {
      await fsp.rm(file, { force: true });
      stZones.delete(cid);
      log('soundtrack-desligada', cid, auth.uid);
      return send(res, 200, { ok: true });
    }
    const input = await readJson(req, 4000).catch(() => null);
    if (!input) return send(res, 400, { error: 'Pedido inválido.' });
    if (req.method === 'PUT') {
      const t = soundtrackToken(input.token);
      if (!t) return send(res, 400, { error: 'Não reconheci esse token. Copie o token de API inteiro da Soundtrack.' });
      const zones = await soundtrackZones(t); // testa antes de guardar
      await fsp.mkdir(AI_KEYS_DIR, { recursive: true, mode: 0o700 });
      await fsp.writeFile(file, JSON.stringify({ token: t, at: Date.now(), by: auth.uid }), { mode: 0o600 });
      stZones.set(cid, { until: Date.now() + 5 * 60_000, zones });
      log('soundtrack-ligada', cid, auth.uid, zones.length);
      return send(res, 200, { ok: true, connected: true, last4: t.slice(-4), zones });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Use GET, PUT, POST ou DELETE.' });
    if (!token) return send(res, 409, { error: 'Ligue a Soundtrack em Empresa › Música licenciada.' });
    const out = await soundtrackAction(token, input);
    stNow.delete(`${cid}:${input.zone}`);
    log('soundtrack', cid, input.action, auth.uid);
    return send(res, 200, out);
  } catch (e) {
    log('soundtrack-erro', cid, e.status || 'rede');
    return send(res, e.status === 401 ? 400 : e.status === 429 ? 429 : 502, { error: stError(e) });
  }
}

/** O que está tocando numa zona: painel (membros) e TVs da empresa. Cache curto por zona. */
async function handleSoundtrackNow(req, res, cid, zone) {
  if (!ID.test(cid) || !/^[A-Za-z0-9=_-]{4,200}$/.test(zone || '')) return send(res, 400, { error: 'Pedido inválido.' });
  const member = await authorize(req, cid, MEMBERS);
  if (member.error && !(await screenOf(req, cid))) return send(res, member.status || 403, { error: member.error || 'Sem permissão.' });
  const token = stKey(cid);
  if (!token) return send(res, 200, { connected: false, now: null });
  const key = `${cid}:${zone}`;
  const hit = stNow.get(key);
  if (hit && hit.until > Date.now()) return send(res, 200, { connected: true, now: hit.now });
  try {
    const now = await soundtrackNowPlaying(token, zone);
    stNow.set(key, { until: Date.now() + 15_000, now });
    return send(res, 200, { connected: true, now });
  } catch (e) {
    return send(res, e.status === 429 ? 429 : 502, { error: stError(e) });
  }
}

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

const server = http.createServer(async (req, res) => {
  try {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/health') return send(res, 200, { ok: true, project: PROJECT });

    let m = /^\/m\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) return await handleGet(req, res, m[1], m[2]);

    m = /^\/v1\/public\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (m && req.method === 'PUT') return await handlePublicUpload(req, res, m[1], m[2], m[3]);

    m = /^\/v1\/ai\/([^/]+)\/texto$/.exec(pathname);
    if (m && req.method === 'POST') return await handleAi(req, res, m[1]);

    m = /^\/v1\/ai\/([^/]+)\/chave$/.exec(pathname);
    if (m) return await handleAiKey(req, res, m[1]);

    m = /^\/v1\/ai\/([^/]+)\/agente$/.exec(pathname);
    if (m && req.method === 'POST') return await handleAgent(req, res, m[1]);

    m = /^\/v1\/musica\/([^/]+)\/soundtrack$/.exec(pathname);
    if (m) return await handleSoundtrack(req, res, m[1]);

    m = /^\/v1\/musica\/([^/]+)\/agora$/.exec(pathname);
    if (m && req.method === 'GET') return await handleSoundtrackNow(req, res, m[1], new URL(req.url, 'http://x').searchParams.get('zona') || '');

    m = /^\/q\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) return await handleQr(req, res, m[1], m[2], new URL(req.url, 'http://x').searchParams.get('t') || '');

    m = /^\/v1\/audiencia\/([^/]+)$/.exec(pathname);
    if (m && req.method === 'POST') return await handleAudience(req, res, m[1]);

    m = /^\/v1\/densidade\/([^/]+)$/.exec(pathname);
    if (m && req.method === 'POST') return await handleDensity(req, res, m[1]);

    m = /^\/v1\/qr\/([^/]+)$/.exec(pathname);
    if (m && req.method === 'GET') return await handleQrStats(req, res, m[1]);

    m = /^\/v1\/internal\/files\/companies\/([^/]+)\/media\/([^/]+)$/.exec(pathname);
    if (m && req.method === 'PUT') return await handleInternalUpload(req, res, m[1], m[2]);

    m = /^\/v1\/files\/companies\/([^/]+)\/media\/([^/]+)$/.exec(pathname);
    if (m && req.method === 'PUT') return await handleUpload(req, res, m[1], m[2]);
    if (m && req.method === 'DELETE') return await handleDelete(req, res, m[1], m[2]);

    send(res, 404, 'Não encontrado');
  } catch (e) {
    console.error('[midias]', e);
    if (!res.headersSent) send(res, 500, { error: 'Erro no servidor de mídias.' });
    else res.destroy();
  }
});
// Uploads grandes em conexão lenta: sem limite de tempo por requisição.
server.requestTimeout = 0;
server.listen(PORT, HOST, () => {
  log(`[midias] ouvindo na porta ${PORT} · projeto ${PROJECT} · pasta ${DATA_DIR}`);
  log(`[midias] endereço público: ${PUBLIC_URL}${AUTH_EMU ? ' · usando emuladores' : ''}`);
});

/** Primeiro IPv4 privado deste PC (para as TVs da mesma rede baixarem as mídias). */
function lanAddress() {
  const all = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal);
  const priv = all.find((i) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address));
  return (priv || all[0])?.address || 'localhost';
}

function loadDotEnv(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}
