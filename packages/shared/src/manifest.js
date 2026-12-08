import { DEFAULT_IMAGE_SECONDS, ORDER_BOARD_DEFAULTS, DISPLAY_DEFAULTS, DISPLAY_LIMITS, FIT_MODES, MEDIA_ADJUST_LIMITS } from './constants.js';
import { normalizeApp, appDefaultSeconds, priceListForTv } from './apps.js';
import { gifAutoSeconds } from './gif.js';
import { wallForScreen, wallCell, normalizeWall, wallNumbers, wallSectors, sectorOfCell, sectorOrder, normalizeComposite, piecesForSector, normalizeTravel, normalizeLive, WALL_CASCADE_MS } from './wall.js';
import { layoutForScreen, normalizeLayout, hoursFor, normalizeAlert } from './signage.js';
import { overlaysForScreen } from './overlay.js';
import { tasksForScreen, normalizeStayFront } from './launcher.js';
import { normalizeTracking } from './tracking.js';
import { audioKind } from './more.js';
import { linkSyncPlan, linkedFollowers } from './clone.js';
import { normalizeTrigger, triggerMatches, boostItems, normalizeSpot } from './inteligencia.js';

/**
 * O MANIFESTO é o que deixa o player leve: em vez de a TV ouvir telas, grades,
 * playlists e mídias (dezenas de leituras), o painel compila tudo que uma tela
 * precisa num único documento `companies/{cid}/manifests/{screenId}`.
 * A TV ouve só esse documento e baixa só as mídias listadas nele.
 */

/** As grades publicadas que valem para esta tela (direto ou por grupo). */
export function schedulesForScreen(screen, schedules = []) {
  const groups = new Set(screen.groupIds || []);
  return schedules
    .filter((s) => s.status === 'published')
    .filter((s) => (s.screenIds || []).includes(screen.id) || (s.groupIds || []).some((g) => groups.has(g)))
    .sort((a, b) => (b.priority || 0) - (a.priority || 0) || (b.publishedAt || 0) - (a.publishedAt || 0));
}

const clamp = (n, [a, b], d) => (Number.isFinite(Number(n)) ? Math.min(b, Math.max(a, Number(n))) : d);

/**
 * Posição da tela normalizada. Aceita telas antigas, que só tinham `orientation`.
 * @returns {{rotation:0|90|180|270, zoom:number, offsetX:number, offsetY:number, fit:string}}
 */
export function screenDisplay(screen = {}) {
  const d = screen.display || {};
  const legacy = screen.orientation === 'portrait' ? 90 : 0;
  const rotation = [0, 90, 180, 270].includes(Number(d.rotation)) ? Number(d.rotation) : legacy;
  return {
    rotation,
    zoom: clamp(d.zoom, DISPLAY_LIMITS.zoom, DISPLAY_DEFAULTS.zoom),
    offsetX: clamp(d.offsetX, DISPLAY_LIMITS.offset, 0),
    offsetY: clamp(d.offsetY, DISPLAY_LIMITS.offset, 0),
    fit: FIT_MODES[d.fit] ? d.fit : DISPLAY_DEFAULTS.fit,
  };
}

/**
 * Ajuste de uma mídia numa tela (screen.mediaOverrides[mediaId]), normalizado.
 * Devolve null quando não há nada para mudar.
 */
export function mediaAdjust(o) {
  if (!o) return null;
  const a = {
    fit: FIT_MODES[o.fit] ? o.fit : null,
    zoom: clamp(o.zoom, MEDIA_ADJUST_LIMITS.zoom, 100),
    offsetX: clamp(o.offsetX, MEDIA_ADJUST_LIMITS.offset, 0),
    offsetY: clamp(o.offsetY, MEDIA_ADJUST_LIMITS.offset, 0),
  };
  return a.fit || a.zoom !== 100 || a.offsetX || a.offsetY ? a : null;
}

/** Orientação de quem olha a TV, a partir da rotação. */
export const orientationOf = (rotation) => (rotation === 90 || rotation === 270 ? 'portrait' : 'landscape');

/** A data mais tarde / mais cedo entre duas "YYYY-MM-DD" (null = sem limite). */
const laterDate = (a, b) => (!a ? b || null : !b ? a : a > b ? a : b);
/**
 * Tempo da própria mídia, usado quando o item da playlist não define o seu:
 * vídeo = duração inteira; imagem = tempo ajustado em Mídias, senão as voltas do GIF, senão o padrão;
 * aplicativo = tempo do aplicativo.
 */
