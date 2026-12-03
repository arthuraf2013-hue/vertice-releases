/**
 * Quiz ao vivo: o público entra pelo QR, responde no celular e a TV mostra a pergunta, o tempo, quem
 * está jogando, quantos já responderam e o ranking. Quem apresenta (painel) comanda a partida e
 * calcula os pontos; o gabarito fica num documento só da equipe, nunca no que o celular lê.
 *
 * Firestore (companies/{empresa}/…):
 *   liveQuizzes/{id}                 título, perguntas sem gabarito, tempo, estado da partida (público)
 *   liveQuizKeys/{id}                { correct: [índices] } (só a equipe)
 *   liveQuizzes/{id}/players/{r_uid} { name, round, at }
 *   liveQuizzes/{id}/answers/{r_q_uid} { option, q, round, at }  (at = hora do servidor)
 *   liveQuizzes/{id}/scores/{r_uid}  { score, rank, correct, last } (o celular lê o seu)
 */
import { parseQuiz, QUIZ_BANK } from './more.js';

export const LIVEQUIZ_LIMITS = { questions: 30, question: 120, option: 40, name: 20, top: 10 };
export const LIVEQUIZ_TIMES = [10, 15, 20, 30, 45];
export const LIVEQUIZ_PHASES = ['lobby', 'question', 'reveal', 'podium'];
/** Cores e formas das alternativas (iguais na TV e no celular, para quem não lê rápido). */
export const LIVEQUIZ_CHOICES = [
  { color: '#E2453C', shape: 'triangle', label: 'A' },
  { color: '#2F6FE4', shape: 'diamond', label: 'B' },
  { color: '#E3A72F', shape: 'circle', label: 'C' },
  { color: '#2E9E5B', shape: 'square', label: 'D' },
];

export const LIVEQUIZ_DEFAULTS = {
  title: 'Quiz ao vivo', list: '', timeSec: 20, autoNext: true, revealSec: 7, shuffle: true,
  quizId: '', link: '', theme: 'brand',
};

const seedOf = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

/**
 * Perguntas do texto ("pergunta | certa | errada…", uma por linha) → { q, options, correct }.
 * Com `shuffle`, as alternativas trocam de lugar (fixo para o mesmo texto, para o gabarito bater).
 */
export function liveQuestions(list = '', { shuffle = true, images = null } = {}) {
  return parseQuiz(list).slice(0, LIVEQUIZ_LIMITS.questions).map(([q, right, ...wrong]) => {
    const all = [right, ...wrong].slice(0, 4).map((o) => o.slice(0, LIVEQUIZ_LIMITS.option));
    const options = shuffle ? [...all].sort((a, b) => seedOf(`${q}:${a}`) - seedOf(`${q}:${b}`)) : all;
    const image = images?.[quizImageKey(q)] || null;
    return { q: q.slice(0, LIVEQUIZ_LIMITS.question), options, correct: options.indexOf(all[0]), ...(image ? { image } : {}) };
  });
}

/**
 * Chave da imagem de uma pergunta: o próprio texto (sem espaços sobrando e sem maiúsculas), para a
 * imagem seguir a pergunta mesmo se a ordem mudar. Mudou o texto, escolha a imagem de novo.
 */
export const quizImageKey = (q = '') => String(q).trim().replace(/\s+/g, ' ').toLowerCase().slice(0, LIVEQUIZ_LIMITS.question);

/** Imagens que ainda valem (só das perguntas que existem no texto). */
export function liveImages(list = '', images = {}) {
  const keys = new Set(parseQuiz(list).map(([q]) => quizImageKey(q)));
  return Object.fromEntries(Object.entries(images || {}).filter(([k, v]) => keys.has(k) && v));
}

/** O que vai para o documento público: sem a resposta certa. */
export const publicQuestions = (qs) => qs.map(({ q, options, image }) => ({ q, options, ...(image ? { image } : {}) }));

/** N perguntas do banco do Vértice, no formato do texto (para completar ou começar). */
export function bankLines(n = 10, seed = Date.now()) {
  return [...QUIZ_BANK].sort((a, b) => seedOf(`${seed}:${a[0]}`) - seedOf(`${seed}:${b[0]}`)).slice(0, n).map((p) => p.join(' | '));
}

export const quizLink = (base, companyId, quizId) => (base && companyId && quizId
  ? `${String(base).replace(/\/$/, '')}/quiz?e=${encodeURIComponent(companyId)}&q=${encodeURIComponent(quizId)}` : '');
