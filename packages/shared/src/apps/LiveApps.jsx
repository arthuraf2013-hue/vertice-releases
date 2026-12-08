import { useEffect, useRef, useState } from 'react';
import { qrMatrix, qrPath } from '../qr.js';
import { commentPage } from '../comments.js';
import { normalizeQueueConfig, timerAt, timerElapsed, normalizeTimer, wodLines, pollResults, pollOptions, TIMER_MODES } from '../interact.js';
import { driveImageUrl, streamKind, HLS_CDN } from '../extras.js';
import { wodForDay } from '../more.js';
import { timeAgo } from '../format.js';
import { LIVEQUIZ_CHOICES, questionClock } from '../livequiz.js';
import { useNow, Waiting } from './DataApps.jsx';

/**
 * Apps ao vivo: chamada de senhas, cronômetro, enquete, foto no telão, TV ao vivo e pasta do Drive.
 * Quadro fixo 1920×1080 (ou 1080×1920 em pé), como os outros apps.
 */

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

const short = (link) => String(link || '').replace(/^https?:\/\//, '').replace(/\?.*$/, '');
const hhmm = (at) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/* ---------------- Chamada de senhas ---------------- */

export function QueueView({ c, d, portrait }) {
  const cfg = normalizeQueueConfig(c);
  const cur = d?.current;
  const hist = (d?.history || []).slice(0, portrait ? 5 : 4);
  const label = cur ? cfg.types.find((t) => t.prefix === cur.prefix)?.label : '';
  return (
    <div className={`vxa-queue ${portrait ? 'col' : ''}`}>
      <section className="vxa-queue-now">
        <div className="vxa-over">{cfg.title || 'Senha chamada'}</div>
        {cur ? (
          <div key={cur.n || cur.at} className="vxa-queue-call">
            <div className={`vxa-queue-code ${cur.name ? 'is-name' : ''}`}>{cur.code}</div>
            {cur.counter && <div className="vxa-queue-counter">{cur.counter}</div>}
            {label && <div className="vxa-queue-type">{label}</div>}
          </div>
        ) : (
          <div className="vxa-queue-idle">Aguarde ser chamado</div>
        )}
      </section>
      <aside className="vxa-queue-hist">
        <div className="vxa-queue-hist-title">Últimas chamadas</div>
        {hist.length ? hist.map((h) => (
          <div key={`${h.code}${h.at}`} className="vxa-queue-row">
            <b>{h.code}</b><span>{h.counter}</span><small>{hhmm(h.at)}</small>
          </div>
        )) : <div className="vxa-muted vxa-queue-none">Nenhuma ainda</div>}
        {c.virtual && c.virtualLink && (
          <div className="vxa-queue-virtual">
            <Qr text={c.virtualLink} size={portrait ? 220 : 200} />
            <span>Tire a senha pelo celular e seja avisado no WhatsApp</span>
          </div>
        )}
      </aside>
    </div>
  );
}

/* ---------------- Cronômetro ---------------- */

export function TimerView({ c, d, now, portrait }) {
  const t = useNow(250, now);
  const cfg = normalizeTimer(c);
  const offset = Number(d?.offset) || 0; // diferença do relógio da TV para o do servidor
  const el = d?.demoElapsed != null ? d.demoElapsed : timerElapsed(cfg, d?.state || {}, t + offset);
  const st = timerAt(cfg, el);
  const wod = wodLines(wodForDay({ ...c, wod: cfg.wod }, new Date(now || Date.now())));
  const paused = d?.state?.status === 'paused';
  return (
    <div className={`vxa-timer is-${st.phase} ${paused ? 'is-paused' : ''} ${portrait || !wod.length ? 'col' : ''}`}>
      <section className="vxa-timer-main">
        <div className="vxa-timer-top">
          <span className="vxa-over">{TIMER_MODES[cfg.mode].label}{cfg.mode === 'amrap' || cfg.mode === 'fortime' || cfg.mode === 'countdown' ? ` · ${cfg.minutes} min` : ''}</span>
          {st.rounds > 0 && st.round > 0 && <span className="vxa-timer-round">Rodada <b>{st.round}</b>/{st.rounds}</span>}
        </div>
        <div className="vxa-timer-label">{paused ? 'Pausado' : st.label}</div>
        <div className="vxa-timer-digits">{st.display}</div>
        <div className="vxa-timer-bar"><i style={{ width: `${Math.round(st.progress * 100)}%` }} /></div>
      </section>
      {wod.length > 0 && (
        <aside className="vxa-timer-wod">
          <div className="vxa-timer-wod-title">{cfg.title || 'WOD'}</div>
          <ul>{wod.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </aside>
      )}
    </div>
  );
}

/* ---------------- Enquete ---------------- */

export function PollView({ c, d, portrait }) {
  const options = pollOptions(c.options);
  const r = pollResults(options, d?.tally);
  return (
    <div className={`vxa-poll ${portrait ? 'col' : ''}`}>
      <section className="vxa-poll-main">
        <div className="vxa-over">Enquete</div>
        <div className="vxa-poll-q">{c.question}</div>
        <div className="vxa-poll-rows">
          {r.rows.map((row, i) => (
            <div key={i} className={`vxa-poll-row ${row.leader ? 'is-leader' : ''}`}>
              <div className="vxa-poll-label"><span>{row.label}</span>{c.showResults !== false && <b>{row.pct}%</b>}</div>
              {c.showResults !== false && <div className="vxa-poll-bar"><i style={{ width: `${row.pct}%` }} /></div>}
            </div>
          ))}
        </div>
        {c.showResults !== false && <div className="vxa-muted vxa-poll-total">{r.total} {r.total === 1 ? 'voto' : 'votos'}</div>}
      </section>
      {c.showQr !== false && c.link && (
        <aside className="vxa-poll-side">
          <Qr text={c.link} size={portrait ? 300 : 360} />
          <span>Vote pelo celular<small>{short(c.link)}</small></span>
        </aside>
      )}
    </div>
  );
}

/* ---------------- Foto no telão ---------------- */

function Photo({ src, alt }) {
  if (String(src).startsWith('demo:')) return <div className="vxa-photo-demo" style={{ background: src.slice(5) }} aria-label={alt} />;
  return <img src={src} alt={alt} />;
}

export function PhotoWallView({ c, comments, now, portrait }) {
  const t = useNow(1000, now);
  const list = (comments || []).filter((m) => m.photo);
  const mosaic = c.layout !== 'single';
  const per = mosaic ? (portrait ? 4 : 6) : 1;
  const page = commentPage(list, per, c.rotateSec || 6, t);
  return (
    <div className={`vxa-photos ${portrait ? 'col' : ''}`}>
      <aside className="vxa-photos-side">
        <div className="vxa-over">{c.title || 'Sua foto no telão'}</div>
        {c.question && <div className="vxa-wall-question">{c.question}</div>}
        {c.showQr !== false && c.link && (
          <div className="vxa-wall-qr">
            <Qr text={c.link} size={portrait ? 260 : 320} />
            <span>Aponte a câmera e mande<small>{short(c.link)}</small></span>
          </div>
        )}
      </aside>
      <div className={`vxa-photos-grid n${page.length || 0} ${mosaic ? '' : 'single'}`}>
        {page.length ? page.map((m) => (
          <figure key={m.id} className="vxa-photo">
            <Photo src={m.photo} alt={m.name ? `Foto de ${m.name}` : 'Foto'} />
            <figcaption><b>{m.name || 'Anônimo'}</b>{m.text ? ` · ${m.text}` : ''}<span> · {timeAgo(m.at, t)}</span></figcaption>
          </figure>
        )) : (
          <div className="vxa-wall-empty">
            <b>Mande a primeira foto</b>
            <span className="vxa-muted">Pelo QR Code. Ela aparece aqui depois de aprovada.</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- TV ao vivo ---------------- */

let hlsPromise = null;
function loadHls() {
  if (typeof window === 'undefined') return Promise.reject(new Error('sem navegador'));
  if (window.Hls) return Promise.resolve(window.Hls);
  hlsPromise = hlsPromise || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = HLS_CDN;
    s.async = true;
    s.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error('hls.js não carregou')));
    s.onerror = () => { hlsPromise = null; reject(new Error('sem acesso à CDN')); };
    document.head.appendChild(s);
  });
  return hlsPromise;
}

export function StreamView({ c, preview }) {
  const ref = useRef(null);
  const [err, setErr] = useState(null);
  const kind = streamKind(c.url);
  useEffect(() => {
    const v = ref.current;
    if (!v || !kind || preview) return undefined;
    let hls = null;
    let retry = null;
    let alive = true;
    const play = () => {
      v.muted = !!c.muted;
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    };
    const start = () => {
      setErr(null);
      if (kind === 'video' || v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = c.url;
        play();
        return;
      }
      loadHls().then((Hls) => {
        if (!alive) return;
        if (!Hls.isSupported()) { setErr('Este aparelho não toca transmissões'); return; }
        hls = new Hls({ lowLatencyMode: true, backBufferLength: 30 });
        hls.loadSource(c.url);
        hls.attachMedia(v);
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (!data.fatal) return;
          setErr('Transmissão fora do ar. Tentando de novo…');
          hls.destroy();
          hls = null;
          retry = setTimeout(start, 20_000);
        });
      }, () => { setErr('Sem internet para a transmissão'); retry = setTimeout(start, 30_000); });
    };
    start();
    return () => { alive = false; clearTimeout(retry); hls?.destroy(); v.removeAttribute('src'); v.load?.(); };
  }, [c.url, kind, c.muted, preview]);
  if (!kind) return <div className="vxa-missing">Link de transmissão inválido (use .m3u8 ou .mp4)</div>;
  return (
    <div className="vxa-stream">
      {preview ? <div className="vxa-stream-preview"><span>Transmissão</span><small>{short(c.url)}</small></div> : <video ref={ref} playsInline autoPlay onError={() => setErr('Não foi possível abrir a transmissão')} />}
      <div className="vxa-stream-badge"><i />AO VIVO{c.title ? <span>{c.title}</span> : null}</div>
      {err && <div className="vxa-stream-err">{err}</div>}
    </div>
  );
}

