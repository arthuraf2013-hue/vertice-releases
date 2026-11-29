import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { activationPlan, companyProfile } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useNow } from '../data/hooks.js';
import { Button } from './kit.jsx';
import { Icon } from './Icon.jsx';
import { useTour } from './Tour.jsx';

/**
 * "Caminho até 100%" no início: o que falta para a conta ficar completa, por frente (telas,
 * conteúdo, avisos), com o próximo passo em destaque. "Me mostre" abre o tutorial da Vera na tela;
 * "Abrir" leva à página. Some quando está tudo feito.
 */
export function ActivationCard() {
  const { base, company, companyId, user } = useSession();
  const navigate = useNavigate();
  const tour = useTour();
  const now = useNow();
  const screens = useCol(`${base}/screens`);
  const media = useCol(`${base}/media`);
  const playlists = useCol(`${base}/playlists`);
  const schedules = useCol(`${base}/schedules`);
  const overlays = useCol(`${base}/overlays`);
  const key = `vx-ativacao:${user?.uid || ''}:${companyId || ''}`;
  const [open, setOpenState] = useState(() => { try { return localStorage.getItem(key) === 'aberto'; } catch { return false; } });
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(`${key}:fechado`) === '1'; } catch { return false; } });
  const setOpen = (v) => { setOpenState(v); try { localStorage.setItem(key, v ? 'aberto' : 'fechado'); } catch { /* sem armazenamento */ } };

  const plan = useMemo(() => (screens && media && playlists && schedules && overlays
    ? activationPlan({ company, screens, media: media.filter((m) => m.type !== 'app'), playlists, schedules, overlays, now })
    : null), [company, screens, media, playlists, schedules, overlays, Math.floor(now / 60000)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!plan || plan.complete || hidden) return null;

  const go = (s) => {
    if (s.tour) tour.start(s.tour, { segment: companyProfile(company), has: { media: media.length, playlists: playlists.length, schedules: schedules.length } });
    else navigate(s.path);
  };
  const pct = Math.round((plan.done / plan.total) * 100);
  const faltam = plan.total - plan.done;

  return (
    <section className="vx-card vx-act" aria-labelledby="vx-act-t">
      <header className="vx-act-head">
        <div>
          <div className="vx-act-over"><Icon name="sparkles" />Caminho até 100%</div>
          <h2 id="vx-act-t">{faltam === 1 ? 'Falta 1 passo' : `Faltam ${faltam} passos`} para a sua rede ficar completa</h2>
          <p className="vx-faint">{plan.done} de {plan.total} feitos · {pct}%</p>
        </div>
        <div className="vx-row vx-row-tight">
          <Button size="sm" icon={open ? 'minimize' : 'chevronDown'} onClick={() => setOpen(!open)}>{open ? 'Recolher' : 'Ver todos'}</Button>
          <button type="button" className="vx-act-x" aria-label="Esconder o caminho até 100%" title="Esconder" onClick={() => { setHidden(true); try { localStorage.setItem(`${key}:fechado`, '1'); } catch { /* */ } }}><Icon name="x" /></button>
        </div>
      </header>
      <div className="vx-act-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>

      {plan.next && (
        <div className="vx-act-next">
          <div>
            <small>Próximo passo · {plan.next.module}</small>
            <b>{plan.next.title}</b>
            <span>{plan.next.detail}</span>
          </div>
          <Button variant="primary" icon={plan.next.tour ? 'eye' : 'arrowRight'} onClick={() => go(plan.next)}>{plan.next.tour ? 'Me mostre na tela' : 'Fazer agora'}</Button>
        </div>
      )}

      <div className="vx-act-mods">
        {plan.modules.map((m) => (
          <span key={m.id} className={`vx-act-mod ${m.done === m.total ? 'is-done' : ''}`}>
            {m.done === m.total && <Icon name="check" />}{m.title} <b>{m.done}/{m.total}</b>
          </span>
        ))}
      </div>

      {open && (
        <div className="vx-act-list">
          {plan.modules.map((m) => (
            <div key={m.id}>
              <h3>{m.title} <span>{m.done}/{m.total}</span></h3>
              <ul>
                {m.steps.map((s) => (
                  <li key={s.id} className={s.done ? 'is-done' : ''}>
                    <span className="vx-act-dot">{s.done ? <Icon name="check" /> : null}</span>
                    <div><b>{s.title}</b><small>{s.detail}</small></div>
                    <Button size="sm" icon={s.tour && !s.done ? 'eye' : 'arrowRight'} onClick={() => go(s.done ? { path: s.path } : s)}>{s.tour && !s.done ? 'Me mostre' : 'Abrir'}</Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
