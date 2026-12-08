import { useEffect, useRef, useState } from 'react';
import { qrMatrix, qrPath, pixPayload } from '../qr.js';
import {
  parsePrizes, wheelStopAngle, raffleNames, scoreClock, mmss, goalProgress, formatAmount, parseBusLines, nextDepartures,
  parseVerses, verseOfDay, parseCanteen, parcelsOnScreen, recentVisitors,
} from '../aovivo.js';
import { WEEK_KEYS } from '../more.js';
import { useNow, Waiting } from './DataApps.jsx';

/**
 * Lote 1 de apps: roleta, sorteio, placar, meta, ônibus, voos, igreja, refeitório, encomendas e
 * visitantes. Mesmo quadro fixo dos outros apps: 1920×1080 (ou 1080×1920 em pé), lido de longe.
 */

function Qr({ text, size, label }) {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length + 8;
  return (
    <figure className="vxl-qr" style={{ width: size }}>
      <svg viewBox={`-4 -4 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" aria-label="QR Code">
        <rect x="-4" y="-4" width={n} height={n} fill="#fff" />
        <path d={qrPath(m)} fill="#0E1A2B" />
      </svg>
      {label && <figcaption>{label}</figcaption>}
    </figure>
  );
}

const pad = (n) => String(n).padStart(2, '0');
const recent = (at, now, sec) => at && now - at < sec * 1000;

/* ---------------- Roleta ---------------- */

export function WheelView({ c, d, now, portrait }) {
  const t = useNow(500, now);
  const prizes = parsePrizes(c.prizes);
  const last = d?.wheel?.last || null;
  const [angle, setAngle] = useState(0);
  const seen = useRef(null);
  useEffect(() => {
    if (!last?.at || last.at === seen.current || last.idx == null || !prizes.length) return;
    const first = seen.current == null;
    seen.current = last.at;
    // Abriu a tela com um giro antigo: só posiciona, sem animar.
    setAngle((a) => (first && !recent(last.at, Date.now(), 8) ? wheelStopAngle(last.idx, prizes.length, 0) : a - (a % 360) + wheelStopAngle(last.idx, prizes.length, 6)));
  }, [last?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!prizes.length) return <Waiting title={c.title || 'Roleta'} status="error" hint="Escreva os prêmios no painel." />;
  const n = prizes.length;
  const R = 470;
  const slice = (i) => {
    const a0 = (i * 360) / n - 90; const a1 = ((i + 1) * 360) / n - 90;
    const p = (a) => [R * Math.cos((a * Math.PI) / 180), R * Math.sin((a * Math.PI) / 180)];
    const [x0, y0] = p(a0); const [x1, y1] = p(a1);
    return `M0 0L${x0} ${y0}A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}Z`;
  };
  const spinning = last && recent(last.at, t, 7);
  const showResult = last && !spinning && recent(last.at, t, 22);
  return (
    <div className={`vxl-wheel ${portrait ? 'is-v' : ''}`}>
      <div className="vxl-wheel-disc">
        <i className="vxl-wheel-pin" />
        <svg viewBox="-500 -500 1000 1000" style={{ transform: `rotate(${angle}deg)`, transition: spinning ? 'transform 6.5s cubic-bezier(.12,.62,.12,1)' : 'none' }}>
          <circle r="490" fill="rgba(255,255,255,.12)" />
          {prizes.map((p, i) => (
            <g key={i}>
              <path d={slice(i)} fill={p.color} stroke="rgba(0,0,0,.25)" strokeWidth="4" />
              <text transform={`rotate(${((i + 0.5) * 360) / n - 90}) translate(${R * 0.58} 0)`} textAnchor="middle" dominantBaseline="middle" fontSize={n > 8 ? 30 : 38} fontWeight="800" fill="#fff">{p.label.length > 16 ? `${p.label.slice(0, 15)}…` : p.label}</text>
            </g>
          ))}
          <circle r="70" fill="#fff" stroke="rgba(0,0,0,.2)" strokeWidth="6" />
        </svg>
      </div>
      <div className="vxl-wheel-side">
        {showResult ? (
          <div className="vxl-win">
            <span>{last.name ? `${last.name} ganhou` : 'Saiu'}</span>
            <b>{last.label}</b>
            {last.coupon && <small>Cupom enviado no celular</small>}
          </div>
        ) : (
          <>
            <div className="vxa-dx-title">{c.title || 'Gire a roleta'}</div>
            <p className="vxl-lead">{spinning ? `${last.name || 'Alguém'} está girando…` : 'Aponte a câmera, digite seu nome e gire pelo celular.'}</p>
            {c.link && !spinning && <Qr text={c.link} size={portrait ? 300 : 320} label={c.link.replace(/^https?:\/\//, '').replace(/\?.*/, '')} />}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Sorteio ---------------- */

export function RaffleView({ c, d, now, portrait }) {
  const t = useNow(80, now);
  const names = raffleNames(c.names, d?.entries || []);
  const st = d?.raffle?.state || {};
  const drawing = st.phase === 'drawing' && recent(st.at, t, 6);
  const won = st.phase === 'done' || (st.phase === 'drawing' && !drawing);
  const winner = st.winner || '';
  if (drawing) {
    const k = names.length ? names[Math.floor(t / 90) % names.length] : '…';
    return (
      <div className="vxa-center vxl-raffle is-drawing">
        <div className="vxl-over">{c.prize ? `Sorteando: ${c.prize}` : 'Sorteando…'}</div>
        <div className="vxl-raffle-name">{k}</div>
      </div>
    );
  }
  if (won && winner) {
    return (
      <div className="vxa-center vxl-raffle is-won">
        <div className="vxl-confetti" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 10) * 0.25}s` }} />)}</div>
        <div className="vxl-over">{c.prize ? `Ganhou ${c.prize}` : 'Ganhou!'}</div>
        <div className="vxl-raffle-name">{winner}</div>
        {(st.winners || []).length > 1 && <div className="vxl-lead">Já sorteados: {(st.winners || []).slice(0, -1).join(', ')}</div>}
      </div>
    );
  }
  return (
    <div className={`vxl-raffle-wait ${portrait ? 'is-v' : ''}`}>
      <div>
        <div className="vxl-over">Sorteio</div>
        <div className="vxa-dx-title">{c.title || 'Sorteio'}</div>
        {c.prize && <p className="vxl-lead">Prêmio: <b>{c.prize}</b></p>}
        <div className="vxl-count"><b>{names.length}</b> {names.length === 1 ? 'participante' : 'participantes'}</div>
      </div>
      {c.allowJoin !== false && c.link && <Qr text={c.link} size={portrait ? 320 : 360} label="Aponte a câmera para participar" />}
    </div>
  );
}

