import { qrMatrix, qrPath } from './qr.js';

/**
 * SOBREPOSIÇÃO DE TELA: camadas que o cliente liga no painel e que ficam POR CIMA de tudo que a TV
 * mostra (playlist, layout, video wall e, no Android, até de outro app aberto pelas tarefas
 * agendadas). Não dependem da programação: letreiro, aviso, logo ou relógio aparecem e somem pelo
 * horário de cada camada, sem mexer nas playlists.
 *
 * O desenho é um HTML único (overlayHtml), o mesmo dentro do player e na janela nativa do Android
 * sobre outros apps. As regras de horário vão junto no HTML: a camada some sozinha no fim do período,
 * mesmo com o player em segundo plano.
 */

export const OVERLAY_KINDS = {
  ticker: 'Letreiro correndo',
  text: 'Aviso',
  logo: 'Logo ou imagem',
  clock: 'Relógio',
  qr: 'QR Code',
  countdown: 'Contagem regressiva',
};

/**
 * Faixas (top/bottom) ocupam a largura toda (menos a margem): servem para letreiro e aviso.
 * As outras 9 posições são caixas do tamanho do conteúdo (ou da largura escolhida).
 */
export const OVERLAY_POSITIONS = {
  top: 'Faixa no alto',
  bottom: 'Faixa embaixo',
  tl: 'Alto, à esquerda',
  tc: 'Alto, ao centro',
  tr: 'Alto, à direita',
  ml: 'Meio, à esquerda',
  mc: 'Centro da tela',
  mr: 'Meio, à direita',
  bl: 'Embaixo, à esquerda',
  bc: 'Embaixo, ao centro',
  br: 'Embaixo, à direita',
};
export const OVERLAY_GRID = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
export const OVERLAY_SIZES = { s: 'Pequeno', m: 'Médio', l: 'Grande', xl: 'Muito grande' };
export const OVERLAY_SPEEDS = { slow: 'Devagar', normal: 'Normal', fast: 'Rápido', turbo: 'Muito rápido' };
export const OVERLAY_FONTS = { sans: 'Moderna', condensed: 'Estreita', serif: 'Clássica (serifa)', mono: 'Monoespaçada', rounded: 'Arredondada' };
export const OVERLAY_ANIMS = { none: 'Sem efeito', fade: 'Aparecer suave', slide: 'Deslizar da borda', zoom: 'Crescer' };
export const OVERLAY_BG = { solid: 'Cor', gradient: 'Degradê', none: 'Sem fundo' };

/** Faixas só para letreiro e aviso. */
export const overlayAllowsBar = (kind) => kind === 'ticker' || kind === 'text';

export const OVERLAY_DEFAULTS = {
  name: '',
  active: true,
  kind: 'ticker',
  text: '',
  mediaId: '',
  position: 'bottom',
  size: 'm',
  speed: 'normal',
  bg: '#0B1730',
  fg: '#FFFFFF',
  opacity: 100,
  // Aparência
  bgMode: 'solid',
  bg2: '#2D64A8',
  bgAlpha: 100,
  width: 0, // 0 = automático; senão % da largura da tela
  margin: null, // distância da borda (px numa tela de 1920); vazio = 0 na faixa, 36 nas caixas
  radius: 14,
  shadow: null, // vazio = sombra nas caixas, sem sombra na faixa
  borderWidth: 0,
  borderColor: '#E6A817',
  font: 'sans',
  bold: true,
  upper: false,
  align: 'center',
  label: '', // etiqueta antes do texto ("OFERTA")
  labelBg: '#E6A817',
  labelFg: '#0B1730',
  anim: 'fade',
  pulse: false,
  // Letreiro e aviso com várias mensagens (uma por linha)
  separator: '•',
  direction: 'left',
  rotateSec: 8,
  // Aparecer de tempos em tempos (0 = o tempo todo)
  cycleOn: 0,
  cycleOff: 0,
  // Relógio
  clock24: true,
  showDate: true,
  showSeconds: false,
  // QR Code
  qrText: '',
  // Contagem regressiva
  until: '',
  endText: '',
  // Quando e onde
  days: [0, 1, 2, 3, 4, 5, 6],
  start: '00:00',
  end: '24:00',
  validFrom: '',
  validTo: '',
  allScreens: true,
  unitIds: [],
  groupIds: [],
  screenIds: [],
  otherApps: true,
};