export function mediaSeconds(m) {
  if (!m) return null;
  if (m.type === 'video') return Math.ceil(m.durationSec || 0) || null;
  if (m.type === 'app') return Number(m.defaultDurationSec) || appDefaultSeconds(normalizeApp(m.app)?.kind);
  return Number(m.defaultDurationSec) || gifAutoSeconds(m.animSec) || DEFAULT_IMAGE_SECONDS;
}

const earlierDate = (a, b) => (!a ? b || null : !b ? a : a < b ? a : b);

/**
 * Expande uma playlist em itens prontos para tocar (com URL e duração).
 * Ajustes da playlist valem mais que os da mídia; os da mídia valem mais que os da tela.
 * Validade: o item só toca dentro das duas janelas (playlist e mídia).
 */
export function expandPlaylist(playlist, mediaById, priceById = null) {
  if (!playlist) return [];
  return (playlist.items || [])
    .map((it, idx) => {
      const m = mediaById.get(it.mediaId);
      if (!m) return null;
      if (m.type === 'app') return expandApp(playlist, it, idx, m, priceById, mediaById);
      if (!m.url) return null;
      const durationSec = Number(it.durationSec) || mediaSeconds(m);
      return {
        key: `${playlist.id}:${idx}`,
        mediaId: m.id,
        name: m.name,
        type: m.type,
        url: m.url,
        ext: m.ext || guessExt(m),
        sizeBytes: m.sizeBytes || 0,
        durationSec,
        // null = usa o preenchimento padrão da tela.
        fit: (FIT_MODES[it.fit] && it.fit) || (FIT_MODES[m.fit] && m.fit) || null,
        muted: !!m.muted,
        validFrom: laterDate(it.validFrom, m.validFrom),
        validTo: earlierDate(it.validTo, m.validTo),
        ...(m.advertiserId ? { advertiserId: m.advertiserId } : {}),
        ...dayp(m),
        ...compositeOf(m, mediaById),
      };
    })
    .filter(Boolean);
}

/** Arte para várias TVs: a forma da grade e, se vier em vários arquivos, os arquivos (baixados junto). */
function compositeOf(m, mediaById) {
  const c = normalizeComposite(m.composite);
  if (!c || (m.type !== 'image' && m.type !== 'video')) return {};
  if (!c.parts) return { composite: c };
  const parts = c.parts.map((id) => mediaById.get(id)).filter((x) => x?.url && x.type === 'image');
  if (parts.length !== c.parts.length) return {};
  const assets = parts.map((x) => ({ mediaId: x.id, url: x.url, ext: x.ext || guessExt(x), sizeBytes: x.sizeBytes || 0 }));
  return { composite: { ...c, parts: assets }, extraAssets: assets };
}

/** Aplicativo na playlist: não tem arquivo; leva o tipo, a configuração e (Price) a tabela. */
function expandApp(playlist, it, idx, m, priceById, mediaById) {
  const app = normalizeApp(m.app);
  if (!app) return null;
  // Peça do Estúdio com foto: a foto é baixada junto (funciona offline).
  let extraAssets = null;
  if (['studio', 'tribute', 'fitness', 'radio', 'safety', 'highlight', 'spotify', 'coupon', 'kiosk'].includes(app.kind) && app.config.imageMediaId) {
    const img = mediaById?.get(app.config.imageMediaId);
    if (img?.url && img.type === 'image') {
      app.image = { mediaId: img.id, url: img.url };
      extraAssets = [{ mediaId: img.id, url: img.url, ext: img.ext || guessExt(img), sizeBytes: img.sizeBytes || 0 }];
    }
  }
  // Aparência: imagem de fundo e logo também vão para o aparelho (funcionam offline).
  const st = app.config.style || {};
  for (const [key, id] of [['bg', st.bgMode === 'image' ? st.bgImageMediaId : ''], ['logo', st.logoMediaId]]) {
    const img = id ? mediaById?.get(id) : null;
    if (img?.url && img.type === 'image') {
      app.styleImages = { ...(app.styleImages || {}), [key]: { mediaId: img.id, url: img.url } };
      extraAssets = [...(extraAssets || []), { mediaId: img.id, url: img.url, ext: img.ext || guessExt(img), sizeBytes: img.sizeBytes || 0 }];
    }
  }
  if (app.kind === 'price') {
    // Sem o mapa de tabelas (ex.: só calculando a duração), o item vale; no manifesto, só com a tabela.
    if (priceById) {
      const data = priceListForTv(priceById.get(app.config.listId));
      if (!data || !data.items.length) return null;
      app.data = data;
    }
  }
  return {
    key: `${playlist.id}:${idx}`,
    mediaId: m.id,
    name: m.name,
    type: 'app',
    url: null,
    sizeBytes: 0,
    app,
    durationSec: Number(it.durationSec) || Number(m.defaultDurationSec) || appDefaultSeconds(app.kind),
    fit: null,
    muted: true,
    validFrom: laterDate(it.validFrom, m.validFrom),
    validTo: earlierDate(it.validTo, m.validTo),
    ...(m.advertiserId ? { advertiserId: m.advertiserId } : {}),
    ...(extraAssets ? { extraAssets } : {}),
    ...dayp(m),
  };
}

