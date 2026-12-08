import { useEffect, useMemo, useRef, useState } from 'react';
import { qrMatrix, qrPath } from '../qr.js';
import { parseReviews, reviewerName, parseKiosk, kioskSearch, pulseScore, PULSE_FACES } from '../publico.js';
import { useNow, Waiting } from './DataApps.jsx';

/** Lote 2: cupom por QR, avaliações do Google, totem touch e pesquisa relâmpago. */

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

/* ---------------- Cupom por QR ---------------- */

export function CouponView({ c, image, portrait }) {
  return (
    <div className={`vxp-coupon ${portrait ? 'is-v' : ''} ${image ? 'has-img' : ''}`}>
      {image && <img className="vxp-coupon-img" src={image} alt="" />}
      <div className="vxp-coupon-main">
        <div className="vxl-over">{c.title || 'Ganhe um cupom'}</div>
        <div className="vxp-coupon-offer">{c.offer}</div>
        <p className="vxl-lead">Aponte a câmera, pegue seu código e mostre no caixa.</p>
        {c.terms && <small className="vxp-terms">{c.terms}</small>}
      </div>
      {c.link && <Qr text={c.link} size={portrait ? 320 : 340} label="Cupom único para você" />}
    </div>
  );
}

/* ---------------- Avaliações do Google ---------------- */

function Stars({ n, size = 44 }) {
  return (
    <span className="vxp-stars" style={{ fontSize: size }} aria-label={`${n} estrelas`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= Math.round(n) ? 'is-on' : ''}>★</i>)}
    </span>
  );
}

export function ReviewsView({ c, d, now, status, portrait }) {
  const t = useNow(1000, now);
  const r = useMemo(() => parseReviews(d?.place || {}, Number(c.minStars) || 4), [d?.place, c.minStars]);
  if (!d?.place) return <Waiting title={c.title || 'Avaliações'} status={status || 'loading'} hint={d?.error || 'Sem as avaliações do Google agora.'} />;
  const list = r.reviews;
  const cur = list.length ? list[Math.floor(t / 1000 / (Number(c.everySec) || 10)) % list.length] : null;
  return (
    <div className={`vxp-reviews ${portrait ? 'is-v' : ''}`}>
      <header className="vxp-rev-head">
        <div>
          <div className="vxl-over">{c.title || 'O que dizem da gente'}</div>
          <div className="vxp-rev-score"><b>{r.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b><Stars n={r.rating} /><span>{r.total.toLocaleString('pt-BR')} avaliações no Google</span></div>
        </div>
      </header>
      {cur ? (
        <blockquote className="vxp-rev-quote" key={cur.text}>
          <Stars n={cur.stars} size={36} />
          <p>“{cur.text}”</p>
          <cite>{reviewerName(cur.author)}{cur.when ? ` · ${cur.when}` : ''}</cite>
        </blockquote>
      ) : <div className="vxa-center"><div className="vxa-dx-wait vxa-muted">Avalie a gente no Google!</div></div>}
    </div>
  );
}

/* ---------------- Totem touch ---------------- */

export function KioskView({ c, image, portrait }) {
  const sections = useMemo(() => parseKiosk(c.sections), [c.sections]);
  const [view, setView] = useState({ k: 'home' });
  const [q, setQ] = useState('');
  const idle = useRef(null);
  // Toque: segura a tela neste app e volta ao início quando ninguém mexe.
  const touch = () => {
    const ms = (Number(c.idleSec) || 60) * 1000;
    window.dispatchEvent(new CustomEvent('vx-hold', { detail: ms }));
    clearTimeout(idle.current);
    idle.current = setTimeout(() => { setView({ k: 'home' }); setQ(''); }, ms);
  };
  useEffect(() => () => clearTimeout(idle.current), []);
  const go = (v) => { touch(); setView(v); };
  const found = view.k === 'search' ? kioskSearch(sections, q) : [];
  const items = view.k === 'section' ? sections[view.i]?.items || [] : found;
  return (
    <div className={`vxp-kiosk ${portrait ? 'is-v' : ''}`} onPointerDown={touch}>
      <header className="vxp-k-head">
        {view.k !== 'home' && <button type="button" className="vxp-k-back" onClick={() => go({ k: 'home' })}>‹ Início</button>}
        <div className="vxp-k-title">{view.k === 'section' ? sections[view.i]?.title : view.k === 'map' ? 'Mapa da loja' : view.k === 'search' ? 'Buscar' : c.title || 'Toque para ver'}</div>
        <button type="button" className="vxp-k-search-btn" onClick={() => go({ k: 'search' })}>Buscar</button>
      </header>
      {view.k === 'home' && (
        <div className="vxp-k-home">
          <p className="vxl-lead">{c.welcome || 'Toque na tela para começar'}</p>
          <div className="vxp-k-tiles">
            {sections.map((s, i) => <button type="button" key={s.title} onClick={() => go({ k: 'section', i })}><b>{s.title}</b><span>{s.items.length} {s.items.length === 1 ? 'item' : 'itens'}</span></button>)}
            {image && <button type="button" className="is-map" onClick={() => go({ k: 'map' })}><b>Mapa da loja</b><span>Onde fica cada coisa</span></button>}
          </div>
          {c.callText && <p className="vxp-k-call">{c.callText}</p>}
        </div>
      )}
      {view.k === 'search' && (
        <div className="vxp-k-searchbox"><input autoFocus value={q} onChange={(e) => { touch(); setQ(e.target.value); }} placeholder="Digite o nome do produto" /></div>
      )}
      {(view.k === 'section' || view.k === 'search') && (
        <ul className="vxp-k-items">
          {items.map((it, i) => (
            <li key={`${it.name}${i}`}><div><b>{it.name}</b>{it.desc && <span>{it.desc}</span>}{it.section && view.k === 'search' && <small>{it.section}</small>}</div>{it.price && <em>{it.price}</em>}</li>
          ))}
          {view.k === 'search' && q && !items.length && <li className="vxp-k-none">Nada com esse nome. Pergunte a um atendente.</li>}
        </ul>
      )}
      {view.k === 'map' && image && <img className="vxp-k-map" src={image} alt="Mapa da loja" />}
    </div>
  );
}

/* ---------------- Pesquisa relâmpago ---------------- */

export function PulseView({ c, d, portrait }) {
  const s = pulseScore(d?.tally || {});
  return (
    <div className={`vxp-pulse ${portrait ? 'is-v' : ''}`}>
      <div className="vxp-pulse-main">
        <div className="vxa-dx-title">{c.question || 'Como foi sua experiência hoje?'}</div>
        <div className="vxp-faces">
          {PULSE_FACES.map((f, i) => (
            <div key={f.key}><span>{f.emoji}</span><b>{f.label}</b>{c.showToday !== false && s.total > 0 && <small>{s.pct[i]}%</small>}</div>
          ))}
        </div>
        {c.showToday !== false && s.total > 0 && <p className="vxl-lead">{s.total} {s.total === 1 ? 'resposta' : 'respostas'} hoje</p>}
      </div>
      {c.link && <Qr text={c.link} size={portrait ? 300 : 320} label="Responda em 2 segundos" />}
    </div>
  );
}
