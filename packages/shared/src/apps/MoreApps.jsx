import { useEffect, useRef, useState } from 'react';
import { qrMatrix, qrPath } from '../qr.js';
import {
  LOTTERY_GAMES, prizeText, SIGNS, horoscopeOf, quizOfDay, quizStep, FITNESS_BACKS, fitnessOfDay, parseClasses, classesToday,
  roomStatus, TRIBUTE_TEMPLATES, powerBiUrl, powerBiPages, htmlDocument, audioKind,
  SAFETY_TEMPLATES, safetyDays, safetyRecord, safetyDigits, HIGHLIGHT_TEMPLATES, highlightPeriod,
} from '../more.js';
import { youtubeEmbedUrl, spotifyLink, spotifyTracks, SPOTIFY_TYPES } from '../apps.js';
import { HLS_CDN } from '../extras.js';
import { musicTracks, rankOrder, duelResult, splitTrack, MUSICVOTE_LIMITS } from '../musicvote.js';
import { useNow, Waiting } from './DataApps.jsx';

/**
 * Aplicativos do catálogo ampliado: loterias, horóscopo, quiz, cinema, agro, aniversariante,
 * aulas, fitness, sala de reunião, pesquisa, Power BI, HTML e rádio. Quadro fixo 1920×1080.
 */

const hhmm = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const money = (v, d = 2) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

function Qr({ text, size }) {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length + 8;
  return (
    <div className="vxa-qr-box" style={{ width: size, height: size }}>
      <svg viewBox={`-4 -4 ${n} ${n}`} width="100%" height="100%" shapeRendering="crispEdges" aria-label="QR Code">
        <rect x="-4" y="-4" width={n} height={n} fill="#fff" />
        <path d={qrPath(m)} fill="#0E1A2B" />
      </svg>
    </div>
  );
}

/** Índice do rodízio: muda a cada `everySec`, igual em todas as telas que estão no mesmo minuto. */
function useRotation(count, everySec, now) {
  const t = useNow(1000, now);
  if (!count) return 0;
  return Math.floor(t / 1000 / Math.max(2, everySec)) % count;
}

/* ---------------- Loterias ---------------- */

export function LotteryView({ c, d, status, now, portrait }) {
  const games = d?.games || [];
  const i = useRotation(games.length, Number(c.everySec) || 8, now);
  if (!games.length) return <Waiting title="Loterias CAIXA" status={status} />;
  const g = games[i];
  const many = g.numbers.length > 10;
  return (
    <div className="vxa-lot" style={{ '--lot': g.color }}>
      <header className="vxa-lot-head">
        <div>
          <div className="vxa-lot-name">{g.label}</div>
          <div className="vxa-lot-meta">Concurso {g.number} · {g.date}</div>
        </div>
        {g.accumulated ? <span className="vxa-lot-acc">Acumulou!</span> : g.winners != null && <span className="vxa-lot-acc is-won">{g.winners === 1 ? '1 ganhador' : `${g.winners} ganhadores`}</span>}
      </header>
      <div className={`vxa-lot-balls ${many ? 'is-many' : ''} ${portrait ? 'col' : ''}`}>
        {g.numbers.map((n) => <span key={n} className="vxa-lot-ball">{n}</span>)}
      </div>
      {g.second && (
        <div className="vxa-lot-second">
          <span>2º sorteio</span>
          {g.second.map((n) => <span key={n} className="vxa-lot-ball is-small">{n}</span>)}
        </div>
      )}
      {g.trevos && <div className="vxa-lot-extra">Trevos: {g.trevos.join(' e ')}</div>}
      {g.extra && <div className="vxa-lot-extra">{g.extra}</div>}
      {g.nextPrize > 0 && (
        <footer className="vxa-lot-next">
          <span>Próximo concurso{g.nextDate ? ` · ${g.nextDate}` : ''}</span>
          <b>{prizeText(g.nextPrize)}</b>
        </footer>
      )}
      {games.length > 1 && <div className="vxa-dots">{games.map((x, k) => <i key={x.key} className={k === i ? 'is-on' : ''} />)}</div>}
      <div className="vxa-lot-src">Fonte: CAIXA · Confira sempre o resultado oficial</div>
    </div>
  );
}

/* ---------------- Horóscopo ---------------- */

export function HoroscopeView({ c, now, portrait }) {
  const t = useNow(1000, now);
  const i = useRotation(SIGNS.length, Number(c.everySec) || 4, now);
  const h = horoscopeOf(SIGNS[i].key, new Date(t));
  return (
    <div className={`vxa-horo ${portrait ? 'col' : ''}`}>
      <div className="vxa-horo-sign">
        <span className="vxa-horo-symbol" aria-hidden>{h.symbol}</span>
        <div className="vxa-horo-name">{h.label}</div>
        <div className="vxa-muted vxa-horo-dates">{h.dates}</div>
      </div>
      <div className="vxa-horo-text">
        <div className="vxa-over">Horóscopo do dia</div>
        <p><b>Amor</b>{h.love}</p>
        <p><b>Trabalho</b>{h.work}</p>
        <p><b>Dica</b>{h.tip}</p>
        <div className="vxa-horo-luck">Cor: <b>{h.color}</b> · Número da sorte: <b>{h.number}</b></div>
      </div>
      <div className="vxa-dots">{SIGNS.map((s, k) => <i key={s.key} className={k === i ? 'is-on' : ''} />)}</div>
    </div>
  );
}

