/**
 * VIDEO WALL: várias TVs formando uma imagem só.
 *
 * - `videowalls/{id}`: { name, rows, cols, cells: [screenId|null] (linha por linha), playlistId, bezel, active }.
 * - O painel põe no manifesto de cada TV do wall: `wall: { id, rows, cols, row, col, bezel }` e a playlist do wall.
 * - Sincronia sem servidor de vídeo: todas as TVs calculam o que tocar pelo mesmo relógio
 *   (hora do servidor). Posição = agora mod duração total da playlist; vídeo começa já no segundo certo.
 */

export const WALL_LIMITS = { rows: [1, 4], cols: [1, 4], bezel: [0, 8] }; // moldura em % da tela
export const WALL_DEFAULT_SECONDS = 10;
export const WALL_VIDEO_FALLBACK_SECONDS = 30;

const clampInt = (v, [a, b]) => Math.min(b, Math.max(a, Math.round(Number(v) || a)));

/** Wall com valores válidos (tamanho da grade, células, moldura). */
export function normalizeWall(w = {}) {
  const rows = clampInt(w.rows, WALL_LIMITS.rows);
  const cols = clampInt(w.cols, WALL_LIMITS.cols);
  const cells = Array.from({ length: rows * cols }, (_, i) => (w.cells?.[i] ? String(w.cells[i]) : null));
  const bezel = Math.min(WALL_LIMITS.bezel[1], Math.max(0, Number(w.bezel) || 0));
  return { ...w, rows, cols, cells, bezel, active: w.active !== false };
}

/** Onde a tela fica no wall, ou null. */
export function wallCell(wall, screenId) {
  const w = normalizeWall(wall);
  const i = w.cells.indexOf(screenId);
  return i < 0 ? null : { row: Math.floor(i / w.cols), col: i % w.cols };
}

/**
 * Recorte da imagem para uma TV: o conteúdo é desenhado do tamanho do wall inteiro
 * (contando as molduras entre as TVs) e deslocado para mostrar só o pedaço desta TV.
 * @returns {{ width: string, height: string, left: string, top: string }} em %
 */
export function wallCrop({ rows, cols, row, col, bezel = 0 }) {
  const b = (Number(bezel) || 0) / 100;
  const W = cols + (cols - 1) * b;
  const H = rows + (rows - 1) * b;
  const pct = (n) => `${Math.round(n * 1e6) / 1e4}%`;
  return { width: pct(W), height: pct(H), left: pct(-col * (1 + b)), top: pct(-row * (1 + b)) };
}

const itemSeconds = (it) => Number(it.durationSec) || (it.type === 'video' ? WALL_VIDEO_FALLBACK_SECONDS : WALL_DEFAULT_SECONDS);

/**
 * O que o wall mostra agora, igual em todas as TVs.
 * @param {object[]} items  itens da playlist do wall (com durationSec)
 * @param {number} nowMs    hora do servidor em ms
 * @returns {{ index:number, item:object, offset:number, remaining:number, cycle:number, round:number }|null}
 *   offset/remaining em segundos; round = quantas voltas a playlist já deu (para trocar a chave do item).
 */
export function wallPosition(items, nowMs) {
  if (!items?.length) return null;
  const durs = items.map(itemSeconds);
  const cycle = durs.reduce((a, b) => a + b, 0);
  const t = nowMs / 1000;
  const round = Math.floor(t / cycle);
  let pos = t - round * cycle;
  for (let i = 0; i < items.length; i++) {
    if (pos < durs[i]) return { index: i, item: items[i], offset: pos, remaining: durs[i] - pos, cycle, round };
    pos -= durs[i];
  }
  return { index: 0, item: items[0], offset: 0, remaining: durs[0], cycle, round: round + 1 };
}

/** Wall ativo que contém a tela (se a tela estiver em mais de um, vale o primeiro por nome). */
export function wallForScreen(walls = [], screenId) {
  return [...walls]
    .filter((w) => w && w.active !== false && (w.cells || []).includes(screenId))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))[0] || null;
}

