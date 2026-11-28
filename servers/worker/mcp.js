// Vértice: servidor MCP do assistente de IA (para o cliente usar o Vértice pelo ChatGPT ou pelo Claude).
//
//   POST /v1/mcp/{token}   endereço secreto (para conectores que não mandam cabeçalho)
//   POST /v1/mcp           com "Authorization: Bearer {token}"
//
// Protocolo MCP por HTTP (JSON-RPC, sem sessão): initialize, tools/list, tools/call, ping.
// O token é criado pelo administrador em Empresa › Assistente de IA e vale só para aquela empresa,
// com o papel escolhido (visualizador, editor ou administrador). Guardamos só o SHA-256 dele.
//
// As ferramentas são as mesmas do chat do painel (packages/shared/src/agent.js). Ações pedem dois
// passos: a primeira chamada devolve o resumo; a ação só acontece quando a IA chama de novo com
// confirmado=true, depois que a pessoa aprovar na conversa.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AGENT_TOOLS, agentToolsFor, agentDenied, normalizeAgentSettings, runAgentRead, planAgentAction, execAgentAction,
  rebuildManifestsWith, licenseState, agentSystemPrompt,
} from '@vertice/shared';

export const MCP_PROTOCOL = '2025-06-18';
const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];
const TOKEN = /^vtx_([A-Za-z0-9_-]{1,64})_([A-Za-z0-9]{32,64})$/;

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** "vtx_{empresa}_{segredo}" → empresa (o segredo confere pelo hash no Firestore). */
export function parseToken(token) {
  const m = TOKEN.exec(String(token || ''));
  return m ? { cid: m[1], hash: sha256(token) } : null;
}

/** Ferramenta no formato MCP. Ações ganham o parâmetro "confirmado". */
export function mcpTool(t) {
  const schema = structuredClone(t.input_schema);
  if (t.group) {
    schema.properties = { ...(schema.properties || {}), confirmado: { type: 'boolean', description: 'Só true depois que a pessoa aprovar o resumo que esta ferramenta devolve na primeira chamada.' } };
  }
  return {
    name: t.name,
    title: t.title,
    description: t.group ? `${t.description} AÇÃO: chame primeiro sem "confirmado" para ver o resumo, mostre à pessoa e só chame de novo com confirmado=true se ela aprovar.` : t.description,
    inputSchema: schema,
    annotations: { title: t.title, readOnlyHint: !t.group, destructiveHint: !!t.group, idempotentHint: !t.group, openWorldHint: false },
  };
}

/** Acesso ao Firestore pelo Admin SDK no mesmo formato do painel (getDoc, getCol, set, update, add, batch). */
export function adminStore(db) {
  const plain = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null);
  return {
    async getDoc(p) { return plain(await db.doc(p).get()); },
    async getCol(p, q = {}) {
      let ref = db.collection(p);
      for (const [f, op, v] of q.where || []) ref = ref.where(f, op, v);
      if (q.orderBy) ref = ref.orderBy(q.orderBy[0], q.orderBy[1] || 'asc');
      if (q.limit) ref = ref.limit(q.limit);
      return (await ref.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async set(p, data, merge = false) { await db.doc(p).set(data, { merge }); },
    async update(p, data) { await db.doc(p).update(data); },
    async add(c, data) { return (await db.collection(c).add(data)).id; },
    async batch(ops) {
      const b = db.batch();
      for (const o of ops) {
        if (o.op === 'set') b.set(db.doc(o.path), o.data, { merge: !!o.merge });
        else if (o.op === 'update') b.update(db.doc(o.path), o.data);
        else if (o.op === 'delete') b.delete(db.doc(o.path));
      }
      await b.commit();
    },
  };
}

/**
 * Processa uma mensagem JSON-RPC. `auth` = { cid, role, name, company, settings, ctx }.
 * Devolve a resposta (ou null para notificações).
 */
export async function handleRpc(msg, auth, { log = () => {} } = {}) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(-32600, 'Pedido inválido');
  if (msg.id === undefined) return null; // notificação (ex.: notifications/initialized)
  const p = msg.params || {};
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: SUPPORTED.includes(p.protocolVersion) ? p.protocolVersion : MCP_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'vertice', title: 'Vera · Vértice (digital signage)', version: '1.0.0' },
        instructions: agentSystemPrompt({ companyName: auth.company?.name, userName: auth.name, role: auth.role, today: new Date().toLocaleDateString('pt-BR', { timeZone: auth.tz }), timezone: auth.tz, whatsapp: auth.company?.phone || '' }),
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: agentToolsFor(auth.role, auth.settings).map(mcpTool) });
    case 'tools/call': {
      const name = String(p.name || '');
      const args = p.arguments && typeof p.arguments === 'object' ? { ...p.arguments } : {};
      const tool = AGENT_TOOLS.find((t) => t.name === name);
      if (!tool) return error(-32602, `Ferramenta desconhecida: ${name}`);
      const text = (t, isError = false) => reply({ content: [{ type: 'text', text: t }], isError });
      const denied = agentDenied(name, auth.role, auth.settings);
      if (denied) return text(denied, true);
      try {
        if (!tool.group) {
          const r = await runAgentRead(name, args, auth.ctx);
          return text(r.text, !r.ok);
        }
        const confirmed = args.confirmado === true;
        delete args.confirmado;
        const plan = await planAgentAction(name, args, auth.ctx, auth.settings);
        if (!plan.ok) return text(plan.text, true);
        const resumo = [plan.summary, ...(plan.details || [])].join('\n');
        if (!confirmed) return text(`Resumo para a pessoa aprovar (nada foi feito ainda):\n${resumo}\n\nSe ela aprovar, chame "${name}" de novo com os mesmos dados e confirmado=true.`);
        const r = await execAgentAction(name, plan.plan, auth.ctx, auth.settings);
        await auth.ctx.store.add(`companies/${auth.cid}/audit`, {
          action: 'update', area: `Assistente de IA · ${tool.title}`, targetId: '', targetName: plan.summary.slice(0, 80), fields: [],
          uid: `mcp:${auth.tokenId.slice(0, 12)}`, byName: auth.ctx.actor.slice(0, 80), at: auth.ctx.NOW,
        }).catch(() => {});
        log('mcp-acao', auth.cid, name, plan.summary);
        return text(r.text, !r.ok);
      } catch (e) {
        log('mcp-falha', auth.cid, name, e.message);
        return text('Não consegui fazer isso agora. Tente de novo em instantes.', true);
      }
    }
    default:
      return error(-32601, `Método não suportado: ${msg.method}`);
  }
}

