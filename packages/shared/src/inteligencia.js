/**
 * LOTE 3 — inteligência: gatilhos de programação (clima, planilha, bairro do veículo, pico de
 * movimento), mais vezes no horário de pico, spots de voz, tradução alternada e risco de falha da TV.
 * Só regras puras (testadas); o player e o painel usam estas funções.
 */

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/* ---------------- Gatilhos ---------------- */

export const TRIGGER_KINDS = {
  rain: 'Está chovendo (ou vai chover na próxima hora)',
  dry: 'Não está chovendo',
  hot: 'Calor: temperatura acima de',
  cold: 'Frio: temperatura abaixo de',
  sheet: 'Valor de uma planilha',
  area: 'Veículo dentro de uma área',
  peak: 'Horário de pico de movimento',
};
export const TRIGGER_OPS = { '>': 'maior que', '>=': 'maior ou igual a', '<': 'menor que', '<=': 'menor ou igual a', '=': 'igual a', '!=': 'diferente de' };

export function normalizeTrigger(t) {
  if (!t || !TRIGGER_KINDS[t.kind]) return null;
  const out = { kind: t.kind };
  if (t.kind === 'hot' || t.kind === 'cold') out.temp = clamp(t.temp, -20, 50, t.kind === 'hot' ? 28 : 20);
  if (t.kind === 'sheet') {
    out.url = String(t.url || '').trim().slice(0, 400);
    out.cell = String(t.cell || 'B2').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    out.op = TRIGGER_OPS[t.op] ? t.op : '>';
    out.value = String(t.value ?? '').trim().slice(0, 60);
    if (!out.url) return null;
  }
  if (t.kind === 'area') {
    out.lat = Number(t.lat); out.lng = Number(t.lng);
    out.radiusM = clamp(t.radiusM, 100, 20000, 1500);
    out.label = String(t.label || '').slice(0, 60);
    if (!Number.isFinite(out.lat) || !Number.isFinite(out.lng)) return null;
  }
  return out;
}

export function triggerLabel(t) {
  const n = normalizeTrigger(t);
  if (!n) return '';
  if (n.kind === 'hot') return `Calor (acima de ${n.temp} °C)`;
  if (n.kind === 'cold') return `Frio (abaixo de ${n.temp} °C)`;
  if (n.kind === 'sheet') return `Planilha ${n.cell} ${TRIGGER_OPS[n.op]} ${n.value}`;
  if (n.kind === 'area') return `Veículo em ${n.label || 'uma área'} (raio de ${n.radiusM >= 1000 ? `${n.radiusM / 1000} km` : `${n.radiusM} m`})`;
  return { rain: 'Chovendo ou vai chover na próxima hora', dry: 'Sem chuva agora', peak: 'Nas horas de mais movimento da tela' }[n.kind];
}

const metros = (aLat, aLng, bLat, bLng) => {
  const x = (bLng - aLng) * 111_320 * Math.cos(((aLat + bLat) / 2) * Math.PI / 180);
  const y = (bLat - aLat) * 111_320;
  return Math.sqrt(x * x + y * y);
};
export const inArea = (pos, a) => !!pos && Number.isFinite(pos.lat) && metros(pos.lat, pos.lng, a.lat, a.lng) <= a.radiusM;

/** Compara o valor da planilha (número quando dá, texto quando não). */
export function compareValue(got, op, want) {
  const num = (v) => { const s = String(v ?? '').replace(/[^\d,.-]/g, ''); if (!s) return NaN; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return n; };
  const a = num(got); const b = num(want);
  if (Number.isFinite(a) && Number.isFinite(b) && String(want).trim() !== '') {
    return { '>': a > b, '>=': a >= b, '<': a < b, '<=': a <= b, '=': a === b, '!=': a !== b }[op] ?? false;
  }
  const x = String(got ?? '').trim().toLowerCase(); const y = String(want ?? '').trim().toLowerCase();
  return op === '!=' ? x !== y : op === '=' ? x === y : false;
}

/**
 * O gatilho vale agora? ctx = { weather: { rain, temp }, sheets: { 'url|B2': valor }, pos: { lat, lng },
 * hour, peakHours: [h…] }. Sem o dado (sem internet, sem GPS), não vale: a mídia do gatilho só entra
 * quando dá para confirmar.
 */
export function triggerMatches(t, ctx = {}) {
  const n = normalizeTrigger(t);
  if (!n) return true;
  const w = ctx.weather;
  switch (n.kind) {
    case 'rain': return !!w && w.rain === true;
    case 'dry': return !!w && w.rain === false;
    case 'hot': return !!w && Number.isFinite(w.temp) && w.temp > n.temp;
    case 'cold': return !!w && Number.isFinite(w.temp) && w.temp < n.temp;
    case 'sheet': { const v = ctx.sheets?.[`${n.url}|${n.cell}`]; return v != null && compareValue(v, n.op, n.value); }
    case 'area': return inArea(ctx.pos, n);
    case 'peak': return Array.isArray(ctx.peakHours) && ctx.peakHours.includes(ctx.hour ?? new Date().getHours());
    default: return true;
  }
}

