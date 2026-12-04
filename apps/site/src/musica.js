// Página pública da votação de músicas: /musica?e={empresa}&m={votação}
// Voto anônimo (Firebase anônimo). Subir e descer: um voto por música, por aparelho e rodada.
// Duelo: um voto por duelo. O voto e o placar vão no mesmo lote; as regras conferem o placar.
import './comentar.css';
import './musica.css';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, getDoc, writeBatch, serverTimestamp, increment } from 'firebase/firestore/lite';
import { rankOrder, duelResult, musicVoteId, tallyAfter, sampleMusicVote } from '@vertice/shared/musicvote';

const env = import.meta.env;
const config = { apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID };
const params = new URLSearchParams(location.search);
const cid = params.get('e') || '';
const mid = params.get('m') || '';
const demo = params.has('demo') || !config.apiKey;
const demoMode = params.get('demo') === 'duelo' ? 'duel' : 'rank';
const $ = (s) => document.querySelector(s);
const show = (name) => document.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== name; });
let fb = null;
let mv = null;
let tally = {};
let busy = false;
const firebase = () => {
  if (!fb) { const app = initializeApp(config); fb = { auth: getAuth(app), db: getFirestore(app) }; }
  return fb;
};
const mineKey = () => `vx-music:${cid}:${mid}:${mv?.round || 0}`;
function mine() {
  try { return JSON.parse(localStorage.getItem(mineKey()) || '{}'); } catch { return {}; }
}
function remember(patch) {
  try { localStorage.setItem(mineKey(), JSON.stringify({ ...mine(), ...patch })); } catch { /* sem storage */ }
}

function closed(msg) {
  if (msg) $('[data-closed-text]').textContent = msg;
  show('closed');
}
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

function renderRank() {
  const my = mine().rank || {};
  const rows = rankOrder(mv.tracks || [], tally);
  $('[data-list]').replaceChildren(...rows.map((r) => {
    const li = document.createElement('li');
    li.className = 'mv-row';
    const pos = document.createElement('span');
    pos.className = 'mv-pos';
    pos.textContent = String(r.pos + 1);
    const name = document.createElement('div');
    name.className = 'mv-name';
    const t = document.createElement('b');
    t.textContent = r.title;
    const a = document.createElement('span');
    a.textContent = r.artist;
    name.append(t, a);
    const sc = document.createElement('span');
    sc.className = 'mv-score';
    sc.textContent = r.score > 0 ? `+${r.score}` : String(r.score);
    const btns = document.createElement('div');
    btns.className = 'mv-btns';
    const done = my[r.i];
    for (const dir of [1, -1]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `mv-btn ${dir < 0 ? 'is-down' : ''}`;
      b.textContent = dir > 0 ? '▲' : '▼';
      b.setAttribute('aria-label', `${dir > 0 ? 'Subir' : 'Descer'} ${r.title}`);
      b.setAttribute('aria-pressed', String(done === dir));
      b.disabled = done != null || busy;
      b.addEventListener('click', () => voteRank(r.i, dir));
      btns.append(b);
    }
    li.append(pos, name, sc, btns);
    return li;
  }));
  $('[data-total]').textContent = `${plural(Number(tally.total) || 0, 'voto', 'votos')} até agora. A TV mostra a ordem ao vivo.`;
}

function renderDuel() {
  const d = duelResult(mv.tracks || [], mv.duel || [], tally);
  if (!d) return closed('O próximo duelo ainda não começou. Olhe a TV daqui a pouco.');
  const my = mine().duel;
  const voted = my != null;
  const side = (s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mv-side';
    b.setAttribute('aria-pressed', String(my === s.i));
    b.disabled = voted || busy;
    const bar = document.createElement('i');
    bar.style.width = voted ? `${s.pct}%` : '0';
    const t = document.createElement('b');
    t.textContent = s.title;
    const a = document.createElement('span');
    a.textContent = s.artist;
    b.append(bar, t, a);
    if (voted) { const p = document.createElement('em'); p.textContent = `${s.pct}%`; b.append(p); }
    b.addEventListener('click', () => voteDuel(s.i));
    return b;
  };
  const vs = document.createElement('div');
  vs.className = 'mv-vs';
  vs.textContent = 'ou';
  $('[data-duel]').replaceChildren(side(d.a), vs, side(d.b));
  $('[data-duel-title]').textContent = voted ? 'Voto registrado. Veja como está:' : 'Qual toca em seguida?';
  $('[data-duel-total]').textContent = `${plural(d.total, 'voto', 'votos')} neste duelo. A TV mostra ao vivo.`;
  show('duel');
}

