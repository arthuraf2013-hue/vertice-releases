// Serviços para o público e integrações que precisam de decisão no servidor (porta 8791; o Caddy
// repassa /v1/x/*). Usa o Admin SDK, então confere tudo aqui: quem é a pessoa (login anônimo do
// Firebase), se a empresa e o recurso estão abertos e os limites por aparelho.
//
//   POST /v1/x/roleta/{empresa}/{roleta}   { name }  → gira a roleta, gera o cupom e avisa a TV
//   GET  /v1/x/fila/{empresa}/{fila}                 → dados públicos da fila (tipos de senha)
//   POST /v1/x/fila/{empresa}/{fila}       { prefix, phone } → tira a senha virtual
//   GET  /v1/x/fila/{empresa}/{fila}/minha           → situação da minha senha
//   POST /v1/x/cupom/{empresa}/{campanha}  { name }  → emite um cupom único da campanha
// E a cada 15 s confere as senhas virtuais e avisa pelo WhatsApp quando estão chegando ou foram chamadas.
import http from 'node:http';
import { parsePrizes, pickPrize, couponCode, dayKey } from '@vertice/shared/aovivo';
import { normalizePhone, ticketStatus, ticketNotices, normalizeCampaign, canIssue } from '@vertice/shared/publico';
import { formatTicket, normalizeQueueConfig } from '@vertice/shared/interact';
import { sendWhatsApp } from './whatsapp.js';

const ID = /^[\w-]{1,64}$/;

/** Decide o giro: limite por aparelho e por dia, prêmio pelos pesos, código se o prêmio tiver cupom. */
export function planSpin({ wheel, spinsToday = 0, rnd = Math.random, codeRnd = Math.random, now = Date.now() }) {
  if (!wheel) return { status: 404, error: 'Esta roleta não existe mais.' };
  if (wheel.open === false) return { status: 409, error: 'A roleta está fechada agora.' };
  const prizes = Array.isArray(wheel.prizes) ? wheel.prizes : parsePrizes(wheel.prizes);
  const perDay = Math.max(1, Math.min(10, Number(wheel.perDay) || 1));
  if (spinsToday >= perDay) return { status: 429, error: perDay === 1 ? 'Você já girou hoje. Volte amanhã!' : `Você já girou ${perDay} vezes hoje. Volte amanhã!` };
  const idx = pickPrize(prizes, rnd());
  if (idx < 0) return { status: 409, error: 'A roleta está sem prêmios.' };
  const prize = prizes[idx];
  const validDays = Math.max(1, Math.min(365, Number(wheel.validDays) || 7));
  return {
    idx, label: prize.label, coupon: !!prize.coupon,
    code: prize.coupon ? couponCode(codeRnd) : null,
    validUntil: prize.coupon ? now + validDays * 86_400_000 : null,
  };
}

const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