/** Spots de voz que valem para a tela (todas, ou unidades, grupos e telas escolhidos). */
function spotsForScreen(spots = [], screen) {
  return (spots || []).filter((s) => {
    if (!s?.text || s.active === false) return false;
    if (s.allScreens !== false) return true;
    return (s.screenIds || []).includes(screen.id) || (!!screen.unitId && (s.unitIds || []).includes(screen.unitId))
      || (s.groupIds || []).some((g) => (screen.groupIds || []).includes(g));
  }).slice(0, 20).map((s) => ({ id: s.id, name: String(s.name || '').slice(0, 60), ...normalizeSpot(s) }));
}
const placeOf = (screen, unit) => {
  const g = screen?.geo?.lat != null ? screen.geo : unit?.geo;
  return g?.lat != null ? { lat: Number(g.lat), lng: Number(g.lon ?? g.lng) } : null;
};
const dayp = (m) => {
  const d = normalizeDaypart(m.daypart);
  // Gatilhos (clima, planilha, área do veículo, pico) e "mais vezes no pico" seguem junto com a mídia.
  const when = (Array.isArray(m.when) ? m.when : []).map(normalizeTrigger).filter(Boolean).slice(0, 4);
  return { ...(d ? { daypart: d } : {}), ...(when.length ? { when, whenMode: m.whenMode === 'any' ? 'any' : 'all' } : {}), ...(m.boost ? { boost: true } : {}) };
};

/* ---------------- Dias e horários da mídia ---------------- */

/**
 * Restrição de dias e horário da própria mídia (vale em todas as playlists):
 * { days: [0..6], start: 'HH:MM', end: 'HH:MM' }. null = toca a qualquer hora.
 */
export function normalizeDaypart(d) {
  if (!d || d.enabled === false) return null;
  const okT = (t) => (/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(String(t || '')) ? t : null);
  const days = [...new Set((d.days || []).map(Number).filter((x) => x >= 0 && x <= 6))].sort();
  const start = okT(d.start) || '00:00';
  const end = okT(d.end) || '24:00';
  if (!days.length) return null;
  if (days.length === 7 && start === '00:00' && end === '24:00') return null;
  return { days, start, end };
}

/** A mídia pode tocar neste horário? */
export const daypartMatches = (daypart, date = new Date()) => !daypart || slotMatches(daypart, date);

const DAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** "seg a sex, 08:00–18:00". */
export function daypartLabel(d) {
  const n = normalizeDaypart(d);
  if (!n) return 'Todos os dias, o dia todo';
  const k = n.days.join(',');
  const days = k === '1,2,3,4,5' ? 'seg a sex' : k === '0,6' ? 'fim de semana' : k === '1,2,3,4,5,6' ? 'seg a sáb' : k === '0,1,2,3,4,5,6' ? 'todos os dias' : n.days.map((x) => DAY_SHORT[x]).join(', ');
  return n.start === '00:00' && n.end === '24:00' ? days : `${days}, ${n.start}–${n.end}`;
}

/* ---------------- QR na tela (rastreável) ---------------- */

export const QR_POSITIONS = { br: 'Canto de baixo, à direita', bl: 'Canto de baixo, à esquerda', tr: 'Canto de cima, à direita', tl: 'Canto de cima, à esquerda' };
export const QR_SIZES = { s: 'Pequeno', m: 'Médio', l: 'Grande' };