/* ---------------- Quiz ---------------- */

/** O quiz começa do zero quando entra na tela (cada exibição mostra a sequência do começo). */
function useElapsed(fixed) {
  const [start] = useState(() => Date.now());
  const t = useNow(250, fixed ? start + fixed * 1000 : undefined);
  return (t - start) / 1000;
}

export function QuizView({ c, now, portrait, demoElapsed }) {
  const day = useNow(60_000, now);
  const list = quizOfDay(c, new Date(day));
  const elapsed = useElapsed(demoElapsed);
  if (!list.length) return <Waiting title={c.title || 'Quiz do dia'} hint="Escreva perguntas ou ligue o banco de perguntas." status="error" />;
  const step = quizStep(elapsed, { thinkSec: Number(c.thinkSec) || 10, revealSec: Number(c.revealSec) || 5, count: list.length });
  const q = list[step.index];
  const letters = 'ABCDE';
  return (
    <div className={`vxa-quiz ${portrait ? 'col' : ''}`}>
      <header className="vxa-quiz-head">
        <span className="vxa-over">{c.title || 'Quiz do dia'}</span>
        <span className="vxa-quiz-count">{step.index + 1} de {list.length}</span>
      </header>
      <div className="vxa-quiz-q">{q.q}</div>
      <div className="vxa-quiz-opts">
        {q.options.map((o, k) => (
          <div key={o} className={`vxa-quiz-opt ${step.phase === 'reveal' ? (k === q.answer ? 'is-right' : 'is-off') : ''}`}>
            <b>{letters[k]}</b><span>{o}</span>
          </div>
        ))}
      </div>
      <footer className="vxa-quiz-foot">
        {step.phase === 'think' ? (
          <>
            <div className="vxa-quiz-bar"><div style={{ width: `${(1 - step.progress) * 100}%` }} /></div>
            <span className="vxa-quiz-left">{step.left}</span>
          </>
        ) : (
          <span className="vxa-quiz-answer">Resposta: {letters[q.answer]}) {q.options[q.answer]}</span>
        )}
      </footer>
    </div>
  );
}

/* ---------------- YouTube sem legendas ---------------- */

/**
 * Vídeo do YouTube sem legenda: além do cc_load_policy=0 no endereço (que o YouTube às vezes
 * ignora quando o vídeo tem legenda automática), manda pela API do player "desligar o módulo de
 * legendas" logo que ele carrega e de tempos em tempos (cada vídeo novo da playlist liga de novo).
 */
export function YouTubeFrame({ src, title = 'YouTube' }) {
  const ref = useRef(null);
  useEffect(() => {
    const send = () => {
      const w = ref.current?.contentWindow;
      if (!w) return;
      for (const m of ['captions', 'cc']) w.postMessage(JSON.stringify({ event: 'command', func: 'unloadModule', args: [m] }), '*');
      w.postMessage(JSON.stringify({ event: 'command', func: 'setOption', args: ['captions', 'track', {}] }), '*');
    };
    const quick = [1500, 3000, 5000, 8000].map((ms) => setTimeout(send, ms));
    const t = setInterval(send, 10_000);
    return () => { quick.forEach(clearTimeout); clearInterval(t); };
  }, [src]);
  return <iframe ref={ref} className="vxa-frame" src={src} title={title} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin"
    onLoad={() => setTimeout(() => ref.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'vx' }), '*'), 300)} />;
}

/* ---------------- Cinema ---------------- */