export function startPublico({ db, auth, FieldValue, Timestamp, log = console.log, env = process.env, whatsapp = sendWhatsApp }) {
  const PORT = Number(env.PUBLICO_PORT || 8791);
  const ORIGINS = String(env.PUBLICO_ORIGINS || env.STORE_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
  const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
  const readJson = (req, max = 4000) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
  const who = async (req) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    try { return await auth.verifyIdToken(m[1]); } catch { return null; }
  };

  async function spin(req, res, cid, wid) {
    if (!ID.test(cid) || !ID.test(wid)) return send(res, 400, { error: 'Link incompleto.' });
    const user = await who(req);
    if (!user) return send(res, 401, { error: 'Abra o link de novo pelo QR Code da TV.' });
    const input = await readJson(req).catch(() => ({}));
    const name = cleanName(input.name);
    if (name.length < 2) return send(res, 400, { error: 'Escreva seu nome.' });
    const company = await db.doc(`companies/${cid}`).get();
    if (!company.exists || company.data().status === 'blocked') return send(res, 409, { error: 'A roleta não está disponível agora.' });
    const wref = db.doc(`companies/${cid}/wheels/${wid}`);
    const sref = db.doc(`companies/${cid}/wheels/${wid}/spins/${dayKey()}_${user.uid}`);
    const result = await db.runTransaction(async (tx) => {
      const [w, sp] = await Promise.all([tx.get(wref), tx.get(sref)]);
      const plan = planSpin({ wheel: w.exists ? w.data() : null, spinsToday: sp.exists ? Number(sp.data().count) || 0 : 0 });
      if (plan.error) return plan;
      const at = Date.now();
      tx.set(sref, { count: FieldValue.increment(1), name, last: plan.label, at: FieldValue.serverTimestamp() }, { merge: true });
      tx.update(wref, { last: { at, idx: plan.idx, label: plan.label, name, coupon: plan.coupon } });
      if (plan.code) {
        tx.set(db.doc(`companies/${cid}/coupons/${plan.code}`), {
          code: plan.code, label: plan.label, source: 'roleta', sourceId: wid, name, uid: user.uid, status: 'active',
          createdAt: FieldValue.serverTimestamp(), validUntil: Timestamp.fromMillis(plan.validUntil),
        });
      }
      return plan;
    });
    if (result.error) return send(res, result.status, { error: result.error });
    log('roleta', cid, wid, result.label, result.code || '');
    return send(res, 200, { idx: result.idx, label: result.label, coupon: result.code, validUntil: result.validUntil });
  }

  /* ---------- Fila virtual ---------- */
  const queueRef = (cid, qid) => db.doc(`companies/${cid}/queues/${qid}`);
  async function queueInfo(req, res, cid, qid) {
    const q = await queueRef(cid, qid).get();
    if (!q.exists || !q.data().virtual) return send(res, 404, { error: 'Esta fila não aceita senha pelo celular.' });
    const d = q.data();
    const cfg = normalizeQueueConfig(d);
    return send(res, 200, { title: d.title || 'Fila', companyName: d.companyName || '', types: cfg.types, digits: cfg.digits });
  }
  async function takeTicket(req, res, cid, qid) {
    const user = await who(req);
    if (!user) return send(res, 401, { error: 'Abra o link de novo pelo QR Code.' });
    const input = await readJson(req).catch(() => ({}));
    const phone = normalizePhone(input.phone);
    if (input.phone && !phone) return send(res, 400, { error: 'Confira o número do WhatsApp (com DDD).' });
    const tref = db.doc(`virtualTickets/${cid}_${qid}_${user.uid}`);
    const out = await db.runTransaction(async (tx) => {
      const [q, old] = await Promise.all([tx.get(queueRef(cid, qid)), tx.get(tref)]);
      if (!q.exists || !q.data().virtual) return { status: 404, error: 'Esta fila não aceita senha pelo celular.' };
      const d = q.data();
      const cfg = normalizeQueueConfig(d);
      const type = cfg.types.find((t) => t.prefix === String(input.prefix || '').toUpperCase()) || cfg.types[0];
      // Já tem uma senha esperando nesta fila: devolve a mesma (não tira duas).
      if (old.exists && old.data().status === 'waiting') {
        const o = old.data();
        return { id: tref.id, label: formatTicket(o.prefix, o.n, cfg.digits), prefix: o.prefix, n: o.n, again: true };
      }
      const last = Math.max(Number(d.issued?.[type.prefix]) || 0, Number(d.seq?.[type.prefix]) || 0);
      const n = (last % 999) + 1;
      tx.update(queueRef(cid, qid), { [`issued.${type.prefix}`]: n });
      tx.set(tref, { cid, qid, uid: user.uid, prefix: type.prefix, n, digits: cfg.digits, phone, status: 'waiting', sentSoon: false, sentCalled: false, createdAt: FieldValue.serverTimestamp() });
      return { id: tref.id, label: formatTicket(type.prefix, n, cfg.digits), prefix: type.prefix, n };
    });
    if (out.error) return send(res, out.status, { error: out.error });
    if (!out.again) log('fila-virtual', cid, qid, out.label, phone ? 'whatsapp' : '');
    return send(res, 200, out);
  }
  async function myTicket(req, res, cid, qid) {
    const user = await who(req);
    if (!user) return send(res, 401, { error: 'Abra o link de novo pelo QR Code.' });
    const [q, t] = await Promise.all([queueRef(cid, qid).get(), db.doc(`virtualTickets/${cid}_${qid}_${user.uid}`).get()]);
    if (!t.exists || !q.exists) return send(res, 404, { error: 'Você ainda não tirou senha.' });
    const d = q.data(); const tk = t.data();
    const st = ticketStatus(d, tk);
    const cur = d.current;
    return send(res, 200, { label: formatTicket(tk.prefix, tk.n, tk.digits || 3), ...st, now: cur?.prefix ? formatTicket(cur.prefix, cur.n, tk.digits || 3) : null, whatsapp: !!tk.phone });
  }
  /** Confere as senhas virtuais esperando e manda os avisos (uma vez cada). */
  async function sweepTickets() {
    const snap = await db.collection('virtualTickets').where('status', '==', 'waiting').limit(500).get();
    const byQueue = new Map();
    for (const d of snap.docs) {
      const t = d.data();
      const k = `${t.cid}/${t.qid}`;
      if (!byQueue.has(k)) byQueue.set(k, []);
      byQueue.get(k).push(d);
    }
    for (const [k, docs] of byQueue) {
      const [cid, qid] = k.split('/');
      const q = await queueRef(cid, qid).get().catch(() => null);
      if (!q?.exists) { for (const d of docs) await d.ref.update({ status: 'closed' }); continue; }
      for (const d of docs) {
        const t = d.data();
        const { status, notices } = ticketNotices(q.data(), t, t.digits || 3);
        const patch = {};
        for (const n of notices) {
          if (t.phone) await whatsapp(t.phone, n.text).catch((e) => log('fila-whatsapp-erro', e.message));
          patch[n.key] = true;
        }
        if (status.state === 'missed' || (status.state === 'called' && (t.sentCalled || patch.sentCalled))) patch.status = status.state === 'missed' ? 'missed' : 'called';
        // Senha esquecida há mais de 12 h sai da lista.
        const age = Date.now() - (t.createdAt?.toMillis?.() || Date.now());
        if (age > 12 * 3600_000) patch.status = 'expired';
        if (Object.keys(patch).length) await d.ref.update(patch);
      }
    }
  }
  const sweep = setInterval(() => sweepTickets().catch((e) => log('fila-varredura-erro', e.message)), Number(env.FILA_SWEEP_MS || 15_000));
  sweep.unref?.();

  /* ---------- Cupons por QR (campanhas) ---------- */
  async function issueCoupon(req, res, cid, kid) {
    const user = await who(req);
    if (!user) return send(res, 401, { error: 'Abra o link de novo pelo QR Code.' });
    const input = await readJson(req).catch(() => ({}));
    const name = cleanName(input.name);
    const cref = db.doc(`companies/${cid}/couponCampaigns/${kid}`);
    const dref = db.doc(`companies/${cid}/couponCampaigns/${kid}/devices/${user.uid}`);
    const out = await db.runTransaction(async (tx) => {
      const [c, mine] = await Promise.all([tx.get(cref), tx.get(dref)]);
      const camp = c.exists ? c.data() : null;
      const why = canIssue(camp, { issued: Number(camp?.issued) || 0, mine: mine.exists ? Number(mine.data().count) || 0 : 0 });
      if (why) {
        // Quem já pegou vê o mesmo cupom de novo.
        if (mine.exists && mine.data().last) return { again: true, ...mine.data().last };
        return { status: 409, error: why };
      }
      const k = normalizeCampaign(camp);
      const code = couponCode();
      const validUntil = Date.now() + k.validDays * 86_400_000;
      tx.set(db.doc(`companies/${cid}/coupons/${code}`), {
        code, label: k.offer, source: 'campanha', sourceId: kid, name, uid: user.uid, status: 'active',
        createdAt: FieldValue.serverTimestamp(), validUntil: Timestamp.fromMillis(validUntil),
      });
      tx.update(cref, { issued: FieldValue.increment(1) });
      const last = { code, offer: k.offer, validUntil, terms: k.terms };
      tx.set(dref, { count: FieldValue.increment(1), last, at: FieldValue.serverTimestamp() }, { merge: true });
      return last;
    });
    if (out.error) return send(res, out.status, { error: out.error });
    if (!out.again) log('cupom', cid, kid, out.code);
    return send(res, 200, out);
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && (ORIGINS.includes('*') || ORIGINS.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      const { pathname } = new URL(req.url, 'http://x');
      const m = /^\/v1\/x\/roleta\/([^/]+)\/([^/]+)$/.exec(pathname);
      if (m && req.method === 'POST') return await spin(req, res, m[1], m[2]);
      let f = /^\/v1\/x\/fila\/([\w-]{1,64})\/([\w-]{1,64})(\/minha)?$/.exec(pathname);
      if (f && f[3] && req.method === 'GET') return await myTicket(req, res, f[1], f[2]);
      if (f && !f[3] && req.method === 'GET') return await queueInfo(req, res, f[1], f[2]);
      if (f && !f[3] && req.method === 'POST') return await takeTicket(req, res, f[1], f[2]);
      f = /^\/v1\/x\/cupom\/([\w-]{1,64})\/([\w-]{1,64})$/.exec(pathname);
      if (f && req.method === 'POST') return await issueCoupon(req, res, f[1], f[2]);
      if (pathname === '/v1/x/saude') return send(res, 200, { ok: true });
      return send(res, 404, { error: 'Não encontrado' });
    } catch (e) {
      log('publico-falha', e.message);
      if (!res.headersSent) send(res, 500, { error: 'Erro no servidor. Tente de novo.' });
    }
  });
  server.listen(PORT, '127.0.0.1', () => log(`Serviços públicos ouvindo em 127.0.0.1:${PORT}`));
  server.on('close', () => clearInterval(sweep));
  server.sweepTickets = sweepTickets;
  return server;
}