/** Modelos prontos: só mexem na aparência e na posição (o texto fica). */
export const OVERLAY_PRESETS = [
  { id: 'classico', label: 'Letreiro clássico', kinds: ['ticker'], set: { position: 'bottom', margin: 0, radius: 0, bgMode: 'solid', bgAlpha: 100, width: 0, shadow: false, borderWidth: 0, label: '', size: 'm' } },
  { id: 'flutuante', label: 'Faixa flutuante', kinds: ['ticker', 'text'], set: { position: 'bottom', margin: 40, radius: 40, bgMode: 'solid', bgAlpha: 88, width: 0, shadow: true, borderWidth: 0 } },
  { id: 'oferta', label: 'Etiqueta OFERTA', kinds: ['ticker', 'text'], set: { label: 'OFERTA', labelBg: '#E6A817', labelFg: '#0B1730', bg: '#0B1730', fg: '#FFFFFF', bgMode: 'solid', radius: 12, margin: 32, shadow: true } },
  { id: 'caixinha', label: 'Caixa no canto', kinds: ['ticker', 'text'], set: { position: 'br', width: 32, margin: 36, radius: 18, bgMode: 'solid', bgAlpha: 92, shadow: true } },
  { id: 'vidro', label: 'Vidro escuro', kinds: ['ticker', 'text', 'clock', 'countdown', 'qr'], set: { bg: '#000000', fg: '#FFFFFF', bgMode: 'solid', bgAlpha: 55, radius: 20, borderWidth: 2, borderColor: '#FFFFFF', shadow: false } },
  { id: 'destaque', label: 'Destaque dourado', kinds: ['ticker', 'text', 'clock', 'countdown'], set: { bg: '#E6A817', bg2: '#F5C451', fg: '#0B1730', bgMode: 'gradient', bgAlpha: 100, radius: 16, shadow: true, borderWidth: 0 } },
  { id: 'discreto', label: 'Discreto', kinds: ['logo', 'clock', 'qr', 'text'], set: { size: 's', opacity: 80, margin: 28, bgMode: 'none', shadow: false, borderWidth: 0 } },
  { id: 'alerta', label: 'Aviso piscando', kinds: ['text', 'ticker'], set: { bg: '#B91C1C', fg: '#FFFFFF', bgMode: 'solid', bgAlpha: 100, pulse: true, upper: true, radius: 12 } },
];

const HEX = /^#[0-9a-fA-F]{6}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, 200) : []);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const pick = (v, map, d) => (Object.prototype.hasOwnProperty.call(map, v) ? v : d);
const hex = (v, d) => (HEX.test(v) ? v : d);

/** Texto com várias mensagens: uma por linha, sem linhas vazias, cada uma sem espaços sobrando. */
export function overlayMessages(text = '') {
  return String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 10);
}

