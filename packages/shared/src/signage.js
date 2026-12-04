/**
 * Recursos de tela que valem por cima da programação:
 *  - LAYOUTS: a tela dividida em zonas (principal + lateral, duas metades, em L) e a barra inferior.
 *  - HORÁRIO DE FUNCIONAMENTO: fora do expediente a TV escurece; volume por faixa de horário.
 *  - ALERTA URGENTE: uma mensagem que toma as telas na hora, até acabar o prazo ou alguém encerrar.
 * Tudo é compilado no manifesto (a TV continua lendo um documento só e funciona sem internet).
 */
/** "08:30" → 510; "24:00" → 1440. */
const toMinutesSafe = (t) => { const [h, m] = String(t || '0:0').split(':').map((n) => parseInt(n, 10) || 0); return h * 60 + m; };

/* ---------------- Layouts (zonas) ---------------- */

/**
 * Modelos de layout. `zones` são as zonas extras (a principal é sempre a programação da tela).
 * Medidas em % do quadro deitado; em pé o player empilha as zonas.
 */
export const LAYOUT_TEMPLATES = {
  full: { label: 'Tela inteira', desc: 'Só a programação, com ou sem barra inferior.', zones: [] },
  side: { label: 'Principal + lateral', desc: 'Vídeos e ofertas à esquerda, uma coluna fixa à direita.', zones: ['side'] },
  split: { label: 'Duas metades', desc: 'Duas programações lado a lado, do mesmo tamanho.', zones: ['second'] },
  lshape: { label: 'Em L', desc: 'Principal grande, coluna à direita e faixa embaixo.', zones: ['side', 'foot'] },
  custom: { label: 'Livre', desc: 'Desenhe as zonas do seu jeito, numa grade, com o tamanho que quiser.', zones: [] },
};

/* ---- Zonas livres (modelo "Livre") ----
 * Cada zona é um retângulo em % do quadro de referência (Full HD deitado ou em pé):
 * { id, name, x, y, w, h, content: 'main' | 'playlist', playlistId, rotate }.
 * 'main' = a programação da tela (só uma zona). As outras tocam uma playlist, sem som.
 * A grade (12, 24 ou 48 divisões) é só para encaixar ao desenhar.
 */
export const LAYOUT_FRAMES = { landscape: { w: 1920, h: 1080, label: 'Full HD deitada · 1920 × 1080 px' }, portrait: { w: 1080, h: 1920, label: 'Full HD em pé · 1080 × 1920 px' } };
export const LAYOUT_GRIDS = [12, 24, 48];
export const ZONE_ROTATIONS = { 0: 'Normal', 90: 'Girado 90° (direita)', 180: 'De cabeça para baixo', 270: 'Girado 90° (esquerda)' };
export const ZONE_COLORS = ['#F97316', '#3B82F6', '#22C55E', '#EC4899', '#A855F7', '#EAB308', '#14B8A6', '#EF4444'];
export const MAX_BOXES = 12;
const MIN_BOX = 2; // % (zonas menores que isso somem)

const r4 = (n) => Math.round(n * 1e4) / 1e4;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Os dois retângulos se cobrem (encostar não conta)? */
export function boxesOverlap(a, b) {
  const e = 0.01;
  return a.x < b.x + b.w - e && b.x < a.x + a.w - e && a.y < b.y + b.h - e && b.y < a.y + a.h - e;
}