const render = () => (mv.mode === 'duel' ? renderDuel() : (renderRank(), show('rank')));

async function refresh() {
  if (demo || busy) return;
  try {
    const [a, b] = await Promise.all([
      getDoc(doc(firebase().db, 'companies', cid, 'musicVotes', mid)),
      getDoc(doc(firebase().db, 'companies', cid, 'musicTallies', mid)),
    ]);
    if (!a.exists()) return closed('Esta votação não existe mais.');
    mv = a.data();
    tally = b.exists() ? b.data() : {};
    if (mv.open === false) return closed();
    render();
  } catch { /* tenta de novo no próximo ciclo */ }
}

async function load() {
  if (demo) {
    const s = sampleMusicVote(demoMode);
    mv = { title: 'Trilha da casa', mode: demoMode, tracks: s.tracks, duel: s.duel, open: true, round: s.tally.round, companyName: 'Padaria Boa Massa', url: 'https://open.spotify.com/playlist/37i9dQZF1DX0FOF1IUWK1W' };
    tally = s.tally;
  } else {
    if (!/^[\w-]{1,64}$/.test(cid) || !/^[\w-]{1,64}$/.test(mid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da TV.');
    try {
      const snap = await getDoc(doc(firebase().db, 'companies', cid, 'musicVotes', mid));
      if (!snap.exists()) return closed('Esta votação não existe mais.');
      mv = snap.data();
      const t = await getDoc(doc(firebase().db, 'companies', cid, 'musicTallies', mid));
      tally = t.exists() ? t.data() : {};
    } catch {
      return closed('Não foi possível abrir a votação. Confira a internet e tente de novo.');
    }
    signInAnonymously(firebase().auth).catch(() => {});
    setInterval(refresh, 15_000);
  }
  $('[data-store]').textContent = mv.companyName || 'Playlist';
  document.title = `${mv.title || 'Vote na música'} | ${mv.companyName || 'Vértice'}`;
  if (mv.title) $('[data-title]').textContent = mv.title;
  if (mv.url) { const s = $('[data-spotify]'); s.href = mv.url; s.hidden = false; }
  if (mv.open === false) return closed();
  render();
}

async function send(vote, errorEl) {
  busy = true;
  render();
  errorEl.hidden = true;
  try {
    if (!demo) {
      const { auth, db } = firebase();
      const user = auth.currentUser || (await signInAnonymously(auth)).user;
      const round = Number(mv.round) || 0;
      const b = writeBatch(db);
      const key = vote.mode === 'duel' ? 'd' : vote.track;
      b.set(doc(db, 'companies', cid, 'musicVotes', mid, 'votes', musicVoteId(round, key, user.uid)),
        vote.mode === 'duel' ? { track: vote.track, at: serverTimestamp() } : { track: vote.track, dir: vote.dir, at: serverTimestamp() });
      b.update(doc(db, 'companies', cid, 'musicTallies', mid), vote.mode === 'duel'
        ? { [`duel.${vote.track}`]: increment(1), total: increment(1), last: 'd' }
        : { [`score.${vote.track}`]: increment(vote.dir), total: increment(1), last: String(vote.track) });
      await b.commit();
    }
    tally = tallyAfter(tally, vote);
    if (vote.mode === 'duel') remember({ duel: vote.track });
    else remember({ rank: { ...(mine().rank || {}), [vote.track]: vote.dir } });
    busy = false;
    render();
    refresh();
  } catch (err) {
    busy = false;
    errorEl.textContent = err.code === 'permission-denied' ? 'Seu voto não entrou: você já votou nesta música ou a votação mudou. Atualize a página.' : 'Não foi possível votar. Confira a internet e tente de novo.';
    errorEl.hidden = false;
    render();
  }
}
const voteRank = (track, dir) => send({ mode: 'rank', track, dir }, $('[data-error]'));
const voteDuel = (track) => send({ mode: 'duel', track }, $('[data-duel-error]'));

load();
