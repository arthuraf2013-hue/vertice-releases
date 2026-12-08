/**
 * LOTE 2 — interação com o público: fila virtual, cupons por QR, teste A/B de artes, avaliações do
 * Google, foto com moldura, totem touch e pesquisa relâmpago. Só regras puras (testadas).
 */
import { formatTicket } from './interact.js';

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/* ---------------- Fila virtual ---------------- */

/** Telefone para WhatsApp: só dígitos, com 55 na frente; '' se não parece um celular. */
export function normalizePhone(v = '') {
  let d = String(v).replace(/\D/g, '');
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return /^55\d{10,11}$/.test(d) ? d : '';
}

/**
 * Situação da senha virtual: quantas pessoas na frente, se já chamou (e em qual guichê) ou se passou.
 * `q` = documento da fila ({ seq: { A: 12 }, current: { prefix, n, counter } }).
 */
export function ticketStatus(q = {}, t = {}) {
  const called = Number(q.seq?.[t.prefix]) || 0;
  const n = Number(t.n) || 0;
  const cur = q.current || {};
  if (cur.prefix === t.prefix && Number(cur.n) === n) return { state: 'called', ahead: 0, counter: cur.counter || '' };
  if (called >= n + 3) return { state: 'missed', ahead: 0 };
  if (called >= n) return { state: 'called', ahead: 0, counter: '' };
  const ahead = n - called - 1;
  return { state: ahead <= 2 ? 'soon' : 'waiting', ahead };
}

/** Avisos de WhatsApp que faltam mandar para a senha (cada um uma vez só). */
export function ticketNotices(q, t, digits = 3) {
  const st = ticketStatus(q, t);
  const label = formatTicket(t.prefix, t.n, digits);
  const out = [];
  if (st.state === 'soon' && !t.sentSoon) out.push({ key: 'sentSoon', text: `Sua senha ${label} está chegando: ${st.ahead === 0 ? 'você é o próximo' : `faltam ${st.ahead}`}. Volte para perto do atendimento.` });
  if (st.state === 'called' && !t.sentCalled) out.push({ key: 'sentCalled', text: `Sua senha ${label} foi chamada${st.counter ? ` no ${st.counter}` : ''}.` });
  return { status: st, notices: out };
}

/* ---------------- Cupons por QR (campanhas) ---------------- */

export const COUPON_DEFAULTS = { title: 'Ganhe um cupom', offer: '10% de desconto na próxima compra', terms: '', validDays: 7, perDevice: 1, maxTotal: 0, open: true, theme: 'brand' };

export function normalizeCampaign(c = {}) {
  const x = { ...COUPON_DEFAULTS, ...c };
  return {
    title: str(x.title, 60),
    offer: str(x.offer, 100),
    terms: str(x.terms, 300),
    validDays: clamp(x.validDays, 1, 365, 7),
    perDevice: clamp(x.perDevice, 1, 10, 1),
    maxTotal: clamp(x.maxTotal, 0, 100000, 0),
    open: x.open !== false,
  };
}

/** Pode emitir mais um cupom desta campanha para este aparelho? */
export function canIssue(campaign, { issued = 0, mine = 0 } = {}) {
  const c = normalizeCampaign(campaign || {});
  if (!campaign) return 'Esta promoção não existe mais.';
  if (!c.open) return 'Esta promoção está encerrada.';
  if (c.maxTotal && issued >= c.maxTotal) return 'Os cupons desta promoção acabaram.';
  if (mine >= c.perDevice) return 'Você já pegou seu cupom desta promoção.';
  return '';
}

/** Situação do cupom no caixa. */
export function couponState(c = {}, now = Date.now()) {
  if (!c || !c.code) return 'inexistente';
  if (c.status === 'redeemed') return 'usado';
  const until = typeof c.validUntil === 'number' ? c.validUntil : c.validUntil?.toMillis?.() ?? null;
  if (until && until < now) return 'vencido';
  return 'valido';
}

/* ---------------- Teste A/B de artes ---------------- */

/**
 * Compara duas artes pelas leituras do QR a cada 1.000 exibições (teste de duas proporções).
 * Devolve as taxas, o vencedor e a confiança (0–1); `enough` = dados suficientes para decidir.
 */
