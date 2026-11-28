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
  text: 'Aviso fixo',
  logo: 'Logo ou imagem',
  clock: 'Relógio',
};

/** Faixas (top/bottom) servem para o letreiro; cantos e centro, para o resto. */
export const OVERLAY_POSITIONS = {
  top: 'Faixa no alto',
  bottom: 'Faixa embaixo',
  tl: 'Canto de cima, à esquerda',
  tc: 'No alto, ao centro',
  tr: 'Canto de cima, à direita',
  bl: 'Canto de baixo, à esquerda',
  bc: 'Embaixo, ao centro',
  br: 'Canto de baixo, à direita',
};
export const OVERLAY_SIZES = { s: 'Pequeno', m: 'Médio', l: 'Grande' };
export const OVERLAY_SPEEDS = { slow: 'Devagar', normal: 'Normal', fast: 'Rápido' };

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

const HEX = /^#[0-9a-fA-F]{6}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, 200) : []);

export function normalizeOverlay(o = {}) {
  const x = { ...OVERLAY_DEFAULTS, ...(o || {}) };
  const kind = OVERLAY_KINDS[x.kind] ? x.kind : 'ticker';
  let position = OVERLAY_POSITIONS[x.position] ? x.position : OVERLAY_DEFAULTS.position;
  // Letreiro só em faixa; o resto só em canto/centro.
  if (kind === 'ticker' && position !== 'top' && position !== 'bottom') position = position.startsWith('t') ? 'top' : 'bottom';
  if (kind !== 'ticker' && (position === 'top' || position === 'bottom')) position = position === 'top' ? 'tr' : 'br';
  return {
    id: x.id || '',
    name: String(x.name || '').slice(0, 60),
    active: x.active !== false,
    kind,
    text: String(x.text || '').replace(/\s+/g, ' ').trim().slice(0, kind === 'ticker' ? 400 : 120),
    mediaId: kind === 'logo' ? String(x.mediaId || '') : '',
    position,
    size: OVERLAY_SIZES[x.size] ? x.size : 'm',
    speed: OVERLAY_SPEEDS[x.speed] ? x.speed : 'normal',
    bg: HEX.test(x.bg) ? x.bg : OVERLAY_DEFAULTS.bg,
    fg: HEX.test(x.fg) ? x.fg : OVERLAY_DEFAULTS.fg,
    opacity: Math.min(100, Math.max(20, Math.round(Number(x.opacity) || 100))),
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
      if ((o.kind === 'ticker' || o.kind === 'text') && !o.text) return null;
      return o;
    })
    .filter(Boolean)
    .slice(0, 8)
    .map(({ allScreens, unitIds, groupIds, screenIds, active, mediaId, ...rest }) => rest); // a TV não precisa do alvo
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SPEED_PX = { slow: 60, normal: 110, fast: 180 }; // pixels por segundo numa tela de 1920

/**
 * HTML único e autossuficiente da sobreposição (sem rede além das imagens).
 * @param {object[]} layers  saída de overlaysForScreen
 * @param {{ src?: (image) => string, transparent?: boolean }} opts  src: endereço da imagem (cache local no player)
 */
export function overlayHtml(layers = [], { src = (img) => img.url } = {}) {
  const items = layers.map((o, i) => {
    const style = `--bg:${o.bg};--fg:${o.fg};opacity:${o.opacity / 100}`;
    const cls = `ov ov-${o.kind} pos-${o.position} sz-${o.size}`;
    const data = `data-i="${i}"`;
    if (o.kind === 'ticker') {
      return `<div class="${cls}" ${data} style="${style}"><div class="tk" style="--pps:${SPEED_PX[o.speed] || 110}"><span>${esc(o.text)}</span></div></div>`;
    }
    if (o.kind === 'text') return `<div class="${cls}" ${data} style="${style}">${esc(o.text)}</div>`;
    if (o.kind === 'logo') return `<div class="${cls}" ${data} style="opacity:${o.opacity / 100}"><img alt="" src="${esc(src(o.image))}"></div>`;
    return `<div class="${cls}" ${data} style="${style}"><b class="hh">--:--</b><small class="dd"></small></div>`;
  }).join('');
  const rules = JSON.stringify(layers.map((o) => ({ d: o.days, s: o.start, e: o.end, f: o.validFrom, t: o.validTo })));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:Manrope,'Segoe UI',Roboto,Arial,sans-serif}
