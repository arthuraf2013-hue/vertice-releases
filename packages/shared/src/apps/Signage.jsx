import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BAR_THEMES, ALERT_THEMES, nextOpening } from '../signage.js';
import { TICKER_SPEEDS } from '../apps.js';
import { qrMatrix, qrPath } from '../qr.js';

/**
 * Peças de tela que ficam por cima ou em volta da programação: zonas, barra inferior,
 * tela de "fechado" e alerta urgente. Usadas no player e no "Ver como na tela" do painel.
 * Medidas desenhadas em 1920 px de largura (1080 em pé) e escaladas por --s.
 */

function useBox() {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 1920, h: 1080 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setBox({ w: el.clientWidth || 1920, h: el.clientHeight || 1080 });
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

function useTick(ms, fixed) {
  const [t, setT] = useState(() => fixed || Date.now());
  useEffect(() => {
    if (fixed) return undefined;
    const id = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, fixed]);
  return fixed || t;
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * Divide a tela conforme o layout. `main` é a programação; `zone(nome)` desenha cada zona.
 * Em pé, as zonas ficam empilhadas embaixo da principal.
 */
export function LayoutGrid({ layout, main, zone, logoSrc, now }) {
  if (layout?.template === 'custom' && Array.isArray(layout.boxes)) return <FreeLayout layout={layout} main={main} zone={zone} logoSrc={logoSrc} now={now} />;
  return <TemplateLayout layout={layout} main={main} zone={zone} logoSrc={logoSrc} now={now} />;
}

/**
 * Zonas livres: cada zona é um retângulo em % da área (acima da barra inferior).
 * Com borda, as zonas encolhem meia borda nos lados que encostam em outra zona; a moldura
 * em volta é um recuo da área toda. "Giro do conteúdo" gira só o que está dentro da zona.
 */
function FreeLayout({ layout, main, zone, logoSrc, now }) {
  const [ref, box] = useBox();
  const [gridRef, g] = useBox();
  const portrait = box.h > box.w;
  const s = box.w / (portrait ? 1080 : 1920);
  const bd = layout.border?.enabled ? layout.border : null;
  const bw = bd ? Math.max(1, Math.round(bd.width * s)) : 0;
  const pad = bd?.outer ? bw : 0;
  const W = Math.max(1, g.w - pad * 2);
  const H = Math.max(1, g.h - pad * 2);
  const radius = bd?.radius ? `${Math.round(bd.radius * s)}px` : undefined;
  const bar = layout.bar;
  return (
    <div ref={ref} className={`vxs-frame ${portrait ? 'is-portrait' : ''}`} style={{ '--s': `${s}px` }}>
      <div ref={gridRef} className="vxs-free" style={bd ? { background: bd.color } : undefined}>
        {layout.boxes.map((b) => {
          const half = bw / 2;
          const l = pad + (b.x / 100) * W + (b.x > 0.01 ? half : 0);
          const t = pad + (b.y / 100) * H + (b.y > 0.01 ? half : 0);
          const r = pad + ((b.x + b.w) / 100) * W - (b.x + b.w < 99.99 ? half : 0);
          const btm = pad + ((b.y + b.h) / 100) * H - (b.y + b.h < 99.99 ? half : 0);
          const zw = Math.max(0, r - l);
          const zh = Math.max(0, btm - t);
          const turned = b.rotate === 90 || b.rotate === 270;
          const inner = b.rotate ? {
            position: 'absolute', left: '50%', top: '50%', width: `${turned ? zh : zw}px`, height: `${turned ? zw : zh}px`,
            transform: `translate(-50%, -50%) rotate(${b.rotate}deg)`,
          } : null;
          const content = b.main ? main : zone(b.id);
          return (
            <div key={b.id} className={`vxs-zone vxs-zone-free ${b.main ? 'is-main' : ''}`} style={{ left: `${l}px`, top: `${t}px`, width: `${zw}px`, height: `${zh}px`, borderRadius: radius }}>
              {inner ? <div className="vxs-zone-turn" style={inner}>{content}</div> : content}
            </div>
          );
        })}
      </div>
      {bar && <BottomBar bar={bar} logoSrc={logoSrc} now={now} />}
    </div>
  );
}

function TemplateLayout({ layout, main, zone, logoSrc, now }) {
  const [ref, box] = useBox();
  const portrait = box.h > box.w;
  const s = box.w / (portrait ? 1080 : 1920);
  const t = layout?.template || 'full';
  const side = `${layout?.sideWidth || 30}%`;
  let style;
  if (portrait) {
    const rows = { full: ['main'], side: ['main', 'side'], split: ['main', 'second'], lshape: ['main', 'foot', 'side'] }[t] || ['main'];
    const sizes = rows.map((r) => (r === 'main' ? '1fr' : r === 'foot' ? '14%' : r === 'second' ? '1fr' : '28%'));
    style = { gridTemplateColumns: '1fr', gridTemplateRows: sizes.join(' '), gridTemplateAreas: rows.map((r) => `"${r}"`).join(' ') };
  } else if (t === 'side') style = { gridTemplateColumns: `1fr ${side}`, gridTemplateRows: '1fr', gridTemplateAreas: '"main side"' };
  else if (t === 'split') style = { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr', gridTemplateAreas: '"main second"' };
  else if (t === 'lshape') style = { gridTemplateColumns: `1fr ${side}`, gridTemplateRows: '1fr 18%', gridTemplateAreas: '"main side" "foot side"' };
  else style = { gridTemplateColumns: '1fr', gridTemplateRows: '1fr', gridTemplateAreas: '"main"' };
  const bar = layout?.bar;
  // Borda de separação: o espaço entre as zonas mostra a cor da borda (e a moldura, se ligada).
  const bd = layout?.border?.enabled && t !== 'full' ? layout.border : null;
  if (bd) {
    const w = Math.max(1, Math.round(bd.width * s));
    style = { ...style, gap: `${w}px`, background: bd.color, padding: bd.outer ? `${w}px` : 0 };
  }
  const zoneStyle = bd?.radius ? { borderRadius: `${Math.round(bd.radius * s)}px` } : null;
  return (
    <div ref={ref} className={`vxs-frame ${portrait ? 'is-portrait' : ''}`} style={{ '--s': `${s}px` }}>
      <div className="vxs-grid" style={style}>
        <div className="vxs-zone" style={{ gridArea: 'main', ...zoneStyle }}>{main}</div>
        {Object.keys(layout?.zones || {}).map((z) => (
          <div key={z} className={`vxs-zone vxs-zone-${z}`} style={{ gridArea: z, ...zoneStyle }}>{zone(z)}</div>
        ))}
      </div>
      {bar && <BottomBar bar={bar} logoSrc={logoSrc} now={now} />}
    </div>
  );
}

/** Barra fixa embaixo: logo, avisos correndo e relógio. */
export function BottomBar({ bar, logoSrc, now }) {
  const t = useTick(1000, now);
  const th = BAR_THEMES[bar.theme] || BAR_THEMES.brand;
  const text = (bar.lines || []).join('     •     ');
  const speed = TICKER_SPEEDS[bar.speed] || TICKER_SPEEDS.normal;
  const dur = Math.max(10, (text.length * 26 + 1500) / speed);
  const d = new Date(t);
  return (
    <div className="vxs-bar" style={{ '--bar-bg': th.bg, '--bar-fg': th.fg, '--bar-accent': th.accent }}>
      {(logoSrc || bar.title) && (
        <div className="vxs-bar-brand">
          {logoSrc && <img src={logoSrc} alt="" />}
          {bar.title && <span>{bar.title}</span>}
        </div>
      )}
      <div className="vxs-bar-ticker">
        {text && (
          <div className="vxs-bar-track" style={{ animationDuration: `${dur}s` }}>
            <span>{text}</span><span aria-hidden>{text}</span>
          </div>
        )}
      </div>
      {bar.clock && (
        <div className="vxs-bar-clock">
          <b>{pad(d.getHours())}:{pad(d.getMinutes())}</b>
          {bar.date && <span>{d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '')}</span>}
        </div>
      )}
    </div>
  );
}

/** Fora do expediente: tela preta, relógio discreto ou aviso de fechado. */
export function ClosedScreen({ hours, now }) {
  const t = useTick(15_000, now);
  const [ref, box] = useBox();
  const s = box.w / (box.h > box.w ? 1080 : 1920);
  if (!hours || hours.closedMode === 'black') return <div ref={ref} className="vxs-closed is-black" />;
  const d = new Date(t);
  const next = nextOpening(hours, d);
  return (
    <div ref={ref} className="vxs-closed" style={{ '--s': `${s}px` }}>
      {hours.closedMode === 'clock' ? (
        <div className="vxs-closed-clock">{pad(d.getHours())}:{pad(d.getMinutes())}</div>
      ) : (
        <>
          <div className="vxs-closed-title">{hours.closedText || 'Estamos fechados'}</div>
          {next && <div className="vxs-closed-next">{next}</div>}
        </>
      )}
    </div>
  );
}

/** Alerta urgente: ocupa a tela inteira, por cima de tudo. */
export function AlertScreen({ alert, now }) {
  const [ref, box] = useBox();
  const s = box.w / (box.h > box.w ? 1080 : 1920);
  const th = ALERT_THEMES[alert.theme] || ALERT_THEMES.red;
  const t = useTick(1000, now);
  const since = alert.startedAt ? new Date(alert.startedAt) : null;
  const left = alert.until ? Math.max(0, Math.round((alert.until - t) / 60000)) : null;
  return (
    <div ref={ref} className={`vxs-alert vxs-alert-${alert.theme}`} role="alert" style={{ '--s': `${s}px`, '--al-bg': th.bg, '--al-fg': th.fg }}>
      <div className="vxs-alert-in">
        <svg className="vxs-alert-ico" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 3 2 20h20L12 3Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M12 10v4.5M12 17.2v.3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <div className="vxs-alert-title">{alert.title || 'Atenção'}</div>
        {alert.text && <div className="vxs-alert-text">{alert.text}</div>}
        <div className="vxs-alert-meta">
          {since && <>Aviso das {pad(since.getHours())}:{pad(since.getMinutes())}</>}
          {left != null && left > 0 && <> · termina em {left} min</>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- QR na tela (por cima da mídia) ---------------- */

const QR_PX = { s: 210, m: 270, l: 350 }; // altura do cartão no quadro de 1080 de altura

/**
 * QR por cima da mídia, no canto escolhido. O link é o do servidor de mídias, que conta a leitura
 * (por tela) e leva a pessoa ao destino. Desenhado em SVG: fica nítido em qualquer TV.
 */
export function MediaQr({ qr }) {
  const [ref, box] = useBox();
  if (!qr?.url) return null;
  const portrait = box.h > box.w;
  const s = box.w / (portrait ? 1080 : 1920);
  const h = (QR_PX[qr.size] || QR_PX.m) * s;
  const w = h * 0.84;
  const m = qrMatrix(qr.url);
  if (!m) return null;
  const n = m.length;
  const label = String(qr.label || '').slice(0, 40);
  const fs = label.length > 15 ? Math.max(5.2, (9 * 15) / label.length) : 9;
  const pad = 36 * s;
  const pos = { tl: { top: pad, left: pad }, tr: { top: pad, right: pad }, bl: { bottom: pad, left: pad }, br: { bottom: pad, right: pad } }[qr.position] || { bottom: pad, right: pad };
  return (
    <div ref={ref} className="vxs-mqr-layer" aria-hidden>
      <svg className="vxs-mqr" style={{ ...pos, width: w, height: h }} viewBox={`0 0 84 ${label ? 100 : 84}`} preserveAspectRatio="xMidYMid meet">
        <rect x="0" y="0" width="84" height={label ? 100 : 84} rx="7" fill="#fff" />
        <g transform={`translate(6 6) scale(${72 / n})`} shapeRendering="crispEdges">
          <path d={qrPath(m)} fill="#0E1A2B" />
        </g>
        {label && <text x="42" y="93" textAnchor="middle" fontSize={fs} fontWeight="700" fill="#0E1A2B" fontFamily="Manrope, Arial, sans-serif">{label}</text>}
      </svg>
    </div>
  );
}