export function normalizeOverlay(o = {}) {
  const x = { ...OVERLAY_DEFAULTS, ...(o || {}) };
  const kind = OVERLAY_KINDS[x.kind] ? x.kind : 'ticker';
  let position = OVERLAY_POSITIONS[x.position] ? x.position : OVERLAY_DEFAULTS.position;
  // Faixa só para letreiro e aviso; o resto vai para o canto equivalente.
  if (!overlayAllowsBar(kind) && (position === 'top' || position === 'bottom')) position = position === 'top' ? 'tr' : 'br';
  const msgs = overlayMessages(x.text);
  const bar = position === 'top' || position === 'bottom';
  return {
    id: x.id || '',
    name: String(x.name || '').slice(0, 60),
    active: x.active !== false,
    kind,
    text: msgs.join('\n').slice(0, kind === 'ticker' ? 600 : kind === 'text' ? 400 : 120),
    mediaId: kind === 'logo' ? String(x.mediaId || '') : '',
    position,
    size: pick(x.size, OVERLAY_SIZES, 'm'),
    speed: pick(x.speed, OVERLAY_SPEEDS, 'normal'),
    bg: hex(x.bg, OVERLAY_DEFAULTS.bg),
    fg: hex(x.fg, OVERLAY_DEFAULTS.fg),
    opacity: num(x.opacity, 20, 100, 100),
    bgMode: pick(x.bgMode, OVERLAY_BG, 'solid'),
    bg2: hex(x.bg2, OVERLAY_DEFAULTS.bg2),
    bgAlpha: num(x.bgAlpha, 0, 100, 100),
    width: x.width ? num(x.width, 10, 100, 0) : 0,
    margin: x.margin == null || x.margin === '' ? (bar ? 0 : 36) : num(x.margin, 0, 200, 0),
    radius: num(x.radius, 0, 80, 14),
    shadow: x.shadow == null ? !bar : x.shadow !== false,
    borderWidth: num(x.borderWidth, 0, 12, 0),
    borderColor: hex(x.borderColor, OVERLAY_DEFAULTS.borderColor),
    font: pick(x.font, OVERLAY_FONTS, 'sans'),
    bold: x.bold !== false,
    upper: !!x.upper,
    align: ['left', 'center', 'right'].includes(x.align) ? x.align : 'center',
    label: String(x.label || '').replace(/\s+/g, ' ').trim().slice(0, 24),
    labelBg: hex(x.labelBg, OVERLAY_DEFAULTS.labelBg),
    labelFg: hex(x.labelFg, OVERLAY_DEFAULTS.labelFg),
    anim: pick(x.anim, OVERLAY_ANIMS, 'fade'),
    pulse: !!x.pulse,
    separator: String(x.separator ?? '•').slice(0, 3),
    direction: x.direction === 'right' ? 'right' : 'left',
    rotateSec: num(x.rotateSec, 3, 60, 8),
    cycleOn: num(x.cycleOn, 0, 3600, 0),
    cycleOff: num(x.cycleOff, 0, 3600, 0),
    clock24: x.clock24 !== false,
    showDate: x.showDate !== false,
    showSeconds: !!x.showSeconds,
    qrText: kind === 'qr' ? String(x.qrText || '').trim().slice(0, 300) : '',
    until: kind === 'countdown' && DATETIME.test(x.until) ? x.until : '',
    endText: String(x.endText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    days: (Array.isArray(x.days) ? x.days : []).map(Number).filter((d) => d >= 0 && d <= 6),
    start: TIME.test(x.start) ? x.start : '00:00',
    end: TIME.test(x.end) ? x.end : '24:00',
    validFrom: DATE.test(x.validFrom) ? x.validFrom : '',
    validTo: DATE.test(x.validTo) ? x.validTo : '',
    allScreens: x.allScreens !== false,
    unitIds: arr(x.unitIds),
    groupIds: arr(x.groupIds),
    screenIds: arr(x.screenIds),
    otherApps: x.otherApps !== false,
  };
}

/** O que falta para a camada poder ir para a TV ('' = pronta). */
export function overlayProblem(o) {
  if ((o.kind === 'ticker' || o.kind === 'text') && !o.text) return 'Escreva o texto.';
  if (o.kind === 'logo' && !o.mediaId && !o.image) return 'Escolha a imagem da logo.';
  if (o.kind === 'qr' && !o.qrText) return 'Escreva o link ou o texto do QR Code.';
  if (o.kind === 'countdown' && !o.until) return 'Escolha a data e a hora da contagem.';
  return '';
}

/** Resumo da aparência para a lista ("Caixa no canto · 32% da largura · aparece 15 s a cada 1 min"). */
export function overlayLook(o) {
  const p = [];
  if (o.width) p.push(`${o.width}% da largura`);
  if (o.margin) p.push(`${o.margin}px da borda`);
  if (o.cycleOn && o.cycleOff) p.push(`aparece ${dur(o.cycleOn)} a cada ${dur(o.cycleOn + o.cycleOff)}`);
  if (o.kind === 'text' && overlayMessages(o.text).length > 1) p.push(`${overlayMessages(o.text).length} mensagens`);
  return p.join(' · ');
}
const dur = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);

/** A camada vale para esta tela? (todas, ou unidade, grupo ou a própria tela) */
export function targetsScreen(t, screen = {}) {
  if (t.allScreens !== false) return true;
  const groups = new Set(screen.groupIds || []);
  return (t.screenIds || []).includes(screen.id)
    || (!!screen.unitId && (t.unitIds || []).includes(screen.unitId))
    || (t.groupIds || []).some((g) => groups.has(g));
}