/** Telefone → link do WhatsApp (com 55 se faltar). */
export function whatsappLink(phone, text = '') {
  let n = String(phone || '').replace(/\D/g, '');
  if (n.length === 10 || n.length === 11) n = `55${n}`;
  if (n.length < 12 || n.length > 15) return '';
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Destino do QR já pronto para abrir (link http/https ou WhatsApp). '' se inválido. */
export function qrDestination(qr) {
  if (!qr) return '';
  if (qr.kind === 'whatsapp') return whatsappLink(qr.target, qr.message || '');
  const t = String(qr.target || '').trim();
  const withProto = /^[a-z]+:\/\//i.test(t) ? t : t ? `https://${t}` : '';
  try {
    const u = new URL(withProto);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch { return ''; }
}

export function normalizeMediaQr(qr) {
  if (!qr || !qr.enabled) return null;
  const dest = qrDestination(qr);
  if (!dest) return null;
  return {
    kind: qr.kind === 'whatsapp' ? 'whatsapp' : 'link',
    target: String(qr.target || '').slice(0, 300),
    message: String(qr.message || '').slice(0, 200),
    label: String(qr.label ?? 'Aponte a câmera').slice(0, 40),
    position: QR_POSITIONS[qr.position] ? qr.position : 'br',
    size: QR_SIZES[qr.size] ? qr.size : 'm',
    // Link curto do servidor de mídias que conta a leitura e redireciona (vazio = vai direto).
    link: /^https?:\/\//.test(qr.link || '') ? String(qr.link) : '',
    destination: dest,
  };
}

/** O QR que a TV desenha: o link de contagem com a tela (?t=) ou o destino direto. */
export function qrForScreen(qr, screenId) {
  const q = normalizeMediaQr(qr);
  if (!q) return null;
  const url = q.link ? `${q.link}?t=${encodeURIComponent(screenId || '')}` : q.destination;
  return { url, label: q.label, position: q.position, size: q.size };
}

function guessExt(m) {
  const fromName = /\.([a-z0-9]{2,4})$/i.exec(m.name || '');
  if (fromName) return fromName[1].toLowerCase();
  return m.type === 'video' ? 'mp4' : 'jpg';
}

/**
 * Compila o manifesto de uma tela.
 * @param {object} p
 * @param {object} p.screen  tela (com id)
 * @param {object[]} p.schedules  grades da empresa
 * @param {object[]} p.playlists  playlists da empresa
 * @param {object[]} p.media  mídias da empresa
 * @param {object} [p.company]
 */
/**
 * Segmentação da mídia: `onlyAt` diz em quais telas ela pode passar ({ unitIds, groupIds, screenIds }).
 * Sem `onlyAt` (ou vazio), passa em toda tela que o bloco alcança. Assim um bloco só serve a rede
 * toda e cada mídia diz onde entra.
 */
export function normalizeOnlyAt(o) {
  if (!o || typeof o !== 'object') return null;
  const arr = (v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []);
  const out = { unitIds: arr(o.unitIds), groupIds: arr(o.groupIds), screenIds: arr(o.screenIds) };
  return out.unitIds.length || out.groupIds.length || out.screenIds.length ? out : null;
}

export function mediaAllowedOn(media, screen) {
  const o = normalizeOnlyAt(media?.onlyAt);
  if (!o || !screen) return true;
  return o.screenIds.includes(screen.id)
    || (!!screen.unitId && o.unitIds.includes(screen.unitId))
    || (screen.groupIds || []).some((g) => o.groupIds.includes(g));
}

export function buildManifest({ screen, schedules, playlists, media, company, priceLists, walls, layouts, units, overlays, tasks, spots }) {
  const mediaById = new Map((media || []).map((m) => [m.id, m]));
  const priceById = new Map((priceLists || []).map((l) => [l.id, l]));
  const playlistById = new Map((playlists || []).map((p) => [p.id, p]));
  const applicable = schedulesForScreen(screen, schedules);
  // Só as mídias que podem passar nesta tela (segmentação por mídia).
  const expand = (pl) => expandPlaylist(pl, mediaById, priceById).filter((it) => mediaAllowedOn(mediaById.get(it.mediaId), screen));

  const slots = [];
  for (const s of applicable) {
    for (const [i, slot] of (s.slots || []).entries()) {
      const items = expand(playlistById.get(slot.playlistId));
      if (!items.length) continue;
      slots.push({
        id: `${s.id}:${i}`,
        scheduleId: s.id,
        scheduleName: s.name,
        priority: s.priority || 0,
        days: (slot.days || []).map(Number),
        start: slot.start || '00:00',
        end: slot.end || '24:00',
        items,
      });
    }
  }

  const fallbackSchedule = applicable.find((s) => s.fallbackPlaylistId && playlistById.get(s.fallbackPlaylistId));
  let fallback = fallbackSchedule
    ? expand(playlistById.get(fallbackSchedule.fallbackPlaylistId))
    : [];

  // Video wall: a tela mostra só a playlist do wall (a programação dela fica parada enquanto estiver no wall).
  let wall = null;
  const w = wallForScreen(walls, screen.id);
  if (w && playlistById.get(w.playlistId)) {
    const nw = normalizeWall(w);
    const cell = wallCell(nw, screen.id);
    const index = cell.row * nw.cols + cell.col;
    const numbers = wallNumbers(nw);
    const sectors = wallSectors(nw);
    const sector = sectorOfCell(sectors, index);
    const minNumber = Math.min(...numbers.filter((n) => n != null));
    wall = { id: w.id, name: w.name || '', rows: nw.rows, cols: nw.cols, row: cell.row, col: cell.col, bezel: nw.bezel };
    // Número da TV, setor (a TV mostra o seu pedaço do setor) e som só na TV de menor número.
    wall.number = numbers[index];
    wall.audio = numbers[index] === minNumber;
    if (Number(w.identifyUntil) > 0) wall.identifyUntil = Number(w.identifyUntil);
    const whole = sector.auto && sector.id === 'all';
    if (!whole) {
      wall.sector = { id: sector.id, name: sector.name, rows: sector.rows, cols: sector.cols, row: cell.row - sector.r0, col: cell.col - sector.c0, slot: sectorOrder(sector, numbers).indexOf(index), size: sectorOrder(sector, numbers).length };
    }
    slots.length = 0;
    const pl = playlistById.get(sector.playlistId) || playlistById.get(w.playlistId);
    const order = sectorOrder(sector, numbers);
    // Rodízio e "uma mídia por TV": a ordem desta TV no setor e quantas TVs ele tem.
    wall.slot = order.indexOf(index);
    wall.size = order.length;
    wall.tiles = sector.tiles;
    wall.rotateSec = sector.rotateSec;
    // Cascata: cada TV troca um pouquinho depois da anterior (efeito dominó).
    const cascade = Number(w.cascadeMs) || 0;
    if (WALL_CASCADE_MS[cascade] && cascade) wall.cascadeMs = cascade;
    // Arte composta: qual pedaço esta TV mostra (-1 = nenhum: tela preta) e, no rodízio, o de cada TV.
    const withPieces = (it, sec, ord) => {
      if (!it.composite) return it;
      const map = piecesForSector({ sector: sec, wall: nw, numbers, composite: it.composite, map: w.pieceMaps?.[it.mediaId] });
      return { ...it, piece: map[screen.id] ?? -1, pieces: ord.map((c) => map[nw.cells[c]] ?? -1) };
    };
    fallback = expandPlaylist(pl, mediaById, priceById).map((it) => withPieces(it, sector, order));
    // Passeio: uma imagem que atravessa o wall todo de tempos em tempos.
    const travel = normalizeTravel(w.travel);
    const one = (mediaId, key) => expandPlaylist({ id: key, items: [{ mediaId, durationSec: 3600 }] }, mediaById, priceById)[0] || null;
    const travelItem = travel && one(travel.mediaId, 'travel');
    if (travelItem && travelItem.type === 'image') wall.travel = { ...travel, item: travelItem };
    // Troca ao vivo pelo painel: uma mídia no wall todo, ou só em algumas TVs, até a hora marcada.
    const live = normalizeLive(w.live);
    if (live) {
      const whole = wallSectors({ ...nw, mode: 'whole' })[0];
      const allItem = live.all && one(live.all, 'live-all');
      const tvItem = live.tvs[screen.id] && one(live.tvs[screen.id], 'live-tv');
      if (allItem || tvItem) {
        wall.live = { until: live.until, ...(allItem ? { all: withPieces(allItem, whole, sectorOrder(whole, numbers)) } : {}), ...(tvItem ? { tv: tvItem } : {}) };
      }
    }
  }

  // Ajustes desta tela para mídias específicas valem mais que tudo (playlist, mídia e padrão).
  const overrides = screen.mediaOverrides || {};
  const applyOverride = (src) => {
    // QR na tela: cada TV leva o link com o próprio id (as leituras saem por tela).
    const qr = qrForScreen(mediaById.get(src.mediaId)?.qr, screen.id);
    const it = qr ? { ...src, qr } : src;
    const a = mediaAdjust(overrides[it.mediaId]);
    if (!a) return it;
    const out = { ...it, fit: a.fit || it.fit };
    if (a.zoom !== 100 || a.offsetX || a.offsetY) out.adjust = { zoom: a.zoom, offsetX: a.offsetX, offsetY: a.offsetY };
    return out;
  };
  for (const sl of slots) sl.items = sl.items.map(applyOverride);
  for (let i = 0; i < fallback.length; i++) fallback[i] = applyOverride(fallback[i]);

  // Layout em zonas e barra inferior (o video wall ocupa a tela inteira: sem layout).
  let layout = null;
  // "Tela inteira" escolhido na própria tela ignora o layout que viria do grupo.
  const lay = wall || screen.layoutOff ? null : layoutForScreen(layouts || [], screen);
  if (lay) {
    const nl = normalizeLayout(lay);
    const zones = {};
    for (const [z, cfg] of Object.entries(nl.zones)) {
      // Zona com uma mídia só (um aplicativo, por exemplo): ela fica parada na zona.
      const pl = cfg.mediaId ? { id: `zona-${z}`, items: [{ mediaId: cfg.mediaId, durationSec: 3600 }] } : playlistById.get(cfg.playlistId);
      zones[z] = expand(pl).map(applyOverride);
    }
    let bar = null;
    if (nl.bar.enabled) {
      const logo = mediaById.get(nl.bar.logoMediaId);
      bar = { ...nl.bar, logo: logo?.url && logo.type === 'image' ? { mediaId: logo.id, url: logo.url, ext: logo.ext || guessExt(logo), sizeBytes: logo.sizeBytes || 0 } : null };
    }
    if (nl.template !== 'full' || bar) {
      layout = { id: lay.id, name: nl.name, template: nl.template, sideWidth: nl.sideWidth, zones, bar, ...(nl.border.enabled && nl.template !== 'full' ? { border: nl.border } : {}) };
      // Livre: onde fica cada zona (em %), qual é a principal e o giro do conteúdo.
      if (nl.boxes) layout.boxes = nl.boxes.map(({ id, x, y, w, h, content, rotate }) => ({ id, x, y, w, h, main: content === 'main', rotate }));
    }
  }
  const zoneItems = layout ? Object.values(layout.zones).flat() : [];

  // Sobreposição: camadas do painel por cima de tudo (a imagem da logo vai para o cache da TV).
  const overlayLayers = overlaysForScreen(overlays || [], screen, mediaById);
  const wallExtras = wall ? [wall.travel?.item, wall.live?.all, wall.live?.tv].filter(Boolean) : [];
  const allItems = [...slots.flatMap((s) => s.items), ...fallback, ...zoneItems, ...wallExtras];
  // Só o que tem arquivo para baixar (aplicativos se montam na TV).
  const files = [
    ...allItems.filter((it) => it.url),
    // Fotos das peças do Estúdio e arquivos das artes compostas (estes só servem nas TVs de um wall).
    ...allItems.flatMap((it) => (it.composite && !wall ? [] : it.extraAssets || [])),
    ...(layout?.bar?.logo ? [layout.bar.logo] : []), // logo da barra inferior
    ...overlayLayers.filter((o) => o.image).map((o) => o.image), // logos da sobreposição
  ];
  const assets = [...new Map(files.map((it) => [it.mediaId, it])).values()].map((it) => ({
    mediaId: it.mediaId,
    url: it.url,
    ext: it.ext,
    sizeBytes: it.sizeBytes,
  }));

  const display = screenDisplay(screen);
  const unit = (units || []).find((u) => u.id === screen.unitId);
  const hours = hoursFor(company, unit, screen);
  const alert = normalizeAlert(company?.alert);
  // Som ambiente: uma rádio tocando de fundo enquanto as mídias passam (baixa quando entra vídeo com som).
  const amb = screen.ambientMediaId ? mediaById.get(screen.ambientMediaId) : null;
  const ambientUrl = amb?.app?.kind === 'radio' ? String(amb.app.config?.url || '').trim() : '';
  // always: toca 24 h, também com a loja fechada (senão para fora do expediente).
  const ambient = ambientUrl && audioKind(ambientUrl) ? { url: ambientUrl, name: amb.name || '', volume: Math.max(5, Math.min(100, Number(screen.ambientVolume) || 40)), always: !!screen.ambientAlways } : null;
  return {
    screen: {
      id: screen.id,
      code: screen.code,
      name: screen.name,
      unitId: screen.unitId || null,
      orientation: orientationOf(display.rotation),
      display,
      // Grade de ajuste de posição visível na TV até este horário (ms).
      calibrateUntil: Number(screen.calibrateUntil) || 0,
      // Mídia fixada na TV enquanto alguém ajusta pelo painel: { mediaId, until }.
      pin: screen.pin?.mediaId && Number(screen.pin.until) > 0 ? { mediaId: screen.pin.mediaId, until: Number(screen.pin.until) } : null,
      // Onde a tela fica (para o clima dos gatilhos) e as horas de mais movimento (da Densidade).
      geo: placeOf(screen, unit),
      peakHours: (Array.isArray(screen.peakHours) ? screen.peakHours : []).map(Number).filter((h) => h >= 0 && h <= 23).slice(0, 8),
      tracking: !!screen.tracking?.on,
    },
    company: { name: company?.name || '' },
    orderBoard: { ...ORDER_BOARD_DEFAULTS, ...(screen.orderBoard || {}) },
    wall,
    layout,
    // Expediente e volume por horário (null = sempre ligada, volume normal).
    hours: hours.enabled || hours.volumes.length || hours.volume !== 100 ? hours : null,
    // Mídia fixada que não está na programação desta tela (ex.: quiz ao vivo colocado na TV agora).
    pinItem: screen.pin?.mediaId && Number(screen.pin.until) > 0 && mediaById.has(screen.pin.mediaId)
      ? expandPlaylist({ id: 'pin', items: [{ mediaId: screen.pin.mediaId }] }, mediaById, priceById)[0] || null : null,
    // Alerta urgente: só se for para esta tela (a TV confere o prazo).
    alert: alert && (!alert.screenIds || alert.screenIds.includes(screen.id)) ? alert : null,
    ambient,
    // Camadas por cima de tudo e tarefas agendadas do launcher (Android).
    overlays: overlayLayers,
    // Spots de voz desta tela (tocam por cima do som ambiente).
    spots: spotsForScreen(spots, screen),
    tasks: tasksForScreen(tasks || [], screen),
    // Voltar sozinho para a frente quando alguém sai do player (Android e Windows).
    stayFront: normalizeStayFront(screen.stayFront),
    // Localização em tempo real (tela em veículo): a TV manda a posição a cada "sec" segundos.
    tracking: normalizeTracking(screen.tracking),
    slots,
    fallback,
    assets,
    totalBytes: assets.reduce((a, b) => a + (b.sizeBytes || 0), 0),
  };
}

/** "08:30" → 510 minutos. "24:00" → 1440. */
export function toMinutes(hhmm = '00:00') {
  const [h, m] = String(hhmm).split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

/** Data local em "YYYY-MM-DD" (sem o bug de fuso do toISOString). */
export function localISODate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** O horário cai neste slot? Aceita virada de meia-noite (22:00 → 02:00). */
export function slotMatches(slot, date = new Date()) {
  const day = date.getDay();
  const min = date.getHours() * 60 + date.getMinutes();
  const start = toMinutes(slot.start);
  const end = toMinutes(slot.end);
  if (start < end) return slot.days.includes(day) && min >= start && min < end;
  // Atravessa a meia-noite: a parte da noite pertence ao dia de início,
  // a parte da madrugada pertence ao dia seguinte.
  const yesterday = (day + 6) % 7;
  return (slot.days.includes(day) && min >= start) || (slot.days.includes(yesterday) && min < end);
}

export function itemIsValid(item, date = new Date(), ctx = null) {
  const today = localISODate(date);
  if (item.validFrom && today < item.validFrom) return false;
  if (item.validTo && today > item.validTo) return false;
  if (item.daypart && !slotMatches(item.daypart, date)) return false;
  if (item.when?.length) {
    const c = { hour: date.getHours(), ...(ctx || {}) };
    const ok = item.when.map((t) => triggerMatches(t, c));
    if (item.whenMode === 'any' ? !ok.some(Boolean) : !ok.every(Boolean)) return false;
  }
  return true;
}

/**
 * O que a tela deve tocar agora.
 * @returns {{ source: 'slot'|'fallback'|'empty', slotId: string|null, items: object[] }}
 */
export function resolveNow(manifest, date = new Date(), ctx = null) {
  if (!manifest) return { source: 'empty', slotId: null, items: [] };
  const c = { peakHours: manifest.screen?.peakHours || [], ...(ctx || {}) };
  const peak = c.peakHours.includes(date.getHours());
  const candidates = (manifest.slots || []).filter((s) => slotMatches(s, date));
  for (const slot of candidates.sort((a, b) => b.priority - a.priority)) {
    const items = slot.items.filter((it) => itemIsValid(it, date, c));
    if (items.length) return { source: 'slot', slotId: slot.id, items: boostItems(items, peak) };
  }
  const fb = (manifest.fallback || []).filter((it) => itemIsValid(it, date, c));
  if (fb.length) return { source: 'fallback', slotId: 'fallback', items: boostItems(fb, peak) };
  return { source: 'empty', slotId: null, items: [] };
}

/** Soma da duração de uma playlist já expandida (vídeo sem duração conta 0). */
export function totalDuration(items = []) {
  return items.reduce((a, it) => a + (Number(it.durationSec) || 0), 0);
}

export function formatDuration(sec = 0) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}min`;
  if (m) return `${m}min ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/**
 * Recompila os manifestos com qualquer acesso a dados (painel, serviço da Vetta).
 * `store` precisa de getDoc, getCol({ where }) e batch([{ op: 'set', path, data }]); `now` é o
 * valor de "hora do servidor" de quem grava. Devolve quantas telas foram atualizadas.
 */
export async function rebuildManifestsWith(store, cid, { screenIds = null, now = null, licenseBlocked = () => false } = {}) {
  const base = `companies/${cid}`;
  const [company, screens, schedules, playlists, media, priceLists, walls, layouts, units, overlays, tasks, spots] = await Promise.all([
    store.getDoc(base),
    store.getCol(`${base}/screens`),
    store.getCol(`${base}/schedules`, { where: [['status', '==', 'published']] }),
    store.getCol(`${base}/playlists`),
    store.getCol(`${base}/media`),
    store.getCol(`${base}/priceLists`),
    store.getCol(`${base}/videowalls`),
    store.getCol(`${base}/layouts`),
    store.getCol(`${base}/units`),
    store.getCol(`${base}/overlays`),
    store.getCol(`${base}/deviceTasks`),
    store.getCol(`${base}/voiceSpots`).catch(() => []),
  ]);
  if (licenseBlocked(company)) return 0;
  // Telas vinculadas: antes de compilar, ficam iguais à tela modelo (grava só o que mudou).
  if (screens.some((s) => s.linkedTo)) {
    const all = await store.getCol(`${base}/schedules`);
    const sync = linkSyncPlan({ screens, lists: { schedules: all, layouts, overlays, deviceTasks: tasks }, media, base });
    if (sync.ops.length) {
      for (let i = 0; i < sync.ops.length; i += 400) await store.batch(sync.ops.slice(i, i + 400));
      const patch = (list, col) => list.forEach((it) => { const o = sync.ops.find((x) => x.path === `${base}/${col}/${it.id}`); if (o) Object.assign(it, o.data); });
      patch(screens, 'screens'); patch(schedules, 'schedules'); patch(layouts, 'layouts'); patch(overlays, 'overlays'); patch(tasks, 'deviceTasks'); patch(media, 'media');
      // Grade em que só a vinculada entrou agora (estava fora da lista de publicadas desta leitura).
      for (const o of sync.ops) {
        const id = o.path.startsWith(`${base}/schedules/`) ? o.path.split('/').pop() : null;
        const g = id && all.find((x) => x.id === id);
        if (g && g.status === 'published' && !schedules.some((x) => x.id === id)) schedules.push({ ...g, ...o.data });
      }
    }
    if (screenIds) screenIds = [...new Set([...screenIds, ...sync.changed, ...screenIds.flatMap((id) => linkedFollowers(id, screens).map((f) => f.id))])];
  }
  const targets = screenIds ? screens.filter((s) => screenIds.includes(s.id)) : screens;
  const ops = targets.map((screen) => ({
    op: 'set',
    path: `${base}/manifests/${screen.id}`,
    data: { ...buildManifest({ screen, schedules, playlists, media, company, priceLists, walls, layouts, units, overlays, tasks, spots }), generatedAt: now ?? Date.now() },
  }));
  for (let i = 0; i < ops.length; i += 400) await store.batch(ops.slice(i, i + 400));
  return ops.length;
}
