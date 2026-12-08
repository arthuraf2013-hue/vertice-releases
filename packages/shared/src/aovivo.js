/**
 * APPS AO VIVO DO LOTE 1: roleta da sorte, sorteio, placar, termômetro de meta, próximas saídas de
 * ônibus, painel de voos, igreja, cardápio do refeitório, encomendas e boas-vindas a visitantes.
 * Aqui ficam só as regras puras (testadas); a tela, o painel e as páginas públicas usam estas funções.
 */
import { WEEK_KEYS } from './more.js';

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ---------------- Roleta da sorte ---------------- */

export const WHEEL_COLORS = ['#E6A817', '#2D64A8', '#E0483E', '#3FB37F', '#8E44AD', '#F08A24', '#16A3B8', '#D6336C'];

/**
 * Prêmios da roleta, um por linha: "Nome do prêmio | chance | cupom".
 * chance = peso relativo (padrão 1); "cupom" (ou "sim") gera um código para resgatar no caixa.
 * "Não foi dessa vez | 3" também é um prêmio (sem cupom).
 */
export function parsePrizes(text = '') {
  return String(text || '').split(/\r?\n/).map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0]).slice(0, 12)
    .map(([label, w, c], i) => ({
      label: label.slice(0, 40),
      weight: clamp(String(w || '1').replace(',', '.'), 0, 1000, 1),
      coupon: /^(cupom|sim|s|c|1|true)$/i.test(c || ''),
      color: WHEEL_COLORS[i % WHEEL_COLORS.length],
    }));
}

/** Sorteia o índice do prêmio pelos pesos. `rnd` em [0, 1). Peso zero nunca sai. */
export function pickPrize(prizes = [], rnd = Math.random()) {
  const total = prizes.reduce((a, p) => a + (p.weight > 0 ? p.weight : 0), 0);
  if (!(total > 0)) return -1;
  let x = rnd * total;
  for (let i = 0; i < prizes.length; i++) {
    if (prizes[i].weight <= 0) continue;
    x -= prizes[i].weight;
    if (x < 0) return i;
  }
  for (let i = prizes.length - 1; i >= 0; i--) if (prizes[i].weight > 0) return i;
  return -1;
}

/** Ângulo final (graus) para o ponteiro no alto parar no meio da fatia `idx`, depois de `turns` voltas. */
export function wheelStopAngle(idx, count, turns = 6) {
  const slice = 360 / count;
  return turns * 360 + (360 - (idx * slice + slice / 2));
}

/** Código de cupom legível (sem 0/O, 1/I): "VX-7KQ2-M9". */
export function couponCode(rnd = Math.random) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = () => A[Math.floor(rnd() * A.length) % A.length];
  return `VX-${pick()}${pick()}${pick()}${pick()}-${pick()}${pick()}`;
}

export const WHEEL_DEFAULTS = { title: 'Gire a roleta', prizes: '10% de desconto | 2 | cupom\nCafé grátis | 1 | cupom\nNão foi dessa vez | 3\nBrinde surpresa | 1 | cupom', perDay: 1, validDays: 7, open: true, theme: 'night' };

/** O que a página pública e o servidor precisam (sem o que só a equipe vê). */
export function wheelPublic(c = {}, companyName = '') {
  return {
    title: str(c.title || WHEEL_DEFAULTS.title, 60),
    prizes: parsePrizes(c.prizes),
    perDay: clamp(c.perDay, 1, 10, 1),
    validDays: clamp(c.validDays, 1, 365, 7),
    open: c.open !== false,
    companyName: str(companyName, 80),
  };
}

/* ---------------- Sorteio ao vivo ---------------- */

export const RAFFLE_DEFAULTS = { title: 'Sorteio', prize: '', names: '', allowJoin: true, theme: 'party' };

