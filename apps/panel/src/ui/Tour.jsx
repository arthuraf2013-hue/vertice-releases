import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { tourSteps, TOUR_TITLES, AGENT_PERSONA } from '@vertice/shared';
import { Icon } from './Icon.jsx';
import { VeraAvatar } from './Assistant.jsx';

/**
 * Tutorial da Vera "um plano acima" do painel: escurece a tela, deixa só o botão do passo aceso
 * (e clicável) e a Vera explica ao lado. Abre pelo acompanhamento dos primeiros acessos, pelo
 * "Me mostre na tela" ou quando a Vera (IA) usa a ferramenta mostrar_na_tela.
 */
const TourCtx = createContext({ start: () => {}, stop: () => {}, active: null });
export const useTour = () => useContext(TourCtx);

const PAD = 8;
const find = (target) => {
  const all = [...document.querySelectorAll(`[data-guide="${target}"]`)];
  return all.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }) || null;
};

export function TourProvider({ children }) {
  const [tour, setTour] = useState(null); // { id, steps, i, onEnd }
  const start = useCallback((id, ctx = {}, onEnd) => {
    const steps = tourSteps(id, ctx);
    if (steps.length) setTour({ id, steps, i: 0, onEnd });
  }, []);
  const stop = useCallback((finished = false) => {
    setTour((t) => { t?.onEnd?.(finished); return null; });
  }, []);
  const value = useMemo(() => ({ start, stop, active: tour?.id || null }), [start, stop, tour?.id]);
  return (
    <TourCtx.Provider value={value}>
      {children}
      {tour && <TourLayer tour={tour} setTour={setTour} stop={stop} />}
    </TourCtx.Provider>
  );
}

function TourLayer({ tour, setTour, stop }) {
  const navigate = useNavigate();
  const loc = useLocation();
  const step = tour.steps[tour.i];
  const last = tour.i === tour.steps.length - 1;
  const [rect, setRect] = useState(null);
  const [missing, setMissing] = useState(false);
  const elRef = useRef(null);
  const bubbleRef = useRef(null);
  const [bubble, setBubble] = useState({ top: 0, left: 0 });

  const go = useCallback((d) => {
    setTour((t) => {
      if (!t) return t;
      const i = t.i + d;
      if (i >= t.steps.length) { t.onEnd?.(true); return null; }
      return { ...t, i: Math.max(0, i) };
    });
  }, [setTour]);

  // Leva para a página do passo (o caminho pode ter ?aba=).
  useEffect(() => {
    if (!step.path) return;
    const [p, q] = step.path.split('?');
    const here = loc.pathname === p && (!q || loc.search.includes(q));
    if (!here) navigate(step.path);
  }, [tour.i]); // eslint-disable-line react-hooks/exhaustive-deps

  // Acha o destaque e acompanha rolagem, redimensionamento e mudanças da página.
  useEffect(() => {
    setMissing(false);
    setRect(null);
    elRef.current = null;
    let raf = 0;
    const started = Date.now();
    let scrolled = false;
    const tick = () => {
      const el = find(step.target);
      if (el) {
        if (!scrolled) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); scrolled = true; }
        elRef.current = el;
        const r = el.getBoundingClientRect();
        setRect((old) => (old && old.top === r.top && old.left === r.left && old.width === r.width && old.height === r.height ? old : { top: r.top, left: r.left, width: r.width, height: r.height }));
        setMissing(false);
      } else {
        elRef.current = null;
        setRect(null);
        if (Date.now() - started > 4000) setMissing(true);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tour.i, step.target]);

  // Passo de clique: avança quando a pessoa clica no destaque.
  useEffect(() => {
    if (step.advance !== 'click') return undefined;
    const onClick = (e) => {
      const el = elRef.current;
      if (el && (el === e.target || el.contains(e.target))) setTimeout(() => go(1), 450);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [tour.i, step.advance, go]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') stop(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stop]);

  // Balão ao lado do destaque: embaixo, em cima, ou no centro se não couber / não achou.
  useLayoutEffect(() => {
    const b = bubbleRef.current;
    if (!b) return;
    const bw = b.offsetWidth;
    const bh = b.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!rect) { setBubble({ top: Math.max(16, (vh - bh) / 2), left: Math.max(16, (vw - bw) / 2) }); return; }
    const below = rect.top + rect.height + PAD + 14;
    const above = rect.top - PAD - 14 - bh;
    let top = below + bh <= vh - 12 ? below : above >= 12 ? above : Math.min(vh - bh - 12, Math.max(12, rect.top));
    let left = Math.min(vw - bw - 16, Math.max(16, rect.left + rect.width / 2 - bw / 2));
    // Lado (destaque alto, sem espaço em cima nem embaixo).
    if (top === Math.min(vh - bh - 12, Math.max(12, rect.top)) && below + bh > vh - 12 && above < 12) {
      left = rect.left + rect.width + PAD + 14 + bw <= vw - 12 ? rect.left + rect.width + PAD + 14 : Math.max(12, rect.left - PAD - 14 - bw);
      top = Math.min(vh - bh - 12, Math.max(12, rect.top));
    }
    setBubble({ top, left });
  }, [rect, tour.i, missing]);

  const h = rect && { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 };
  const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0;
  const shades = h
    ? [
      { top: 0, left: 0, width: vw, height: Math.max(0, h.top) },
      { top: h.top + h.height, left: 0, width: vw, height: Math.max(0, vh - h.top - h.height) },
      { top: h.top, left: 0, width: Math.max(0, h.left), height: h.height },
      { top: h.top, left: h.left + h.width, width: Math.max(0, vw - h.left - h.width), height: h.height },
    ]
    : [{ top: 0, left: 0, width: vw, height: vh }];

  return (
    <div className="vx-tour" role="dialog" aria-modal="true" aria-label={`Tutorial: ${TOUR_TITLES[tour.id] || ''}`}>
      {shades.map((s, i) => <div key={i} className="vx-tour-shade" style={s} />)}
      {h && <div className="vx-tour-ring" style={h} aria-hidden="true" />}
      <div ref={bubbleRef} className="vx-tour-bubble" style={bubble}>
        <header>
          <VeraAvatar size={32} />
          <span><b>{AGENT_PERSONA.name}</b> · {TOUR_TITLES[tour.id]}</span>
          <small>{tour.i + 1} de {tour.steps.length}</small>
          <button type="button" className="vx-tour-x" onClick={() => stop(false)} aria-label="Sair do tutorial"><Icon name="x" /></button>
        </header>
        <h3>{step.title}</h3>
        <p aria-live="polite">{missing ? `${step.text} (Não estou achando este botão nesta tela: talvez falte abrir algo antes. Siga em "Próximo" ou feche e me peça ajuda.)` : step.text}</p>
        {step.advance === 'click' && rect && <p className="vx-tour-hint"><Icon name={bubble.top < rect.top ? 'arrowDown' : 'arrowUp'} />Clique no destaque dourado.</p>}
        <footer>
          {tour.i > 0 && <button type="button" className="vx-btn vx-btn-sm" onClick={() => go(-1)}>Voltar</button>}
          <span />
          <button type="button" className="vx-link" onClick={() => stop(false)}>Sair do tutorial</button>
          <button type="button" className="vx-btn vx-btn-sm vx-btn-primary" onClick={() => go(1)}>
            {last ? 'Concluir' : step.advance === 'click' && rect ? 'Já fiz' : 'Próximo'}
          </button>
        </footer>
      </div>
    </div>
  );
}
