// Vértice: a Vera no WhatsApp.
//
//   POST /v1/whatsapp/{VERA_WA_SECRET}   webhook do provedor (Evolution, Z-API, uazapi ou formato próprio)
//
// Quem manda mensagem precisa ter ligado o número em Meu perfil › Vera no WhatsApp (código "VERA 123456"
// mandado do próprio celular). A cada mensagem o servidor confere de novo: a pessoa ainda é da empresa,
// o papel dela, se a empresa ligou a Vera no WhatsApp e se a assinatura está em dia.
//
// Foto ou vídeo: vai para a Biblioteca de mídias com um nome claro (a IA olha a imagem) e a Vera
// pergunta onde passa. Ações: a Vera manda o resumo e só executa depois do "1" (confirmar).
//
// Variáveis (alertas.env): VERA_WA_SECRET (parte secreta do endereço do webhook), VERA_WA_PORT (8790),
// GEMINI_API_KEY (ou ANTHROPIC_API_KEY; veja llm.js), AGENT_DAILY_LIMIT, MEDIA_INTERNAL_URL (http://127.0.0.1:8787),
// INTERNAL_TOKEN (o mesmo do servidor de mídias), PANEL_URL e as do provedor (whatsapp.js).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  agentToolsFor, toolSpec, agentTool, isAgentAction, agentDenied, normalizeAgentSettings, runAgentRead, planAgentAction,
  execAgentAction, agentSystemPrompt, rebuildManifestsWith, licenseState, companyProfile, businessProfile,
  parseInbound, linkCodeIn, confirmWord, waText, normalizeVeraWhatsapp, veraWhatsappPrompt, VERA_WA_TEXT, formatBytes,
  llmConfig, callLLM, llmText,
} from '@vertice/shared';
import { adminStore } from './mcp.js';
import { sendWhatsApp, downloadMedia, imageSize, sniffMime, EXT } from './whatsapp.js';

const MAX_STEPS = 6;
const KEEP = 24; // mensagens guardadas por conversa
const VISION_MAX = 3.5 * 1024 * 1024;
const OFF_TOOLS = new Set(['mostrar_na_tela']);
const ms = (v) => (v == null ? 0 : typeof v.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : Date.parse(v) || 0);
const first = (n) => String(n || '').trim().split(/\s+/)[0] || '';

/**
 * Conversa guardada: tira miniaturas antigas e corta do começo até começar numa fala da pessoa
 * (sem resultado de ferramenta solto).
 */
export function trimSession(messages, keep = KEEP) {
  let h = (messages || []).slice(-keep).map((m, i, all) => (i < all.length - 1 && Array.isArray(m.content)
    ? { ...m, content: m.content.map((b) => (b.type === 'image' ? { type: 'text', text: '(imagem enviada antes)' } : b)) }
    : m));
  const startsClean = (m) => m.role === 'user' && (typeof m.content === 'string' || !m.content.some((b) => b.type === 'tool_result'));
  while (h.length && !startsClean(h[0])) h = h.slice(1);
  return h;
}

/**
 * Uma vez da Vera: a fala da pessoa já está no fim de `messages`. Roda consultas na hora; na primeira
 * ação, guarda o plano e devolve o pedido de confirmação. → { replies[], messages, pending }
 * callModel({ system, tools, messages }) → { content }
 */
export async function veraTurn({ messages, system, tools, ctx, settings, callModel }) {
  let h = messages;
  const replies = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    const out = await callModel({ system, tools, messages: h });
    const content = out.content || [];
    h = [...h, { role: 'assistant', content }];
    const text = content.filter((b) => b.type === 'text').map((b) => b.text.trim()).filter(Boolean).join('\n\n');
    if (text) replies.push(text);
    const uses = content.filter((b) => b.type === 'tool_use');
    if (!uses.length) return { replies, messages: h, pending: null };
    const results = [];
    let pending = null;
    for (const u of uses) {
      const t = agentTool(u.name);
      if (!t || OFF_TOOLS.has(u.name)) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Ferramenta indisponível no WhatsApp.', is_error: true }); continue; }
      if (!isAgentAction(u.name)) {
        const r = await runAgentRead(u.name, u.input, ctx);
        results.push({ type: 'tool_result', tool_use_id: u.id, content: r.text, is_error: !r.ok });
        continue;
      }
      if (pending) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Uma ação por vez: espere a pessoa responder a anterior.', is_error: true }); continue; }
      const plan = await planAgentAction(u.name, u.input, ctx, settings);
      if (!plan.ok) { results.push({ type: 'tool_result', tool_use_id: u.id, content: plan.text, is_error: true }); continue; }
      pending = { tool: u.name, summary: plan.summary, details: plan.details || [], plan: plan.plan };
      results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Resumo mandado para a pessoa. Aguardando ela responder 1 (confirmar) ou 2 (cancelar).' });
    }
    h = [...h, { role: 'user', content: results }];
    if (pending) {
      const ask = VERA_WA_TEXT.confirm(pending.summary, pending.details);
      replies.push(ask);
      h = [...h, { role: 'assistant', content: [{ type: 'text', text: ask }] }];
      return { replies, messages: h, pending };
    }
  }
  replies.push('Parei aqui para não me perder. Me diga o próximo passo.');
  return { replies, messages: h, pending: null };
}