/** Nomes do sorteio: os digitados (um por linha) + os que entraram pelo QR, sem repetir. */
export function raffleNames(typed = '', entries = []) {
  const seen = new Set();
  const out = [];
  for (const n of [...String(typed || '').split(/\r?\n/), ...entries.map((e) => e.name)]) {
    const name = str(n, 40);
    const k = name.toLowerCase();
    if (name && !seen.has(k)) { seen.add(k); out.push(name); }
  }
  return out;
}

/** Ganhador (índice) excluindo quem já ganhou nesta rodada. */
export function drawWinner(names = [], already = [], rnd = Math.random()) {
  const pool = names.map((n, i) => [n, i]).filter(([n]) => !already.includes(n));
  if (!pool.length) return -1;
  return pool[Math.floor(rnd * pool.length) % pool.length][1];
}

/* ---------------- Placar ---------------- */

export const SCORE_DEFAULTS = { title: '', teamA: 'Time A', teamB: 'Time B', colorA: '#2D64A8', colorB: '#E0483E', periods: 2, periodMin: 20, theme: 'night' };

/** Tempo de jogo (ms) a partir do estado: corre a partir de startedAt e soma o que já tinha. */
export function scoreClock(state = {}, now = Date.now()) {
  const base = Number(state.elapsedMs) || 0;
  return state.running && state.startedAt ? base + Math.max(0, now - state.startedAt) : base;
}
export const mmss = (ms) => { const s = Math.floor(Math.max(0, ms) / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };

/* ---------------- Termômetro de meta ---------------- */

export const GOAL_DEFAULTS = { title: 'Nossa meta', target: 10000, unit: 'R$', source: 'manual', sheetUrl: '', cell: 'B2', subtitle: '', theme: 'brand', showPix: false, pixKey: '', pixName: '', pixCity: '' };

/** "B2" → { row: 1, col: 1 } (0-based). */
export function cellRef(ref = 'B2') {
  const m = /^([A-Za-z]{1,2})(\d{1,4})$/.exec(String(ref).trim());
  if (!m) return null;
  const col = m[1].toUpperCase().split('').reduce((a, ch) => a * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  return { row: Number(m[2]) - 1, col };
}

/** Número de uma célula de texto ("R$ 1.234,56", "1234.5", "45%"). */
export function parseAmount(v) {
  let s = String(v ?? '').replace(/[^\d,.-]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function goalProgress(current, target) {
  const c = Math.max(0, Number(current) || 0);
  const t = Math.max(0, Number(target) || 0);
  return { current: c, target: t, pct: t ? Math.min(100, (c / t) * 100) : 0, done: t > 0 && c >= t, left: Math.max(0, t - c) };
}

export function formatAmount(v, unit = 'R$') {
  const n = Number(v) || 0;
  if (unit === 'R$') return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: n >= 1000 ? 0 : 2 });
  const s = n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return unit ? `${s} ${unit}` : s;
}

/* ---------------- Próximas saídas (ônibus, van, barco, transfer) ---------------- */

export const BUS_DEFAULTS = { title: 'Próximos ônibus', stop: '', list: '', show: 6, theme: 'night' };

const DAYSPEC = {
  'todo dia': [0, 1, 2, 3, 4, 5, 6], 'todos': [0, 1, 2, 3, 4, 5, 6], 'diario': [0, 1, 2, 3, 4, 5, 6],
  'seg a sex': [1, 2, 3, 4, 5], 'dias uteis': [1, 2, 3, 4, 5], 'util': [1, 2, 3, 4, 5], 'uteis': [1, 2, 3, 4, 5],
  'sab': [6], 'sabado': [6], 'dom': [0], 'domingo': [0], 'sab e dom': [0, 6], 'fim de semana': [0, 6], 'feriado': [0],
};
const noAccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Uma linha por linha de ônibus:
 * "seg a sex | 060 Cidade Universitária | Derby | 05:30 06:10 06:50 a cada 20 min até 22:00"
 * Dias (opcional) | número e nome | destino | horários. "a cada N min até HH:MM" gera a sequência.
 */
export function parseBusLines(text = '') {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const parts = raw.split('|').map((x) => x.trim());
    if (parts.length < 2) continue;
    let days = [0, 1, 2, 3, 4, 5, 6];
    if (DAYSPEC[noAccent(parts[0])]) days = DAYSPEC[noAccent(parts.shift())];
    const [name, dest = '', times = ''] = parts.length >= 3 ? parts : [parts[0], '', parts[1]];
    const list = [];
    const every = /a cada (\d{1,3}) ?min(?:utos)?(?: at[ée] (\d{1,2})[:h](\d{2}))?/i.exec(times);
    const fixed = every ? times.slice(0, every.index) : times;
    for (const m of fixed.matchAll(/(\d{1,2})[:h](\d{2})/g)) list.push(Number(m[1]) * 60 + Number(m[2]));
    if (every && list.length) {
      const step = Number(every[1]);
      const until = every[2] ? Number(every[2]) * 60 + Number(every[3]) : 23 * 60 + 59;
      for (let t = list[list.length - 1] + step; t <= until && step >= 3; t += step) list.push(t);
    }
    if (name && list.length) out.push({ name: name.slice(0, 50), dest: dest.slice(0, 50), days, times: [...new Set(list)].sort((a, b) => a - b) });
  }
  return out.slice(0, 30);
}

/** As próximas saídas a partir de agora (passa da meia-noite para o dia seguinte). */
export function nextDepartures(lines = [], now = new Date(), max = 8) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const today = now.getDay();
  const tomorrow = (today + 1) % 7;
  const all = [];
  for (const l of lines) {
    if (l.days.includes(today)) for (const t of l.times) if (t >= mins) all.push({ ...l, at: t, inMin: t - mins, tomorrow: false });
    if (l.days.includes(tomorrow)) for (const t of l.times) if (t + 1440 - mins <= 6 * 60) all.push({ ...l, at: t, inMin: t + 1440 - mins, tomorrow: true });
  }
  return all.sort((a, b) => a.inMin - b.inMin).slice(0, max).map((d) => ({ name: d.name, dest: d.dest, time: `${pad(Math.floor(d.at / 60))}:${pad(d.at % 60)}`, inMin: d.inMin, tomorrow: d.tomorrow }));
}