/* ---------------- Placar ---------------- */

export function ScoreboardView({ c, d, now, portrait }) {
  const t = useNow(500, now);
  const s = d?.score || {};
  const off = Number(d?.offset) || 0;
  const A = s.teamA || c.teamA || 'Time A';
  const B = s.teamB || c.teamB || 'Time B';
  return (
    <div className={`vxl-score ${portrait ? 'is-v' : ''}`}>
      {(c.title || s.title) && <div className="vxl-over">{s.title || c.title}</div>}
      <div className="vxl-score-row">
        <div className="vxl-team" style={{ '--tc': c.colorA }}><span>{A}</span><b>{Number(s.scoreA) || 0}</b></div>
        <div className="vxl-score-mid">
          <div className="vxl-clock">{mmss(scoreClock(s, t + off))}</div>
          <div className="vxl-period">{s.period ? `${s.period}º tempo` : ''}{s.running ? '' : s.startedAt || s.elapsedMs ? ' · parado' : ''}</div>
        </div>
        <div className="vxl-team" style={{ '--tc': c.colorB }}><span>{B}</span><b>{Number(s.scoreB) || 0}</b></div>
      </div>
      {s.note && <div className="vxl-lead">{s.note}</div>}
    </div>
  );
}

/* ---------------- Termômetro de meta ---------------- */

export function GoalView({ c, d, status, portrait }) {
  const cur = d?.current ?? d?.goal?.current;
  if (cur == null && status) return <Waiting title={c.title} status={status} hint="Sem o valor da planilha agora." />;
  const g = goalProgress(cur, c.target);
  const pix = c.showPix && c.pixKey ? pixPayload({ key: c.pixKey, name: c.pixName, city: c.pixCity }) : '';
  return (
    <div className={`vxl-goal ${portrait ? 'is-v' : ''}`}>
      <div className="vxl-goal-main">
        <div className="vxa-dx-title">{c.title || 'Nossa meta'}</div>
        {c.subtitle && <p className="vxl-lead">{c.subtitle}</p>}
        <div className="vxl-goal-nums"><b>{formatAmount(g.current, c.unit)}</b><span>de {formatAmount(g.target, c.unit)}</span></div>
        <div className="vxl-goal-bar"><i style={{ width: `${g.pct}%` }} /><span>{Math.floor(g.pct)}%</span></div>
        <p className="vxl-lead">{g.done ? 'Meta batida! Obrigado.' : `Faltam ${formatAmount(g.left, c.unit)}`}</p>
      </div>
      {pix && <Qr text={pix} size={portrait ? 300 : 320} label="Pix copia e cola" />}
    </div>
  );
}

