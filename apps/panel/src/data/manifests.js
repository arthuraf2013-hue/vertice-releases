import { rebuildManifestsWith, licenseState } from '@vertice/shared';
import { api } from './api.js';

/**
 * Recompila o manifesto das telas afetadas e grava em `companies/{cid}/manifests/{screenId}`.
 * Chamado depois de: publicar/despublicar grade, salvar playlist, excluir mídia,
 * mudar grupos/orientação/painel de pedidos de uma tela e parear tela nova.
 * Sem argumento `screenIds`, recompila todas as telas da empresa.
 */
export async function rebuildManifests(cid, screenIds = null) {
  return rebuildManifestsWith(api, cid, { screenIds, now: api.NOW, licenseBlocked: (c) => licenseState(c).blocked });
}

/** Telas afetadas por uma playlist (via grades publicadas que a usam). */
export async function screensUsingPlaylist(cid, playlistId) {
  const base = `companies/${cid}`;
  const [screens, schedules, layouts] = await Promise.all([
    api.getCol(`${base}/screens`),
    api.getCol(`${base}/schedules`, { where: [['status', '==', 'published']] }),
    api.getCol(`${base}/layouts`),
  ]);
  const using = [
    ...schedules.filter((s) => s.fallbackPlaylistId === playlistId || (s.slots || []).some((sl) => sl.playlistId === playlistId)),
    // Zonas de layout que tocam esta playlist.
    ...layouts.filter((l) => Object.values(l.zones || {}).some((z) => z?.playlistId === playlistId)),
  ];
  const ids = new Set();
  for (const s of using) {
    for (const scr of screens) {
      if ((s.screenIds || []).includes(scr.id) || (s.groupIds || []).some((g) => (scr.groupIds || []).includes(g))) ids.add(scr.id);
    }
  }
  return [...ids];
}