export function abTest(a = {}, b = {}) {
  const rate = (x) => (x.plays > 0 ? x.scans / x.plays : 0);
  const ra = rate(a); const rb = rate(b);
  const n1 = Number(a.plays) || 0; const n2 = Number(b.plays) || 0;
  const s1 = Number(a.scans) || 0; const s2 = Number(b.scans) || 0;
  let confidence = 0;
  if (n1 > 0 && n2 > 0 && s1 + s2 > 0) {
    const p = (s1 + s2) / (n1 + n2);
    const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
    const z = se > 0 ? Math.abs(ra - rb) / se : 0;
    confidence = normalCdf(z) * 2 - 1;
  }
  const winner = ra === rb ? null : ra > rb ? 'a' : 'b';
  const lift = winner ? (Math.max(ra, rb) / Math.max(1e-9, Math.min(ra, rb)) - 1) : 0;
  return {
    a: { per1000: Math.round(ra * 10000) / 10, ...a }, b: { per1000: Math.round(rb * 10000) / 10, ...b },
    winner, lift: Number.isFinite(lift) ? lift : null, confidence: Math.round(confidence * 1000) / 1000,
    enough: n1 >= 200 && n2 >= 200 && s1 + s2 >= 20 && confidence >= 0.9,
  };
}
/** Distribuição normal acumulada (aproximação de Abramowitz-Stegun). */
export function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/* ---------------- Avaliações do Google ---------------- */

export const REVIEWS_DEFAULTS = { title: 'O que dizem da gente', placeId: '', placeName: '', minStars: 4, everySec: 10, server: '', theme: 'light' };

/** Resposta do Places API (New) → { name, rating, total, reviews[] } com as notas mínimas. */
export function parseReviews(j = {}, minStars = 4) {
  const reviews = (j.reviews || []).map((r) => ({
    stars: Number(r.rating) || 0,
    text: str(r.originalText?.text || r.text?.text || '', 420),
    author: str(r.authorAttribution?.displayName || '', 40),
    photo: r.authorAttribution?.photoUri || '',
    when: r.relativePublishTimeDescription || '',
  })).filter((r) => r.stars >= minStars && r.text);
  return { name: j.displayName?.text || '', rating: Number(j.rating) || 0, total: Number(j.userRatingCount) || 0, reviews };
}
/** "Ana Souza" → "Ana S." (privacidade de quem avaliou). */
export const reviewerName = (n = '') => { const w = String(n).trim().split(/\s+/).filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] || 'Cliente'; };

/* ---------------- Foto com moldura ---------------- */

/** Onde a foto entra para cobrir a moldura (cover) de largura W×H. */
export function coverRect(imgW, imgH, W, H) {
  const k = Math.max(W / imgW, H / imgH);
  const w = imgW * k; const h = imgH * k;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/* ---------------- Totem touch ---------------- */

export const KIOSK_DEFAULTS = { title: 'Toque para ver', welcome: 'Toque na tela para começar', sections: '', mapMediaId: '', idleSec: 60, theme: 'light', listId: '', callText: '' };

/**
 * Catálogo do totem: "# Seção" abre uma seção; cada item "Nome | preço | descrição".
 * Sem "#", tudo vai numa seção "Produtos".
 */
export function parseKiosk(text = '') {
  const sections = [];
  let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) { cur = { title: str(line.replace(/^#+/, ''), 40), items: [] }; sections.push(cur); continue; }
    if (!cur) { cur = { title: 'Produtos', items: [] }; sections.push(cur); }
    const [name, price = '', desc = ''] = line.split('|').map((x) => x.trim());
    if (name) cur.items.push({ name: name.slice(0, 60), price: price.slice(0, 20), desc: desc.slice(0, 200) });
  }
  return sections.filter((s) => s.items.length).slice(0, 12);
}

/** Busca sem acento e sem maiúsculas. */
export function kioskSearch(sections = [], q = '') {
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const t = norm(q).trim();
  if (!t) return [];
  return sections.flatMap((s) => s.items.filter((i) => norm(`${i.name} ${i.desc}`).includes(t)).map((i) => ({ ...i, section: s.title })));
}

/* ---------------- Pesquisa relâmpago ---------------- */

export const PULSE_DEFAULTS = { question: 'Como foi sua experiência hoje?', thanks: 'Obrigado pela opinião!', showToday: true, pulseId: '', link: '', theme: 'brand' };
export const PULSE_FACES = [{ key: 'bad', label: 'Ruim', emoji: '😞' }, { key: 'ok', label: 'Normal', emoji: '😐' }, { key: 'good', label: 'Ótima', emoji: '😀' }];

/** Placar de um dia ({ o0, o1, o2 }) → percentuais e a nota (0–100, como um NPS simples). */
export function pulseScore(counts = {}) {
  const v = [0, 1, 2].map((i) => Number(counts[`o${i}`]) || 0);
  const total = v[0] + v[1] + v[2];
  const pct = v.map((x) => (total ? Math.round((x / total) * 100) : 0));
  return { total, counts: v, pct, score: total ? Math.round(((v[2] - v[0]) / total) * 100) : null };
}