export const playerId = (round, uid) => `${Number(round) || 0}_${uid}`;
export const answerId = (round, q, uid) => `${Number(round) || 0}_${Number(q) || 0}_${uid}`;
/** Nome que aparece na TV: só o primeiro nome, sem símbolos estranhos. */
export function playerName(s = '') {
  const t = String(s).replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim();
  return t.split(' ')[0].slice(0, LIVEQUIZ_LIMITS.name);
}

/** Pontos de uma resposta: certa vale de 1000 (na hora) a 500 (no fim do tempo); errada, 0. */
export function answerPoints({ right, elapsedMs, timeSec }) {
  if (!right) return 0;
  const f = Math.max(0, Math.min(1, (Number(elapsedMs) || 0) / ((Number(timeSec) || 20) * 1000)));
  return Math.round(1000 * (1 - f / 2));
}

/**
 * Placar da rodada até a pergunta `upTo` (inclusive).
 * @param p.players [{ id: 'r_uid', name }]   @param p.answers [{ id, option, q, at }]
 * @param p.correct [índice certo por pergunta]  @param p.starts { [q]: ms do início }  @param p.timeSec
 * @returns {{ rows: { pid, name, score, correct, last }[], counts: number[] }} rows em ordem de ranking
 */
export function scoreRound({ players = [], answers = [], correct = [], starts = {}, timeSec = 20, upTo = 0, options = 4 }) {
  const byPid = new Map(players.map((p) => [p.id, { pid: p.id, name: p.name, score: 0, correct: 0, last: null }]));
  const counts = Array.from({ length: options }, () => 0);
  for (const a of answers) {
    const q = Number(a.q);
    if (q > upTo || !(q in starts)) continue;
    const pid = String(a.id).replace(/^(\d+)_(\d+)_/, '$1_');
    const row = byPid.get(pid);
    if (!row) continue;
    const right = Number(a.option) === Number(correct[q]);
    const pts = answerPoints({ right, elapsedMs: (Number(a.at) || 0) - starts[q], timeSec });
    row.score += pts;
    if (right) row.correct += 1;
    if (q === upTo) { row.last = { right, points: pts }; if (a.option >= 0 && a.option < counts.length) counts[a.option] += 1; }
  }
  const rows = [...byPid.values()].sort((a, b) => b.score - a.score || b.correct - a.correct || a.name.localeCompare(b.name));
  return { rows, counts };
}

/** Ranking com empates dividindo a posição (1º, 1º, 3º…). */
export function withRanks(rows) {
  let rank = 0;
  let prev = null;
  return rows.map((r, i) => {
    if (r.score !== prev) { rank = i + 1; prev = r.score; }
    return { ...r, rank };
  });
}

/** Tempo da pergunta na TV ou no celular: segundos que faltam e a fração passada. */
export function questionClock(state = {}, now = Date.now()) {
  const sec = Number(state.sec) || 20;
  const start = Number(state.startedAt) || 0;
  if (state.phase !== 'question' || !start) return { left: 0, progress: 1, over: true };
  const passed = Math.max(0, now - start) / 1000;
  return { left: Math.max(0, Math.ceil(sec - passed)), progress: Math.min(1, passed / sec), over: passed >= sec };
}

/** Partida de exemplo para as prévias (painel e TV em demonstração). */
export function sampleLiveQuiz(phase = 'question', now = Date.now()) {
  const full = liveQuestions(QUIZ_BANK.slice(0, 5).map((p) => p.join(' | ')).join('\n'));
  const questions = publicQuestions(full);
  const names = ['Mariana', 'João', 'Carla', 'Pedro', 'Bia', 'Rafa', 'Lucas', 'Ana', 'Davi', 'Júlia', 'Caio', 'Lia'];
  const top = names.slice(0, 8).map((name, i) => ({ name, score: 4200 - i * 430 - (i % 2) * 90 }));
  return {
    quiz: {
      title: 'Quiz ao vivo', questions, open: true,
      state: { round: 1, phase, q: 1, sec: 20, startedAt: now - 7_000, correct: phase === 'reveal' ? full[1].correct : null, counts: [2, 1, 0, 0].map((x, i) => (i === full[1].correct ? 9 : x)), top },
    },
    players: names.map((name, i) => ({ id: `1_u${i}`, name })),
    answered: phase === 'lobby' ? 0 : 8,
  };
}