/**
 * Variáveis de IA da empresa: a chave criada no painel (da empresa ou da Vetta, guardada pelo servidor
 * de mídias em AI_KEYS_DIR) vale por cima do .env.
 */
export function aiEnvFor(env, cid) {
  const dir = env.AI_KEYS_DIR;
  const read = (n) => { try { return dir ? JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8')) : null; } catch { return null; } };
  const pick = (suf) => (cid && read(`${cid}${suf}`)?.key && read(`${cid}${suf}`)) || (read(`_vetta${suf}`)?.key && read(`_vetta${suf}`));
  const g = pick('');
  const q = pick('.groq');
  if (!g && !q) return env;
  return {
    ...env,
    ...(g ? { GEMINI_API_KEY: g.key, ...(g.model ? { GEMINI_MODEL: g.model, GEMINI_FAST_MODEL: g.model } : {}) } : {}),
    ...(q ? { GROQ_API_KEY: q.key, ...(q.model ? { GROQ_MODEL: q.model, GROQ_FAST_MODEL: q.model } : {}) } : { AI_PROVIDER: 'gemini' }),
  };
}

/** Chamada à IA configurada (Gemini gratuito ou Anthropic; veja llm.js). */
function llm(env, doFetch = fetch) {
  return ({ system, tools, messages, fast = false, max = 1200, cid = null }) => callLLM({ env: aiEnvFor(env, cid), doFetch, system, tools, messages, fast, max });
}

/** Nome curto da mídia (a IA olha a imagem e a legenda). */
async function nameMedia(callModel, env, { kind, b64, mime, caption, when }) {
  const fallback = caption ? caption.slice(0, 60) : `${kind === 'video' ? 'Vídeo' : 'Imagem'} do WhatsApp ${when}`;
  if (!b64 && !caption) return fallback;
  try {
    const content = [
      ...(b64 ? [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }] : []),
      { type: 'text', text: `Dê um nome curto (2 a 5 palavras, em português, sem aspas e sem ponto final) para esta ${kind === 'video' ? 'mídia de vídeo' : 'arte'} que vai passar numa TV de loja.${caption ? ` Legenda da pessoa: "${caption.slice(0, 300)}".` : ''} Ex.: Promo Parrilha Domingo. Responda só o nome.` },
    ];
    const out = await callModel({ system: 'Você nomeia mídias de digital signage.', messages: [{ role: 'user', content }], fast: true, max: 40 });
    const name = llmText(out).replace(/["“”.*]/g, '').trim().split('\n')[0];
    return name && name.length <= 60 ? name : fallback;
  } catch {
    return fallback;
  }
}

export function startVeraWhatsapp({ db, FieldValue, log = console.log, env = process.env, doFetch = fetch }) {
  const SECRET = env.VERA_WA_SECRET || '';
  const PORT = Number(env.VERA_WA_PORT || 8790);
  const TZ = env.TZ_LOJAS || 'America/Recife';
  const DAILY = Number(env.AGENT_DAILY_LIMIT || 300);
  const panel = String(env.PANEL_URL || '').replace(/\/$/, '');
  if (!SECRET || !env.WHATSAPP_PROVIDER) {
    log(`Vera no WhatsApp: desligada (falta ${[!SECRET && 'VERA_WA_SECRET', !env.WHATSAPP_PROVIDER && 'WHATSAPP_PROVIDER'].filter(Boolean).join(', ')}).`);
    return null;
  }
  const store = adminStore(db);
  const callModel = llm(env, doFetch);
  const reply = (phone, text) => sendWhatsApp([phone], waText(text), env, doFetch).catch((e) => log('vera-wa-envio', phone, e.message));
  const queue = new Map(); // uma mensagem por vez por número
  const used = new Map(); // limite diário por empresa
  db.doc('platformConfig/veraWhatsapp').set({ webhookPath: `/v1/whatsapp/${SECRET}`, provider: env.WHATSAPP_PROVIDER, port: PORT, startedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {});

  /** Empresas em que este número está ligado e ativo. */
  async function linksOf(phone) {
    const idx = await store.getDoc(`veraPhones/${phone}`);
    const out = [];
    let paused = false;
    for (const [cid, uid] of Object.entries(idx?.companies || {})) {
      const [m, c] = await Promise.all([store.getDoc(`companies/${cid}/members/${uid}`), store.getDoc(`companies/${cid}`)]);
      if (!m || !c || m.whatsapp?.phone !== phone) continue;
      if (m.whatsapp.enabled === false) { paused = true; continue; }
      out.push({ cid, uid, member: m, company: c });
    }
    return { idx, links: out, paused };
  }

  async function linkNumber(phone, code, name) {
    const c = await store.getDoc(`veraLinkCodes/${code}`);
    if (!c || ms(c.expiresAt) < Date.now()) return reply(phone, VERA_WA_TEXT.badCode);
    const [member, company] = await Promise.all([store.getDoc(`companies/${c.cid}/members/${c.uid}`), store.getDoc(`companies/${c.cid}`)]);
    if (!member || !company) return reply(phone, VERA_WA_TEXT.badCode);
    await store.batch([
      { op: 'set', path: `companies/${c.cid}/members/${c.uid}`, data: { whatsapp: { phone, enabled: true, linkedAt: FieldValue.serverTimestamp() } }, merge: true },
      { op: 'set', path: `veraPhones/${phone}`, data: { companies: { [c.cid]: c.uid }, current: c.cid, name: name || member.name || '', updatedAt: FieldValue.serverTimestamp() }, merge: true },
      { op: 'delete', path: `veraLinkCodes/${code}` },
    ]);
    log('vera-wa-ligado', c.cid, c.uid);
    return reply(phone, VERA_WA_TEXT.linked(first(member.name), company.name));
  }

  /** Mídia recebida → Biblioteca. Devolve { line, vision } ou { error }. */
  async function saveMedia({ cid, company, media, actor, caption }) {
    let got;
    try { got = await downloadMedia(media, env, doFetch); } catch (e) {
      return { error: e.code === 'TOO_BIG' ? VERA_WA_TEXT.tooBig : `Não consegui baixar a mídia (${e.message}).` };
    }
    const mime = sniffMime(got.buf, got.mime || media.mime);
    const ext = EXT[mime];
    if (!ext) return { error: 'Esse formato não passa nas telas. Mande JPG, PNG, WEBP, GIF ou vídeo MP4.' };
    const quota = (company.storageQuotaMB || 0) * 1048576;
    if (quota && (company.storageUsedBytes || 0) + got.buf.length > quota) return { error: VERA_WA_TEXT.noRoom };
    const id = db.collection(`companies/${cid}/media`).doc().id;
    const storagePath = `companies/${cid}/media/${id}.${ext}`;
    const up = await doFetch(`${String(env.MEDIA_INTERNAL_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')}/v1/internal/files/${storagePath}`, {
      method: 'PUT', headers: { Authorization: `Bearer ${env.INTERNAL_TOKEN || ''}`, 'Content-Type': mime }, body: got.buf,
    });
    if (!up.ok) return { error: `O servidor de mídias recusou o arquivo (${up.status}).` };
    const { url } = await up.json();
    const kind = mime.startsWith('video/') ? 'video' : 'image';
    const dims = kind === 'image' ? imageSize(got.buf) : { width: null, height: null };
    const b64 = kind === 'image' && got.buf.length <= VISION_MAX && mime !== 'image/gif' ? got.buf.toString('base64') : null;
    const when = new Date().toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const name = await nameMedia((a) => callModel({ ...a, cid }), env, { kind, b64, mime, caption, when });
    // Tudo o que chega pelo WhatsApp fica na pasta "Recebidas pelo WhatsApp" (cria na primeira vez).
    const WA_FOLDER = 'Recebidas pelo WhatsApp';
    let folderId = (await store.getCol(`companies/${cid}/mediaFolders`)).find((f) => f.name === WA_FOLDER)?.id || null;
    if (!folderId) folderId = await store.add(`companies/${cid}/mediaFolders`, { name: WA_FOLDER, color: '#22c55e', order: 99, createdAt: FieldValue.serverTimestamp() }).catch(() => null);
    await store.batch([
      { op: 'set', path: `companies/${cid}/media/${id}`, data: {
        name, type: kind, url, thumbUrl: kind === 'image' ? url : null, ext, sizeBytes: got.buf.length, storagePath, thumbPath: null,
        width: dims.width, height: dims.height, durationSec: null, source: 'whatsapp', ...(folderId ? { folderId } : {}), createdAt: FieldValue.serverTimestamp(), createdBy: actor,
      } },
      { op: 'update', path: `companies/${cid}`, data: { storageUsedBytes: FieldValue.increment(got.buf.length) } },
    ]);
    log('vera-wa-midia', cid, id, got.buf.length);
    const desc = kind === 'video' ? 'vídeo' : `imagem${dims.width ? ` ${dims.width}×${dims.height}` : ''}`;
    return { line: `- [id:${id}] ${name} (${desc}, ${formatBytes(got.buf.length)})`, vision: b64 ? { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } } : null };
  }

  async function handle(msg) {
    const { phone } = msg;
    const code = linkCodeIn(msg.text);
    if (code && !msg.media) return linkNumber(phone, code, msg.name);

    const sessRef = `veraWhatsapp/${phone}`;
    const sess = (await store.getDoc(sessRef)) || {};
    if ((sess.seen || []).includes(msg.id)) return null;
    const save = (patch) => store.set(sessRef, { ...patch, seen: [...(sess.seen || []), msg.id].filter(Boolean).slice(-20), updatedAt: FieldValue.serverTimestamp() }, true);

    const { idx, links, paused } = await linksOf(phone);
    if (!links.length) {
      if (paused) return reply(phone, VERA_WA_TEXT.paused);
      if (Date.now() - ms(sess.unknownAt) < 12 * 3600_000) return null;
      await save({ unknownAt: Date.now() });
      return reply(phone, VERA_WA_TEXT.unknown(panel));
    }

    // Qual empresa: a atual, ou a pessoa escolhe quando está em mais de uma.
    let link = links.find((l) => l.cid === (sess.cid || idx?.current)) || (links.length === 1 ? links[0] : null);
    if (sess.picking && /^\s*\d{1,2}\s*$/.test(msg.text) && !msg.media) {
      const chosen = links[Number(msg.text) - 1];
      if (chosen) {
        await save({ cid: chosen.cid, picking: false, messages: [], pending: null });
        await store.set(`veraPhones/${phone}`, { current: chosen.cid }, true);
        return reply(phone, `Certo, agora estamos na *${chosen.company.name}*. O que você precisa?`);
      }
    }
    if (!link || /^\s*trocar empresa\s*$/i.test(msg.text)) {
      if (links.length > 1) { await save({ picking: true }); return reply(phone, VERA_WA_TEXT.pickCompany(links.map((l) => l.company.name))); }
      [link] = links;
    }
    const { cid, uid, member, company } = link;
    const settings = normalizeAgentSettings(company.assistant);
    const wa = normalizeVeraWhatsapp(company.assistant);
    if (!settings.enabled || !wa.enabled) return reply(phone, VERA_WA_TEXT.off(company.name));
    if (licenseState(company).blocked) return reply(phone, VERA_WA_TEXT.blocked);
    const day = new Date().toISOString().slice(0, 10);
    const k = `${cid}:${day}`;
    if ((used.get(k) || 0) >= DAILY) return reply(phone, VERA_WA_TEXT.limit);
    used.set(k, (used.get(k) || 0) + 1);

    const role = ['viewer', 'editor', 'admin', 'owner'].includes(member.role) ? member.role : 'viewer';
    const actor = `${member.name || 'Equipe'} (WhatsApp)`;
    const ctx = {
      store, cid, role, actor, now: () => Date.now(), NOW: FieldValue.serverTimestamp(), mediaServerUrl: env.MEDIA_PUBLIC_URL || '',
      rebuild: (ids) => rebuildManifestsWith(store, cid, { screenIds: ids, now: FieldValue.serverTimestamp(), licenseBlocked: (c) => licenseState(c).blocked }),
    };
    let history = sess.cid === cid ? trimSession(sess.messages || []) : [];
    const audit = (summary, area) => store.add(`companies/${cid}/audit`, {
      action: 'update', area: `Vera no WhatsApp · ${area}`, targetId: '', targetName: summary.slice(0, 80), fields: [], uid, byName: actor.slice(0, 80), at: ctx.NOW,
    }).catch(() => {});

    // Resposta a uma ação pendente.
    if (sess.pending && sess.cid === cid && !msg.media) {
      const ans = confirmWord(msg.text);
      if (ans === 'yes') {
        const p = sess.pending;
        const denied = agentDenied(p.tool, role, settings);
        let text;
        if (denied) text = denied;
        else {
          try { text = (await execAgentAction(p.tool, p.plan, ctx, settings)).text; await audit(p.summary, agentTool(p.tool)?.title || p.tool); } catch (e) { log('vera-wa-acao', cid, p.tool, e.message); text = VERA_WA_TEXT.error; }
        }
        await save({ cid, pending: null, messages: trimSession([...history, { role: 'user', content: msg.text }, { role: 'assistant', content: [{ type: 'text', text }] }]) });
        return reply(phone, text);
      }
      if (ans === 'no') {
        await save({ cid, pending: null, messages: trimSession([...history, { role: 'user', content: msg.text }, { role: 'assistant', content: [{ type: 'text', text: VERA_WA_TEXT.canceled }] }]) });
        return reply(phone, VERA_WA_TEXT.canceled);
      }
    }

    // Mídia → Biblioteca.
    let content = msg.text;
    if (msg.media) {
      if ((({ viewer: 0, editor: 1, admin: 2, owner: 3 })[role] || 0) < 1) return reply(phone, VERA_WA_TEXT.noMedia);
      if (!wa.media || !settings.groups.conteudo) return reply(phone, VERA_WA_TEXT.mediaOff);
      const saved = await saveMedia({ cid, company, media: msg.media, actor, caption: msg.media.caption || msg.text });
      if (saved.error) return reply(phone, saved.error);
      content = [
        { type: 'text', text: `${msg.text || 'Mandei esta mídia.'}\n\nMídia recebida pelo WhatsApp e já salva na Biblioteca de mídias:\n${saved.line}` },
        ...(saved.vision ? [saved.vision] : []),
      ];
    }
    if (sess.pending && sess.cid === cid) content = typeof content === 'string' ? `(A ação "${sess.pending.summary}" não foi confirmada e ficou cancelada.)\n${content}` : content;
    history = [...history, { role: 'user', content }];

    const segment = companyProfile(company);
    const system = [
      'Regra do servidor: responda só sobre o Vértice e a operação das telas desta empresa; recuse outros assuntos com educação.',
      agentSystemPrompt({
        companyName: company.name, userName: member.name || '', role, timezone: TZ, whatsapp: company.phone || '',
        today: new Date().toLocaleDateString('pt-BR', { timeZone: TZ, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
        business: segment ? businessProfile(segment) : null,
      }),
      veraWhatsappPrompt({ companies: links.length }),
    ].join('\n');
    const tools = agentToolsFor(role, settings).filter((t) => !OFF_TOOLS.has(t.name)).map(toolSpec);
    let r;
    try {
      if (!llmConfig(aiEnvFor(env, cid))) return reply(phone, 'A Vera precisa de uma chave de IA. Um administrador cria a chave grátis em Empresa › Assistente de IA, no painel.');
      r = await veraTurn({ messages: history, system, tools, ctx, settings, callModel: (a) => callModel({ ...a, cid }) });
    } catch (e) {
      log('vera-wa-erro', cid, e.message);
      await save({ cid, pending: null, messages: trimSession(history) });
      return reply(phone, VERA_WA_TEXT.error);
    }
    await save({ cid, pending: r.pending, messages: trimSession(r.messages) });
    for (const t of r.replies) await reply(phone, t);
    return null;
  }

  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const m = /^\/v1\/whatsapp\/([^/]+)\/?$/.exec(pathname);
    const ok = m && m[1].length === SECRET.length && crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(SECRET));
    if (!ok) { res.writeHead(404); return res.end(); }
    if (req.method !== 'POST') { res.writeHead(200); return res.end('ok'); }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 100 * 1024 * 1024) { res.writeHead(413); return res.end(); }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
    let msg;
    try { msg = parseInbound(JSON.parse(body)); } catch { return null; }
    if (!msg || msg.fromMe || msg.group || !msg.phone || (!msg.text && !msg.media)) return null;
    db.doc('platformConfig/veraWhatsapp').set({ lastInboundAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {});
    const prev = queue.get(msg.phone) || Promise.resolve();
    const next = prev.then(() => handle(msg)).catch((e) => { log('vera-wa-falha', msg.phone.slice(-4), e.message); reply(msg.phone, VERA_WA_TEXT.error); });
    queue.set(msg.phone, next);
    next.finally(() => { if (queue.get(msg.phone) === next) queue.delete(msg.phone); });
    return null;
  });
  server.listen(PORT, '127.0.0.1', () => log(`Vera no WhatsApp ouvindo em 127.0.0.1:${PORT} (${env.WHATSAPP_PROVIDER}).`));
  return server;
}