/** Zonas válidas: dentro do quadro, sem sobrepor, no máximo 12 e uma só com a programação da tela. */
export function normalizeBoxes(boxes) {
  const out = [];
  let hasMain = false;
  for (const b of Array.isArray(boxes) ? boxes : []) {
    if (!b || out.length >= MAX_BOXES) continue;
    const x = clamp(Number(b.x) || 0, 0, 100 - MIN_BOX);
    const y = clamp(Number(b.y) || 0, 0, 100 - MIN_BOX);
    const w = clamp(Number(b.w) || 0, 0, 100 - x);
    const h = clamp(Number(b.h) || 0, 0, 100 - y);
    if (w < MIN_BOX || h < MIN_BOX) continue;
    const box = {
      id: String(b.id || `z${out.length + 1}`).replace(/[^\w-]/g, '').slice(0, 20) || `z${out.length + 1}`,
      name: String(b.name || '').slice(0, 30),
      x: r4(x), y: r4(y), w: r4(w), h: r4(h),
      // Na zona: a programação da tela, uma playlist ou uma mídia só (aplicativo, imagem ou vídeo).
      content: b.content === 'main' && !hasMain ? 'main' : b.content === 'media' && b.mediaId ? 'media' : 'playlist',
      playlistId: String(b.playlistId || ''),
      mediaId: b.content === 'media' ? String(b.mediaId || '').slice(0, 64) : '',
      rotate: ZONE_ROTATIONS[Number(b.rotate)] ? Number(b.rotate) : 0,
    };
    if (out.some((o) => boxesOverlap(o, box)) || out.some((o) => o.id === box.id)) continue;
    if (box.content === 'main') hasMain = true;
    out.push(box);
  }
  return out;
}

/** Um modelo pronto virado zonas livres (para começar dele e ajustar). Leva as playlists junto. */
export function templateBoxes(template, sideWidth = 30, zones = {}) {
  const sw = clamp(Number(sideWidth) || 30, 20, 40);
  const pl = (z) => zones?.[z]?.playlistId || '';
  const main = (w, h) => ({ id: 'main', name: 'Principal', x: 0, y: 0, w, h, content: 'main', playlistId: '', rotate: 0 });
  if (template === 'side') return [main(100 - sw, 100), { id: 'side', name: 'Coluna lateral', x: 100 - sw, y: 0, w: sw, h: 100, content: 'playlist', playlistId: pl('side'), rotate: 0 }];
  if (template === 'split') return [main(50, 100), { id: 'second', name: 'Segunda metade', x: 50, y: 0, w: 50, h: 100, content: 'playlist', playlistId: pl('second'), rotate: 0 }];
  if (template === 'lshape') {
    return [main(100 - sw, 82), { id: 'side', name: 'Coluna lateral', x: 100 - sw, y: 0, w: sw, h: 100, content: 'playlist', playlistId: pl('side'), rotate: 0 },
      { id: 'foot', name: 'Faixa de baixo', x: 0, y: 82, w: 100 - sw, h: 18, content: 'playlist', playlistId: pl('foot'), rotate: 0 }];
  }
  return [main(100, 100)];
}

/** Medidas de uma zona em pixels do quadro de referência. */
export function boxPx(box, frame = 'landscape') {
  const F = LAYOUT_FRAMES[frame] || LAYOUT_FRAMES.landscape;
  return { x: Math.round((box.x / 100) * F.w), y: Math.round((box.y / 100) * F.h), w: Math.round((box.w / 100) * F.w), h: Math.round((box.h / 100) * F.h) };
}

/**
 * Borda de separação entre as zonas (opcional). Medidas no quadro de 1920 px; a TV escala.
 * `outer` põe a mesma borda em volta da tela toda (moldura).
 */
export const BORDER_WIDTHS = [2, 4, 8, 12, 20];
export const BORDER_RADII = [0, 12, 24, 40];
export const BORDER_DEFAULTS = { enabled: false, width: 8, color: '#FFFFFF', radius: 0, outer: false };

export function normalizeBorder(b) {
  const x = { ...BORDER_DEFAULTS, ...(b || {}) };
  const near = (list, v) => list.reduce((p, n) => (Math.abs(n - v) < Math.abs(p - v) ? n : p), list[0]);
  return {
    enabled: !!x.enabled,
    width: near(BORDER_WIDTHS, Number(x.width) || BORDER_DEFAULTS.width),
    color: /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? String(x.color).toUpperCase() : BORDER_DEFAULTS.color,
    radius: near(BORDER_RADII, Number(x.radius) || 0),
    outer: !!x.outer,
  };
}