/** Texto curto do alvo ("Todas as telas", "2 unidades, 1 grupo"). */
export function targetLabel(t) {
  if (t.allScreens) return 'Todas as telas';
  const p = [];
  const n = (k, s, pl) => { const c = (t[k] || []).length; if (c) p.push(`${c} ${c === 1 ? s : pl}`); };
  n('unitIds', 'unidade', 'unidades');
  n('groupIds', 'grupo', 'grupos');
  n('screenIds', 'tela', 'telas');
  return p.join(', ') || 'Nenhuma tela';
}

const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A camada aparece agora? (dias, faixa de horário com virada de meia-noite e validade) */
export function overlayVisible(o, date = new Date()) {
  if (!o || o.active === false) return false;
  const today = isoDay(date);
  if (o.validFrom && today < o.validFrom) return false;
  if (o.validTo && today > o.validTo) return false;
  const day = date.getDay();
  const min = date.getHours() * 60 + date.getMinutes();
  const a = toMin(o.start || '00:00');
  const b = toMin(o.end || '24:00');
  const days = o.days || [];
  if (a === b || (a === 0 && b === 1440)) return days.includes(day);
  if (a < b) return days.includes(day) && min >= a && min < b;
  return (days.includes(day) && min >= a) || (days.includes((day + 6) % 7) && min < b);
}

/** O que vai no manifesto desta tela: camadas ativas e do alvo, com a imagem resolvida. */
export function overlaysForScreen(overlays = [], screen = {}, mediaById = new Map()) {
  return overlays
    .map((o) => ({ ...normalizeOverlay(o), id: o.id }))
    .filter((o) => o.active && targetsScreen(o, screen))
    .map((o) => {
      if (o.kind === 'logo') {
        const m = mediaById.get(o.mediaId);
        if (!m?.url || m.type !== 'image') return null;
        return { ...o, image: { mediaId: m.id, url: m.url, ext: m.ext || 'jpg', sizeBytes: m.sizeBytes || 0 } };
      }
      if (overlayProblem(o)) return null;
      return o;
    })
    .filter(Boolean)
    .slice(0, 8)
    .map(({ allScreens, unitIds, groupIds, screenIds, active, mediaId, ...rest }) => rest); // a TV não precisa do alvo
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SPEED_PX = { slow: 60, normal: 110, fast: 180, turbo: 260 }; // pixels por segundo numa tela de 1920
const SCALE = { s: 0.75, m: 1, l: 1.35, xl: 1.8 };
const FONT = {
  sans: "Manrope,'Segoe UI',Roboto,Arial,sans-serif",
  condensed: "'Roboto Condensed','Arial Narrow','Sans Serif Condensed',sans-serif-condensed,Arial,sans-serif",
  serif: "Georgia,'Times New Roman',serif",
  mono: "'Roboto Mono',Consolas,'Courier New',monospace",
  rounded: "Nunito,'Varela Round','Segoe UI',Roboto,Arial,sans-serif",
};

/** #RRGGBB + 0–100 → rgba(). */
export function hexAlpha(h, a = 100) {
  const n = parseInt(String(h).slice(1), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(a) / 100})`;
}

function background(o) {
  if (o.bgMode === 'none') return 'transparent';
  if (o.bgMode === 'gradient') return `linear-gradient(90deg,${hexAlpha(o.bg, o.bgAlpha)},${hexAlpha(o.bg2, o.bgAlpha)})`;
  return hexAlpha(o.bg, o.bgAlpha);
}

function layerHtml(o, i, src) {
  const bar = o.position === 'top' || o.position === 'bottom';
  const k = SCALE[o.size] || 1;
  const box = [
    `--k:${k}`, `color:${o.fg}`, `background:${background(o)}`, `font-family:${FONT[o.font]}`,
    `font-weight:${o.bold ? 700 : 500}`, `border-radius:calc(var(--u)*${bar && !o.margin ? 0 : o.radius})`,
    o.borderWidth ? `border:calc(var(--u)*${o.borderWidth}) solid ${o.borderColor}` : '',
    o.shadow && o.bgMode !== 'none' ? 'box-shadow:0 calc(var(--u)*10) calc(var(--u)*34) rgba(0,0,0,.35)' : '',
    o.bgMode === 'none' ? 'text-shadow:0 calc(var(--u)*2) calc(var(--u)*10) rgba(0,0,0,.65)' : '',
    o.upper ? 'text-transform:uppercase' : '',
    `text-align:${o.align}`,
  ].filter(Boolean).join(';');
  const wrap = [
    `--m:calc(var(--u)*${o.margin})`, `opacity:${o.opacity / 100}`,
    o.width && !bar ? `width:${o.width}%` : '',
  ].filter(Boolean).join(';');
  const label = o.label && (o.kind === 'ticker' || o.kind === 'text')
    ? `<b class="lb" style="background:${o.labelBg};color:${o.labelFg}">${esc(o.label)}</b>` : '';
  const cls = `ov ov-${o.kind} pos-${o.position}${bar ? ' bar' : ''} an-${o.anim}${o.pulse ? ' pulse' : ''}${o.width && !bar ? ' fixw' : ''}`;
  const attrs = `class="${cls}" data-i="${i}" style="${wrap}"`;
  let inner = '';
  if (o.kind === 'ticker') {
    const msgs = overlayMessages(o.text);
    const sep = o.separator ? `<i class="sep">${esc(o.separator)}</i>` : '<i class="sep"> </i>';
    const line = msgs.map((m) => `<span>${esc(m)}</span>`).join(sep) + sep;
    inner = `${label}<div class="tkw"><div class="tk" data-pps="${SPEED_PX[o.speed] || 110}" data-dir="${o.direction}">${line}</div></div>`;
  } else if (o.kind === 'text') {
    const msgs = overlayMessages(o.text);
    inner = `${label}<div class="msgs" data-sec="${o.rotateSec}">${msgs.map((m, j) => `<span class="msg${j ? '' : ' on'}">${esc(m)}</span>`).join('')}</div>`;
  } else if (o.kind === 'logo') {
    inner = `<img alt="" src="${esc(src(o.image))}">`;
  } else if (o.kind === 'clock') {
    inner = `<b class="hh" data-24="${o.clock24 ? 1 : 0}" data-s="${o.showSeconds ? 1 : 0}">--:--</b>${o.showDate ? '<small class="dd"></small>' : ''}`;
  } else if (o.kind === 'qr') {
    const mtx = qrMatrix(o.qrText);
    const n = mtx ? mtx.length : 21;
    inner = `<div class="qrw"><svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${qrPath(mtx)}" fill="#000"/></svg></div>${o.text ? `<span class="cap">${esc(overlayMessages(o.text)[0] || '')}</span>` : ''}`;
  } else if (o.kind === 'countdown') {
    inner = `${o.text ? `<span class="cap">${esc(overlayMessages(o.text)[0] || '')}</span>` : ''}<b class="cd" data-until="${esc(o.until)}" data-end="${esc(o.endText || 'Começou!')}">--</b>`;
  }
  return `<div ${attrs}><div class="ovb" style="${box}">${inner}</div></div>`;
}