/** Clima agora pela resposta do Open-Meteo (current + próxima hora). */
export function weatherNow(j = {}) {
  const cur = j.current || {};
  const rainNow = Number(cur.precipitation) > 0.05 || Number(cur.rain) > 0.05 || [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(Number(cur.weather_code));
  const nextProb = Number(j.hourly?.precipitation_probability?.[1]) || 0;
  return { temp: Number(cur.temperature_2m), rain: rainNow || nextProb >= 70, code: Number(cur.weather_code) };
}
export const weatherNowUrl = (lat, lon, apikey = '') => `https://${apikey ? 'customer-' : ''}api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,rain,weather_code&hourly=precipitation_probability&forecast_hours=3&timezone=auto${apikey ? `&apikey=${apikey}` : ''}`;

/* ---------------- Mais vezes no pico ---------------- */

/** As `n` horas de mais movimento (curva de 24 h). */
export function peakHoursOf(hourly = [], n = 4) {
  return hourly.map((v, h) => [Number(v) || 0, h]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, h]) => h).sort((a, b) => a - b);
}

/**
 * Na hora de pico, as mídias marcadas como "importante" entram duas vezes na volta da playlist,
 * espaçadas (a segunda cópia vai para o meio do caminho até a próxima).
 */
export function boostItems(items = [], isPeak = false) {
  if (!isPeak || !items.some((it) => it.boost)) return items;
  const out = [...items];
  const n = items.length;
  items.forEach((it, i) => {
    if (!it.boost) return;
    const copy = { ...it, key: `${it.key}#pico` };
    const at = out.indexOf(it) + Math.max(1, Math.ceil(n / 2));
    out.splice(Math.min(out.length, at), 0, copy);
  });
  return out;
}

/* ---------------- Spots de voz ---------------- */

export const SPOT_SPEEDS = { normal: 'Normal', slow: 'Mais devagar', fast: 'Mais rápido' };
export const SPOT_RATE = { normal: 0.95, slow: 0.82, fast: 1.08 };

/** Spot de voz: a própria TV lê o texto com a voz do aparelho (sem API paga). */
export function normalizeSpot(s = {}) {
  return {
    text: String(s.text || '').replace(/\s+/g, ' ').trim().slice(0, 400),
    speed: SPOT_SPEEDS[s.speed] ? s.speed : 'normal',
    chime: s.chime !== false,
    everyMin: clamp(s.everyMin, 5, 240, 30),
    active: s.active !== false,
    days: Array.isArray(s.days) && s.days.length ? s.days.map(Number).filter((d) => d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6],
    start: /^\d{2}:\d{2}$/.test(s.start || '') ? s.start : '00:00',
    end: /^\d{2}:\d{2}$|^24:00$/.test(s.end || '') ? s.end : '24:00',
  };
}

/** Qual spot tocar agora (o mais atrasado entre os que já deram o tempo), ou null. */
export function dueSpot(spots = [], lastPlayed = {}, now = Date.now()) {
  const d = new Date(now);
  const min = d.getHours() * 60 + d.getMinutes();
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let best = null; let bestLate = -1;
  for (const s of spots) {
    if (!s.active || !s.text || !s.days.includes(d.getDay())) continue;
    if (min < toMin(s.start) || min >= toMin(s.end)) continue;
    const late = now - (lastPlayed[s.id] || 0) - s.everyMin * 60_000;
    if (late >= 0 && late > bestLate) { best = s; bestLate = late; }
  }
  return best;
}

/* ---------------- Tradução alternada ---------------- */

export const LANGS = { pt: 'Português', en: 'Inglês', es: 'Espanhol', fr: 'Francês', it: 'Italiano', de: 'Alemão' };
export const LANG_FLAG = { pt: 'PT', en: 'EN', es: 'ES', fr: 'FR', it: 'IT', de: 'DE' };

/** Idioma da vez: o original e as traduções se revezam a cada `everySec` segundos. */
export function langOfMoment(langs = [], now = Date.now(), everySec = 20) {
  const all = ['pt', ...langs.filter((l) => l !== 'pt' && LANGS[l])];
  return all[Math.floor(now / 1000 / Math.max(5, everySec)) % all.length];
}

/* ---------------- Risco de falha da TV ---------------- */

/**
 * Nota de risco (0–100) pela saúde que a TV manda: quedas, memória, espaço, temperatura, versão
 * antiga, reinícios e internet. Devolve os motivos em português para o painel.
 */