/* ------------------------------------------------------------------------------------------
 * Numeração, setores e artes compostas.
 *
 * - `numbering`: 'reading' (esquerda→direita, de cima para baixo), 'snake' (zigue-zague),
 *   'columns' (coluna por coluna) ou 'custom' (`numbers[i]` = número da TV na posição i).
 * - `mode`: 'whole' (uma mídia esticada no wall todo, como antes) ou 'sectors'.
 * - `sectors`: [{ id, name, cells: [índices da grade], playlistId }] — cada setor é um retângulo
 *   de TVs com a própria playlist. TV fora de setor mostra a playlist principal sozinha.
 * - `pieceMaps`: { [mediaId]: { [screenId]: índice do pedaço | -1 } } — onde cada pedaço de uma
 *   arte composta aparece. Sem mapa: mesma forma da arte = cada pedaço na sua posição; forma
 *   diferente = P1 na TV de menor número, P2 na seguinte…
 * - Mídia com `composite: { cols, rows, gaps, parts? }`: uma arte feita para várias TVs, num
 *   arquivo só (cortado em pedaços) ou em vários arquivos (`parts` = ids das mídias, na ordem).
 * ---------------------------------------------------------------------------------------- */

export const WALL_NUMBERING = {
  reading: 'Leitura',
  snake: 'Zigue-zague',
  columns: 'Por coluna',
  custom: 'Do meu jeito',
};
export const COMPOSITE_MAX = 16;
export const IDENTIFY_MS = 20_000;

/** Ordem das posições (índices da grade) para cada tipo de numeração. */
function positionOrder(rows, cols, kind) {
  const out = [];
  if (kind === 'columns') {
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) out.push(r * cols + c);
  } else {
    for (let r = 0; r < rows; r++) {
      const line = Array.from({ length: cols }, (_, c) => r * cols + c);
      out.push(...(kind === 'snake' && r % 2 ? line.reverse() : line));
    }
  }
  return out;
}

/**
 * Número de cada posição da grade (1, 2, 3…), só nas posições com TV; vazias = null.
 * Na numeração "custom", vale o número que a pessoa deu; o que faltar segue a ordem de leitura.
 */
export function wallNumbers(wall) {
  const w = normalizeWall(wall);
  const filled = (i) => !!w.cells[i];
  const kind = WALL_NUMBERING[w.numbering] ? w.numbering : 'reading';
  let order;
  if (kind === 'custom') {
    const given = (w.numbers || []).map((n, i) => ({ i, n: Number(n) }))
      .filter(({ i, n }) => i < w.cells.length && filled(i) && Number.isFinite(n) && n > 0)
      .sort((a, b) => a.n - b.n || a.i - b.i)
      .map(({ i }) => i);
    const rest = positionOrder(w.rows, w.cols, 'reading').filter((i) => !given.includes(i));
    order = [...given, ...rest];
  } else {
    order = positionOrder(w.rows, w.cols, kind);
  }
  const out = Array(w.cells.length).fill(null);
  let n = 0;
  for (const i of order) if (filled(i)) out[i] = ++n;
  return out;
}

const rectOf = (cells, cols) => {
  const rs = cells.map((i) => Math.floor(i / cols));
  const cs = cells.map((i) => i % cols);
  return { r0: Math.min(...rs), c0: Math.min(...cs), r1: Math.max(...rs), c1: Math.max(...cs) };
};

/** As posições formam um retângulo cheio? */
export function isRect(cells, cols) {
  const set = [...new Set(cells)];
  if (!set.length) return false;
  const { r0, c0, r1, c1 } = rectOf(set, cols);
  return set.length === (r1 - r0 + 1) * (c1 - c0 + 1);
}

/**
 * Setores válidos do wall, cobrindo todas as posições.
 * Cada setor: { id, name, playlistId, cells (em ordem de leitura), r0, c0, rows, cols, auto }.
 * auto = TV fora de setor (mostra a playlist principal sozinha) ou o wall inteiro.
 */