export const ZONE_LABEL = { side: 'Coluna lateral', second: 'Segunda metade', foot: 'Faixa de baixo' };

export const BAR_THEMES = {
  brand: { label: 'Azul Vértice', bg: '#0A1A44', fg: '#FFFFFF', accent: '#E8A93A' },
  dark: { label: 'Preta', bg: '#05070D', fg: '#F2F4F8', accent: '#E8A93A' },
  light: { label: 'Clara', bg: '#F4F6FA', fg: '#0A1A44', accent: '#1160D6' },
  red: { label: 'Vermelha', bg: '#8E1B1B', fg: '#FFFFFF', accent: '#FFD166' },
};

export const BAR_DEFAULTS = { enabled: false, lines: [], speed: 'normal', clock: true, date: false, logoMediaId: '', title: '', theme: 'brand' };

export function normalizeBar(bar) {
  const b = { ...BAR_DEFAULTS, ...(bar || {}) };
  return {
    enabled: !!b.enabled,
    lines: (Array.isArray(b.lines) ? b.lines : String(b.lines || '').split('\n')).map((l) => String(l).trim()).filter(Boolean).slice(0, 12),
    speed: ['slow', 'normal', 'fast'].includes(b.speed) ? b.speed : 'normal',
    clock: b.clock !== false,
    date: !!b.date,
    logoMediaId: b.logoMediaId || '',
    title: String(b.title || '').slice(0, 30),
    theme: BAR_THEMES[b.theme] ? b.theme : 'brand',
  };
}

export function normalizeLayout(l) {
  if (!l) return null;
  const template = LAYOUT_TEMPLATES[l.template] ? l.template : 'full';
  const zones = {};
  const zoneOf = (cfg) => (cfg?.mediaId ? { mediaId: String(cfg.mediaId) } : { playlistId: cfg?.playlistId || '' });
  for (const z of LAYOUT_TEMPLATES[template].zones) zones[z] = zoneOf(l.zones?.[z]);
  // Livre: cada zona que não é a principal toca a playlist dela.
  const boxes = template === 'custom' ? normalizeBoxes(l.boxes) : null;
  if (boxes) for (const b of boxes) if (b.content !== 'main') zones[b.id] = b.content === 'media' ? { mediaId: b.mediaId } : { playlistId: b.playlistId };
  return {
    id: l.id || '',
    name: l.name || '',
    template,
    zones,
    ...(boxes ? { boxes, frame: LAYOUT_FRAMES[l.frame] ? l.frame : 'landscape', grid: LAYOUT_GRIDS.includes(Number(l.grid)) ? Number(l.grid) : 24 } : {}),
    sideWidth: Math.min(40, Math.max(20, Number(l.sideWidth) || 30)),
    bar: normalizeBar(l.bar),
    border: normalizeBorder(l.border),
    screenIds: l.screenIds || [],
    groupIds: l.groupIds || [],
    active: l.active !== false,
  };
}

/** O layout que vale para a tela: ligado e marcado para ela (direto vale mais que por grupo; depois o mais novo). */
export function layoutForScreen(layouts = [], screen = {}) {
  const groups = new Set(screen.groupIds || []);
  const score = (l) => ((l.screenIds || []).includes(screen.id) ? 2 : (l.groupIds || []).some((g) => groups.has(g)) ? 1 : 0);
  return layouts
    .filter((l) => l.active !== false && score(l) > 0)
    .sort((a, b) => score(b) - score(a) || (num(b.updatedAt) - num(a.updatedAt)))[0] || null;
}

const num = (v) => (typeof v === 'number' ? v : v?.toMillis ? v.toMillis() : Number(v) || 0);

/* ---------------- Horário de funcionamento e volume ---------------- */

export const HOURS_DEFAULTS = {
  enabled: false,
  days: [1, 2, 3, 4, 5, 6],
  open: '08:00',
  close: '18:00',
  closedMode: 'black', // black = tela preta; clock = relógio discreto; message = aviso "Fechado"
  closedText: 'Estamos fechados. Até amanhã!',
  volumes: [], // [{ start: '12:00', end: '14:00', level: 30 }]
  volume: 100,
};