/* ---------------- Pasta do Google Drive ---------------- */

export function DriveView({ c, d, status, now }) {
  const t = useNow(1000, now);
  const files = d?.files || [];
  if (!files.length) return <Waiting title="Pasta do Google Drive" status={status} hint="Pasta sem imagens ou não compartilhada. Confira o link." />;
  const sec = Math.max(3, Number(c.seconds) || 8);
  const i = Math.floor(t / (sec * 1000)) % files.length;
  const f = files[i];
  return (
    <div className={`vxa-drive fit-${c.fit === 'cover' ? 'cover' : 'contain'}`}>
      {f.demo ? <div className="vxa-photo-demo" style={{ background: f.demo }}><span>{f.name}</span></div> : <img key={f.id} src={driveImageUrl(f.id)} alt={f.name} />}
      {/* Pré-carrega a próxima. */}
      {!f.demo && files.length > 1 && <link rel="prefetch" href={driveImageUrl(files[(i + 1) % files.length].id)} />}
    </div>
  );
}

/* ---------------- Quiz ao vivo ---------------- */

export function ChoiceShape({ shape }) {
  return (
    <svg viewBox="0 0 24 24" className="vxa-lq-shape" aria-hidden>
      {shape === 'triangle' && <path d="M12 3 22 20H2z" />}
      {shape === 'diamond' && <path d="M12 2 22 12 12 22 2 12z" />}
      {shape === 'circle' && <circle cx="12" cy="12" r="10" />}
      {shape === 'square' && <rect x="3" y="3" width="18" height="18" rx="2" />}
    </svg>
  );
}

