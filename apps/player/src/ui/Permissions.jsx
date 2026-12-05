import { useCallback, useEffect, useRef, useState } from 'react';
import { can, host, shell } from '../services/host.js';
import { local } from '../services/platform.js';
import { permissionList, permissionsPending } from '../services/permissions.js';

const SKIP_KEY = 'perm:skipped';
const PKG = 'br.com.vettasistemas.vertice.player';

/**
 * Permissões que o player exige no Android. Enquanto faltar alguma, a tela de permissões fica no
 * lugar da programação. Confere de novo a cada 3 s e sempre que o player volta para a frente.
 */
export function usePermissions(enabled = true) {
  const [state, setState] = useState(null);
  const [skipped, setSkipped] = useState(() => local.get(SKIP_KEY) || []);
  const active = enabled && shell === 'android' && can.launcher;
  const refresh = useCallback(() => (active ? host.launcherState().then(setState).catch(() => setState(null)) : Promise.resolve()), [active]);
  const pending = active && permissionsPending(state, skipped);
  useEffect(() => {
    if (!active) return undefined;
    refresh();
    const t = setInterval(refresh, pending ? 3000 : 5 * 60_000);
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [active, pending, refresh]);
  const skip = (key) => {
    const next = [...new Set([...skipped, key])];
    local.set(SKIP_KEY, next);
    setSkipped(next);
  };
  return { pending, list: permissionList(state, skipped), refresh, skip };
}

export function PermissionsScreen({ list, refresh, skip }) {
  const ref = useRef(null);
  const [tried, setTried] = useState({});
  const [aviso, setAviso] = useState('');
  const missing = list.filter((p) => p.status === 'missing');

  // Foco no primeiro "Liberar" que falta; setas do controle andam entre os botões.
  useEffect(() => {
    const el = ref.current?.querySelector('.vx-perm-row.is-missing button');
    if (el && !ref.current.contains(document.activeElement)) el.focus();
  }, [missing.length]);
  useEffect(() => {
    const onKey = (e) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || document.querySelector('.vx-op-panel')) return;
      const btns = [...(ref.current?.querySelectorAll('button') || [])];
      if (!btns.length) return;
      e.preventDefault();
      const i = btns.indexOf(document.activeElement);
      const d = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1;
      btns[(i + d + btns.length) % btns.length].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const liberar = async (p) => {
    setAviso(p.hint);
    setTried((t) => ({ ...t, [p.key]: true }));
    try {
      if (p.open === 'launcher') {
        const r = await host.makeDefaultLauncher();
        if (r?.how === 'travada') setAviso('Esta TV não deixa trocar a tela inicial pela tela. Use o comando ADB abaixo, ou toque em "Não tem essa opção".');
      } else {
        // Se a pessoa não voltar das configurações, o player volta sozinho em 2 min.
        await host.openSettings(p.open, { backInSec: 120 });
      }
    } catch (e) {
      setAviso(`Não abriu a configuração: ${e?.message || e}`);
    }
    setTimeout(refresh, 800);
  };

  const done = list.length - missing.length; // 'na' e pulada contam como resolvidas
  return (
    <div className="tv tv-system vx-perm" ref={ref}>
      <div className="vx-perm-box">
        <div className="tv-over">ANTES DE COMEÇAR · {done} DE {list.length}</div>
        <h1 className="tv-title">Libere as permissões do player</h1>
        <p className="tv-help">Sem elas o player não abre ao ligar a TV, não volta para a frente e não se atualiza sozinho. Leva 1 minuto, com o controle.</p>
        <div className="vx-perm-bar"><i style={{ width: `${(done / Math.max(1, list.length)) * 100}%` }} /></div>
        <ol className="vx-perm-list">
          {list.map((p, i) => (
            <li key={p.key} className={`vx-perm-row is-${p.status}`}>
              <span className="vx-perm-n">{p.status === 'ok' ? '✓' : p.status === 'skipped' || p.status === 'na' ? '–' : i + 1}</span>
              <div className="vx-perm-text">
                <b>{p.title}</b>
                <span>{p.status === 'na' ? p.naText : p.status === 'skipped' ? 'Este aparelho não tem essa opção (pulada).' : tried[p.key] && p.status === 'missing' ? p.hint : p.why}</span>
              </div>
              {p.status === 'missing' && (
                <div className="vx-perm-actions">
                  <button type="button" className="vx-op-btn" onClick={() => liberar(p)}>{tried[p.key] ? 'Abrir de novo' : 'Liberar'}</button>
                  {tried[p.key] && <button type="button" className="vx-op-btn vx-op-soft" onClick={() => skip(p.key)}>Não tem essa opção</button>}
                </div>
              )}
              {p.status === 'ok' && <span className="vx-perm-ok">Liberado</span>}
            </li>
          ))}
        </ol>
        {aviso && <p className="vx-perm-aviso">{aviso}</p>}
        <p className="vx-perm-adb">TV Box que não deixa liberar pela tela? Pelo ADB, uma vez, resolve tela inicial, sobrepor e atualização:<code>adb shell dpm set-device-owner {PKG}/.AdminReceiver</code></p>
      </div>
    </div>
  );
}