/**
 * HTML único e autossuficiente da sobreposição (sem rede além das imagens).
 * @param {object[]} layers  saída de overlaysForScreen
 * @param {{ src?: (image) => string }} opts  src: endereço da imagem (cache local no player)
 */
export function overlayHtml(layers = [], { src = (img) => img.url } = {}) {
  const items = layers.map((o, i) => layerHtml({ ...OVERLAY_DEFAULTS, ...o }, i, src)).join('');
  const rules = JSON.stringify(layers.map((o) => ({ d: o.days, s: o.start, e: o.end, f: o.validFrom, t: o.validTo, on: o.cycleOn || 0, off: o.cycleOff || 0 })));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">
<style>
:root{color-scheme:light}
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:Manrope,'Segoe UI',Roboto,Arial,sans-serif}
body{--u:calc(100vw / 1920)}
@media (max-aspect-ratio:1/1){body{--u:calc(100vw / 1080)}}
.ov{position:absolute;display:none;box-sizing:border-box;--m:0px}
.ov.on{display:flex}
.ovb{box-sizing:border-box;display:flex;align-items:center;gap:calc(var(--u)*18*var(--k));max-width:100%;overflow:hidden}
.pos-top{top:var(--m);left:var(--m);right:var(--m)}.pos-bottom{bottom:var(--m);left:var(--m);right:var(--m)}
.bar .ovb{width:100%}
.pos-tl,.pos-tc,.pos-tr{top:var(--m)}.pos-bl,.pos-bc,.pos-br{bottom:var(--m)}
.pos-tl,.pos-ml,.pos-bl{left:var(--m)}.pos-tr,.pos-mr,.pos-br{right:var(--m)}
.pos-tc,.pos-bc{left:50%;transform:translateX(-50%)}
.pos-ml,.pos-mr{top:50%;transform:translateY(-50%)}
.pos-mc{top:50%;left:50%;transform:translate(-50%,-50%)}
.fixw .ovb{width:100%}
.ov-ticker .ovb{height:calc(var(--u)*72*var(--k));padding:0 calc(var(--u)*10*var(--k))}
.tkw{flex:1;min-width:0;overflow:hidden;height:100%;display:flex;align-items:center}
.ov-ticker:not(.bar):not(.fixw) .tkw{width:calc(var(--u)*640*var(--k))}
.tk{white-space:nowrap;font-size:calc(var(--u)*36*var(--k));will-change:transform;display:inline-block}
.tk .sep{font-style:normal;opacity:.7;padding:0 calc(var(--u)*28*var(--k))}
.lb{flex:none;align-self:center;font-size:calc(var(--u)*24*var(--k));letter-spacing:.06em;text-transform:uppercase;padding:calc(var(--u)*8*var(--k)) calc(var(--u)*16*var(--k));border-radius:calc(var(--u)*8)}
.ov-text .ovb{padding:calc(var(--u)*16*var(--k)) calc(var(--u)*26*var(--k));font-size:calc(var(--u)*34*var(--k));line-height:1.2}
.ov-text:not(.bar):not(.fixw) .ovb{max-width:calc(var(--u)*1100)}
.msgs{position:relative;display:grid;flex:1;min-width:0}
.msg{grid-area:1/1;opacity:0;transition:opacity .6s}.msg.on{opacity:1}
.ov-text.bar .msgs{justify-items:inherit}
.ov-logo .ovb{padding:calc(var(--u)*10*var(--k))}
.ov-logo img{display:block;max-width:calc(var(--u)*240*var(--k));max-height:calc(var(--u)*140*var(--k));object-fit:contain}
.ov-logo.fixw img{max-width:100%;max-height:none;width:100%}
.ov-clock .ovb{padding:calc(var(--u)*12*var(--k)) calc(var(--u)*22*var(--k));flex-direction:column;gap:0;line-height:1.05}
.ov-clock .hh{font-size:calc(var(--u)*52*var(--k));font-variant-numeric:tabular-nums}.ov-clock .dd{font-size:calc(var(--u)*20*var(--k));opacity:.85;text-transform:capitalize}
.ov-qr .ovb{flex-direction:column;padding:calc(var(--u)*14*var(--k));gap:calc(var(--u)*8*var(--k))}
.qrw svg{display:block;width:calc(var(--u)*180*var(--k));height:calc(var(--u)*180*var(--k))}
.ov-qr.fixw .qrw,.ov-qr.fixw svg{width:100%;height:auto}
.cap{font-size:calc(var(--u)*24*var(--k));line-height:1.2}
.ov-countdown .ovb{flex-direction:column;gap:calc(var(--u)*4*var(--k));padding:calc(var(--u)*14*var(--k)) calc(var(--u)*26*var(--k))}
.cd{font-size:calc(var(--u)*56*var(--k));font-variant-numeric:tabular-nums;line-height:1.05}
.on.an-fade .ovb{animation:f .6s ease-out}
.on.an-zoom .ovb{animation:z .5s cubic-bezier(.2,1.3,.4,1)}
.on.an-slide.pos-top .ovb,.on.an-slide.pos-tl .ovb,.on.an-slide.pos-tc .ovb,.on.an-slide.pos-tr .ovb{animation:sd .6s ease-out}
.on.an-slide.pos-bottom .ovb,.on.an-slide.pos-bl .ovb,.on.an-slide.pos-bc .ovb,.on.an-slide.pos-br .ovb{animation:su .6s ease-out}
.on.an-slide.pos-ml .ovb{animation:sr .6s ease-out}.on.an-slide.pos-mr .ovb,.on.an-slide.pos-mc .ovb{animation:sl .6s ease-out}
.on.pulse .ovb{animation:p 1.6s ease-in-out infinite}
@keyframes f{from{opacity:0}to{opacity:1}}
@keyframes z{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:scale(1)}}
@keyframes sd{from{opacity:0;transform:translateY(-120%)}to{opacity:1;transform:none}}
@keyframes su{from{opacity:0;transform:translateY(120%)}to{opacity:1;transform:none}}
@keyframes sr{from{opacity:0;transform:translateX(-120%)}to{opacity:1;transform:none}}
@keyframes sl{from{opacity:0;transform:translateX(120%)}to{opacity:1;transform:none}}
@keyframes p{0%,100%{transform:scale(1);filter:brightness(1)}50%{transform:scale(1.04);filter:brightness(1.25)}}
</style></head><body>${items}
<script>
(function(){
var R=${rules.replace(/</g, '\\u003c')};
function m(t){var p=String(t).split(':');return (+p[0]||0)*60+(+p[1]||0)}
function iso(d){return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)}
function vis(r,d){var t=iso(d);if(r.f&&t<r.f)return false;if(r.t&&t>r.t)return false;var day=d.getDay(),n=d.getHours()*60+d.getMinutes(),a=m(r.s),b=m(r.e);
var ok;if(a===b||(a===0&&b===1440))ok=r.d.indexOf(day)>=0;else if(a<b)ok=r.d.indexOf(day)>=0&&n>=a&&n<b;else ok=(r.d.indexOf(day)>=0&&n>=a)||(r.d.indexOf((day+6)%7)>=0&&n<b);
if(ok&&r.on>0&&r.off>0){ok=(Math.floor(d.getTime()/1000)%(r.on+r.off))<r.on}return ok}
function p2(n){return ('0'+n).slice(-2)}
function ticker(el){var w=el.scrollWidth,cw=el.parentNode.clientWidth,pps=+el.getAttribute('data-pps')||110,u=Math.max(window.innerWidth/1920,.3);
var dur=Math.max(4,(w+cw)/(pps*u)),left=el.getAttribute('data-dir')!=='right';
if(el._a&&el._a.cancel)el._a.cancel();
var a=left?[{transform:'translateX('+cw+'px)'},{transform:'translateX(-'+w+'px)'}]:[{transform:'translateX(-'+w+'px)'},{transform:'translateX('+cw+'px)'}];
el._a=el.animate?el.animate(a,{duration:dur*1000,iterations:Infinity}):1;el._cw=cw}
var last=0;
function tick(){var d=new Date(),now=d.getTime();var els=document.querySelectorAll('.ov');
for(var i=0;i<els.length;i++){var el=els[i];var on=vis(R[+el.getAttribute('data-i')],d);if(on!==el.classList.contains('on'))el.classList.toggle('on',on)}
var c=document.querySelectorAll('.ov-clock .hh');for(var j=0;j<c.length;j++){var h=d.getHours(),t24=c[j].getAttribute('data-24')==='1',sec=c[j].getAttribute('data-s')==='1';
var hs=t24?p2(h):((h%12)||12);c[j].textContent=hs+':'+p2(d.getMinutes())+(sec?':'+p2(d.getSeconds()):'')+(t24?'':(h<12?' AM':' PM'));
var dd=c[j].parentNode.querySelector('.dd');if(dd)dd.textContent=d.toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'})}
var cd=document.querySelectorAll('.cd');for(var q=0;q<cd.length;q++){var u=new Date(cd[q].getAttribute('data-until')).getTime(),r=Math.floor((u-now)/1000);
if(!(r>0)){cd[q].textContent=cd[q].getAttribute('data-end');continue}var dd2=Math.floor(r/86400),hh=Math.floor(r%86400/3600),mm=Math.floor(r%3600/60),ss=r%60;
cd[q].textContent=(dd2?dd2+(dd2>1?' dias ':' dia '):'')+p2(hh)+':'+p2(mm)+':'+p2(ss)}
var g=document.querySelectorAll('.msgs');for(var x=0;x<g.length;x++){var ms=g[x].children;if(ms.length<2)continue;var s=+g[x].getAttribute('data-sec')||8;var k=Math.floor(now/1000/s)%ms.length;
for(var y=0;y<ms.length;y++)ms[y].classList.toggle('on',y===k)}
var t=document.querySelectorAll('.tk');for(var z=0;z<t.length;z++){var el2=t[z];var ov=el2.parentNode.parentNode.parentNode;if(!ov.classList.contains('on'))continue;
if(!el2._a||el2._cw!==el2.parentNode.clientWidth)ticker(el2)}}
tick();setInterval(tick,1000);
})();
</script></body></html>`;
}