/**
 * Quiz ao vivo na TV: sala de espera (QR e quem entrou), pergunta com o tempo e quantos responderam,
 * resposta certa com quantos marcaram cada uma e o ranking, e o pódio no fim.
 */
export function LiveQuizView({ c, d, now, portrait }) {
  const t = useNow(250, now) + (Number(d?.offset) || 0);
  const quiz = d?.quiz || null;
  const st = quiz?.state || {};
  const players = d?.players || [];
  const nq = (quiz?.questions || []).length;
  const q = quiz?.questions?.[st.q] || null;
  const link = c.link;
  const phase = quiz?.open === false ? 'closed' : st.phase || 'lobby';
  const clock = questionClock(st, t);
  const top = st.top || [];

  if (phase === 'question' || phase === 'reveal') {
    const reveal = phase === 'reveal';
    const counts = st.counts || [];
    const max = Math.max(1, ...counts);
    return (
      <div className={`vxa-lq ${portrait ? 'col' : ''} is-${phase}`}>
        <div className="vxa-lq-head">
          <span className="vxa-over">{(c.title || 'Quiz ao vivo').toUpperCase()} · PERGUNTA {Number(st.q) + 1} DE {nq}</span>
          {!reveal && (
            <div className="vxa-lq-clock" style={{ '--p': clock.progress }}>
              <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" /><circle cx="50" cy="50" r="44" className="on" /></svg>
              <b>{clock.left}</b>
            </div>
          )}
        </div>
        <div className="vxa-lq-q">{q?.q || ''}</div>
        <div className={`vxa-lq-body ${q?.image ? 'has-img' : ''}`}>
        {q?.image && <div className="vxa-lq-img"><img className="bg" src={q.image} alt="" aria-hidden /><img src={q.image} alt="" /></div>}
        <div className={`vxa-lq-opts n${(q?.options || []).length}`}>
          {(q?.options || []).map((o, i) => {
            const ch = LIVEQUIZ_CHOICES[i];
            const right = reveal && Number(st.correct) === i;
            return (
              <div key={i} className={`vxa-lq-opt ${reveal ? (right ? 'is-right' : 'is-wrong') : ''}`} style={{ '--c': ch.color }}>
                <ChoiceShape shape={ch.shape} />
                <span className="vxa-lq-opt-t">{o}</span>
                {reveal && <span className="vxa-lq-opt-n"><i style={{ width: `${(100 * (counts[i] || 0)) / max}%` }} />{counts[i] || 0}</span>}
                {right && <span className="vxa-lq-check">✓</span>}
              </div>
            );
          })}
        </div>
        </div>
        <div className="vxa-lq-foot">
          {reveal ? (
            <ol className="vxa-lq-mini">{top.slice(0, portrait ? 3 : 4).map((r, i) => <li key={i}><b>{i + 1}º</b>{r.name}<span>{r.score}</span></li>)}</ol>
          ) : (
            <span className="vxa-lq-answered"><b>{d?.answered || 0}</b> de {players.length} responderam</span>
          )}
          {link && <div className="vxa-lq-join"><Qr text={link} size={150} /><span>Entre também</span></div>}
        </div>
      </div>
    );
  }

  if (phase === 'podium') {
    const [a, b, c3] = top;
    return (
      <div className={`vxa-lq vxa-lq-podium ${portrait ? 'col' : ''}`}>
        <div className="vxa-over">{(c.title || 'Quiz ao vivo').toUpperCase()} · RESULTADO</div>
        <div className="vxa-lq-podium-row">
          {[[b, 2], [a, 1], [c3, 3]].map(([r, n]) => (
            <div key={n} className={`vxa-lq-step p${n}`}>
              <div className="vxa-lq-step-name">{r?.name || '—'}</div>
              <div className="vxa-lq-step-score">{r ? `${r.score} pts` : ''}</div>
              <div className="vxa-lq-step-block"><b>{n}º</b></div>
            </div>
          ))}
        </div>
        {top.length > 3 && <ol className="vxa-lq-rest" start={4}>{top.slice(3, 8).map((r, i) => <li key={i}><b>{i + 4}º</b>{r.name}<span>{r.score}</span></li>)}</ol>}
      </div>
    );
  }

  // Sala de espera (ou encerrado): QR grande e quem já entrou.
  const names = players.slice(-18).map((p) => p.name);
  return (
    <div className={`vxa-lq vxa-lq-lobby ${portrait ? 'col' : ''}`}>
      <div className="vxa-lq-lobby-info">
        {quiz?.cover && <div className="vxa-lq-cover"><img src={quiz.cover} alt="" /></div>}
        <div className="vxa-over">QUIZ AO VIVO</div>
        <div className="vxa-lq-title">{c.title || quiz?.title || 'Quiz ao vivo'}</div>
        <div className="vxa-lq-sub">{phase === 'closed' ? 'O quiz está fechado agora. Fique de olho na próxima partida!' : `${nq || 'Várias'} perguntas · ${Number(st.sec || c.timeSec) || 20} s cada. Quem acerta mais rápido ganha mais pontos.`}</div>
        <div className="vxa-lq-count"><b>{players.length}</b> {players.length === 1 ? 'pessoa jogando' : 'pessoas jogando'}</div>
        <div className="vxa-lq-names">{names.map((n, i) => <span key={i}>{n}</span>)}</div>
        {phase !== 'closed' && <div className="vxa-lq-wait">Aguardando o apresentador começar…</div>}
      </div>
      {link && phase !== 'closed' && (
        <div className="vxa-lq-bigqr">
          <Qr text={link} size={portrait ? 460 : 520} />
          <span>Aponte a câmera, escreva seu nome e jogue</span>
        </div>
      )}
    </div>
  );
}