body{--u:calc(100vw / 1920)}
@media (max-aspect-ratio:1/1){body{--u:calc(100vw / 1080)}}
.ov{position:absolute;display:none;box-sizing:border-box;color:var(--fg)}
.ov.on{display:flex}
.pos-top{top:0;left:0;right:0}.pos-bottom{bottom:0;left:0;right:0}
.pos-tl{top:calc(var(--u)*36);left:calc(var(--u)*36)}.pos-tr{top:calc(var(--u)*36);right:calc(var(--u)*36)}
.pos-bl{bottom:calc(var(--u)*36);left:calc(var(--u)*36)}.pos-br{bottom:calc(var(--u)*36);right:calc(var(--u)*36)}
.pos-tc{top:calc(var(--u)*36);left:50%;transform:translateX(-50%)}.pos-bc{bottom:calc(var(--u)*36);left:50%;transform:translateX(-50%)}
.ov-ticker{background:var(--bg);height:calc(var(--u)*72);align-items:center;overflow:hidden}
.ov-ticker.sz-s{height:calc(var(--u)*54)}.ov-ticker.sz-l{height:calc(var(--u)*96)}
.tk{white-space:nowrap;font-weight:700;font-size:calc(var(--u)*36);will-change:transform}
.sz-s .tk{font-size:calc(var(--u)*28)}.sz-l .tk{font-size:calc(var(--u)*48)}
.tk span{display:inline-block;padding-left:100vw}
.ov-text{background:var(--bg);border-radius:calc(var(--u)*14);padding:calc(var(--u)*16) calc(var(--u)*26);font-weight:700;font-size:calc(var(--u)*34);max-width:60vw;line-height:1.2}
.ov-text.sz-s{font-size:calc(var(--u)*26)}.ov-text.sz-l{font-size:calc(var(--u)*46)}
.ov-logo img{display:block;max-width:calc(var(--u)*240);max-height:calc(var(--u)*140);object-fit:contain}
.ov-logo.sz-s img{max-width:calc(var(--u)*160);max-height:calc(var(--u)*90)}.ov-logo.sz-l img{max-width:calc(var(--u)*360);max-height:calc(var(--u)*210)}
.ov-clock{background:var(--bg);border-radius:calc(var(--u)*14);padding:calc(var(--u)*12) calc(var(--u)*22);flex-direction:column;align-items:center;line-height:1.05}
.ov-clock .hh{font-size:calc(var(--u)*52);font-variant-numeric:tabular-nums}.ov-clock .dd{font-size:calc(var(--u)*20);opacity:.85;text-transform:capitalize}
.ov-clock.sz-s .hh{font-size:calc(var(--u)*38)}.ov-clock.sz-l .hh{font-size:calc(var(--u)*72)}
</style></head><body>${items}
<script>
(function(){
var R=${rules.replace(/</g, '\\u003c')};
function m(t){var p=String(t).split(':');return (+p[0]||0)*60+(+p[1]||0)}
function iso(d){return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)}
function vis(r,d){var t=iso(d);if(r.f&&t<r.f)return false;if(r.t&&t>r.t)return false;var day=d.getDay(),n=d.getHours()*60+d.getMinutes(),a=m(r.s),b=m(r.e);
if(a===b||(a===0&&b===1440))return r.d.indexOf(day)>=0;if(a<b)return r.d.indexOf(day)>=0&&n>=a&&n<b;return (r.d.indexOf(day)>=0&&n>=a)||(r.d.indexOf((day+6)%7)>=0&&n<b)}
function tick(){var d=new Date();var els=document.querySelectorAll('.ov');for(var i=0;i<els.length;i++){var el=els[i];var on=vis(R[+el.getAttribute('data-i')],d);el.classList.toggle('on',on)}
var hh=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);var dd=d.toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'});
var c=document.querySelectorAll('.ov-clock');for(var j=0;j<c.length;j++){c[j].querySelector('.hh').textContent=hh;c[j].querySelector('.dd').textContent=dd}
var t=document.querySelectorAll('.tk');for(var k=0;k<t.length;k++){var el2=t[k];if(el2._a||!el2.parentNode.classList.contains('on'))continue;var w=el2.scrollWidth,pps=+getComputedStyle(el2).getPropertyValue('--pps')||110;
var u=window.innerWidth/1920;var dur=Math.max(6,w/(pps*Math.max(u,.3)));el2._a=el2.animate?el2.animate([{transform:'translateX(0)'},{transform:'translateX(-'+w+'px)'}],{duration:dur*1000,iterations:Infinity}):1}}
tick();setInterval(tick,15000);
})();
</script></body></html>`;
}
