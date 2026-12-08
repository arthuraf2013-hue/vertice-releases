// Serviços para o público e integrações que precisam de decisão no servidor (porta 8791; o Caddy
// repassa /v1/x/*). Usa o Admin SDK, então confere tudo aqui: quem é a pessoa (login anônimo do
// Firebase), se a empresa e o recurso estão abertos e os limites por aparelho.
//
//   POST /v1/x/roleta/{empresa}/{roleta}   { name }  → gira a roleta, gera o cupom e avisa a TV
import http from 'node:http';
import { parsePrizes, pickPrize, couponCode, dayKey } from '@vertice/shared/aovivo';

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

export function startPublico({ db, auth, FieldValue, Timestamp, log = console.log, env = process.env }) {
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
      if (pathname === '/v1/x/saude') return send(res, 200, { ok: true });
      return send(res, 404, { error: 'Não encontrado' });
    } catch (e) {
      log('publico-falha', e.message);
      if (!res.headersSent) send(res, 500, { error: 'Erro no servidor. Tente de novo.' });
    }
  });
  server.listen(PORT, '127.0.0.1', () => log(`Serviços públicos ouvindo em 127.0.0.1:${PORT}`));
  return server;
}