/* ---------------- Próximos ônibus ---------------- */

export function BusView({ c, now, portrait }) {
  const t = useNow(20_000, now);
  const list = nextDepartures(parseBusLines(c.list), new Date(t), Number(c.show) || 6);
  return (
    <div className="vxa-dx">
      <header className="vxa-dx-head"><div>{c.stop && <div className="vxa-over">{c.stop}</div>}<div className="vxa-dx-title">{c.title || 'Próximos ônibus'}</div></div><div className="vxa-dx-head-right">{pad(new Date(t).getHours())}:{pad(new Date(t).getMinutes())}</div></header>
      {list.length ? (
        <ul className={`vxl-board ${portrait ? 'is-v' : ''}`}>
          {list.map((x, i) => (
            <li key={i}>
              <b className="vxl-board-line">{x.name}</b>
              <span className="vxl-board-dest">{x.dest}</span>
              <span className="vxl-board-time">{x.time}</span>
              <span className={`vxl-board-in ${x.inMin <= 5 ? 'is-soon' : ''}`}>{x.inMin === 0 ? 'agora' : x.inMin < 60 ? `${x.inMin} min` : x.tomorrow ? 'amanhã' : `${Math.floor(x.inMin / 60)}h${pad(x.inMin % 60)}`}</span>
            </li>
          ))}
        </ul>
      ) : <div className="vxa-center"><div className="vxa-dx-wait vxa-muted">Sem mais saídas por hoje.</div></div>}
    </div>
  );
}

/* ---------------- Voos ---------------- */

export function FlightsView({ c, d, status, portrait }) {
  const list = (d?.flights || []).slice(0, Number(c.show) || 8);
  const arr = c.direction === 'arrivals';
  if (!d && status) return <Waiting title={c.title || (arr ? 'Chegadas' : 'Partidas')} status={status} hint={d?.error || 'Sem dados dos voos agora.'} />;
  return (
    <div className="vxa-dx">
      <header className="vxa-dx-head"><div><div className="vxa-over">Aeroporto {String(c.airport || '').toUpperCase()}</div><div className="vxa-dx-title">{c.title || (arr ? 'Chegadas' : 'Partidas')}</div></div></header>
      {list.length ? (
        <ul className={`vxl-board vxl-flights ${portrait ? 'is-v' : ''}`}>
          {list.map((f, i) => (
            <li key={i}>
              <span className="vxl-board-time">{f.time}{f.sched && f.sched !== f.time ? <s>{f.sched}</s> : null}</span>
              <span className="vxl-board-dest">{f.city}{f.code ? <small> {f.code}</small> : null}</span>
              <b className="vxl-board-line">{f.number}</b>
              <span className={`vxl-board-in vxl-st-${/cancel/i.test(f.status) ? 'bad' : /atras|embarc/i.test(f.status) ? 'warn' : 'ok'}`}>{f.status}{f.gate ? ` · portão ${f.gate}` : ''}</span>
            </li>
          ))}
        </ul>
      ) : <div className="vxa-center"><div className="vxa-dx-wait vxa-muted">Nenhum voo nas próximas horas.</div></div>}
    </div>
  );
}

/* ---------------- Igreja ---------------- */

