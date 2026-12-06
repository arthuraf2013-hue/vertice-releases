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
 * Agrupa em quadrados de ~cellM metros: cada quadrado com as pessoas por dia estimadas.
 * Devolve [{ s, w, n, e, lat, lng, daily }] só dos quadrados com alguma coisa.
 */
export function densityGrid(points, [s, w, n, e], cellM = 400) {
  const dLat = cellM / 111_320;
  const dLng = cellM / (111_320 * Math.cos(((s + n) / 2) * Math.PI / 180));
  const cells = new Map();
  for (const p of points) {
    if (p.lat < s || p.lat > n || p.lng < w || p.lng > e) continue;
    const i = Math.floor((p.lat - s) / dLat);
    const j = Math.floor((p.lng - w) / dLng);
    const k = `${i}:${j}`;
    const c = cells.get(k) || { i, j, daily: 0, n: {} };
    c.daily += DENSITY_WEIGHTS[p.kind] || 0;
    c.n[p.kind] = (c.n[p.kind] || 0) + 1;
    cells.set(k, c);
  }
  return [...cells.values()].map((c) => ({
    s: s + c.i * dLat, n: s + (c.i + 1) * dLat, w: w + c.j * dLng, e: w + (c.j + 1) * dLng,
    lat: s + (c.i + 0.5) * dLat, lng: w + (c.j + 0.5) * dLng,
    daily: Math.round(Math.min(c.daily, 60_000)), counts: c.n,
  }));
}

/** Pessoas por hora estimadas num quadrado, naquela hora e dia. */
export const peopleAt = (cell, hour, dow) => Math.round(cell.daily * hourShare(hour, dow));

/** Faixa para a cor do mapa. */
export function densityLevel(pph) {
  if (pph >= 600) return { key: 'muito-alta', label: 'Muito alta', color: '#b91c1c' };
  if (pph >= 250) return { key: 'alta', label: 'Alta', color: '#ea580c' };
  if (pph >= 80) return { key: 'media', label: 'Média', color: '#eab308' };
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
