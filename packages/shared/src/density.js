// Densidade estimada de pessoas por local e horário (mapa dos veículos).
// Estimativa, não contagem: o que existe no lugar (OpenStreetMap: comércio, comida, pontos de ônibus,
// estações, escolas, escritórios, saúde, bancos) vira "pessoas por dia" e a curva do horário
// divide o dia em horas (dia útil e fim de semana têm curvas diferentes).

/** Pessoas por dia que cada coisa do lugar costuma trazer (mesma base do modelo de audiência). */
export const DENSITY_WEIGHTS = { shop: 35, food: 25, bus: 140, station: 1500, school: 250, office: 12, health: 60, bank: 40 };

// Fatia do dia em cada hora (0 h a 23 h). Somam 1 depois de normalizar.
const UTIL = [0.5, 0.3, 0.2, 0.2, 0.3, 0.8, 2.5, 5, 6.5, 6, 6, 7, 8, 7, 6.5, 6.5, 7, 8.5, 8, 6, 4.5, 3.5, 2.5, 1.3];
const FDS = [1.2, 0.8, 0.5, 0.3, 0.2, 0.3, 0.8, 1.8, 3.5, 5.5, 7, 8, 8.5, 8, 7.5, 7, 7, 7.5, 8, 7.5, 6.5, 5, 3.5, 2.2];
const norm = (a) => { const t = a.reduce((x, y) => x + y, 0); return a.map((x) => x / t); };
const SHARE_UTIL = norm(UTIL);
const SHARE_FDS = norm(FDS);

/** Fatia do movimento do dia naquela hora (dow: 0 = domingo). */
export function hourShare(hour, dow) {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return (dow === 0 || dow === 6 ? SHARE_FDS : SHARE_UTIL)[h];
}

/** Consulta do Overpass: o que existe dentro do retângulo (sul, oeste, norte, leste), com o centro. */
export function densityQuery([s, w, n, e]) {
  const b = `(${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)})`;
  return `[out:json][timeout:25];
(nwr["shop"]${b};
nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub|food_court|ice_cream|school|university|college|hospital|clinic|doctors|dentist|pharmacy|bank)$"]${b};
nwr["highway"="bus_stop"]${b};
nwr["railway"~"^(station|halt)$"]${b};
nwr["office"]${b};);
out center 4000;`;
}

/** Tipo (chave de DENSITY_WEIGHTS) de cada elemento do OpenStreetMap. */
export function poiKind(tags = {}) {
  const a = tags.amenity || '';
  if (tags.railway === 'station' || tags.railway === 'halt') return 'station';
  if (tags.highway === 'bus_stop') return 'bus';
  if (/^(restaurant|fast_food|cafe|bar|pub|food_court|ice_cream)$/.test(a)) return 'food';
  if (/^(school|university|college)$/.test(a)) return 'school';
  if (/^(hospital|clinic|doctors|dentist|pharmacy)$/.test(a)) return 'health';
  if (a === 'bank') return 'bank';
  if (tags.shop) return 'shop';
  if (tags.office) return 'office';
  return null;
}

/** Resposta do Overpass → pontos { lat, lng, kind }. */
export function parseDensity(json) {
  const out = [];
  for (const e of json?.elements || []) {
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    const kind = poiKind(e.tags);
    if (lat != null && lng != null && kind) out.push({ lat, lng, kind });
  }
  return out;
}

/**
 * Agrupa em quadrados de ~cellM metros: cada quadrado com as pessoas por dia estimadas (dia útil)
 * e quanto vem de cada tipo de lugar. `cfg` (opcional, ver normalizeDensityConfig) troca os pesos,
 * desliga tipos e aplica o fator de calibração.
 * Devolve [{ s, w, n, e, lat, lng, daily, counts, byKind }] só dos quadrados com alguma coisa.
 */