/* ---------------- Painel de voos ---------------- */

export const FLIGHTS_DEFAULTS = { title: '', airport: 'REC', direction: 'departures', show: 8, theme: 'night' };

const STATUS_PT = {
  expected: 'Previsto', scheduled: 'Previsto', boarding: 'Embarcando', gateclosed: 'Portão fechado', departed: 'Partiu',
  enroute: 'Em voo', approaching: 'Aproximando', arrived: 'Pousou', landed: 'Pousou', delayed: 'Atrasado', canceled: 'Cancelado',
  cancelled: 'Cancelado', diverted: 'Desviado', checkin: 'Check-in', unknown: '—',
};
export const flightStatus = (s = '') => STATUS_PT[String(s).toLowerCase().replace(/[^a-z]/g, '')] || s || '—';

/** Resposta do AeroDataBox (/flights/airports/iata/{X}) → lista simples. */
export function parseFlights(j = {}, direction = 'departures') {
  const list = (direction === 'arrivals' ? j.arrivals : j.departures) || [];
  return list.map((f) => {
    const mov = direction === 'arrivals' ? f.arrival || f.movement : f.departure || f.movement;
    const other = direction === 'arrivals' ? f.departure : f.arrival;
    const t = mov?.revisedTime?.local || mov?.scheduledTime?.local || mov?.scheduledTimeLocal || '';
    return {
      number: f.number || '', airline: f.airline?.name || '',
      city: other?.airport?.municipalityName || other?.airport?.name || f.movement?.airport?.name || '',
      code: other?.airport?.iata || f.movement?.airport?.iata || '',
      time: (/(\d{2}:\d{2})/.exec(t) || [])[1] || '', sched: (/(\d{2}:\d{2})/.exec(mov?.scheduledTime?.local || '') || [])[1] || '',
      status: flightStatus(f.status), gate: mov?.gate || '', terminal: mov?.terminal || '',
    };
  }).filter((f) => f.number).sort((a, b) => a.time.localeCompare(b.time));
}