export function ChurchView({ c, now, portrait }) {
  const t = useNow(1000, now);
  const verse = verseOfDay(parseVerses(c.verses), new Date(t));
  const notices = String(c.notices || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const pix = c.pixKey ? pixPayload({ key: c.pixKey, name: c.pixName, city: c.pixCity }) : '';
  const slides = [...(verse ? [{ k: 'verse' }] : []), ...notices.map((n) => ({ k: 'notice', n })), ...(pix ? [{ k: 'pix' }] : [])];
  if (!slides.length) return <Waiting title={c.title || 'Igreja'} status="error" hint="Escreva os versículos, os avisos ou a chave Pix no painel." />;
  const s = slides[Math.floor(t / 1000 / (Number(c.everySec) || 12)) % slides.length];
  return (
    <div className={`vxa-center vxl-church ${portrait ? 'is-v' : ''}`} key={`${s.k}${s.n || ''}`}>
      {s.k === 'verse' && (<><div className="vxl-over">Versículo do dia</div><blockquote>“{verse.text}”</blockquote>{verse.ref && <cite>{verse.ref}</cite>}</>)}
      {s.k === 'notice' && (<><div className="vxl-over">{c.title || 'Avisos'}</div><div className="vxl-church-notice">{s.n}</div></>)}
      {s.k === 'pix' && (<div className="vxl-church-pix"><div><div className="vxl-over">Pix</div><div className="vxa-dx-title">{c.pixLabel || 'Dízimos e ofertas'}</div><p className="vxl-lead">Abra o app do banco, escolha Pix e leia o QR.</p></div><Qr text={pix} size={portrait ? 340 : 380} /></div>)}
    </div>
  );
}

/* ---------------- Refeitório ---------------- */

export function CanteenView({ c, now, portrait }) {
  const t = useNow(60_000, now);
  const d = new Date(t);
  const week = parseCanteen(c.list);
  const today = week[d.getDay()];
  const tmr = week[(d.getDay() + 1) % 7];
  if (!today && !tmr) return <Waiting title={c.title || 'Cardápio'} status="error" hint="Escreva o cardápio da semana no painel." />;
  return (
    <div className={`vxa-dx vxl-canteen ${portrait ? 'is-v' : ''}`}>
      <header className="vxa-dx-head"><div><div className="vxa-over">{c.meal || 'Almoço'} · {WEEK_KEYS[d.getDay()][1]}</div><div className="vxa-dx-title">{c.title || 'Cardápio do dia'}</div></div></header>
      <div className="vxl-canteen-body">
        {today ? today.map((g, i) => (
          <section key={i}>{g.label && <h3>{g.label}</h3>}<ul>{g.items.map((it) => <li key={it}>{it}</li>)}</ul></section>
        )) : <p className="vxa-dx-wait vxa-muted">Sem cardápio para hoje.</p>}
      </div>
      {c.showTomorrow !== false && tmr && <footer className="vxa-dx-foot">Amanhã: {tmr.flatMap((g) => g.items).slice(0, 5).join(' · ')}</footer>}
    </div>
  );
}

/* ---------------- Encomendas ---------------- */

export function ParcelsView({ c, d, now, portrait }) {
  const t = useNow(30_000, now);
  const list = parcelsOnScreen(d?.list || [], c, t);
  return (
    <div className="vxa-dx">
      <header className="vxa-dx-head"><div><div className="vxa-dx-title">{c.title || 'Encomendas na portaria'}</div></div><div className="vxa-dx-head-right">{list.length ? `${list.length} para retirar` : ''}</div></header>
      {list.length ? (
        <ul className={`vxl-parcels ${portrait ? 'is-v' : ''}`}>
          {list.slice(0, portrait ? 12 : 12).map((p) => (
            <li key={p.id}><b>{p.unit}</b><span>{p.name || 'Morador'}{p.carrier ? <small>{p.carrier}</small> : null}</span></li>
          ))}
        </ul>
      ) : <div className="vxa-center"><div className="vxa-dx-wait vxa-muted">Nenhuma encomenda esperando.</div></div>}
      <footer className="vxa-dx-foot">Retire na portaria com documento.</footer>
    </div>
  );
}

/* ---------------- Visitantes ---------------- */

export function VisitorsView({ c, d, now, portrait }) {
  const t = useNow(1000, now);
  const list = recentVisitors(d?.list || [], Number(c.showSec) || 120, t);
  const v = list[0];
  if (v) {
    return (
      <div className="vxa-center vxl-visit" key={v.id}>
        <div className="vxl-over">{c.title || 'Seja bem-vindo'}</div>
        <div className="vxl-visit-name">{v.name}</div>
        {v.company && <div className="vxl-lead">{v.company}</div>}
        {v.host && <div className="vxl-visit-host">Veio falar com {v.host}</div>}
      </div>
    );
  }
  return (
    <div className={`vxl-raffle-wait ${portrait ? 'is-v' : ''}`}>
      <div><div className="vxa-dx-title">{c.title || 'Seja bem-vindo'}</div><p className="vxl-lead">{c.subtitle || 'Faça seu check-in pelo QR Code'}</p></div>
      {c.link && <Qr text={c.link} size={portrait ? 320 : 360} label="Check-in de visitantes" />}
    </div>
  );
}