export function densityGrid(points, [s, w, n, e], cellM = 400, cfg = null) {
  const weights = cfg?.weights || DENSITY_WEIGHTS;
  const off = new Set(cfg?.off || []);
  const factor = cfg?.factor ?? 1;
  const dLat = cellM / 111_320;
  const dLng = cellM / (111_320 * Math.cos(((s + n) / 2) * Math.PI / 180));
  const cells = new Map();
  for (const p of points) {
    if (p.lat < s || p.lat > n || p.lng < w || p.lng > e || off.has(p.kind)) continue;
    const i = Math.floor((p.lat - s) / dLat);
    const j = Math.floor((p.lng - w) / dLng);
    const k = `${i}:${j}`;
    const c = cells.get(k) || { i, j, n: {}, by: {} };
    c.n[p.kind] = (c.n[p.kind] || 0) + 1;
    c.by[p.kind] = (c.by[p.kind] || 0) + (weights[p.kind] ?? 0) * factor;
    cells.set(k, c);
  }
  return [...cells.values()].map((c) => {
    const total = Object.values(c.by).reduce((a, b) => a + b, 0);
    // Teto por quadrado (um terminal de ônibus não vira um estádio): reduz tudo na mesma proporção.
    const cap = total > 60_000 ? 60_000 / total : 1;
    const byKind = Object.fromEntries(Object.entries(c.by).map(([k, v]) => [k, v * cap]));
    return {
      s: s + c.i * dLat, n: s + (c.i + 1) * dLat, w: w + c.j * dLng, e: w + (c.j + 1) * dLng,
      lat: s + (c.i + 0.5) * dLat, lng: w + (c.j + 0.5) * dLng,
      daily: Math.round(total * cap), counts: c.n, byKind,
    };
  }).filter((c) => c.daily > 0);
}

/**
 * Quanto cada tipo de lugar movimenta no sábado e no domingo, em relação ao dia útil.
 * Escritório e escola esvaziam; comércio enche no sábado; banco fecha.
 */
export const DENSITY_DOW_FACTOR = {
  shop: [0.6, 1.15], food: [1.0, 1.1], bus: [0.5, 0.7], station: [0.45, 0.6],
  school: [0, 0.1], office: [0.05, 0.15], health: [0.3, 0.5], bank: [0, 0.2],
};
const dowFactor = (kind, dow) => (dow === 0 ? DENSITY_DOW_FACTOR[kind]?.[0] : dow === 6 ? DENSITY_DOW_FACTOR[kind]?.[1] : 1) ?? 1;

/** Pessoas no dia inteiro num quadrado, naquele dia da semana (0 = domingo). */
export function cellDaily(cell, dow = 1) {
  if (!cell.byKind) return cell.daily;
  let t = 0;
  for (const [k, v] of Object.entries(cell.byKind)) t += v * dowFactor(k, dow);
  return t;
}

/** Pessoas por hora estimadas num quadrado, naquela hora e dia. */
export const peopleAt = (cell, hour, dow) => Math.round(cellDaily(cell, dow) * hourShare(hour, dow));

/** Faixas padrão de pessoas por hora num quadrado. */
export const DENSITY_LEVELS = { media: 80, alta: 250, muitoAlta: 600 };

/** Faixa para a cor do mapa (as faixas podem ser ajustadas na configuração). */
export function densityLevel(pph, levels = DENSITY_LEVELS) {
  if (pph >= levels.muitoAlta) return { key: 'muito-alta', label: 'Muito alta', color: '#b91c1c' };
  if (pph >= levels.alta) return { key: 'alta', label: 'Alta', color: '#ea580c' };
  if (pph >= levels.media) return { key: 'media', label: 'Média', color: '#eab308' };
  return { key: 'baixa', label: 'Baixa', color: '#22c55e' };
}

/**
 * Pessoas que o veículo "cruzou" no trajeto: para cada trecho, as pessoas por hora do quadrado onde
 * estava × o tempo que ficou ali (até 10 min por trecho, para não contar o carro desligado).
 */
export function trackExposure(points = [], cells = [], cellOf = null) {
  const find = cellOf || ((lat, lng) => cells.find((c) => lat >= c.s && lat < c.n && lng >= c.w && lng < c.e));
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const c = find(p.a, p.o);
    if (!c) continue;
    const d = new Date(p.t);
    const horas = Math.min(10 * 60_000, Math.max(0, points[i].t - p.t)) / 3_600_000;
    total += peopleAt(c, d.getHours(), d.getDay()) * horas;
  }
  return Math.round(total);
}

/* ---------- Redundância da medição ---------- */

/** Servidores públicos do Overpass, na ordem de preferência. */
export const DENSITY_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** Dias em que uma medição vale sem medir de novo (o comércio de um lugar muda devagar). */
export const DENSITY_FRESH_DAYS = 7;

const KINDS = ['station', 'bus', 'food', 'school', 'health', 'bank', 'shop', 'office'];

/** Chave da área (grade de ~1 km), igual no painel, no Firestore e no servidor. */
export function densityKey([s, w, n, e]) {
  const r = (v) => (Math.round(v * 100) / 100).toFixed(2);
  return `${r(s)}_${r(w)}_${r(n)}_${r(e)}`.replace(/\./g, 'p').replace(/-/g, 'm');
}

