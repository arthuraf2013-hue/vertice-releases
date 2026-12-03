// Página do jogador do quiz ao vivo: /quiz?e={empresa}&q={quiz}
// Entra com o primeiro nome (Firebase anônimo), escuta a partida e responde uma vez por pergunta.
// As regras do Firestore conferem o tempo (hora do servidor) e que a pergunta é a atual; os pontos
// quem calcula é o apresentador, que grava o placar de cada um em scores/{rodada_uid}.
import './comentar.css';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { LIVEQUIZ_CHOICES, playerId, answerId, playerName, questionClock } from '@vertice/shared/livequiz';

const env = import.meta.env;
const config = { apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID };
const params = new URLSearchParams(location.search);
const cid = params.get('e') || '';
const qid = params.get('q') || '';
const demo = params.has('demo') || !config.apiKey;
const $ = (s) => document.querySelector(s);
const show = (name) => document.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== name; });
const SHAPES = {
  triangle: '<path d="M12 3 22 20H2z"/>', diamond: '<path d="M12 2 22 12 12 22 2 12z"/>',
  circle: '<circle cx="12" cy="12" r="10"/>', square: '<rect x="3" y="3" width="18" height="18" rx="2"/>',
};

let fb = null;
let quiz = null;
let uid = '';
let tick = null;
let shownKey = '';
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch { /* aba anônima */ } return null; };
const joinKey = (round) => `vx-lq:${cid}:${qid}:${round}`;
const pickKey = (round, q) => `vx-lq:${cid}:${qid}:${round}:${q}`;
const firebase = () => {
  if (!fb) { const app = initializeApp(config); fb = { auth: getAuth(app), db: getFirestore(app) }; }
  return fb;
};
const qdoc = (...rest) => doc(firebase().db, 'companies', cid, 'liveQuizzes', qid, ...rest);
const ms = (v) => (v?.toMillis ? v.toMillis() : Number(v) || 0);

function fail(msg) {
  const e = $('[data-error]');
  e.textContent = msg;
  e.hidden = !msg;
}

/** Desenha a tela certa para o estado da partida (sem redesenhar à toa). */
function render() {
  if (!quiz) return;
  const st = quiz.state || {};
  const round = Number(st.round) || 0;
  const me = store(joinKey(round));
  $('[data-store]').textContent = quiz.companyName || 'Quiz ao vivo';
  $('[data-title]').textContent = quiz.title || 'Quiz ao vivo';
  if (quiz.open === false) { show('closed'); return; }
  if (!me) { if (shownKey !== `join:${round}`) { shownKey = `join:${round}`; show('join'); } return; }
  const phase = st.phase || 'lobby';
  const key = `${phase}:${round}:${st.q}`;
  if (phase === 'lobby') {
    $('[data-wait-title]').textContent = `Você está dentro, ${me}!`;
    $('[data-wait-text]').textContent = 'Olhe para a TV. O jogo começa quando o apresentador mandar.';
    show('wait');
  } else if (phase === 'question') {
    const picked = store(pickKey(round, st.q));
    if (picked != null) show('sent');
    else if (shownKey !== key) drawQuestion(st);
  } else if (phase === 'reveal' || phase === 'podium') {
    if (shownKey !== key) drawResult(st, round, phase);
  }
  shownKey = key;
}