export function failureRisk(d = {}, { latestVersion = '', now = Date.now() } = {}) {
  if (!d || !Object.keys(d).length) return { score: 0, level: 'sem-dados', reasons: [] };
  const reasons = [];
  let score = 0;
  const add = (pts, why) => { score += pts; reasons.push(why); };
  const crash = d.lastCrash;
  if (crash?.at && now - crash.at < 24 * 3600_000) {
    if (Number(crash.lastHour) >= 3) add(35, `O player caiu ${crash.lastHour} vezes na última hora`);
    else add(15, 'O player caiu nas últimas 24 h');
  }
  const free = Number(d.storage?.freeBytes); const total = Number(d.storage?.totalBytes);
  if (Number.isFinite(free) && free < 300 * 1024 ** 2) add(25, `Pouco espaço livre (${Math.round(free / 1024 ** 2)} MB)`);
  else if (Number.isFinite(free) && Number.isFinite(total) && total > 0 && free / total < 0.08) add(12, 'Menos de 8% do armazenamento livre');
  const memA = Number(d.memory?.availBytes); const memT = Number(d.memory?.totalBytes);
  if (d.memory?.low) add(20, 'O Android avisou memória baixa');
  else if (Number.isFinite(memA) && Number.isFinite(memT) && memT > 0 && memA / memT < 0.1) add(12, 'Memória quase cheia');
  const temp = Number(d.tempC);
  if (Number.isFinite(temp) && temp >= 75) add(30, `Aparelho muito quente (${Math.round(temp)} °C)`);
  else if (Number.isFinite(temp) && temp >= 65) add(15, `Aparelho quente (${Math.round(temp)} °C)`);
  if ((d.errors || []).length >= 5) add(10, `${d.errors.length} erros recentes no player`);
  const reload = d.lastReload?.at || d.lastReload;
  if (Number.isFinite(Number(reload)) && now - Number(reload) < 6 * 3600_000) add(8, 'Recarregou sozinho nas últimas horas');
  if (latestVersion && d.appVersion && cmpVersion(d.appVersion, latestVersion) < 0) add(8, `Versão antiga do player (${d.appVersion})`);
  const lat = Number(d.latency?.internet);
  if (d.online === false) add(10, 'Sem internet');
  else if (Number.isFinite(lat) && lat > 1500) add(6, 'Internet lenta');
  score = Math.min(100, score);
  return { score, level: score >= 50 ? 'alto' : score >= 20 ? 'medio' : 'baixo', reasons };
}

/** Risco de falha de uma tela pelo sinal de vida (screen.vitals + versão + último contato). */
export function screenRisk(screen = {}, { latestVersion = '', now = Date.now() } = {}) {
  const v = screen.vitals;
  if (!v) return { score: 0, level: 'sem-dados', reasons: [] };
  const seen = typeof screen.lastSeen?.toMillis === 'function' ? screen.lastSeen.toMillis() : Number(screen.lastSeen) || 0;
  const MB = 1048576;
  return failureRisk({
    appVersion: screen.appVersion,
    online: seen ? now - seen < 5 * 60_000 : true,
    storage: { freeBytes: v.freeMB != null ? v.freeMB * MB : undefined, totalBytes: v.totalMB != null ? v.totalMB * MB : undefined },
    memory: { availBytes: v.memAvailMB != null ? v.memAvailMB * MB : undefined, totalBytes: v.memTotalMB != null ? v.memTotalMB * MB : undefined, low: !!v.memLow },
    tempC: v.tempC,
    lastCrash: v.crashAt ? { at: v.crashAt, lastHour: v.crashHour } : null,
    lastReload: v.reloadAt || null,
    errors: new Array(Math.min(20, Number(v.errors) || 0)).fill(0),
  }, { latestVersion, now });
}

export function cmpVersion(a = '', b = '') {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  }
  return 0;
}

/* ---------------- Vídeo automático com fotos ---------------- */

/**
 * Movimento suave (Ken Burns) de cada foto: zoom e deslocamento de começo e fim, variando de foto
 * para foto. t em [0, 1] → { scale, x, y } (x/y em fração do quadro).
 */
export function kenBurns(i, t) {
  const presets = [
    [1.0, 1.12, 0, 0, -0.03, -0.02], [1.12, 1.0, 0.03, 0.02, 0, 0], [1.05, 1.15, -0.02, 0.02, 0.02, -0.02], [1.15, 1.05, 0, -0.03, 0, 0.02],
  ];
  const [s0, s1, x0, y0, x1, y1] = presets[i % presets.length];
  const e = t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
  return { scale: s0 + (s1 - s0) * e, x: x0 + (x1 - x0) * e, y: y0 + (y1 - y0) * e };
}