/** Pontos → texto compacto "lat,lng,tipo;…" (cabe num documento do Firestore). */
export function packDensity(points = []) {
  return points
    .filter((p) => KINDS.includes(p.kind) && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)},${KINDS.indexOf(p.kind)}`)
    .join(';');
}

export function unpackDensity(str = '') {
  const out = [];
  for (const part of String(str).split(';')) {
    const [a, b, k] = part.split(',');
    const lat = Number(a); const lng = Number(b); const kind = KINDS[Number(k)];
    if (Number.isFinite(lat) && Number.isFinite(lng) && kind && a !== '' && b !== '') out.push({ lat, lng, kind });
  }
  return out;
}

/** Divide a área em 4 partes (consultas mais leves quando a inteira é recusada). */
export function splitBbox([s, w, n, e]) {
  const mLat = (s + n) / 2; const mLng = (w + e) / 2;
  return [[s, w, mLat, mLng], [s, mLng, mLat, e], [mLat, w, n, mLng], [mLat, mLng, n, e]];
}

/** Junta listas de pontos sem repetir o mesmo lugar (bordas das partes). */
export function mergeDensity(lists) {
  const seen = new Set(); const out = [];
  for (const list of lists) for (const p of list || []) {
    const k = `${p.lat.toFixed(5)},${p.lng.toFixed(5)},${p.kind}`;
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  }
  return out;
}

/** Lado maior da área, em km. */
export function bboxSideKm([s, w, n, e]) {
  return Math.max((n - s) * 111, (e - w) * 111 * Math.cos((((s + n) / 2) * Math.PI) / 180));
}

/** Uma resposta do Overpass que estourou o tempo vem "ok", sem elementos e com remark. */
export function overpassFailed(json) {
  return !json || !Array.isArray(json.elements) || (!json.elements.length && !!json.remark);
}

/* ---------- Configuração e métricas da área ---------- */

/** Tipos de lugar, na ordem em que aparecem no painel. */
export const DENSITY_KINDS = [
  { key: 'shop', label: 'Comércio', unit: 'loja' },
  { key: 'food', label: 'Comida e bebida', unit: 'lugar' },
  { key: 'bus', label: 'Pontos de ônibus', unit: 'ponto' },
  { key: 'station', label: 'Estações e terminais', unit: 'estação' },
  { key: 'school', label: 'Escolas e faculdades', unit: 'escola' },
  { key: 'office', label: 'Escritórios', unit: 'escritório' },
  { key: 'health', label: 'Saúde', unit: 'local' },
  { key: 'bank', label: 'Bancos', unit: 'agência' },
];

export const DENSITY_CELLS = [200, 400, 800];

export const DENSITY_DEFAULTS = {
  cellM: 400, factor: 1, weights: { ...DENSITY_WEIGHTS }, off: [], levels: { ...DENSITY_LEVELS },
  opacity: 0.38, radiusM: 300, from: 7, to: 22,
};

const clampN = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Configuração da densidade com tudo dentro dos limites (o que faltar vem do padrão). */
export function normalizeDensityConfig(c = {}) {
  const d = DENSITY_DEFAULTS;
  const weights = {};
  for (const { key } of DENSITY_KINDS) weights[key] = Math.round(clampN(c.weights?.[key], 0, 5000, d.weights[key]));
  const media = Math.round(clampN(c.levels?.media, 1, 100_000, d.levels.media));
  const alta = Math.round(clampN(c.levels?.alta, media + 1, 100_000, Math.max(d.levels.alta, media + 1)));
  const muitoAlta = Math.round(clampN(c.levels?.muitoAlta, alta + 1, 200_000, Math.max(d.levels.muitoAlta, alta + 1)));
  const from = Math.round(clampN(c.from, 0, 23, d.from));
  const to = Math.round(clampN(c.to, from + 1, 24, Math.max(d.to, from + 1)));
  return {
    cellM: DENSITY_CELLS.includes(Number(c.cellM)) ? Number(c.cellM) : d.cellM,
    factor: Math.round(clampN(c.factor, 0.1, 10, d.factor) * 100) / 100,
    weights,
    off: Array.isArray(c.off) ? c.off.filter((k) => DENSITY_KINDS.some((x) => x.key === k)) : [],
    levels: { media, alta, muitoAlta },
    opacity: Math.round(clampN(c.opacity, 0.1, 0.8, d.opacity) * 100) / 100,
    radiusM: Math.round(clampN(c.radiusM, 50, 2000, d.radiusM)),
    from, to,
  };
}

/** Pessoas por hora da área inteira, de 0 h a 23 h, naquele dia da semana. */
export function areaHourly(cells, dow) {
  const out = new Array(24).fill(0);
  for (const c of cells) {
    const day = cellDaily(c, dow);
    for (let h = 0; h < 24; h++) out[h] += day * hourShare(h, dow);
  }
  return out.map(Math.round);
}

/** As `n` melhores janelas de `len` horas (sem sobrepor) dentro do horário [from, to). */
export function bestWindows(hourly, from = 0, to = 24, len = 2, n = 3) {
  const cand = [];
  for (let h = from; h + len <= to; h++) {
    let t = 0;
    for (let k = 0; k < len; k++) t += hourly[h + k] || 0;
    cand.push({ from: h, to: h + len, people: t });
  }
  cand.sort((a, b) => b.people - a.people);
  const out = [];
  for (const c of cand) {
    if (out.length >= n) break;
    if (out.every((o) => c.to <= o.from || c.from >= o.to)) out.push(c);
  }
  return out;
}

/** Distância em metros (aproximação plana, boa para poucos km). */
const metros = (aLat, aLng, bLat, bLng) => {
  const x = (bLng - aLng) * 111_320 * Math.cos(((aLat + bLat) / 2) * Math.PI / 180);
  const y = (bLat - aLat) * 111_320;
  return Math.sqrt(x * x + y * y);
};

/**
 * Métricas da área medida para o dia da semana `dow`:
 * pessoas no dia (dia útil, sábado, domingo), curva por hora, pico, faixas, o que traz o movimento,
 * os quadrados mais cheios e as melhores janelas para anunciar no horário configurado.
 */
export function areaMetrics(cells, cfg = DENSITY_DEFAULTS, bbox = null, dow = 1) {
  const c = normalizeDensityConfig(cfg);
  const hourly = areaHourly(cells, dow);
  let peakHour = 0;
  for (let h = 1; h < 24; h++) if (hourly[h] > hourly[peakHour]) peakHour = h;
  const sum = (d) => Math.round(cells.reduce((a, x) => a + cellDaily(x, d), 0));
  const perDay = { util: sum(1), sab: sum(6), dom: sum(0) };
  const today = dow === 0 ? perDay.dom : dow === 6 ? perDay.sab : perDay.util;
  const counts = {}; const people = {};
  for (const x of cells) {
    for (const [k, v] of Object.entries(x.counts || {})) counts[k] = (counts[k] || 0) + v;
    for (const [k, v] of Object.entries(x.byKind || {})) people[k] = (people[k] || 0) + v * dowFactor(k, dow);
  }
  const byKind = DENSITY_KINDS.filter((k) => counts[k.key]).map((k) => ({
    ...k, count: counts[k.key], people: Math.round(people[k.key] || 0),
    share: today ? (people[k.key] || 0) / today : 0, off: c.off.includes(k.key),
  })).sort((a, b) => b.people - a.people);
  const levels = { baixa: 0, media: 0, alta: 0, 'muito-alta': 0 };
  for (const x of cells) levels[densityLevel(peopleAt(x, peakHour, dow), c.levels).key]++;
  const top = cells.map((x) => {
    let ph = 0; let pv = 0;
    for (let h = 0; h < 24; h++) { const v = peopleAt(x, h, dow); if (v > pv) { pv = v; ph = h; } }
    const main = Object.entries(x.byKind || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    return { lat: x.lat, lng: x.lng, s: x.s, w: x.w, n: x.n, e: x.e, daily: Math.round(cellDaily(x, dow)), peakHour: ph, peakPph: pv, main };
  }).sort((a, b) => b.daily - a.daily).slice(0, 5);
  let areaKm2 = null;
  if (bbox) {
    const [s, w, n, e] = bbox;
    areaKm2 = Math.round(((n - s) * 111.32) * ((e - w) * 111.32 * Math.cos(((s + n) / 2) * Math.PI / 180)) * 10) / 10;
  }
  const inWindow = hourly.slice(c.from, c.to).reduce((a, b) => a + b, 0);
  return {
    dow, perDay, today, hourly, peakHour, peakPph: hourly[peakHour], levels, byKind, top,
    windows: bestWindows(hourly, c.from, c.to, 2, 3),
    inWindow, windowShare: today ? inWindow / today : 0,
    cells: cells.length, areaKm2, perKm2: areaKm2 ? Math.round(today / areaKm2) : null,
  };
}

/**
 * Movimento em volta de um ponto (unidade, tela): soma os quadrados cujo centro está a até
 * `radiusM`; se nenhum estiver, usa o quadrado onde o ponto cai.
 */
export function pointExposure(cells, lat, lng, radiusM = 300, dow = 1, hour = 12) {
  let near = cells.filter((c) => metros(lat, lng, c.lat, c.lng) <= radiusM);
  if (!near.length) near = cells.filter((c) => lat >= c.s && lat < c.n && lng >= c.w && lng < c.e);
  if (!near.length) return null;
  const hourly = areaHourly(near, dow);
  let peakHour = 0;
  for (let h = 1; h < 24; h++) if (hourly[h] > hourly[peakHour]) peakHour = h;
  return {
    perDay: Math.round(near.reduce((a, c) => a + cellDaily(c, dow), 0)),
    pphNow: hourly[((hour % 24) + 24) % 24], peakHour, peakPph: hourly[peakHour], cells: near.length, hourly,
  };
}

/**
 * Calibração: a pessoa contou `counted` pessoas numa hora num ponto onde o modelo estimou
 * `estimated`. Devolve o novo fator (o atual × contado / estimado), entre 0,1 e 10.
 */
export function calibrationFactor(estimated, counted, current = 1) {
  const e = Number(estimated); const k = Number(counted);
  if (!(e > 0) || !(k > 0)) return current;
  return Math.round(Math.min(10, Math.max(0.1, current * (k / e))) * 100) / 100;
}

/* ---------- Densidade ligada às telas e aos veículos ---------- */

/** Lado do bloco de medição em graus (~4,4 km). Blocos fixos: a mesma área serve a várias telas. */
export const DENSITY_TILE = 0.04;

const snap = (v) => Math.floor(v / DENSITY_TILE + 1e-9) * DENSITY_TILE;
const r5 = (v) => Math.round(v * 1e5) / 1e5;

/** Bloco fixo onde o ponto cai: [s, w, n, e]. */
export function tileOf(lat, lng) {
  const s = snap(lat); const w = snap(lng);
  return [r5(s), r5(w), r5(s + DENSITY_TILE), r5(w + DENSITY_TILE)];
}

/** Blocos que cobrem cada ponto com folga de `radiusM` metros (sem repetir). */
export function tilesFor(points = [], radiusM = 300) {
  const out = new Map();
  for (const p of points) {
    if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng)) continue;
    const dLat = radiusM / 111_320;
    const dLng = radiusM / (111_320 * Math.cos((p.lat * Math.PI) / 180));
    for (const la of [p.lat - dLat, p.lat, p.lat + dLat]) {
      for (const lo of [p.lng - dLng, p.lng, p.lng + dLng]) {
        const t = tileOf(la, lo);
        out.set(t.join(','), t);
      }
    }
  }
  return [...out.values()];
}

/** Retângulo que contém todos os blocos. */
export function unionBbox(tiles = []) {
  if (!tiles.length) return null;
  return [Math.min(...tiles.map((t) => t[0])), Math.min(...tiles.map((t) => t[1])), Math.max(...tiles.map((t) => t[2])), Math.max(...tiles.map((t) => t[3]))];
}

/**
 * Onde a tela está: veículo pela posição ao vivo (ou o último ponto do trajeto); tela fixa pela
 * localização própria (screen.geo) ou da unidade. null se não houver.
 */
export function screenPlace(screen, units = [], live = null) {
  if (screen?.tracking?.on) {
    const p = live?.pos;
    if (Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) return { lat: p.lat, lng: p.lng, source: 'veiculo' };
    const last = live?.points?.[live.points.length - 1];
    if (last && Number.isFinite(last.a)) return { lat: last.a, lng: last.o, source: 'veiculo' };
    return null;
  }
  const g = screen?.geo?.lat != null ? screen.geo : units.find((u) => u.id === screen?.unitId)?.geo;
  if (g?.lat == null) return null;
  return { lat: Number(g.lat), lng: Number(g.lon ?? g.lng), source: screen?.geo?.lat != null ? 'tela' : 'unidade' };
}

/** Quadrado onde o ponto cai (busca linear). */
export function cellAt(cells, lat, lng) {
  return cells.find((c) => lat >= c.s && lat < c.n && lng >= c.w && lng < c.e) || null;
}

/** Busca rápida de quadrado por ponto (balde de 0,01°), para trajetos com milhares de pontos. */
export function cellIndex(cells) {
  const B = 0.01; const idx = new Map();
  for (const c of cells) {
    for (let a = Math.floor(c.s / B); a <= Math.floor(c.n / B); a++) {
      for (let o = Math.floor(c.w / B); o <= Math.floor(c.e / B); o++) {
        const k = `${a}:${o}`;
        if (!idx.has(k)) idx.set(k, []);
        idx.get(k).push(c);
      }
    }
  }
  return (lat, lng) => (idx.get(`${Math.floor(lat / B)}:${Math.floor(lng / B)}`) || []).find((c) => lat >= c.s && lat < c.n && lng >= c.w && lng < c.e) || null;
}

/**
 * Um dia de trajeto de um veículo sobre a densidade: km, tempo rodando, pessoas cruzadas
 * (pessoas/h do quadrado × tempo ali, até 10 min por trecho), por hora, pico, tempo em áreas de
 * movimento alto e os lugares que mais renderam.
 */
export function vehicleDay(points = [], cells = [], cfg = DENSITY_DEFAULTS, find = null) {
  const c = normalizeDensityConfig(cfg);
  const at = find || cellIndex(cells);
  const byHour = new Array(24).fill(0);
  let km = 0; let ms = 0; let msHigh = 0; let msKnown = 0;
  const spots = new Map();
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1]; const q = points[i];
    const d = metros(p.a, p.o, q.a, q.o);
    if (d < 2000) km += d / 1000;
    const dt = Math.min(10 * 60_000, Math.max(0, q.t - p.t));
    ms += dt;
    const cell = at(p.a, p.o);
    if (!cell) continue;
    const when = new Date(p.t);
    const pph = peopleAt(cell, when.getHours(), when.getDay());
    const ppl = pph * (dt / 3_600_000);
    byHour[when.getHours()] += ppl;
    msKnown += dt;
    if (densityLevel(pph, c.levels).key === 'alta' || densityLevel(pph, c.levels).key === 'muito-alta') msHigh += dt;
    const k = `${cell.lat.toFixed(5)},${cell.lng.toFixed(5)}`;
    const main = Object.entries(cell.byKind || {}).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
    const sp = spots.get(k) || { lat: cell.lat, lng: cell.lng, s: cell.s, w: cell.w, n: cell.n, e: cell.e, people: 0, minutes: 0, main, hour: when.getHours() };
    sp.people += ppl; sp.minutes += dt / 60_000;
    spots.set(k, sp);
  }
  const hourly = byHour.map(Math.round);
  let peakHour = 0;
  for (let h = 1; h < 24; h++) if (hourly[h] > hourly[peakHour]) peakHour = h;
  const people = hourly.reduce((a, b) => a + b, 0);
  return {
    km: Math.round(km * 10) / 10, minutes: Math.round(ms / 60_000), people, hourly, peakHour, peakPeople: hourly[peakHour],
    perKm: km > 0.1 ? Math.round(people / km) : null,
    highShare: msKnown ? msHigh / msKnown : 0, covered: ms ? msKnown / ms : 0,
    spots: [...spots.values()].map((x) => ({ ...x, people: Math.round(x.people), minutes: Math.round(x.minutes) })).sort((a, b) => b.people - a.people).slice(0, 5),
  };
}

/** Resumo de uma tela fixa no raio: pessoas por dia (útil, sábado, domingo), pico e melhores janelas. */
export function screenSummary(cells, place, cfg = DENSITY_DEFAULTS) {
  const c = normalizeDensityConfig(cfg);
  if (!place) return null;
  const util = pointExposure(cells, place.lat, place.lng, c.radiusM, 1, 12);
  if (!util) return null;
  const sab = pointExposure(cells, place.lat, place.lng, c.radiusM, 6, 12);
  const dom = pointExposure(cells, place.lat, place.lng, c.radiusM, 0, 12);
  return {
    perDay: { util: util.perDay, sab: sab?.perDay || 0, dom: dom?.perDay || 0 },
    hourly: { util: util.hourly, sab: sab?.hourly || [], dom: dom?.hourly || [] },
    peakHour: util.peakHour, peakPph: util.peakPph,
    windows: bestWindows(util.hourly, c.from, c.to, 2, 3),
    inWindow: util.hourly.slice(c.from, c.to).reduce((a, b) => a + b, 0),
  };
}