function drawQuestion(st) {
  const q = quiz.questions?.[st.q];
  if (!q) return;
  $('[data-qn]').textContent = `Pergunta ${Number(st.q) + 1} de ${quiz.questions.length}`;
  $('[data-q]').textContent = q.q;
  const img = $('[data-img]');
  img.hidden = !q.image;
  if (q.image) img.src = q.image; else img.removeAttribute('src');
  const box = $('[data-opts]');
  box.className = `lq-opts n${q.options.length}`;
  box.replaceChildren(...q.options.map((o, i) => {
    const ch = LIVEQUIZ_CHOICES[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lq-opt';
    b.style.background = ch.color;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${SHAPES[ch.shape]}</svg>`;
    const t = document.createElement('span');
    t.textContent = o;
    b.append(t);
    b.addEventListener('click', () => answer(st, i));
    return b;
  }));
  show('answer');
  clearInterval(tick);
  const draw = () => {
    const c = questionClock({ ...st, startedAt: ms(st.startedAt) }, Date.now());
    $('[data-left]').textContent = `${c.left}s`;
    $('[data-bar]').style.width = `${100 - c.progress * 100}%`;
    if (c.over) clearInterval(tick);
  };
  draw();
  tick = setInterval(draw, 250);
}

async function answer(st, option) {
  const round = Number(st.round) || 0;
  store(pickKey(round, st.q), option);
  show('sent');
  if (demo) return;
  try {
    await setDoc(qdoc('answers', answerId(round, st.q, uid)), { option, q: Number(st.q), round, at: serverTimestamp() });
  } catch {
    store(pickKey(round, st.q), -1);
    $('[data-res-icon]').textContent = '⌛';
    $('[data-res-title]').textContent = 'O tempo acabou';
    $('[data-res-pts]').textContent = '';
    $('[data-res-rank]').textContent = 'Sua resposta chegou depois do fim. Na próxima, vai!';
    show('result');
  }
}

async function drawResult(st, round, phase) {
  clearInterval(tick);
  const picked = store(pickKey(round, st.q));
  const right = picked != null && picked >= 0 && Number(picked) === Number(st.correct);
  const card = $('.lq-result');
  let score = null;
  if (!demo) {
    try { const s = await getDoc(qdoc('scores', playerId(round, uid))); score = s.exists() ? s.data() : null; } catch { /* sem placar ainda */ }
  } else score = { score: 2350, rank: 3, last: { points: right ? 870 : 0 } };
  if (phase === 'podium') {
    card.className = 'cm-card cm-done lq-result';
    $('[data-res-icon]').textContent = score?.rank === 1 ? '🏆' : score?.rank <= 3 ? '🥇' : '🎉';
    $('[data-res-title]').textContent = score?.rank ? `Você ficou em ${score.rank}º lugar` : 'Fim de jogo';
    $('[data-res-pts]').textContent = score ? `${score.score} pontos` : '';
    $('[data-res-rank]').textContent = 'Obrigado por jogar! O pódio está na TV.';
  } else {
    card.className = `cm-card cm-done lq-result ${picked == null ? '' : right ? 'is-right' : 'is-wrong'}`;
    $('[data-res-icon]').textContent = picked == null ? '😶' : right ? '✅' : '❌';
    $('[data-res-title]').textContent = picked == null ? 'Você não respondeu' : right ? 'Acertou!' : 'Errou';
    const opt = quiz.questions?.[st.q]?.options?.[st.correct];
    $('[data-res-pts]').textContent = right && score?.last ? `+${score.last.points}` : '';
    $('[data-res-rank]').textContent = `${right ? '' : opt ? `A certa era: ${opt}. ` : ''}${score?.rank ? `Você está em ${score.rank}º, com ${score.score} pontos.` : ''}`;
  }
  show('result');
}

async function join() {
  const name = playerName($('[data-name]').value);
  if (!name) return fail('Escreva o seu nome.');
  fail('');
  const btn = $('[data-join]');
  btn.disabled = true;
  const round = Number(quiz.state?.round) || 0;
  try {
    if (!demo) await setDoc(qdoc('players', playerId(round, uid)), { name, round, at: serverTimestamp() });
    store(joinKey(round), name);
    shownKey = '';
    render();
  } catch {
    fail('Não deu para entrar agora. Confira a internet e tente de novo.');
  } finally {
    btn.disabled = false;
  }
}

async function start() {
  $('[data-join]').addEventListener('click', join);
  $('[data-name]').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  if (demo) {
    const now = Date.now();
    quiz = {
      title: 'Quiz da Padaria', companyName: 'Padaria Boa Massa', open: true,
      questions: [{ q: 'Qual é o maior planeta do Sistema Solar?', options: ['Saturno', 'Júpiter', 'Netuno', 'Terra'] }],
      state: { round: 1, phase: params.get('demo') || 'lobby', q: 0, sec: 20, startedAt: now - 4000, correct: 1 },
    };
    if (params.get('demo') && params.get('demo') !== 'join') store(joinKey(1), 'Mariana');
    render();
    return;
  }
  if (!cid || !qid) { $('[data-closed-text]').textContent = 'Link incompleto. Aponte a câmera para o QR da TV de novo.'; show('closed'); return; }
  try {
    const cred = await signInAnonymously(firebase().auth);
    uid = cred.user.uid;
  } catch {
    $('[data-closed-text]').textContent = 'Não deu para conectar. Confira a internet e recarregue.';
    show('closed');
    return;
  }
  onSnapshot(qdoc(), (s) => {
    if (!s.exists()) { $('[data-closed-text]').textContent = 'Este quiz não existe mais.'; show('closed'); return; }
    quiz = s.data();
    render();
  }, () => { $('[data-closed-text]').textContent = 'Este quiz não está disponível.'; show('closed'); });
}

start();
