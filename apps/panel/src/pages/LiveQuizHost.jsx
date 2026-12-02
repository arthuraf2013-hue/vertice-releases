// Quem apresenta o quiz ao vivo: coloca o jogo na TV, vê quem entrou e comanda a partida.
// Esta tela calcula os pontos (com o gabarito, que só a equipe lê) e grava o estado que a TV e os
// celulares acompanham. Precisa ficar aberta enquanto o jogo roda.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  scoreRound, withRanks, questionClock, playerId, LIVEQUIZ_CHOICES, LIVEQUIZ_LIMITS,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useDoc } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { Modal, Button, Chip, Toggle, Loading, useToast, PillGroup } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const PIN_MS = 3 * 60 * 60_000; // o quiz fica na TV por até 3 horas (ou até tirar)

export function LiveQuizHost({ media, onClose }) {
  const { base, companyId } = useSession();
  const toast = useToast();
  const id = media.id;
  const cfg = media.app?.config || {};
  const quiz = useDoc(`${base}/liveQuizzes/${id}`);
  const key = useDoc(`${base}/liveQuizKeys/${id}`);
  const st = quiz?.state || {};
  const round = Number(st.round) || 0;
  const players = useCol(`${base}/liveQuizzes/${id}/players`, { where: [['round', '==', round]] }) || [];
  const answers = useCol(`${base}/liveQuizzes/${id}/answers`, { where: [['round', '==', round]] }) || [];
  const screens = useCol(`${base}/screens`) || [];
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState('');
  const [tv, setTv] = useState([]);
  const started = useRef({}); // hora local em que esta tela mandou começar cada pergunta
  const acted = useRef('');

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  useEffect(() => { if (!tv.length && screens.length) setTv(screens.filter((s) => s.pin?.mediaId === id).map((s) => s.id)); }, [screens.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const questions = quiz?.questions || [];
  const q = questions[st.q] || null;
  const n = questions.length;
  const sec = Number(st.sec) || Number(quiz?.timeSec) || 20;
  const thisQ = answers.filter((a) => Number(a.q) === Number(st.q));
  const localStart = started.current[`${round}:${st.q}`];
  const clock = questionClock({ ...st, startedAt: localStart || st.startedAt }, now);
  const onTv = screens.filter((s) => s.pin?.mediaId === id && Number(s.pin.until) > now);
  const auto = cfg.autoNext !== false;
  const revealSec = Number(cfg.revealSec) || 7;

  /** Grava o estado da partida (sempre o objeto inteiro). */
  const setState = (patch) => api.update(`${base}/liveQuizzes/${id}`, { state: { ...stateOut(st), ...patch }, updatedAt: api.NOW });

  const ask = async (qi) => {
    started.current[`${round}:${qi}`] = Date.now();
    await setState({ phase: 'question', q: qi, sec, startedAt: api.NOW, starts: { ...(st.starts || {}), [qi]: api.NOW }, correct: null, counts: [] });
  };

  const reveal = async () => {
    const correct = key?.correct || [];
    const r = scoreRound({ players, answers, correct, starts: st.starts || {}, timeSec: sec, upTo: Number(st.q), options: q?.options.length || 4 });
    const ranked = withRanks(r.rows);
    const top = ranked.slice(0, LIVEQUIZ_LIMITS.top).map((x) => ({ name: x.name, score: x.score }));
    await setState({ phase: 'reveal', correct: correct[st.q] ?? null, counts: r.counts, top });
    // Placar de cada um (o celular lê o seu): em lotes.
    const ops = ranked.map((x) => ({ op: 'set', path: `${base}/liveQuizzes/${id}/scores/${x.pid}`, data: { score: x.score, rank: x.rank, correct: x.correct, last: x.last || { right: false, points: 0 }, round } }));
    for (let i = 0; i < ops.length; i += 400) await api.batch(ops.slice(i, i + 400));
  };

  const next = async () => (Number(st.q) + 1 < n ? ask(Number(st.q) + 1) : setState({ phase: 'podium' }));

  const run = (name, fn) => async () => {
    setBusy(name);
    try { await fn(); } catch (e) { toast(e.message || 'Não deu certo agora.', 'offline'); } finally { setBusy(''); }
  };

  // Ritmo automático: acabou o tempo (ou todos responderam) → resposta; depois de alguns segundos → próxima.
  useEffect(() => {
    if (!auto || !quiz || busy) return;
    const k = `${round}:${st.q}:${st.phase}`;
    if (acted.current === k) return;
    if (st.phase === 'question') {
      const all = players.length > 0 && thisQ.length >= players.length;
      const graceOver = localStart ? now > localStart + sec * 1000 + 1500 : clock.over;
      if (all || graceOver) { acted.current = k; run('reveal', reveal)(); }
    } else if (st.phase === 'reveal') {
      const since = (started.current[`r:${k}`] ||= now);
      if (now - since > revealSec * 1000) { acted.current = k; run('next', next)(); }
    }
  }, [now, st.phase, st.q, round, players.length, thisQ.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const newGame = run('new', async () => {
    acted.current = '';
    await setState({ round: round + 1, phase: 'lobby', q: 0, sec, correct: null, counts: [], top: [], starts: {}, startedAt: null });
  });

  const toTv = run('tv', async () => {
    const ids = tv;
    if (!ids.length) throw new Error('Escolha pelo menos uma tela.');
    await api.batch(ids.map((sid) => ({ op: 'update', path: `${base}/screens/${sid}`, data: { pin: { mediaId: id, until: Date.now() + PIN_MS } } })));
    await rebuildManifests(companyId, ids);
    toast(`O quiz está na ${ids.length === 1 ? 'TV' : `${ids.length} TVs`} agora. Elas voltam à programação quando você tirar (ou em 3 horas).`);
  });
  const offTv = run('off', async () => {
    const ids = onTv.map((s) => s.id);
    await api.batch(ids.map((sid) => ({ op: 'update', path: `${base}/screens/${sid}`, data: { pin: null } })));
    await rebuildManifests(companyId, ids);
    toast('As TVs voltaram à programação.');
  });

  const ranking = useMemo(() => withRanks(scoreRound({
    players, answers, correct: key?.correct || [], starts: st.starts || {}, timeSec: sec, upTo: st.phase === 'question' ? Number(st.q) - 1 : Number(st.q),
  }).rows), [players, answers, key, st.q, st.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (quiz === undefined || key === undefined) return <Modal open onClose={onClose} title={media.name} width={980}><Loading /></Modal>;
  if (!quiz) return <Modal open onClose={onClose} title={media.name}><p className="vx-help">Este quiz não foi salvo ainda. Abra Configurar e salve.</p></Modal>;

  const phase = st.phase || 'lobby';
  const label = { lobby: 'Sala de espera', question: `Pergunta ${Number(st.q) + 1} de ${n}`, reveal: `Resposta ${Number(st.q) + 1} de ${n}`, podium: 'Pódio' }[phase];

  return (
    <Modal open onClose={onClose} width={1000} icon="question" title={`Apresentar: ${quiz.title}`}
      subtitle="Deixe esta tela aberta: ela comanda a TV e os celulares. Dá para usar no celular."
      footer={(
        <>
          <Button onClick={onClose}>Fechar</Button>
          {phase !== 'lobby' && <Button icon="sync" loading={busy === 'new'} onClick={newGame}>Nova partida</Button>}
          {phase === 'lobby' && <Button variant="primary" icon="play" disabled={!players.length || !n} loading={busy === 'ask'} onClick={run('ask', () => ask(0))}>Começar ({players.length} {players.length === 1 ? 'jogador' : 'jogadores'})</Button>}
          {phase === 'question' && <Button variant="primary" icon="eye" loading={busy === 'reveal'} onClick={run('reveal', reveal)}>Mostrar resposta</Button>}
          {phase === 'reveal' && <Button variant="primary" icon="arrowRight" loading={busy === 'next'} onClick={run('next', next)}>{Number(st.q) + 1 < n ? 'Próxima pergunta' : 'Ver o pódio'}</Button>}
          {phase === 'podium' && <Button variant="primary" icon="sync" loading={busy === 'new'} onClick={newGame}>Jogar de novo</Button>}
        </>
      )}>
      <div className="vx-lqh">
        <section className="vx-lqh-tv">
          <div className="vx-lqh-row">
            <Chip tone={onTv.length ? 'online' : undefined}>{onTv.length ? `Na TV: ${onTv.map((s) => s.name).join(', ')}` : 'Fora da TV'}</Chip>
            <Toggle label="Aberto para entrar" checked={quiz.open !== false} onChange={(v) => api.update(`${base}/liveQuizzes/${id}`, { open: v, updatedAt: api.NOW })} />
          </div>
          <PillGroup label="Telas do jogo" value={tv} onChange={setTv} options={screens.map((s) => ({ value: s.id, label: s.name }))} />
          <div className="vx-lqh-row">
            <Button icon="monitor" loading={busy === 'tv'} onClick={toTv}>Colocar na TV agora</Button>
            {onTv.length > 0 && <Button variant="ghost" loading={busy === 'off'} onClick={offTv}>Tirar da TV</Button>}
            {cfg.link && <a className="vx-link" href={cfg.link} target="_blank" rel="noreferrer">Abrir a página do jogador</a>}
          </div>
        </section>

        <section className="vx-lqh-stage">
          <div className="vx-lqh-row">
            <b className="vx-lqh-phase">{label}</b>
            {phase === 'question' && <span className="vx-lqh-clock">{clock.left}s</span>}
            <span className="vx-faint">{phase === 'question' ? `${thisQ.length} de ${players.length} responderam` : `${players.length} ${players.length === 1 ? 'jogador' : 'jogadores'}`}{auto ? ' · avança sozinho' : ''}</span>
          </div>
          {(phase === 'question' || phase === 'reveal') && q && (
            <>
              <div className="vx-lqh-qrow">
                {q.image && <img className="vx-lqh-img" src={q.image} alt="" />}
                <p className="vx-lqh-q">{q.q}</p>
              </div>
              <div className="vx-lqh-opts">
                {q.options.map((o, i) => {
                  const right = (key?.correct || [])[st.q] === i;
                  return (
                    <div key={i} className={`vx-lqh-opt ${right ? 'is-right' : ''}`} style={{ '--c': LIVEQUIZ_CHOICES[i].color }}>
                      <span>{LIVEQUIZ_CHOICES[i].label}</span>{o}
                      {phase === 'reveal' && <b>{(st.counts || [])[i] || 0}</b>}
                      {right && <Icon name="check" />}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {phase === 'lobby' && (
            <div className="vx-lqh-names">
              {players.length ? players.map((p) => <span key={p.id}>{p.name}</span>) : <p className="vx-help">Ninguém entrou ainda. Coloque o quiz na TV: o QR aparece grande na sala de espera.</p>}
            </div>
          )}
          {(phase === 'reveal' || phase === 'podium' || phase === 'question') && ranking.length > 0 && (
            <ol className="vx-lqh-rank">
              {ranking.slice(0, phase === 'podium' ? 10 : 5).map((r) => <li key={r.pid}><b>{r.rank}º</b>{r.name}<span>{r.score} pts · {r.correct} {r.correct === 1 ? 'acerto' : 'acertos'}</span></li>)}
            </ol>
          )}
        </section>
      </div>
    </Modal>
  );
}

/** Estado lido (com horas em ms) → o que regravar sem estragar as horas do servidor. */
function stateOut(st = {}) {
  const { startedAt, starts, ...rest } = st;
  return { ...rest, startedAt: startedAt ? new Date(startedAt) : null, starts: Object.fromEntries(Object.entries(starts || {}).map(([k, v]) => [k, v ? new Date(v) : null])) };
}

export const _test = { stateOut, playerId };