/* ---------------- Igreja ---------------- */

export const CHURCH_DEFAULTS = { title: 'Seja bem-vindo', verses: '', notices: '', everySec: 12, pixKey: '', pixName: '', pixCity: '', pixLabel: 'Dízimos e ofertas', theme: 'night' };

/** "Texto do versículo — Referência (tradução)" por linha. */
export function parseVerses(text = '') {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 60).map((l) => {
    const m = /^(.*?)\s+[—–-]\s+([^—–-]+)$/.exec(l);
    return m ? { text: m[1].replace(/^["“]|["”]$/g, ''), ref: m[2].trim() } : { text: l, ref: '' };
  });
}

/** Versículo do dia: muda à meia-noite, igual em todas as telas. */
export function verseOfDay(list = [], date = new Date()) {
  if (!list.length) return null;
  const d = Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000);
  return list[((d % list.length) + list.length) % list.length];
}

/* ---------------- Cardápio do refeitório ---------------- */

export const CANTEEN_DEFAULTS = { title: 'Cardápio do dia', list: '', showTomorrow: true, meal: 'Almoço', theme: 'brand' };

/**
 * Cardápio da semana: "seg: Arroz, feijão, frango grelhado; Sobremesa: fruta".
 * Itens separados por vírgula; ";" separa grupos com rótulo opcional ("Sobremesa: …").
 */
export function parseCanteen(text = '') {
  const week = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = /^\s*([a-zçáéíóúâêô ]{3,13})\s*[:\-–]\s*(.+)$/i.exec(raw);
    if (!m) continue;
    const key = noAccent(m[1].trim()).slice(0, 3);
    const idx = WEEK_KEYS.findIndex(([k]) => k === key);
    if (idx < 0) continue;
    week[idx] = m[2].split(';').map((g) => {
      const gm = /^\s*([^:]{2,24}):\s*(.+)$/.exec(g);
      return { label: gm ? gm[1].trim() : '', items: (gm ? gm[2] : g).split(',').map((x) => x.trim()).filter(Boolean) };
    }).filter((g) => g.items.length);
  }
  return week;
}

/* ---------------- Encomendas (condomínio) ---------------- */

export const PARCELS_DEFAULTS = { title: 'Encomendas na portaria', hours: 72, theme: 'night', hideNames: true };

export function normalizeParcel(p = {}) {
  return {
    unit: str(p.unit, 20).toUpperCase(),
    name: str(p.name, 40),
    carrier: str(p.carrier, 30),
    note: str(p.note, 60),
  };
}

/** Na TV: só as que esperam retirada nas últimas `hours` horas; nome abreviado ("Ana S.") se pedido. */
export function parcelsOnScreen(list = [], { hours = 72, hideNames = true } = {}, now = Date.now()) {
  return list.filter((p) => p.status === 'waiting' && (!p.at || now - p.at <= hours * 3_600_000))
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .map((p) => ({ ...p, name: hideNames ? shortName(p.name) : p.name }));
}
export const shortName = (n = '') => { const w = String(n).trim().split(/\s+/).filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] || ''; };

/* ---------------- Boas-vindas a visitantes ---------------- */

export const VISITORS_DEFAULTS = { title: 'Seja bem-vindo', subtitle: 'Faça seu check-in pelo QR Code', showSec: 120, hosts: '', theme: 'brand' };

export function normalizeVisitor(v = {}) {
  return { name: str(v.name, 50), company: str(v.company, 50), host: str(v.host, 50) };
}

/** Quem chegou há menos de `showSec` segundos (o mais recente primeiro). */
export function recentVisitors(list = [], showSec = 120, now = Date.now()) {
  return list.filter((v) => v.at && now - v.at <= showSec * 1000).sort((a, b) => b.at - a.at);
}