export function startMcp({ db, FieldValue, log = console.log, env = process.env }) {
  const PORT = Number(env.MCP_PORT || 8789);
  const TZ = env.TZ_LOJAS || 'America/Recife';
  const store = adminStore(db);
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(body == null ? '' : JSON.stringify(body));
  };
  const hits = new Map(); // limite simples por token: 120 chamadas por 10 min

  async function authenticate(token) {
    const t = parseToken(token);
    if (!t) return { status: 401, error: 'Token inválido. Gere um novo em Empresa › Assistente de IA.' };
    const [tokSnap, compSnap] = await Promise.all([db.doc(`companies/${t.cid}/aiTokens/${t.hash}`).get(), db.doc(`companies/${t.cid}`).get()]);
    if (!tokSnap.exists || !compSnap.exists) return { status: 401, error: 'Token revogado ou inválido.' };
    const company = compSnap.data();
    const settings = normalizeAgentSettings(company.assistant);
    if (!settings.enabled || !settings.mcp) return { status: 403, error: 'O acesso pelo ChatGPT/Claude está desligado em Empresa › Assistente de IA.' };
    if (licenseState(company).blocked) return { status: 402, error: 'A assinatura desta empresa está bloqueada.' };
    const tok = tokSnap.data();
    const role = ['viewer', 'editor', 'admin'].includes(tok.role) ? tok.role : 'viewer';
    const actor = `Assistente (${tok.name || 'MCP'})`;
    const ctx = {
      store, cid: t.cid, role, actor, now: () => Date.now(), NOW: FieldValue.serverTimestamp(),
      mediaServerUrl: env.MEDIA_PUBLIC_URL || '',
      rebuild: (ids) => rebuildManifestsWith(store, t.cid, { screenIds: ids, now: FieldValue.serverTimestamp(), licenseBlocked: (c) => licenseState(c).blocked }),
      qrStats: env.QR_STATS_DIR ? async () => {
        try { return JSON.parse(await fs.readFile(path.join(env.QR_STATS_DIR, `${t.cid}.json`), 'utf8')); } catch { return { media: {} }; }
      } : null,
    };
    return { cid: t.cid, role, name: tok.name || '', company, settings, ctx, tz: TZ, tokenId: t.hash };
  }

  const server = http.createServer(async (req, res) => {
    // Navegadores (inspetor MCP): libera CORS. Os conectores do ChatGPT e do Claude chamam do servidor.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      const { pathname } = new URL(req.url, 'http://x');
      const m = /^\/v1\/mcp(?:\/([^/]+))?\/?$/.exec(pathname);
      if (!m) return send(res, 404, { error: 'Não encontrado' });
      if (req.method === 'GET') return send(res, 405, { error: 'Use POST (MCP por HTTP, sem SSE).' }, { Allow: 'POST' });
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
      const token = m[1] ? decodeURIComponent(m[1]) : bearer;
      const auth = await authenticate(token);
      if (auth.error) return send(res, auth.status, { jsonrpc: '2.0', id: null, error: { code: -32001, message: auth.error } });
      const now = Date.now();
      const list = (hits.get(auth.tokenId) || []).filter((x) => now - x < 10 * 60_000);
      if (list.length >= 120) return send(res, 429, { jsonrpc: '2.0', id: null, error: { code: -32002, message: 'Muitas chamadas. Espere alguns minutos.' } });
      hits.set(auth.tokenId, [...list, now]);
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 200_000) return send(res, 413, { error: 'Pedido grande demais.' });
      }
      let msg;
      try { msg = JSON.parse(body); } catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }); }
      if (Array.isArray(msg)) {
        const out = (await Promise.all(msg.map((x) => handleRpc(x, auth, { log })))).filter(Boolean);
        return out.length ? send(res, 200, out) : send(res, 202, null);
      }
      const out = await handleRpc(msg, auth, { log });
      return out ? send(res, 200, out) : send(res, 202, null);
    } catch (e) {
      log('mcp-erro', e.message);
      if (!res.headersSent) send(res, 500, { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Erro no servidor do Vértice.' } });
    }
  });
  server.listen(PORT, '127.0.0.1', () => log(`MCP do assistente ouvindo em 127.0.0.1:${PORT}`));
  return server;
}
