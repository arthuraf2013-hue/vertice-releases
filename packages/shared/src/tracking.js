// Localização em tempo real (telas em veículos: carro de aplicativo, ônibus, food truck).
// A TV manda a posição atual em screens/{id}/live/position e o trajeto do dia em tracks/{tela}_{data}.

export const TRACKING_INTERVALS = [10, 15, 30, 60];
export const TRACK_MAX_POINTS = 3000;
/** Anda até aqui (metros) ou passa este tempo: vira um ponto novo no trajeto. */
export const TRACK_STEP_M = 40;
export const TRACK_STEP_MS = 120_000;

/** Configuração da tela: { on, sec }. Desligado por padrão. */
export function normalizeTracking(v) {
  const sec = TRACKING_INTERVALS.includes(Number(v?.sec)) ? Number(v.sec) : 15;
  return { on: !!v?.on, sec };
}

/** Distância em metros entre dois pontos (haversine). */
export function distanceM(a, b) {
  if (!a || !b) return Infinity;
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Entra um ponto novo no trajeto? (andou TRACK_STEP_M ou passou TRACK_STEP_MS). */
export function shouldAddPoint(last, pos, now = Date.now()) {
  if (!last) return true;
  return distanceM({ lat: last.a, lng: last.o }, pos) >= TRACK_STEP_M || now - last.t >= TRACK_STEP_MS;
}

/** Ponto compacto do trajeto: t (ms), a (lat), o (lng), v (km/h). */
export function trackPoint(pos, now = Date.now()) {
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  return { t: now, a: r6(pos.lat), o: r6(pos.lng), v: pos.speed != null ? Math.round(pos.speed * 3.6) : null };
}

/** Acrescenta e corta no limite (fica com os mais recentes). */
export function appendPoint(points = [], p) {
  const next = [...points, p];
  return next.length > TRACK_MAX_POINTS ? next.slice(next.length - TRACK_MAX_POINTS) : next;
}

/** Quilômetros rodados no trajeto (ignora saltos de GPS acima de 2 km entre pontos). */
export function trackKm(points = []) {
  let m = 0;
  for (let i = 1; i < points.length; i++) {
    const d = distanceM({ lat: points[i - 1].a, lng: points[i - 1].o }, { lat: points[i].a, lng: points[i].o });
    if (d < 2000) m += d;
  }
  return Math.round(m / 100) / 10;
}

/**
 * Situação da posição ao vivo: 'moving' (em rota), 'stopped' (parado), 'stale' (sem posição recente),
 * 'error' (sem permissão / GPS desligado) ou 'none'.
 */
export function positionState(pos, now = Date.now(), sec = 15) {
  if (!pos) return { key: 'none', label: 'Sem posição ainda' };
  if (pos.error) return { key: 'error', label: POSITION_ERRORS[pos.error] || 'Sem localização' };
  const at = typeof pos.at === 'number' ? pos.at : pos.at?.toMillis?.() ?? (pos.at?.seconds ? pos.at.seconds * 1000 : 0);
  if (!at || now - at > Math.max(120_000, sec * 4000)) return { key: 'stale', label: 'Sem posição recente', at };
  const kmh = pos.speed != null ? Math.round(pos.speed * 3.6) : null;
  if (kmh != null && kmh >= 5) return { key: 'moving', label: `Em rota · ${kmh} km/h`, kmh, at };
  return { key: 'stopped', label: 'Parado', kmh, at };
}

export const POSITION_ERRORS = {
  permissao: 'Localização não liberada no aparelho',
  gps: 'GPS desligado no aparelho',
  sinal: 'Sem sinal de GPS',
  indisponivel: 'Este aparelho não informa localização',
};

/* ---------------- Cadastro do veículo ---------------- */

export const VEHICLE_KINDS = {
  carro: 'Carro', moto: 'Moto', van: 'Van', onibus: 'Ônibus', caminhao: 'Caminhão', foodtruck: 'Food truck', outro: 'Outro',
};
export const VEHICLE_SERVICES = ['Uber', '99', 'inDrive', 'Táxi', 'Particular', 'Frota da empresa', 'Outro'];
export const VEHICLE_COLORS = {
  branco: '#f4f4f5', prata: '#c0c4cc', cinza: '#6b7280', preto: '#1f2937', vermelho: '#dc2626', azul: '#2563eb',
  verde: '#16a34a', amarelo: '#facc15', laranja: '#f97316', marrom: '#7c4a2d', bege: '#d6c29a', vinho: '#7f1d1d',
};

/** Placa no padrão antigo (ABC-1234) ou Mercosul (ABC1D23), em maiúsculas. */
export function formatPlate(v = '') {
  const t = String(v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  return /^[A-Z]{3}\d{4}$/.test(t) ? `${t.slice(0, 3)}-${t.slice(3)}` : t;
}
export const validPlate = (v = '') => /^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/.test(String(v).toUpperCase());

export function normalizeVehicle(v = {}) {
  const s = (x, n) => String(x || '').trim().slice(0, n);
  return {
    kind: VEHICLE_KINDS[v.kind] ? v.kind : 'carro',
    plate: formatPlate(v.plate),
    model: s(v.model, 60),
    color: VEHICLE_COLORS[v.color] ? v.color : '',
    year: /^\d{4}$/.test(String(v.year || '')) ? String(v.year) : '',
    service: VEHICLE_SERVICES.includes(v.service) ? v.service : '',
    driver: s(v.driver, 60),
    phone: s(v.phone, 20),
    notes: s(v.notes, 200),
  };
}

/** "Onix prata · ABC1D23 · Carlos (Uber)". */
export function vehicleLabel(v) {
  if (!v) return '';
  const n = normalizeVehicle(v);
  const carro = [n.model, n.color].filter(Boolean).join(' ');
  const quem = n.driver ? `${n.driver}${n.service ? ` (${n.service})` : ''}` : n.service;
  return [carro || VEHICLE_KINDS[n.kind], n.plate, quem].filter(Boolean).join(' · ');
}
