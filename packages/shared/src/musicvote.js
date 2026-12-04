/**
 * Votação de músicas (app "Playlist do Spotify" com a votação ligada).
 * O cliente lê o QR da TV e, no celular:
 *   - rank: vota para subir (+1) ou descer (−1) cada música, um voto por música por aparelho;
 *   - duel: escolhe entre duas músicas qual toca em seguida, um voto por aparelho por duelo.
 * A TV mostra a ordem (ou o duelo) ao vivo. O Spotify não deixa outro app mudar a ordem da
 * playlist da loja, então quem toca segue a ordem da tela (e o painel mostra a mesma ordem).
 *
 * Firestore (companies/{empresa}/…):
 *   musicVotes/{id}                     { title, mode, tracks, duel:[i,j], open, round, history, companyName, theme, url }
 *   musicVotes/{id}/votes/{r_i_uid}      { track, dir: 1|-1, at }   (rank)
 *   musicVotes/{id}/votes/{r_d_uid}      { track, at }              (duelo)
 *   musicTallies/{id}                    { round, score: { [i]: n }, duel: { [i]: n }, total, last }
 */
export const MUSICVOTE_MODES = {
  rank: { label: 'Subir e descer', help: 'O público vota para subir ou descer cada música. A TV mostra a ordem ao vivo.' },
  duel: { label: 'Duelo', help: 'Duas músicas por vez: o público escolhe qual toca em seguida.' },
};
export const MUSICVOTE_LIMITS = { tracks: 20, track: 80, shownRank: 6, history: 5 };

/** Músicas do texto (uma por linha, "Música - Artista"). */
export function musicTracks(text = '') {
  const list = Array.isArray(text) ? text : String(text || '').split(/\r?\n/);
  return list.map((l) => String(l).trim()).filter(Boolean).slice(0, MUSICVOTE_LIMITS.tracks).map((l) => l.slice(0, MUSICVOTE_LIMITS.track));
}

/** "Música - Artista" → { title, artist }. */
export function splitTrack(s = '') {
  const m = String(s).split(/\s+[-–—]\s+/);
  return m.length > 1 ? { title: m[0].trim(), artist: m.slice(1).join(' - ').trim() } : { title: String(s).trim(), artist: '' };
}

export const musicVoteLink = (base, companyId, id) => (base && companyId && id
  ? `${String(base).replace(/\/$/, '')}/musica?e=${encodeURIComponent(companyId)}&m=${encodeURIComponent(id)}` : '');
/** Documento do voto: um por música (rank) ou um por duelo, por aparelho e rodada. */
export const musicVoteId = (round, key, uid) => `${Number(round) || 0}_${key}_${uid}`;

/** Primeiro duelo (ou o seguinte): as duas próximas músicas depois do duelo atual, sem repetir as que acabaram de tocar. */
export function nextDuel(n, current = null, history = []) {
  if (n < 2) return null;
  const recent = new Set((history || []).slice(-Math.max(0, n - 2)).map(Number));
  const start = current ? (Math.max(...current) + 1) % n : 0;
  const order = Array.from({ length: n }, (_, k) => (start + k) % n);
  const fresh = order.filter((i) => !recent.has(i) && !(current || []).includes(i));
  const pick = [...fresh, ...order.filter((i) => !fresh.includes(i) && !(current || []).includes(i)), ...order].filter((v, i, a) => a.indexOf(v) === i);
  return [pick[0], pick[1]];
}

/** Ordem votada: mais pontos primeiro; empate fica na ordem original. `moved` > 0 = subiu. */
export function rankOrder(tracks = [], tally = {}) {
  const score = tally?.score || {};
  return tracks
    .map((t, i) => ({ i, ...splitTrack(t), label: t, score: Number(score[String(i)]) || 0 }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r, pos) => ({ ...r, pos, moved: r.i - pos }));
}

/** Placar do duelo. */
export function duelResult(tracks = [], duel = [], tally = {}) {
  if (!Array.isArray(duel) || duel.length !== 2) return null;
  const votes = tally?.duel || {};
  const sides = duel.map((i) => ({ i, ...splitTrack(tracks[i] || ''), label: tracks[i] || '', votes: Number(votes[String(i)]) || 0 }));
  const total = sides[0].votes + sides[1].votes;
  for (const s of sides) s.pct = total ? Math.round((s.votes / total) * 100) : 50;
  const leader = sides[0].votes === sides[1].votes ? null : sides[0].votes > sides[1].votes ? sides[0].i : sides[1].i;
  return { a: sides[0], b: sides[1], total, leader };
}

/** O que gravar no placar junto com o voto (o site usa increment; aqui é o resultado esperado). */
export function tallyAfter(tally = {}, vote) {
  const t = { round: tally.round || 0, score: { ...(tally.score || {}) }, duel: { ...(tally.duel || {}) }, total: (Number(tally.total) || 0) + 1 };
  const k = String(vote.track);
  if (vote.mode === 'duel') { t.duel[k] = (Number(t.duel[k]) || 0) + 1; t.last = 'd'; } else { t.score[k] = (Number(t.score[k]) || 0) + (vote.dir < 0 ? -1 : 1); t.last = k; }
  return t;
}

/** Vencedora do duelo que acabou (empate: a primeira). */
export function duelWinner(duel = [], tally = {}) {
  if (!Array.isArray(duel) || duel.length !== 2) return null;
  const v = tally?.duel || {};
  return (Number(v[String(duel[1])]) || 0) > (Number(v[String(duel[0])]) || 0) ? duel[1] : duel[0];
}

/** Exemplo para as prévias. */
export function sampleMusicVote(mode = 'rank') {
  const tracks = ['Anunciação - Alceu Valença', 'Frevo Mulher - Zé Ramalho', 'Banho de Cheiro - Elba Ramalho', 'Chão de Giz - Zé Ramalho', 'Morena Tropicana - Alceu Valença', 'Asa Branca - Luiz Gonzaga', 'Eu Só Quero um Xodó - Dominguinhos', 'Lanterna dos Afogados - Paralamas'];
  return mode === 'duel'
    ? { tracks, duel: [1, 5], history: [0], tally: { round: 3, duel: { 1: 23, 5: 31 }, total: 54 } }
    : { tracks, duel: null, history: [], tally: { round: 1, score: { 0: 4, 1: 12, 2: -3, 3: 7, 4: 1, 5: 15, 6: 2, 7: -1 }, total: 61 } };
}
