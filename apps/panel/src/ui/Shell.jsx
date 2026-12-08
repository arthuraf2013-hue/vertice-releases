import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import { SetupGuideProvider } from './SetupGuide.jsx';
import { TourProvider } from './Tour.jsx';
import { ROLE_LABEL, companyProfile, navEssentials, businessProfile } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { api, isDemo, desktopConfigFile } from '../data/api.js';
import { Icon } from './Icon.jsx';
import { MyProfile } from './MyProfile.jsx';
import { Logo, Modal } from './kit.jsx';
import { AppUpdate } from './AppUpdate.jsx';
import { rebuildManifests } from '../data/manifests.js';
import { setAuditActor } from '../data/api.js';
import { useCol, useNow } from '../data/hooks.js';
import { activeAlert, endAlert } from '../pages/Alert.jsx';
import { Assistant } from './Assistant.jsx';
import { Notifications } from './Notifications.jsx';

// Itens com "app": só aparecem se a empresa tiver esse aplicativo configurado.
const NAV = [
  ['PAINEL', [['/', 'dashboard', 'Dashboard']]],
  ['OPERAÇÃO', [['/telas', 'screen', 'Telas'], ['/monitoramento', 'pulse', 'Monitoramento'], ['/mapa', 'map', 'Mapa de telas'], ['/capturas', 'camera', 'Capturas'], ['/tarefas', 'calendar', 'Tarefas agendadas'], ['/alerta', 'siren', 'Emergência'], ['/senhas', 'bell', 'Chamar senha', 'queue'], ['/cronometro', 'hourglass', 'Cronômetro', 'timer'], ['/aovivo', 'bolt', 'Ao vivo', 'aovivo']]],
  ['CONTEÚDO', [['/midias', 'image', 'Mídias'], ['/aplicativos', 'apps', 'Aplicativos'], ['/estudio', 'palette', 'Estúdio'], ['/biblioteca', 'library', 'Biblioteca'], ['/playlists', 'playlist', 'Playlists'], ['/programacao', 'calendar', 'Programação'], ['/sobreposicao', 'layers', 'Sobreposição'], ['/spots', 'volume', 'Spots de voz'], ['/comentarios', 'message', 'Interação'], ['/price', 'tag', 'Price'], ['/videowall', 'wall', 'Video wall']]],
  ['COMERCIAL', [['/anunciantes', 'megaphone', 'Anunciantes'], ['/crm', 'funnel', 'CRM'], ['/calculadora', 'calculator', 'Calculadora'], ['/midia-indoor', 'building', 'Mídia indoor'], ['/audiencia', 'users', 'Audiência'], ['/relatorios', 'chart', 'Relatórios'], ['/leituras-qr', 'qr', 'Leituras de QR']]],
  ['GESTÃO', [['/empresa', 'building', 'Empresa'], ['/energia', 'bolt', 'Energia das telas'], ['/loja', 'cart', 'Loja'], ['/indique', 'gift', 'Indique e ganhe'], ['/downloads', 'download', 'Downloads']]],
  ['AJUDA', [['/academia', 'school', 'Academia']]],
];

const VETTA_NAV = ['VETTA SISTEMAS', [['/vetta', 'wallet', 'Financeiro']]];

// "g" e depois a letra: vai direto para a página.
const ATALHOS_G = {
  d: ['/', 'Dashboard'], t: ['/telas', 'Telas'], m: ['/midias', 'Mídias'], p: ['/playlists', 'Playlists'],
  r: ['/programacao', 'Programação'], a: ['/aplicativos', 'Aplicativos'], e: ['/estudio', 'Estúdio'], c: ['/empresa', 'Empresa'],
};