export function CinemaView({ c, now, preview }) {
  const movies = (c.movies || []).filter((m) => m.title && youtubeEmbedUrl(m.url));
  const i = useRotation(movies.length, Number(c.secPerMovie) || 60, now);
  if (!movies.length) return <div className="vxa-missing">Coloque pelo menos um filme com o link do trailer no YouTube.</div>;
  const m = movies[i];
  const src = youtubeEmbedUrl(m.url, { muted: c.muted !== false });
  return (
    <div className="vxa-cine">
      {preview ? <div className="vxa-cine-poster" /> : <YouTubeFrame key={m.url} src={src} title={m.title} />}
      <div className="vxa-cine-info">
        <span className="vxa-over">{c.title || 'Em cartaz'}</span>
        <div className="vxa-cine-title">{m.title}</div>
        <div className="vxa-cine-meta">
          {m.rating && <span className={`vxa-cine-rating r-${String(m.rating).toLowerCase()}`}>{m.rating}</span>}
          {m.genre && <span>{m.genre}</span>}
          {m.info && <span>{m.info}</span>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Agro ---------------- */

export function AgroView({ c, d, status, portrait }) {
  if (!d) return <Waiting title={c.title || 'Cotações do agro'} status={status} />;
  const rows = d.rows.slice(0, portrait ? 8 : 8);
  const date = rows[0]?.date;
  return (
    <div className="vxa-dx">
      <header className="vxa-dx-head">
        <div><div className="vxa-over">{date ? `Indicadores de ${date}` : 'Indicadores'}</div><div className="vxa-dx-title">{c.title || 'Cotações do agro'}</div></div>
      </header>
      <div className={`vxa-agro ${portrait ? 'col' : ''}`}>
        {rows.map((r) => (
          <div key={r.label} className="vxa-agro-card">
            <span className="vxa-agro-name">{r.label}</span>
            <b className="vxa-agro-price">{r.cents ? `${money(r.price)} ¢` : <><small>R$</small>{money(r.price)}</>}</b>
            <span className="vxa-muted">por {r.unit}{r.date !== date ? ` · ${r.date}` : ''}</span>
          </div>
        ))}
      </div>
      <div className="vxa-dx-foot vxa-muted">Fonte: {d.source}</div>
    </div>
  );
}

/* ---------------- Aniversariante do dia ---------------- */

export function TributeView({ c, image, portrait }) {
  const t = TRIBUTE_TEMPLATES[c.template] || TRIBUTE_TEMPLATES.confete;
  return (
    <div className={`vxa-trib vxa-trib-${c.template || 'confete'} ${portrait ? 'col' : ''}`} style={{ background: t.bg, color: t.fg, '--vxa-accent': t.accent }}>
      <Decor kind={c.template} color={t.accent} />
      <div className="vxa-trib-photo">
        {image ? <img src={image} alt="" /> : <span className="vxa-trib-initial">{String(c.name || '?').trim().charAt(0).toUpperCase()}</span>}
      </div>
      <div className="vxa-trib-text">
        <div className="vxa-over">Parabéns!</div>
        <div className="vxa-trib-name">{c.name || 'Nome do aniversariante'}</div>
        {c.role && <div className="vxa-trib-role">{c.role}</div>}
        <div className="vxa-trib-msg">{c.message}</div>
      </div>
    </div>
  );
}

/** Enfeites desenhados (sem imagem de banco): confete, balões, velas. */
function Decor({ kind, color }) {
  const dots = Array.from({ length: 36 }, (_, i) => ({ x: (i * 53) % 100, y: (i * 37) % 100, r: 6 + ((i * 7) % 10), o: 0.25 + ((i * 13) % 40) / 100 }));
  if (kind === 'baloes') {
    return (
      <svg className="vxa-trib-decor" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {[[120, 230, '#E53935'], [290, 150, color], [1760, 860, '#43A047'], [1640, 940, '#FDD835'], [1850, 760, color]].map(([x, y, f], i) => (
          <g key={i}><ellipse cx={x} cy={y} rx="70" ry="88" fill={f} opacity=".85" /><path d={`M${x} ${y + 88} q 20 120 -10 260`} stroke={f} strokeWidth="4" fill="none" opacity=".6" /></g>
        ))}
      </svg>
    );
  }
  return (
    <svg className="vxa-trib-decor" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      {dots.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.r / 20} fill={i % 3 ? color : '#E53935'} opacity={p.o} />)}
    </svg>
  );
}

/* ---------------- Agenda de aulas ---------------- */

export function ClassesView({ c, now, portrait }) {
  const t = useNow(30_000, now);
  const today = classesToday(parseClasses(c.list), new Date(t));
  const shown = today.filter((x) => x.status !== 'done');
  const list = (shown.length ? shown : today).slice(0, portrait ? 8 : 6);
  const label = { now: 'Agora', next: 'A seguir', later: '', done: 'Encerrada' };
  return (
    <div className="vxa-dx">
      <header className="vxa-dx-head">
        <div><div className="vxa-over">{new Date(t).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</div><div className="vxa-dx-title">{c.title || 'Aulas de hoje'}</div></div>
      </header>
      {list.length ? (
        <div className="vxa-classes">
          {list.map((x) => (
            <div key={`${x.start}${x.title}`} className={`vxa-class is-${x.status}`}>
              <span className="vxa-class-time">{x.start}<small>{x.end}</small></span>
              <div className="vxa-class-body">
                <b>{x.title}</b>
                <span className="vxa-muted">{[x.who, x.where].filter(Boolean).join(' · ')}</span>
              </div>
              {label[x.status] && <span className="vxa-dx-pill">{label[x.status]}</span>}
            </div>
          ))}
        </div>
      ) : <div className="vxa-center vxa-muted vxa-dx-wait">Sem aulas programadas para hoje.</div>}
    </div>
  );
}

/* ---------------- Fitness ---------------- */

export function FitnessView({ c, now, image }) {
  const t = useNow(1000, now);
  const list = fitnessOfDay(c, new Date(t));
  const i = useRotation(list.length, Number(c.everySec) || 8, now);
  const b = FITNESS_BACKS[c.back] || FITNESS_BACKS.iron;
  return (
    <div className={`vxa-fit vxa-fit-${c.back || 'iron'}`} style={{ background: b.bg, color: b.fg, '--vxa-accent': b.accent }}>
      {image ? <img className="vxa-fit-img" src={image} alt="" /> : <FitBack kind={c.back} color={b.accent} />}
      <div className="vxa-fit-shade" />
      <div key={i} className="vxa-fit-phrase">{list[i]}</div>
    </div>
  );
}

function FitBack({ kind, color }) {
  if (kind === 'track') {
    return (
      <svg className="vxa-fit-art" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {[0, 1, 2, 3, 4, 5].map((k) => <path key={k} d={`M-200 ${1100 - k * 70} Q 960 ${300 - k * 40} 2120 ${1100 - k * 70}`} stroke="#fff" strokeOpacity=".22" strokeWidth="10" fill="none" />)}
      </svg>
    );
  }
  if (kind === 'neon' || kind === 'sunrise') {
    return (
      <svg className="vxa-fit-art" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs><radialGradient id="fg" cx="50%" cy={kind === 'sunrise' ? '100%' : '30%'} r="70%"><stop offset="0" stopColor={color} stopOpacity=".55" /><stop offset="1" stopColor={color} stopOpacity="0" /></radialGradient></defs>
        <rect width="1920" height="1080" fill="url(#fg)" />
        {kind === 'neon' && [0, 1, 2].map((k) => <rect key={k} x={260 + k * 520} y="140" width="360" height="800" rx="180" fill="none" stroke={color} strokeOpacity=".35" strokeWidth="6" />)}
      </svg>
    );
  }
  // ferro e aço: anilhas e barra
  return (
    <svg className="vxa-fit-art" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect x="0" y="512" width="1920" height="56" fill="#fff" opacity=".07" />
      {[[120, 540, 330], [1800, 540, 330], [330, 540, 250], [1590, 540, 250]].map(([x, y, r], k) => (
        <g key={k} opacity=".12"><circle cx={x} cy={y} r={r} fill="none" stroke="#fff" strokeWidth="60" /><circle cx={x} cy={y} r="40" fill="#fff" /></g>
      ))}
      <rect x="0" y="0" width="1920" height="1080" fill={color} opacity=".06" />
    </svg>
  );
}

/* ---------------- Sala de reunião ---------------- */

export function RoomView({ c, d, status, now, portrait }) {
  const t = useNow(30_000, now);
  if (!d) return <Waiting title={c.name || 'Sala de reunião'} status={status} />;
  const r = roomStatus(d.events || [], t);
  return (
    <div className={`vxa-room ${r.busy ? 'is-busy' : 'is-free'} ${portrait ? 'col' : ''}`}>
      <section className="vxa-room-now">
        <div className="vxa-room-name">{c.name || 'Sala de reunião'}</div>
        <div className="vxa-room-state">{r.busy ? 'Ocupada' : 'Livre'}</div>
        {r.busy ? (
          <div className="vxa-room-cur"><b>{r.current.title || 'Reunião'}</b><span>até {hhmm(r.current.end || r.current.start + 3_600_000)}</span></div>
        ) : (
          <div className="vxa-room-cur"><span>{r.freeUntil ? `Livre até ${hhmm(r.freeUntil)}` : 'Livre pelo resto do dia'}</span></div>
        )}
      </section>
      <aside className="vxa-room-next">
        <div className="vxa-over">Próximas</div>
        {r.next.length ? r.next.map((e) => (
          <div key={`${e.start}${e.title}`} className="vxa-room-row"><b>{hhmm(e.start)}</b><span>{e.title || 'Reunião'}</span></div>
        )) : <div className="vxa-muted">Nada mais hoje.</div>}
      </aside>
    </div>
  );
}

/* ---------------- Pesquisa de satisfação ---------------- */

export function SurveyView({ c, portrait, now }) {
  const qs = (c.questions || []).filter((q) => q.text);
  const i = useRotation(qs.length, 6, now);
  return (
    <div className={`vxa-survey ${portrait ? 'col' : ''}`}>
      <div className="vxa-survey-text">
        <div className="vxa-over">{c.subtitle || 'Pesquisa rápida'}</div>
        <div className="vxa-survey-title">{c.title || 'Sua opinião importa'}</div>
        {qs.length > 0 && <div key={i} className="vxa-survey-q">“{qs[i].text}”</div>}
        <div className="vxa-survey-hint">Aponte a câmera do celular para o código e responda. É anônimo.</div>
      </div>
      {c.link && <Qr text={c.link} size={portrait ? 520 : 560} />}
    </div>
  );
}

/* ---------------- Power BI ---------------- */

export function PowerBiView({ c, now, preview }) {
  const pages = powerBiPages(c.pages);
  const i = useRotation(pages.length || 1, Number(c.everySec) || 30, now);
  const [n, setN] = useState(0);
  useEffect(() => {
    const min = Number(c.reloadMin) || 0;
    if (!min) return undefined;
    const id = setInterval(() => setN((x) => x + 1), min * 60_000);
    return () => clearInterval(id);
  }, [c.reloadMin]);
  const src = powerBiUrl(c.url, pages[i] || '');
  if (!src) return <div className="vxa-missing">Cole o link de "Publicar na Web" do Power BI (app.powerbi.com/view?r=…).</div>;
  if (preview) return <div className="vxa-missing">Relatório do Power BI{pages.length ? ` · ${pages.length} páginas em rodízio` : ''}. Ele abre na TV.</div>;
  return <iframe key={`${src}${n}`} className="vxa-frame" src={src} title="Power BI" allowFullScreen />;
}

/* ---------------- Código HTML ---------------- */

export function HtmlView({ c }) {
  const box = { left: `${Number(c.x) || 0}%`, top: `${Number(c.y) || 0}%`, width: `${Number(c.w) || 100}%`, height: `${Number(c.h) || 100}%` };
  return (
    <div className="vxa-html" style={{ background: c.bg || '#000' }}>
      <iframe className="vxa-html-frame" style={box} title="Código HTML" srcDoc={htmlDocument(c.code, c.bg)} sandbox="allow-scripts allow-popups" referrerPolicy="no-referrer" />
    </div>
  );
}

/* ---------------- Rádio ---------------- */

/** Toca um link de áudio (direto ou HLS). Usado pelo app e pelo som ambiente da tela. */
export function useAudio(url, { muted = false, volume = 1, enabled = true } = {}) {
  const [state, setState] = useState('idle');
  // Reconexão: rádio cai (internet, servidor da rádio) e volta sozinha, para tocar 24 h sem ninguém mexer.
  const [attempt, setAttempt] = useState(0);
  const fails = useRef(0);
  const ref = useRef(null);
  useEffect(() => {
    if (!enabled || !url || typeof Audio === 'undefined') return undefined;
    const kind = audioKind(url);
    if (!kind) { setState('error'); return undefined; }
    const el = new Audio();
    ref.current = el;
    el.volume = Math.max(0, Math.min(1, volume));
    el.muted = !!muted;
    el.preload = 'none';
    el.crossOrigin = 'anonymous';
    // Arquivo de música (mp3…): repete sem parar. Rádio ao vivo não termina; se terminar, reconecta.
    el.loop = kind === 'direct';
    let hls = null;
    let alive = true;
    let retryT = null;
    const retry = () => {
      if (!alive || retryT) return;
      const wait = Math.min(60_000, 5000 * 2 ** Math.min(4, fails.current));
      fails.current += 1;
      retryT = setTimeout(() => { if (alive) setAttempt((a) => a + 1); }, wait);
    };
    const play = () => el.play().then(() => alive && setState('playing')).catch(() => { if (alive) { setState('blocked'); retry(); } });
    el.addEventListener('error', () => { if (alive) { setState('error'); retry(); } });
    el.addEventListener('ended', () => { if (alive && !el.loop) retry(); });
    el.addEventListener('waiting', () => alive && setState('loading'));
    el.addEventListener('playing', () => { if (alive) { fails.current = 0; setState('playing'); } });
    // Travou sem avisar (o tempo não anda por 30 s): reconecta.
    let last = -1;
    let still = 0;
    const watch = setInterval(() => {
      if (el.paused && !el.ended) { still += 15; } else if (el.currentTime === last) { still += 15; } else { still = 0; }
      last = el.currentTime;
      if (still >= 30) { still = 0; retry(); }
    }, 15_000);
    setState('loading');
    if (kind === 'hls' && !el.canPlayType('application/vnd.apple.mpegurl')) {
      import(/* @vite-ignore */ HLS_CDN).then((m) => {
        if (!alive) return;
        const Hls = m.default || m;
        hls = new Hls();
        hls.on?.(Hls.Events?.ERROR, (_e, d) => { if (d?.fatal) retry(); });
        hls.loadSource(url);
        hls.attachMedia(el);
        play();
      }).catch(() => { if (alive) { setState('error'); retry(); } });
    } else {
      el.src = url;
      play();
    }
    return () => {
      alive = false; ref.current = null; clearTimeout(retryT); clearInterval(watch);
      el.pause(); el.removeAttribute('src'); el.load(); hls?.destroy?.();
    };
  }, [url, enabled, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Volume e mudo mudam sem recriar o áudio (som ambiente baixa quando entra um vídeo com som).
  useEffect(() => {
    if (!ref.current) return;
    ref.current.volume = Math.max(0, Math.min(1, volume));
    ref.current.muted = !!muted;
  }, [muted, volume]);
  return state;
}

export function RadioView({ c, image, preview }) {
  const state = useAudio(c.url, { enabled: !preview });
  return (
    <div className="vxa-radio">
      <div className="vxa-radio-logo">{image ? <img src={image} alt="" /> : <RadioIcon />}</div>
      <div className="vxa-radio-text">
        <span className="vxa-dx-pill is-live">AO VIVO</span>
        <div className="vxa-radio-name">{c.name || 'Rádio'}</div>
        {c.slogan && <div className="vxa-radio-slogan">{c.slogan}</div>}
        <div className={`vxa-eq ${state === 'playing' || preview ? 'is-on' : ''}`} aria-hidden>{Array.from({ length: 9 }, (_, k) => <i key={k} style={{ animationDelay: `${(k * 137) % 700}ms` }} />)}</div>
        {!preview && state === 'error' && <div className="vxa-muted vxa-radio-msg">Não conseguimos tocar a rádio agora. Tentamos de novo na próxima vez.</div>}
        {!preview && state === 'blocked' && <div className="vxa-muted vxa-radio-msg">O aparelho bloqueou o som automático. Toque na tela uma vez para liberar.</div>}
      </div>
    </div>
  );
}

function RadioIcon() {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="3" y="8" width="18" height="12" rx="2" /><path d="M7 8l10-5" /><circle cx="15.5" cy="14" r="3" /><path d="M6 12h4M6 15h4" />
    </svg>
  );
}

/* ---------------- Tocando agora (Soundtrack) ---------------- */

/** A música do ambiente: capa, nome e artista; com o QR do Pedido de música, se escolhido. */
export function NowPlayingView({ c, d, status, portrait }) {
  const now = d?.now || null;
  return (
    <div className={`vxa-sp vxa-np ${portrait ? 'col' : ''}`}>
      <div className="vxa-sp-art">
        <div className={`vxa-sp-disc ${now ? '' : 'is-still'}`} aria-hidden><i /></div>
        <div className="vxa-sp-cover">{now?.image ? <img src={now.image} alt="" /> : <div className="vxa-sp-cover-empty"><NoteIcon /></div>}</div>
      </div>
      <div className="vxa-sp-text">
        <div className="vxa-over">{(c.title || 'Tocando agora').toUpperCase()}</div>
        {now ? (
          <>
            <div className="vxa-sp-headline">{now.title}</div>
            {now.artist && <div className="vxa-sp-title">{now.artist}</div>}
            <div className={`vxa-eq is-on`} aria-hidden>{Array.from({ length: 9 }, (_, k) => <i key={k} style={{ animationDelay: `${(k * 137) % 700}ms` }} />)}</div>
          </>
        ) : (
          <div className="vxa-sp-title vxa-muted">{status === 'error' ? 'Sem conexão com a música agora.' : status === 'loading' ? 'Carregando…' : 'A música está pausada.'}</div>
        )}
        {c.requestLink && (
          <div className="vxa-sp-qr">
            <Qr text={c.requestLink} size={portrait ? 240 : 230} />
            <span>Quer ouvir outra? Aponte a câmera e peça a sua</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Playlist do Spotify ---------------- */

/**
 * A playlist da casa na tela, sem tocar: o Spotify é só para uso pessoal e não pode tocar em
 * estabelecimento comercial. A TV mostra capa, nome, faixas em destaque e o QR que abre a playlist
 * no celular do cliente. A capa vem do Spotify (oEmbed, guardada na configuração) ou de uma foto da
 * biblioteca; sem internet, aparece o disco desenhado.
 */
export function SpotifyView({ c, d, image, portrait }) {
  const link = spotifyLink(c.url);
  const tracks = spotifyTracks(c.tracks);
  const [broken, setBroken] = useState(false);
  const cover = image || (!broken && c.cover) || null;
  const kind = SPOTIFY_TYPES[link?.type] || 'Playlist';
  if (c.vote) return <SpotifyVoteView c={c} d={d} cover={cover} onBroken={() => setBroken(true)} portrait={portrait} kind={kind} />;
  return (
    <div className={`vxa-sp ${portrait ? 'col' : ''} ${tracks.length ? 'has-tracks' : ''}`}>
      <div className="vxa-sp-art">
        <div className="vxa-sp-disc" aria-hidden><i /></div>
        <div className="vxa-sp-cover">
          {cover ? <img src={cover} alt="" onError={() => setBroken(true)} /> : <div className="vxa-sp-cover-empty"><NoteIcon /></div>}
        </div>
      </div>
      <div className="vxa-sp-text">
        <div className="vxa-over">{kind.toUpperCase()} NO SPOTIFY</div>
        {c.headline && <div className="vxa-sp-headline">{c.headline}</div>}
        {c.title && <div className="vxa-sp-title">{c.title}</div>}
        {tracks.length > 0 && (
          <ol className="vxa-sp-tracks">
            {tracks.map((t, i) => <li key={i}><b>{String(i + 1).padStart(2, '0')}</b><span>{t}</span></li>)}
          </ol>
        )}
        {c.showQr !== false && link && (
          <div className="vxa-sp-qr">
            <Qr text={link.url} size={portrait ? 240 : 250} />
            <span>{c.subtitle || 'Aponte a câmera e siga no Spotify'}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Votação de músicas na TV: a ordem votada (subir e descer) ou o duelo da vez, ao vivo, com o QR
 * que abre a votação no celular. Sem dados ainda (prévia ou TV sem internet), mostra a lista do
 * painel sem votos.
 */
function SpotifyVoteView({ c, d, cover, onBroken, portrait, kind }) {
  const mv = d?.mv || null;
  const tally = d?.tally || {};
  const mode = mv?.mode || c.voteMode || 'rank';
  const list = mv?.tracks?.length ? mv.tracks : musicTracks(c.tracks);
  const open = mv ? mv.open !== false : true;
  const qr = c.showQr !== false && c.voteLink && open ? (
    <div className="vxa-sp-qr">
      <Qr text={c.voteLink} size={portrait ? 230 : 220} />
      <span>{mode === 'duel' ? 'Aponte a câmera e escolha a próxima' : 'Aponte a câmera e vote na ordem'}</span>
    </div>
  ) : null;
  const head = (
    <div className="vxa-spv-head">
      <div className="vxa-spv-cover">{cover ? <img src={cover} alt="" onError={onBroken} /> : <NoteIcon />}</div>
      <div>
        <div className="vxa-over">{kind.toUpperCase()} NO SPOTIFY · VOTAÇÃO</div>
        <div className="vxa-spv-title">{c.title || c.headline || 'A trilha da casa'}</div>
      </div>
    </div>
  );
  if (mode === 'duel') {
    const r = duelResult(list, mv?.duel || [0, 1], tally);
    const last = (mv?.history || []).slice(-1)[0];
    return (
      <div className={`vxa-sp vxa-spv ${portrait ? 'col' : ''}`}>
        <div className="vxa-spv-main">
          {head}
          <div className="vxa-spv-ask">{open ? 'Qual toca em seguida?' : 'Votação encerrada'}</div>
          {r ? (
            <div className="vxa-spv-duel">
              {[r.a, r.b].map((side, k) => (
                <div key={side.i} className={`vxa-spv-side ${r.leader === side.i ? 'is-lead' : ''}`}>
                  <i style={{ width: `${side.pct}%` }} />
                  <span className="vxa-spv-letter">{k ? 'B' : 'A'}</span>
                  <div><b>{side.title}</b><span>{side.artist}</span></div>
                  <em>{side.pct}%</em>
                </div>
              ))}
              <div className="vxa-spv-meta">{r.total} {r.total === 1 ? 'voto' : 'votos'}{last != null && list[last] ? ` · Última escolhida: ${splitTrack(list[last]).title}` : ''}</div>
            </div>
          ) : <div className="vxa-spv-meta">Coloque pelo menos duas músicas.</div>}
        </div>
        {qr}
      </div>
    );
  }
  const rows = rankOrder(list, tally).slice(0, portrait ? 11 : MUSICVOTE_LIMITS.shownRank);
  return (
    <div className={`vxa-sp vxa-spv ${portrait ? 'col' : ''}`}>
      <div className="vxa-spv-main">
        {head}
        <div className="vxa-spv-ask">{open ? 'A ordem quem decide é você' : 'Votação encerrada'}</div>
        <ol className="vxa-spv-rank">
          {rows.map((r) => (
            <li key={r.i} className={r.pos === 0 ? 'is-next' : ''}>
              <b>{String(r.pos + 1).padStart(2, '0')}</b>
              <div><strong>{r.title}</strong><span>{r.pos === 0 ? 'Próxima' : r.artist}</span></div>
              <em className={r.moved > 0 ? 'up' : r.moved < 0 ? 'down' : ''}>{r.moved > 0 ? `▲${r.moved}` : r.moved < 0 ? `▼${-r.moved}` : '•'}</em>
              <small>{r.score > 0 ? `+${r.score}` : r.score}</small>
            </li>
          ))}
        </ol>
      </div>
      {qr}
    </div>
  );
}

function NoteIcon() {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />
    </svg>
  );
}

/* ---------------- Dias sem acidente ---------------- */

/** Escudo de segurança (desenho próprio). */
function ShieldMark({ color, cross = '#fff' }) {
  return (
    <svg viewBox="0 0 100 116" className="vxa-sf-mark" aria-hidden>
      <path d="M50 4 L92 20 V56 C92 84 72 104 50 112 C28 104 8 84 8 56 V20 Z" fill={color} />
      <path d="M44 34 h12 v16 h16 v12 h-16 v16 h-12 v-16 h-16 v-12 h16 z" fill={cross} />
    </svg>
  );
}

export function SafetyView({ c, image, now, portrait }) {
  const t = useNow(60_000, now);
  const tpl = SAFETY_TEMPLATES[c.template] ? c.template : 'escudo';
  const T = SAFETY_TEMPLATES[tpl];
  const accent = tpl === 'institucional' && /^#[0-9a-f]{6}$/i.test(c.accent || '') ? c.accent : T.accent;
  const days = safetyDays(c.since, t);
  const record = safetyRecord(c, days);
  const pct = record ? Math.min(1, days / record) : 1;
  const digits = safetyDigits(days);
  const recDigits = safetyDigits(record);
  const isRecord = c.since && days >= record && days > 0;
  const title = c.title || 'Segurança do trabalho';
  const word = days === 1 ? 'dia sem acidente' : 'dias sem acidente';
  const style = { background: T.bg, color: T.fg, '--sf-accent': accent };
  const cls = `vxa-sf vxa-sf-${tpl} ${portrait ? 'col' : ''}`;
  const info = (
    <>
      {c.message && <div className="vxa-sf-msg">{c.message}</div>}
      {c.place && <div className="vxa-sf-place">{c.place}</div>}
    </>
  );

  if (tpl === 'alerta') {
    return (
      <div className={cls} style={style}>
        <div className="vxa-sf-zebra" />
        <div className="vxa-sf-body">
          <div className="vxa-sf-band"><ShieldMark color="#141414" cross="#FFC928" />{title}</div>
          <div className="vxa-sf-lead">Estamos há</div>
          <div className="vxa-sf-digits">{digits.map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="vxa-sf-word">{word}</div>
          <div className="vxa-sf-rec">{isRecord ? 'Novo recorde!' : <>Recorde: <b>{record}</b> {record === 1 ? 'dia' : 'dias'}</>}</div>
          {info}
        </div>
        <div className="vxa-sf-zebra" />
      </div>
    );
  }
  if (tpl === 'led') {
    return (
      <div className={cls} style={style}>
        <div className="vxa-sf-panel">
          <div className="vxa-sf-led-title">{title}</div>
          <div className="vxa-sf-leds">
            {digits.map((d, i) => <span key={i} className="vxa-sf-seg"><i>8</i><b>{d}</b></span>)}
          </div>
          <div className="vxa-sf-word">{word}</div>
          <div className="vxa-sf-led-rec">
            <span>Recorde</span>
            <span className="vxa-sf-leds vxa-sf-led-sm">{recDigits.map((d, i) => <span key={i} className="vxa-sf-seg"><i>8</i><b>{d}</b></span>)}</span>
            <span>{record === 1 ? 'dia' : 'dias'}</span>
          </div>
          <div className="vxa-sf-bar"><i style={{ width: `${pct * 100}%` }} /></div>
          {info}
        </div>
      </div>
    );
  }
  if (tpl === 'institucional') {
    return (
      <div className={cls} style={style}>
        <header className="vxa-sf-top">
          {image ? <img className="vxa-sf-logo" src={image} alt="" /> : <ShieldMark color={accent} />}
          <div className="vxa-sf-top-title">{title}</div>
        </header>
        <div className="vxa-sf-main">
          <div className="vxa-sf-num">{days}</div>
          <div className="vxa-sf-side">
            <div className="vxa-sf-word">{word}</div>
            <div className="vxa-sf-rec">{isRecord ? 'Novo recorde da empresa!' : <>Nosso recorde: <b>{record}</b> {record === 1 ? 'dia' : 'dias'}</>}</div>
            <div className="vxa-sf-bar"><i style={{ width: `${pct * 100}%` }} /></div>
            {info}
          </div>
        </div>
      </div>
    );
  }
  // Escudo: o número dentro de um anel que enche até o recorde.
  const R = 300;
  const L = 2 * Math.PI * R;
  return (
    <div className={cls} style={style}>
      <div className="vxa-sf-ring">
        <svg viewBox="0 0 700 700" aria-hidden>
          <circle cx="350" cy="350" r={R} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="34" />
          <circle cx="350" cy="350" r={R} fill="none" stroke={accent} strokeWidth="34" strokeLinecap="round" strokeDasharray={`${L * pct} ${L}`} transform="rotate(-90 350 350)" />
        </svg>
        <div className="vxa-sf-ring-in"><b>{days}</b><span>{days === 1 ? 'dia' : 'dias'}</span></div>
      </div>
      <div className="vxa-sf-text">
        <div className="vxa-sf-head"><ShieldMark color={accent} cross={T.bg} />{title}</div>
        <div className="vxa-sf-big">{days === 1 ? 'Dia' : 'Dias'} sem acidente</div>
        <div className="vxa-sf-rec">{isRecord ? 'Estamos no nosso recorde!' : <>Recorde: <b>{record}</b> {record === 1 ? 'dia' : 'dias'} · faltam {Math.max(0, record - days)}</>}</div>
        {info}
      </div>
    </div>
  );
}

/* ---------------- Destaque do mês ---------------- */

function Portrait({ image, name, className = '' }) {
  return (
    <div className={`vxa-hl-photo ${className}`}>
      {image ? <img src={image} alt="" /> : <span>{String(name || '?').trim().charAt(0).toUpperCase() || '?'}</span>}
    </div>
  );
}

export function HighlightView({ c, image, now, portrait }) {
  const tpl = HIGHLIGHT_TEMPLATES[c.template] ? c.template : 'holofote';
  const T = HIGHLIGHT_TEMPLATES[tpl];
  const name = c.name || 'Nome da pessoa';
  const title = c.title || 'Destaque do mês';
  const period = highlightPeriod(c, now || Date.now());
  const style = { background: T.bg, color: T.fg, '--hl-accent': T.accent };
  const cls = `vxa-hl vxa-hl-${tpl} ${portrait ? 'col' : ''}`;
  const text = (
    <div className="vxa-hl-text">
      <div className="vxa-hl-title">{title}</div>
      <div className="vxa-hl-name">{name}</div>
      {c.role && <div className="vxa-hl-role">{c.role}</div>}
      {c.reason && <div className="vxa-hl-reason">{c.reason}</div>}
      <div className="vxa-hl-period">{period}</div>
    </div>
  );
  if (tpl === 'capa') {
    return (
      <div className={cls} style={style}>
        {image ? <img className="vxa-hl-cover" src={image} alt="" /> : <div className="vxa-hl-cover vxa-hl-cover-empty"><span>{String(name).charAt(0).toUpperCase()}</span></div>}
        <div className="vxa-hl-shade" />
        <div className="vxa-hl-mast"><span>{title}</span><small>{period}</small></div>
        <div className="vxa-hl-coverlines">
          {c.role && <div className="vxa-hl-role">{c.role}</div>}
          <div className="vxa-hl-name">{name}</div>
          {c.reason && <div className="vxa-hl-reason">{c.reason}</div>}
        </div>
      </div>
    );
  }
  if (tpl === 'polaroid') {
    return (
      <div className={cls} style={style}>
        <div className="vxa-hl-pin-photo">
          <i className="vxa-hl-tape" />
          <Portrait image={image} name={name} />
          <div className="vxa-hl-caption">{name}</div>
        </div>
        <div className="vxa-hl-note">
          <i className="vxa-hl-pin" />
          {text}
        </div>
      </div>
    );
  }
  if (tpl === 'placa') {
    return (
      <div className={cls} style={style}>
        <div className="vxa-hl-board">
          <Portrait image={image} name={name} />
          <div className="vxa-hl-plate">{text}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={cls} style={style}>
      <svg className="vxa-hl-beam" viewBox="0 0 1920 1080" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id="vxa-hl-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient></defs>
        <polygon points="760,0 1160,0 1500,1080 420,1080" fill="url(#vxa-hl-g)" />
      </svg>
      <Portrait image={image} name={name} className="vxa-hl-ring" />
      {text}
    </div>
  );
}
