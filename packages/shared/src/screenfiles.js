/**
 * "Mídias desta tela" (painel › Telas › abrir a tela): o que a tela toca, na ordem das playlists,
 * com a situação de cada arquivo no aparelho (baixado, baixando, falhou).
 *
 * O player manda em screens/{id}.files: { ready: [mediaId], pending: [mediaId], status, at }.
 */
import { resolveNow, itemIsValid } from './manifest.js';
import { ZONE_LABEL } from './signage.js';

export const FILE_STATUS = {
  ready: { label: 'Baixada', tone: 'online' },
  downloading: { label: 'Baixando', tone: 'sync' },
  failed: { label: 'Falhou ao baixar', tone: 'offline' },
  waiting: { label: 'Aguardando a TV', tone: 'idle' },
  app: { label: 'Aplicativo', tone: 'idle' },
  unknown: { label: 'Atualize o player para ver', tone: 'idle' },
  off: { label: 'Não passa nesta tela', tone: 'warn' },
  expired: { label: 'Fora da validade', tone: 'warn' },
};

/** Situação do arquivo de um item do manifesto no aparelho. */
export function fileStatus(item, files) {
  if (!item) return 'off';
  if (item.type === 'app') return 'app';
  if (!files || !Array.isArray(files.ready)) return 'unknown';
  const ids = [item.mediaId, ...(item.composite?.parts || []).map((p) => p.mediaId)].filter(Boolean);
  if (ids.every((id) => files.ready.includes(id))) return 'ready';
  if ((files.pending || []).some((id) => ids.includes(id))) return files.status === 'error' ? 'failed' : 'downloading';
  return 'waiting';
}

/** Resumo para o topo: quantas baixadas de quantas com arquivo. */
export function filesSummary(groups = []) {
  const seen = new Map();
  const counted = ['ready', 'downloading', 'waiting', 'failed', 'unknown'];
  for (const g of groups) for (const r of g.rows) if (counted.includes(r.status)) seen.set(r.mediaId, r.status);
  const all = [...seen.values()];
  return {
    total: all.length,
    ready: all.filter((s) => s === 'ready').length,
    failed: all.filter((s) => s === 'failed').length,
    downloading: all.filter((s) => s === 'downloading' || s === 'waiting').length,
    unknown: all.length > 0 && all.every((s) => s === 'unknown'),
  };
}

const pidOf = (key = '') => String(key).split(':')[0];

/**
 * Playlists que a tela toca (faixas da grade e a playlist padrão), na ordem da playlist, cada
 * linha com o item do manifesto (como sai na TV) e a situação do arquivo. A que está no ar
 * agora vem primeiro.
 * @returns {{ playlistId, name, current, uses: object[], rows: { idx, key, mediaId, item, status }[] }[]}
 */
export function screenPlaylists(manifest, playlists = [], { files = null, date = new Date() } = {}) {
  if (!manifest) return [];
  const byId = new Map((playlists || []).map((p) => [p.id, p]));
  const now = resolveNow(manifest, date);
  const groups = new Map();
  const touch = (items, use, current) => {
    if (!items?.length) return;
    const pid = pidOf(items[0].key);
    if (!pid) return;
    // Zona com um app só ("zona-side"): o nome é o do app.
    const nome = byId.get(pid)?.name || (pid.startsWith('zona-') ? items[0]?.name || 'Aplicativo' : 'Playlist');
    const g = groups.get(pid) || { playlistId: pid, name: nome, current: false, uses: [], items: new Map() };
    g.uses.push(use);
    if (current) g.current = true;
    for (const it of items) if (pidOf(it.key) === pid) g.items.set(it.key, it);
    groups.set(pid, g);
  };
  for (const s of manifest.slots || []) {
    touch(s.items, { kind: 'slot', slotId: s.id, scheduleName: s.scheduleName, days: s.days, start: s.start, end: s.end }, now.slotId === s.id);
  }
  touch(manifest.fallback, { kind: 'fallback' }, now.source === 'fallback');
  // Zonas do layout (coluna, faixa…): os apps e playlists de cada zona aparecem junto, sempre no ar.
  for (const [z, items] of Object.entries(manifest.layout?.zones || {})) touch(items, { kind: 'zone', zone: z }, true);

  return [...groups.values()].map((g) => {
    const pl = byId.get(g.playlistId);
    const rows = pl
      ? (pl.items || []).map((pit, idx) => {
        const key = `${g.playlistId}:${idx}`;
        const item = g.items.get(key) || null;
        return { idx, key, mediaId: pit.mediaId, item, status: rowStatus(item, files, date) };
      })
      : [...g.items.values()].map((item) => ({ idx: Number(item.key.split(':')[1]) || 0, key: item.key, mediaId: item.mediaId, item, status: rowStatus(item, files, date) }));
    return { playlistId: g.playlistId, name: g.name, current: g.current, uses: g.uses, editable: !!pl, rows };
  }).sort((a, b) => Number(b.current) - Number(a.current));
}

function rowStatus(item, files, date) {
  if (!item) return 'off';
  if (!itemIsValid(item, date)) return 'expired';
  return fileStatus(item, files);
}

/** Move um item da playlist de `from` para `to` (sem perder os outros campos do item). */
export function moveItem(items = [], from, to) {
  const a = [...items];
  if (from < 0 || from >= a.length || to < 0 || to >= a.length || from === to) return a;
  const [x] = a.splice(from, 1);
  a.splice(to, 0, x);
  return a;
}

/** "Seg a Sex, 08:00–12:00" de uma faixa da grade. */
export function slotUseLabel(use, weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']) {
  if (use.kind === 'fallback') return 'Playlist padrão (fora das faixas)';
  if (use.kind === 'zone') return `Zona: ${ZONE_LABEL[use.zone] || use.zone}`;
  const days = [...(use.days || [])].map(Number).sort((a, b) => a - b);
  let d;
  if (days.length === 7) d = 'Todos os dias';
  else if (days.length > 2 && days.every((x, i) => i === 0 || x === days[i - 1] + 1)) d = `${weekdays[days[0]]} a ${weekdays[days[days.length - 1]]}`;
  else d = days.map((x) => weekdays[x]).join(', ');
  return `${use.scheduleName || 'Grade'} · ${d}, ${use.start}–${use.end}`;
}