export function normalizeHours(h) {
  if (!h) return { ...HOURS_DEFAULTS };
  const x = { ...HOURS_DEFAULTS, ...h };
  return {
    enabled: !!x.enabled,
    days: (x.days || []).map(Number).filter((d) => d >= 0 && d <= 6),
    open: validTime(x.open) || '08:00',
    close: validTime(x.close) || '18:00',
    closedMode: ['black', 'clock', 'message'].includes(x.closedMode) ? x.closedMode : 'black',
    closedText: String(x.closedText || '').slice(0, 80),
    volumes: (x.volumes || [])
      .map((v) => ({ start: validTime(v.start), end: validTime(v.end), level: clampLevel(v.level) }))
      .filter((v) => v.start && v.end)
      .slice(0, 6),
    volume: clampLevel(x.volume ?? 100),
  };
}

const validTime = (t) => (/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(String(t || '')) ? t : null);
const clampLevel = (n) => Math.min(100, Math.max(0, Math.round(Number(n)) || 0));

/**
 * Expediente que a tela segue (screen.hoursMode):
 * - 'always' ou nada (padrão): exibe sempre, sem horário;
 * - 'own': horário definido na própria tela;
 * - 'client': o da unidade, se ligado, senão o da empresa (rede/franquia).
 * Sem tela (conta da empresa), vale o do cliente.
 */
export function hoursFor(company, unit, screen = null) {
  if (screen?.hoursMode === 'own' && screen.hours) return normalizeHours(screen.hours);
  if (screen && screen.hoursMode !== 'client') return normalizeHours(null);
  if (unit?.hours?.enabled) return normalizeHours(unit.hours);
  return normalizeHours(company?.hours);
}

/** De onde vem o expediente desta tela (texto para o painel). */
export function hoursSource(company, unit, screen = null) {
  if (screen?.hoursMode === 'own' && screen.hours) return 'Horário individual da tela';
  if (screen && screen.hoursMode !== 'client') return 'Exibe sempre';
  if (unit?.hours?.enabled) return `Horário da unidade ${unit.name || ''}`.trim();
  return company?.hours?.enabled ? 'Horário da empresa' : 'Sem horário (sempre ligada)';
}

function inRange(start, end, date) {
  const min = date.getHours() * 60 + date.getMinutes();
  const a = toMinutesSafe(start);
  const b = toMinutesSafe(end);
  if (a === b) return true; // 00:00–00:00 = o dia todo
  return a < b ? min >= a && min < b : min >= a || min < b;
}

/**
 * A loja está aberta agora? Sem horário ligado, sempre aberta.
 * Expediente que vira a meia-noite (18:00 → 02:00): a madrugada pertence ao dia de abertura.
 */
export function isOpen(hours, date = new Date()) {
  const h = normalizeHours(hours);
  if (!h.enabled) return true;
  const day = date.getDay();
  const min = date.getHours() * 60 + date.getMinutes();
  const a = toMinutesSafe(h.open);
  const b = toMinutesSafe(h.close);
  if (a === b) return h.days.includes(day);
  if (a < b) return h.days.includes(day) && min >= a && min < b;
  const yesterday = (day + 6) % 7;
  return (h.days.includes(day) && min >= a) || (h.days.includes(yesterday) && min < b);
}

/** Volume (0–100) para agora: a faixa que vale ou o volume geral. */
export function volumeAt(hours, date = new Date()) {
  const h = normalizeHours(hours);
  const f = h.volumes.find((v) => inRange(v.start, v.end, date));
  return f ? f.level : h.volume;
}