export function wallSectors(wall) {
  const w = normalizeWall(wall);
  const all = w.cells.map((_, i) => i);
  const mk = (s, cells, auto = false) => {
    const sorted = [...cells].sort((a, b) => a - b);
    const { r0, c0, r1, c1 } = rectOf(sorted, w.cols);
    return { id: s.id, name: s.name || '', playlistId: s.playlistId || w.playlistId || '', cells: sorted, r0, c0, rows: r1 - r0 + 1, cols: c1 - c0 + 1, auto, ...sectorMotion(s, auto && s.id !== 'all') };
  };
  if (w.mode !== 'sectors') return [mk({ id: 'all', name: w.name || 'Wall inteiro', playlistId: w.playlistId, tiles: w.tiles, rotateSec: w.rotateSec }, all, true)];
  const used = new Set();
  const out = [];
  for (const s of Array.isArray(w.sectors) ? w.sectors : []) {
    const cells = [...new Set((s?.cells || []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < all.length);
    if (!s?.id || !isRect(cells, w.cols) || cells.some((i) => used.has(i))) continue;
    cells.forEach((i) => used.add(i));
    out.push(mk(s, cells));
  }
  for (const i of all) if (!used.has(i)) out.push(mk({ id: `tv-${i}`, playlistId: w.playlistId }, [i], true));
  return out;
}

/** Setor de uma posição da grade. */
export const sectorOfCell = (sectors, i) => sectors.find((s) => s.cells.includes(i)) || null;

/** TVs (índices da grade) de um setor em ordem de número. */
export function sectorOrder(sector, numbers) {
  return sector.cells.filter((i) => numbers[i] != null).sort((a, b) => numbers[a] - numbers[b]);
}

/** Arte composta válida: { cols, rows, gaps, parts? } ou null. */
export function normalizeComposite(c) {
  if (!c || typeof c !== 'object') return null;
  const cols = Math.round(Number(c.cols));
  const rows = Math.round(Number(c.rows));
  if (!(cols >= 1 && rows >= 1 && cols <= 8 && rows <= 8) || cols * rows < 2 || cols * rows > COMPOSITE_MAX) return null;
  const out = { cols, rows, gaps: !!c.gaps };
  if (Array.isArray(c.parts)) {
    const parts = c.parts.map(String).filter(Boolean);
    if (parts.length !== cols * rows) return null;
    out.parts = parts;
  }
  return out;
}

export const compositePieces = (c) => (c ? c.cols * c.rows : 0);

const STD_W = { landscape: [1920, 1280, 3840, 1366], portrait: [1080, 720, 2160, 768] };

/**
 * Pela proporção, quantas telas a arte parece ter.
 * @returns {{ suggestion: {cols,rows,orientation}|null, candidates: object[], ambiguous: boolean }}
 *   suggestion = null quando parece uma tela só (ou não fecha com nenhuma grade).
 */
export function detectComposite({ width, height } = {}) {
  const W = Number(width);
  const H = Number(height);
  const none = { suggestion: null, candidates: [], ambiguous: false };
  if (!(W > 0 && H > 0)) return none;
  const ratio = W / H;
  const cands = [];
  for (const [orientation, base] of [['landscape', 16 / 9], ['portrait', 9 / 16]]) {
    for (let rows = 1; rows <= 4; rows++) {
      for (let cols = 1; cols <= 4; cols++) {
        const r = (cols / rows) * base;
        if (Math.abs(ratio / r - 1) > 0.035) continue;
        const pieceW = W / cols;
        const fitW = Math.min(...STD_W[orientation].map((s) => Math.abs(pieceW / s - 1)));
        cands.push({ cols, rows, orientation, pieceW: Math.round(pieceW), pieceH: Math.round(H / rows), score: fitW + (orientation === 'portrait' ? 0.01 : 0) + (cols * rows) * 0.001 });
      }
    }
  }
  if (!cands.length) return none;
  cands.sort((a, b) => a.score - b.score);
  // Pedaço com tamanho de tela de verdade (perto de 720p, 1080p, 4K…); senão é só uma imagem com outra proporção.
  const multi = cands.filter((c) => c.cols * c.rows > 1 && c.score < 0.3);
  const single = cands.find((c) => c.cols * c.rows === 1);
  if (!multi.length) return { ...none, candidates: cands };
  const best = multi[0];
  // Uma tela só é tão provável quanto (ex.: 3840×2160 pode ser 4K numa TV ou 2×2 Full HD): pergunta.
  if (single && single.score <= best.score + 0.02) return { suggestion: null, candidates: cands, ambiguous: best.score < 0.1 };
  return { suggestion: { cols: best.cols, rows: best.rows, orientation: best.orientation }, candidates: cands, ambiguous: multi.length > 1 && multi[1].score - best.score < 0.02 };
}

/**
 * Qual pedaço de uma arte composta cada TV de um setor mostra.
 * @returns {Object<string, number>} screenId → índice do pedaço (-1 = nenhum)
 */
export function piecesForSector({ sector, wall, numbers, composite, map }) {
  const w = normalizeWall(wall);
  const n = compositePieces(composite);
  const tvs = sectorOrder(sector, numbers);
  const out = {};
  const sameShape = composite && composite.cols === sector.cols && composite.rows === sector.rows;
  tvs.forEach((cell, k) => {
    const sid = w.cells[cell];
    const custom = map && Object.prototype.hasOwnProperty.call(map, sid) ? Number(map[sid]) : null;
    let p;
    if (custom != null && Number.isInteger(custom) && custom >= -1 && custom < n) p = custom;
    else if (sameShape) p = (Math.floor(cell / w.cols) - sector.r0) * sector.cols + ((cell % w.cols) - sector.c0);
    else p = k < n ? k : -1;
    out[sid] = p;
  });
  return out;
}

/** Recorte do pedaço `piece` de uma arte composta de um arquivo só (em %). */
export function pieceCrop(composite, piece, bezel = 0) {
  const row = Math.floor(piece / composite.cols);
  const col = piece % composite.cols;
  return wallCrop({ rows: composite.rows, cols: composite.cols, row, col, bezel: composite.gaps ? bezel : 0 });
}

/* ------------------------------------------------------------------------------------------
 * Movimento: rodízio, cascata, passeio e troca ao vivo. Tudo sai da hora do servidor, então
 * todas as TVs fazem a mesma coisa no mesmo instante sem conversar entre si.
 * ---------------------------------------------------------------------------------------- */

export const WALL_ROTATE_SECS = [0, 5, 8, 10, 15, 20, 30, 60];
export const WALL_CASCADE_MS = { 0: 'Desligada', 150: 'Rápida', 300: 'Média', 600: 'Lenta' };
export const TRAVEL_PATHS = { line: 'Pelo meio do wall', rows: 'Linha por linha', snake: 'Em zigue-zague' };
export const TRAVEL_SIZES = { 40: 'Pequeno', 60: 'Médio', 85: 'Grande' };
export const TRAVEL_EVERY = [30, 60, 120, 300, 600];
export const TRAVEL_SECS = [4, 6, 8, 12, 16];
export const LIVE_MINUTES = [15, 60, 240];

/** tiles = uma mídia por TV; rotateSec = a cada quantos segundos tudo anda uma TV (0 = parado). */
function sectorMotion(s, single) {
  if (single) return { tiles: false, rotateSec: 0 };
  const sec = Math.round(Number(s.rotateSec) || 0);
  return { tiles: !!s.tiles, rotateSec: WALL_ROTATE_SECS.includes(sec) ? sec : 0 };
}

/** Quantos passos o rodízio já deu (igual em todas as TVs). */
export function wallStep(nowMs, rotateSec) {
  const s = Number(rotateSec) || 0;
  return s > 0 ? Math.floor(nowMs / 1000 / s) : 0;
}

/** No rodízio, a TV de ordem `slot` mostra o que estava na anterior: índice no anel de `n`. */
export function ringIndex(slot, step, n) {
  if (!n) return -1;
  return (((slot - step) % n) + n) % n;
}

/** Passeio válido: { mediaId, everySec, sec, path, size } ou null. */
export function normalizeTravel(t) {
  if (!t || !t.enabled || !t.mediaId) return null;
  const pick = (v, list, d) => (list.includes(Number(v)) ? Number(v) : d);
  return {
    mediaId: String(t.mediaId),
    everySec: pick(t.everySec, TRAVEL_EVERY, 60),
    sec: pick(t.sec, TRAVEL_SECS, 8),
    path: TRAVEL_PATHS[t.path] ? t.path : 'line',
    size: pick(t.size, Object.keys(TRAVEL_SIZES).map(Number), 60),
  };
}

/**
 * Onde está a imagem do passeio agora, em frações do wall (0 a 1), ou null fora da passagem.
 * @returns {{ x:number, y:number, p:number, dir:1|-1 }|null}  x = 0 entrando pela esquerda,
 *   1 saindo pela direita (o desenho completa com a largura da imagem); y = centro da linha.
 */
export function travelPosition(travel, nowMs, rows = 1) {
  if (!travel) return null;
  const t = (nowMs / 1000) % travel.everySec;
  if (t >= travel.sec) return null;
  const p = t / travel.sec;
  if (travel.path === 'line' || rows <= 1) return { x: p, y: 0.5, p, dir: 1 };
  const seg = Math.min(rows - 1, Math.floor(p * rows));
  const q = p * rows - seg;
  const dir = travel.path === 'snake' && seg % 2 ? -1 : 1;
  return { x: dir === 1 ? q : 1 - q, y: (seg + 0.5) / rows, p, dir };
}

/** Troca ao vivo ainda valendo? { until, all, tvs } com até 16 TVs. */
export function normalizeLive(live, nowMs = Date.now()) {
  if (!live || !(Number(live.until) > nowMs)) return null;
  const tvs = {};
  for (const [sid, mid] of Object.entries(live.tvs || {}).slice(0, 16)) if (sid && mid) tvs[sid] = String(mid);
  const all = live.all ? String(live.all) : null;
  if (!all && !Object.keys(tvs).length) return null;
  return { until: Number(live.until), all, tvs };
}
