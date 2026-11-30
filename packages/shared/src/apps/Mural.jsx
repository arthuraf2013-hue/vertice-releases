import { MURAL_TEMPLATES, NOTICE_CATEGORIES, NOTICE_SAMPLES, muralPages, muralPageIndex, untilLabel } from '../mural.js';
import { useNow } from './DataApps.jsx';

/**
 * Mural de Recados na TV. Recados urgentes ganham uma tela só deles, em vermelho, antes dos outros;
 * o resto passa em páginas conforme o modelo. Sem recados, mostra exemplos na prévia e um aviso na TV.
 */
export function NoticesView({ c, now, portrait, preview }) {
  const t = useNow(1000, now);
  const tpl = MURAL_TEMPLATES[c.template] ? c.template : 'cortica';
  const title = c.title || 'Mural de Recados';
  const real = muralPages(c.notices, { template: tpl, portrait, now: t });
  const sample = !real.length && preview;
  const pages = sample ? muralPages(NOTICE_SAMPLES, { template: tpl, portrait, now: t }) : real;
  if (!pages.length) {
    return <div className={`vxa-mu vxa-mu-${tpl}`}><MuHead title={title} tpl={tpl} /><div className="vxa-mu-empty">Nenhum recado no mural.</div></div>;
  }
  const page = pages[muralPageIndex(pages.length, c.everySec, now == null ? t : now)];
  if (page.urgent) return <UrgentScreen n={page.items[0]} />;
  const n = page.items.length;
  return (
    <div className={`vxa-mu vxa-mu-${tpl} ${portrait ? 'col' : ''}`}>
      <MuHead title={title} tpl={tpl} />
      <div className={`vxa-mu-grid n${n}`}>
        {page.items.map((it, i) => <Note key={it.id} n={it} tpl={tpl} i={i} />)}
      </div>
      {pages.length > 1 && <div className="vxa-mu-dots">{pages.map((p, i) => <i key={i} className={p === page ? 'is-on' : ''} />)}</div>}
    </div>
  );
}

function MuHead({ title, tpl }) {
  return <div className="vxa-mu-head"><span>{title}</span>{tpl === 'corporativo' && <small>Comunicação interna</small>}</div>;
}

function Note({ n, tpl, i }) {
  const cat = NOTICE_CATEGORIES[n.category] || NOTICE_CATEGORIES.geral;
  const until = untilLabel(n.until);
  const tilt = tpl === 'cortica' ? { transform: `rotate(${[-1.6, 1.2, -0.8][i % 3]}deg)` } : undefined;
  return (
    <article className={`vxa-mu-note ${n.pinned ? 'is-pinned' : ''}`} style={{ '--mu-paper': cat.paper, '--mu-ink': cat.ink, '--mu-accent': cat.accent, ...tilt }}>
      {tpl === 'cortica' && <i className="vxa-mu-pin" />}
      <div className="vxa-mu-meta"><b>{cat.label}</b>{n.pinned && <em>Fixado</em>}</div>
      {n.title && <h3>{n.title}</h3>}
      {n.text && <p>{n.text}</p>}
      <footer>
        {until && <span className="vxa-mu-until">{until}</span>}
        {n.author && <span className="vxa-mu-author">— {n.author}</span>}
      </footer>
    </article>
  );
}

function UrgentScreen({ n }) {
  const until = untilLabel(n.until);
  return (
    <div className="vxa-mu-urgent">
      <div className="vxa-mu-urgent-tag">Recado urgente</div>
      {n.title && <h2>{n.title}</h2>}
      {n.text && <p>{n.text}</p>}
      <div className="vxa-mu-urgent-foot">{[n.author && `— ${n.author}`, until].filter(Boolean).join('   ·   ')}</div>
    </div>
  );
}