/** Próxima abertura (texto curto para a tela "Fechado"). */
export function nextOpening(hours, date = new Date()) {
  const h = normalizeHours(hours);
  if (!h.enabled || !h.days.length) return null;
  for (let i = 0; i < 8; i++) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + i);
    if (!h.days.includes(d.getDay())) continue;
    const [hh, mm] = h.open.split(':').map(Number);
    d.setHours(hh, mm, 0, 0);
    if (d > date) {
      const label = i === 0 ? 'hoje' : i === 1 ? 'amanhã' : d.toLocaleDateString('pt-BR', { weekday: 'long' });
      return `Abrimos ${label} às ${h.open}`;
    }
  }
  return null;
}

/* ---------------- Alerta urgente ---------------- */

export const ALERT_THEMES = {
  red: { label: 'Urgente (vermelho)', bg: '#B3141B', fg: '#FFFFFF' },
  amber: { label: 'Atenção (amarelo)', bg: '#F2B705', fg: '#1A1200' },
  blue: { label: 'Informativo (azul)', bg: '#0B4FB3', fg: '#FFFFFF' },
};

/** Modelos prontos (emergência primeiro). `hint` aparece no painel como dica do que completar. */
export const ALERT_PRESETS = [
  { key: 'evacuation', title: 'EMERGÊNCIA: EVACUAÇÃO', text: 'Mantenha a calma e siga para a saída de emergência mais próxima. Não use os elevadores.', theme: 'red', minutes: 0, emergency: true },
  { key: 'fire', title: 'INCÊNDIO: SAIA AGORA', text: 'Saia pela rota de evacuação mais próxima. Não use elevador. Siga a equipe de segurança.', theme: 'red', minutes: 0, emergency: true },
  { key: 'child', title: 'CRIANÇA PERDIDA', text: 'Procuramos uma criança. Se encontrar, leve ao balcão de atendimento mais próximo.', theme: 'amber', minutes: 30, emergency: true, hint: 'Inclua nome, idade e roupa da criança.' },
  { key: 'important', title: 'AVISO IMPORTANTE', text: '', theme: 'blue', minutes: 30, hint: 'Escreva o aviso em uma ou duas frases curtas.' },
  { key: 'closing', title: 'Loja fechando', text: 'Encerramos o atendimento em 15 minutos. Obrigado pela visita!', theme: 'blue', minutes: 15 },
  { key: 'nosystem', title: 'Sem sistema', text: 'Estamos sem sistema no momento. Pagamentos só em dinheiro ou Pix.', theme: 'amber', minutes: 60 },
];

/** Player a partir do qual a TV mostra o alerta urgente (e os recursos que vieram junto). */
export const ALERT_MIN_VERSION = '0.3.9';

/**
 * Quantas das telas escolhidas mostram o alerta: as que já têm o player novo.
 * `targets` = ids das telas (null = todas). Devolve { total, shows, old: [telas sem suporte] }.
 */
export function alertReach(screens = [], targets = null, minVersion = ALERT_MIN_VERSION) {
  const list = targets ? screens.filter((s) => targets.includes(s.id)) : screens;
  const old = list.filter((s) => !s.appVersion || versionLt(s.appVersion, minVersion));
  return { total: list.length, shows: list.length - old.length, old };
}

function versionLt(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  return false;
}

export function normalizeAlert(a) {
  if (!a || !a.active) return null;
  return {
    active: true,
    id: String(a.id || ''),
    title: String(a.title || '').slice(0, 40),
    text: String(a.text || '').slice(0, 220),
    theme: ALERT_THEMES[a.theme] ? a.theme : 'red',
    sound: a.sound !== false,
    until: Number(a.until) || 0, // 0 = até encerrar
    startedAt: Number(a.startedAt) || 0,
    screenIds: Array.isArray(a.screenIds) && a.screenIds.length ? a.screenIds : null,
    by: String(a.by || ''),
  };
}

/** O alerta vale para esta tela agora? */
export function alertFor(alert, screenId, now = Date.now()) {
  const a = normalizeAlert(alert);
  if (!a) return null;
  if (a.until && a.until <= now) return null;
  if (a.screenIds && !a.screenIds.includes(screenId)) return null;
  return a;
}