/** Lista dos atalhos de teclado (tecla "?"). */
function ShortcutsHelp({ onClose }) {
  const linhas = [
    ['/', 'Buscar nesta página'],
    ['?', 'Mostrar estes atalhos'],
    ['Esc', 'Fechar a janela aberta'],
    ['Ctrl + S', 'Salvar a playlist aberta'],
    ...Object.entries(ATALHOS_G).map(([k, [, nome]]) => [`g  ${k}`, `Ir para ${nome}`]),
  ];
  return (
    <Modal open onClose={onClose} width={460} icon="question" title="Atalhos de teclado" subtitle="Funcionam fora dos campos de texto.">
      <dl className="vx-keys">
        {linhas.map(([k, d]) => <div key={k}><dt>{k.split('  ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{d}</dd></div>)}
      </dl>
    </Modal>
  );
}

export function Shell() {
  const loc = useLocation();
  const { isVetta, vettaRole, company, companyId, base, user, member } = useSession();
  useEffect(() => setAuditActor({ uid: user?.uid || null, name: member?.name || user?.name || user?.email || '', companyId }), [user?.uid, member?.name, companyId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Atalhos de operação (senha, cronômetro) só para quem tem o aplicativo.
  const liveApps = useCol(base ? `${base}/media` : null, { where: [['app.kind', 'in', ['queue', 'timer', 'scoreboard', 'raffle', 'goal', 'visitors', 'wheel', 'parcels', 'coupon', 'pulse']]] });
  const kinds = new Set((liveApps || []).map((m) => m.app?.kind));
  if ([...kinds].some((k) => !['queue', 'timer'].includes(k))) kinds.add('aovivo');
  // Ordem das páginas dentro de cada grupo: alfabética (padrão) ou a ordem de configuração
  // (a sequência de uso: telas → mídias → playlists → programação…). Fica salva por pessoa.
  const ordemKey = `vx-menu-ordem:${user?.uid || ''}`;
  const [ordem, setOrdemState] = useState(() => { try { return localStorage.getItem(ordemKey) || 'alfabetica'; } catch { return 'alfabetica'; } });
  const setOrdem = (o) => { setOrdemState(o); try { localStorage.setItem(ordemKey, o); } catch { /* sem armazenamento */ } };
  const NAV_ON = NAV.map(([g, items]) => {
    const list = items.filter((it) => !it[3] || kinds.has(it[3]));
    return [g, ordem === 'alfabetica' ? [...list].sort((a, b) => a[2].localeCompare(b[2], 'pt-BR')) : list];
  });
  // Conta só da Vetta (sem empresa): só o console.
  // Menu essencial pelo ramo: com o perfil do negócio escolhido, começa só com o que o ramo usa
  // (o resto em "Mostrar todos os módulos"). Sem perfil, o menu completo, como sempre foi.
  const segment = companyProfile(company);
  const modeKey = `vx-menu:${user?.uid || ''}:${companyId || ''}`;
  const [mode, setModeState] = useState(() => { try { return localStorage.getItem(modeKey); } catch { return null; } });
  const essential = !!segment && mode !== 'completo';
  const setMode = (m) => { setModeState(m); try { localStorage.setItem(modeKey, m); } catch { /* sem armazenamento */ } };
  const keep = navEssentials(segment, [...(kinds.has('queue') ? ['/senhas'] : []), ...(kinds.has('timer') ? ['/cronometro'] : []), ...(kinds.has('aovivo') ? ['/aovivo'] : []), loc.pathname.replace(/\/$/, '') || '/']);
  const NAV_SHOWN = essential ? NAV_ON.map(([g, items]) => [g, items.filter(([to]) => keep.has(to))]).filter(([, items]) => items.length) : NAV_ON;
  const hiddenCount = NAV_ON.reduce((n, [, items]) => n + items.length, 0) - NAV_SHOWN.reduce((n, [, items]) => n + items.length, 0);
  const vettaNav = vettaRole === 'revenda' ? ['REVENDA', [['/vetta', 'building', 'Meus clientes']]] : VETTA_NAV;
  const nav = company ? (isVetta ? [...NAV_SHOWN, vettaNav] : NAV_SHOWN) : [vettaNav];
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [loc.pathname]);
  // Título da aba do navegador com a página e a empresa ("Telas · Padaria · Vértice").
  useEffect(() => {
    const path = loc.pathname.replace(/\/$/, '') || '/';
    const item = [...NAV, VETTA_NAV].flatMap(([, items]) => items).find(([to]) => (to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`)));
    document.title = [item?.[2], company?.name, 'Vértice'].filter(Boolean).join(' · ');
  }, [loc.pathname, company?.name]);
  // Atalhos de teclado: "/" busca na página, "g" + letra vai para uma página, "?" mostra a lista.
  const navigate = useNavigate();
  const [atalhos, setAtalhos] = useState(false);
  useEffect(() => {
    let g = 0;
    const onKey = (e) => {
      const el = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || el?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.vx-modal')) return;
      if (e.key === '/') {
        const busca = document.querySelector('.vx-main .vx-search input, .vx-page .vx-search input');
        if (busca) { e.preventDefault(); busca.focus(); busca.select(); }
      } else if (e.key === '?') {
        setAtalhos(true);
      } else if (e.key === 'g') {
        g = Date.now();
      } else if (Date.now() - g < 1200 && ATALHOS_G[e.key]) {
        g = 0;
        navigate(ATALHOS_G[e.key][0]);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate]);
  return (
    <SetupGuideProvider>
      <TourProvider>
    <div className="vx-app">
      {atalhos && <ShortcutsHelp onClose={() => setAtalhos(false)} />}
      <nav className={`vx-nav ${navOpen ? 'is-open' : ''}`} aria-label="Principal">
        <div className="vx-nav-brand"><Logo size={36} /></div>
        <div className="vx-nav-scroll">
        {nav.map(([group, items]) => (
          <div key={group}>
            <div className="vx-nav-group vx-overline">{group}</div>
            {items.map(([to, icon, label]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `vx-nav-item ${isActive ? 'is-active' : ''}`}>
                {({ isActive }) => (
                  <>
                    <Icon name={icon} />
                    {label}
                    {isActive && <span className="vx-apex" aria-hidden />}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="vx-nav-order" role="radiogroup" aria-label="Ordem do menu">
          <span>Ordem</span>
          <button type="button" role="radio" aria-checked={ordem === 'alfabetica'} className={ordem === 'alfabetica' ? 'is-on' : ''} onClick={() => setOrdem('alfabetica')} title="Páginas de cada grupo em ordem alfabética">A–Z</button>
          <button type="button" role="radio" aria-checked={ordem === 'configuracao'} className={ordem === 'configuracao' ? 'is-on' : ''} onClick={() => setOrdem('configuracao')} title="Na sequência em que se configura: telas, mídias, playlists, programação…">Configuração</button>
        </div>
        {segment && (
          <button type="button" className="vx-nav-more" onClick={() => setMode(essential ? 'completo' : 'essencial')}>
            <Icon name={essential ? 'apps' : 'minimize'} />
            {essential ? `Mostrar todos os módulos (+${hiddenCount})` : `Só o essencial para ${businessProfile(segment).label.split(' ')[0].replace(/[^\p{L}]/gu, '').toLowerCase()}`}
          </button>
        )}
        </div>
        {/* Fora da rolagem: a versão e o botão de atualizar ficam sempre à vista. */}
        <AppUpdate />
      </nav>
      {navOpen && <div className="vx-nav-scrim" onClick={() => setNavOpen(false)} />}
      <div className="vx-main">
        <Topbar onMenu={() => setNavOpen(true)} />
        {isDemo && (
          <div className="vx-demo-bar">
            <Icon name="eye" />
            {desktopConfigFile ? (
              <>Modo demonstração: os dados são de exemplo. Para usar de verdade, preencha <code>{desktopConfigFile}</code> e reabra o Vértice.</>
            ) : (
              <>Modo demonstração: os dados são de exemplo e ficam só nesta aba. Configure o Firebase no arquivo <code>.env</code> para usar de verdade.</>
            )}
          </div>
        )}
        {company && <LicenseBar />}
        {company && <AlertBar />}
        <main className="vx-content">
          <Outlet />
        </main>
        {company && <MobileDock kinds={kinds} />}
        {company && <Assistant />}
      </div>
    </div>
      </TourProvider>
    </SetupGuideProvider>
  );
}

/** Atalhos fixos embaixo no celular: o que a equipe faz no dia a dia. */
function MobileDock({ kinds }) {
  const items = [
    ['/', 'dashboard', 'Início'],
    ['/telas', 'screen', 'Telas'],
    kinds.has('queue') ? ['/senhas', 'bell', 'Senhas'] : ['/midias', 'image', 'Mídias'],
    ['/price', 'tag', 'Preços'],
    ['/alerta', 'siren', 'Alerta'],
  ];
  return (
    <nav className="vx-dock" aria-label="Atalhos">
      {items.map(([to, icon, label]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'is-active' : '')}><Icon name={icon} />{label}</NavLink>
      ))}
    </nav>
  );
}

/** Alerta urgente no ar: sempre à vista, com o botão de encerrar. */
function AlertBar() {
  const { company, base, companyId, can, member } = useSession();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const a = activeAlert(company, now);
  if (!a) return null;
  return (
    <div className="vx-alert-bar" role="alert">
      <Icon name="siren" />
      <span><b>Alerta urgente nas telas:</b> {a.title}{a.until ? ` · até ${new Date(a.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
      <span className="vx-license-actions">
        <Link to="/alerta">Ver</Link>
        {can('editor') && <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await endAlert(base, companyId, { id: a.id, by: member?.name }); } finally { setBusy(false); } }}>Encerrar</button>}
      </span>
    </div>
  );
}

/** Aviso de licença: teste acabando, mensalidade vencida ou telas paradas. */
function LicenseBar() {
  const { license, settings, companyId, can } = useSession();
  // Enquanto bloqueada, nada foi publicado: ao voltar, publica tudo que mudou nesse meio-tempo.
  useEffect(() => {
    const key = `vx-blocked-${companyId}`;
    let was = false;
    try { was = localStorage.getItem(key) === '1'; localStorage.setItem(key, license.blocked ? '1' : '0'); } catch { /* sem storage */ }
    if (was && !license.blocked && can('editor')) rebuildManifests(companyId).catch(() => {});
  }, [license.blocked, companyId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!license.warn) return null;
  const wa = settings.supportWhatsApp;
  return (
    <div className={`vx-license-bar is-${license.blocked ? 'blocked' : 'warn'}`} role={license.blocked ? 'alert' : 'status'}>
      <Icon name={license.blocked ? 'alert' : 'clock'} />
      <span><b>{license.title}.</b> {license.text}</span>
      <span className="vx-license-actions">
        <Link to="/empresa?aba=licenca">Ver plano</Link>
        {wa && <a href={`https://wa.me/${wa}?text=${encodeURIComponent('Olá! Quero regularizar a assinatura do Vértice.')}`} target="_blank" rel="noreferrer">Falar com a Vetta</a>}
      </span>
    </div>
  );
}

function Topbar({ onMenu }) {
  const { company, units, unitId, setUnitId, theme, setTheme, user, member, role } = useSession();
  return (
    <header className="vx-topbar">
      <button type="button" className="vx-btn vx-btn-icon vx-menu-btn" onClick={onMenu} aria-label="Abrir menu"><Icon name="layers" /></button>
      {company ? <UnitPicker company={company} units={units} value={unitId} onChange={setUnitId} /> : <span className="vx-unit-company" style={{ fontWeight: 600 }}>Console da Vetta Sistemas</span>}
      <div className="vx-topbar-right">
        {company && <Notifications />}
        <button type="button" className="vx-btn vx-btn-sm" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          {theme === 'dark' ? 'Painel claro' : 'Sala de controle'}
        </button>
        <UserMenu name={member?.name || user?.name || user?.email} email={user?.email} role={company ? ROLE_LABEL[role] : 'Vetta Sistemas'} />
      </div>
    </header>
  );
}

/** Seletor de unidade: filtra telas e monitoramento pela loja escolhida. */
function UnitPicker({ company, units, value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(() => setOpen(false));
  const current = units.find((u) => u.id === value);
  return (
    <div className="vx-unit" ref={ref}>
      <button type="button" className="vx-unit-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="listbox">
        <span className="vx-tile is-neutral"><Icon name="pin" /></span>
        <span className="vx-unit-text">
          <span className="vx-unit-company">{company?.name || 'Sua empresa'}</span>
          <span className="vx-unit-name">{current ? current.name : 'Todas as unidades'}</span>
        </span>
        <Icon name="chevronDown" />
      </button>
      {open && (
        <div className="vx-pop vx-unit-pop" role="listbox">
          {[{ id: 'all', name: 'Todas as unidades' }, ...units].map((u) => (
            <button key={u.id} type="button" role="option" aria-selected={value === u.id} className={`vx-pop-item ${value === u.id ? 'is-active' : ''}`} onClick={() => { onChange(u.id); setOpen(false); }}>
              <Icon name={u.id === 'all' ? 'layers' : 'pin'} />
              {u.name}
              {value === u.id && <Icon name="check" className="vx-pop-check" />}
            </button>
          ))}
          {!units.length && <div className="vx-pop-note">Cadastre unidades em Telas › Unidades.</div>}
        </div>
      )}
    </div>
  );
}

function UserMenu({ name = '', email, role }) {
  const { company } = useSession();
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState(false);
  const ref = useOutside(() => setOpen(false));
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="vx-user" ref={ref}>
      <button type="button" className="vx-avatar" onClick={() => setOpen((o) => !o)} aria-label="Conta" aria-expanded={open}>{initials || <Icon name="user" />}</button>
      {open && (
        <div className="vx-pop vx-user-pop">
          <div className="vx-pop-head"><b>{name}</b><span>{email}</span><span className="vx-faint">{role}</span></div>
          {company && <button type="button" className="vx-pop-item" onClick={() => { setOpen(false); setProfile(true); }}><Icon name="user" />Meu perfil e WhatsApp</button>}
          <button type="button" className="vx-pop-item" onClick={() => api.auth.signOut()}><Icon name="logout" />Sair</button>
        </div>
      )}
      {profile && <MyProfile onClose={() => setProfile(false)} />}
    </div>
  );
}

function useOutside(fn) {
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && fn();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  });
  return ref;
}
