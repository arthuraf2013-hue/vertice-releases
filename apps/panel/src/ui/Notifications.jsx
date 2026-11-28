import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { healthIssue, healthText, formatDateTime, timeAgo } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useNow } from '../data/hooks.js';
import { Icon } from './Icon.jsx';

const seenKey = (uid, cid) => `vx-sino:${uid}:${cid}`;
const KIND_ICON = { 'tela-parada': 'alert', offline: 'xCircle', online: 'check', cobranca: 'wallet', teste: 'send' };

/**
 * Sino do painel: problemas das telas agora (tela preta, imagem parada, outro app por cima) e os
 * últimos avisos mandados por e-mail e WhatsApp pelo serviço de alertas.
 */
export function Notifications() {
  const { base, company, companyId, user, units } = useSession();
  const now = useNow();
  const screens = useCol(`${base}/screens`);
  const log = useCol(`${base}/alertLog`, { orderBy: ['at', 'desc'], limit: 12 });
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => { try { return Number(localStorage.getItem(seenKey(user?.uid, companyId))) || 0; } catch { return 0; } });
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const unitName = (id) => units.find((u) => u.id === id)?.name || '';
  const live = (screens || []).map((s) => ({ s, i: healthIssue(s, company?.alerts?.health, now) })).filter((x) => x.i);
  const unread = (log || []).filter((l) => (l.at || 0) > seen).length + live.length;
  const toggle = () => {
    setOpen((o) => !o);
    const t = Date.now();
    setSeen(t);
    try { localStorage.setItem(seenKey(user?.uid, companyId), String(t)); } catch { /* sem storage */ }
  };

  return (
    <div className="vx-bell" ref={ref}>
      <button type="button" className="vx-btn vx-btn-sm vx-btn-icon" onClick={toggle} aria-label={`Avisos${unread ? ` (${unread} novos)` : ''}`} aria-expanded={open}>
        <Icon name="bell" />
        {unread > 0 && <span className="vx-bell-dot">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="vx-pop vx-bell-pop">
          <div className="vx-pop-head"><b>Avisos</b><span className="vx-faint">Telas paradas agora e avisos enviados</span></div>
          {live.map(({ s, i }) => (
            <Link key={s.id} to="/telas" className="vx-bell-item is-live" onClick={() => setOpen(false)}>
              <Icon name="alert" />
              <span><b>{s.name} está com {i.label.toLowerCase()}</b><small>{healthText(s, i, unitName(s.unitId))}</small><small className="vx-faint">agora</small></span>
            </Link>
          ))}
          {(log || []).map((l) => (
            <div key={l.id} className="vx-bell-item">
              <Icon name={KIND_ICON[l.kind] || 'bell'} />
              <span><b>{String(l.text || '').replace(/^Vértice: /, '')}</b><small className="vx-faint" title={formatDateTime(l.at)}>{timeAgo(l.at, now)}{l.to?.length ? ` · enviado para ${l.to.length} contato(s)` : ''}</small></span>
            </div>
          ))}
          {!live.length && !log?.length && <div className="vx-pop-note">Nenhum aviso por enquanto. Configure em Empresa › Alertas.</div>}
          <Link to="/empresa?aba=alertas" className="vx-pop-item" onClick={() => setOpen(false)}><Icon name="edit" />Configurar alertas</Link>
        </div>
      )}
    </div>
  );
}
