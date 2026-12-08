import { useEffect, useMemo, useRef, useState } from 'react';
import { ORDER_BOARD_DEFAULTS, screenDisplay, ROTATIONS, isOpen, volumeAt, alertFor, handoffNow, dueSpot, SPOT_RATE } from '@vertice/shared';
import { local } from './services/platform.js';
import { LayoutGrid, ClosedScreen, AlertScreen, useAudio } from '@vertice/shared/apps';
import { setClockOffset, clockOffset } from './services/clock.js';
import { alarm, speak, speakAndWait, dingDong } from './services/speak.js';
import { createDevice } from './services/device.js';
import { hasFirebase } from './services/firebase.js';
import { SystemScreen } from './ui/SystemScreen.jsx';
import { Playback } from './ui/Playback.jsx';
import { OrderOverlay, OrderSidebar, OrderBoard, useReadyAnnouncer, chaveDoPronto } from './ui/Orders.jsx';
import { OperatorMenu } from './ui/OperatorMenu.jsx';
import { WindowBar } from './ui/WindowBar.jsx';
import { can, host } from './services/host.js';
import { createUpdater } from './services/updater.js';
import { startRemote } from './services/remote.js';
import { createStats } from './services/stats.js';
import { WallPlayback } from './ui/WallPlayback.jsx';
import { startWatchdog } from './services/watchdog.js';
import { startHealth } from './services/health.js';
import { startTasks } from './services/tasks.js';
import { OverlayLayer } from './ui/Overlay.jsx';
import { usePermissions, PermissionsScreen } from './ui/Permissions.jsx';
import { startTracking } from './services/location.js';
import { watchTriggers } from './services/gatilhos.js';
import { collectVitals } from './services/diagnostics.js';
import { permissionList } from './services/permissions.js';
import { demoState, demoReady } from './demo.js';

export function App() {
  const demo = new URLSearchParams(location.search).get('demo') || (!hasFirebase ? 'pairing' : null);
  return demo ? <Demo kind={demo} /> : <Live />;
}

function Demo({ kind }) {
  if (kind === 'perm') {
    // Demonstração da tela de permissões (duas liberadas, três faltando).
    const fake = { kind: 'android', isDefault: false, canAutoOpen: false, canInstall: true, exactAlarms: false, noBatteryLimit: true };
    return <div className="tv-root"><div className="tv-stage"><PermissionsScreen list={permissionList(fake, [])} refresh={() => {}} skip={() => {}} /></div></div>;
  }
  return <DemoState kind={kind} />;
}

function DemoState({ kind }) {
  const [state, setState] = useState(() => demoState(kind));
  useEffect(() => {
    if (!state.addLater) return;
    const t = setTimeout(() => setState((s) => ({ ...s, orders: [...s.orders, demoReady] })), 1000);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Screen state={state} device={null} />;
}

function Live() {
  const [state, setState] = useState(null);
  const deviceRef = useRef(null);
  const [svc, setSvc] = useState({});
  const [signals, setSignals] = useState({ open: 0, identify: 0 });
  useEffect(() => {
    const d = createDevice(setState);
    deviceRef.current = d;
    setState(d.getState());
    d.start();
    // Atualização automática e comandos do painel (Recarregar, Reiniciar, Ver tela, Diagnóstico…).
    const updater = createUpdater();
    updater.start();
    const remote = startRemote({
      device: d,
      updater,
      ui: {
        identify: () => setSignals((x) => ({ ...x, identify: x.identify + 1 })),
        openMenu: () => setSignals((x) => ({ ...x, open: x.open + 1 })),
      },
    });
    // Relatórios: exibições por mídia, somadas no aparelho e enviadas a cada 5 min.
    // Energia: minutos ligada no dia, separando os de fora do horário de funcionamento.
    const stats = createStats(d, { isClosed: () => !isOpen(d.getState().manifest?.hours) });
    // Alerta de tela parada: tela preta, imagem parada ou outro app por cima.
    const health = startHealth({ device: d, isActive: () => activeRef.current });
    // Vigia: recarga diária de madrugada e recuperação de memória/erros (não recarrega no meio do pareamento).
    startWatchdog({ reload: () => host.reload(), isBusy: () => d.getState().phase === 'pairing' });
    // Tarefas agendadas do launcher: TV, app em horário e manutenção (alarmes do Android).
    const tasks = startTasks({ device: d, updater, isBusy: () => d.getState().phase !== 'paired' || !!document.querySelector('.vx-op-panel') });
    setSvc({ updater, remote, stats, health, tasks });
  }, []);
  if (!state) return null;
  return <Screen state={state} device={deviceRef.current} updater={svc.updater} remote={svc.remote} stats={svc.stats} health={svc.health} tasks={svc.tasks} signals={signals} />;
}

// A TV deve estar tocando a programação agora? (o vigia da imagem só confere nesse caso)
const activeRef = { current: false };

function Screen({ state, device, updater, remote, stats, health, tasks, signals }) {
  const { phase, manifest, network } = state;
  const cache = device?.cache || state.cache;
  const [empty, setEmpty] = useState(false);
  // Android: enquanto faltar permissão (tela inicial, sobrepor, instalar…), a tela de permissões fica no lugar da programação.
  const perm = usePermissions(!!device, { location: !!manifest?.tracking?.on });
  const config = useMemo(() => ({ ...ORDER_BOARD_DEFAULTS, ...(manifest?.orderBoard || {}) }), [manifest]);
  const { board, queue, shift, latestId } = useReadyAnnouncer(state.orders || [], config, manifest?.screen?.unitId);
  const display = useMemo(() => screenDisplay(manifest?.screen || {}), [manifest]);
  const geo = useGeometry(display);
  const calibrating = useUntil(manifest?.screen?.calibrateUntil);
  setClockOffset(state.clockOffset);
  const now = useTick(5000);
  const open = isOpen(manifest?.hours, new Date(now));
  const volume = manifest?.hours ? volumeAt(manifest.hours, new Date(now)) / 100 : 1;
  const alert = alertFor(manifest?.alert, manifest?.screen?.id, now + clockOffset());
  useAlertSound(alert);
  // O que está tocando agora (para baixar o som ambiente quando entra um vídeo com som).
  const [nowItem, setNowItem] = useState(null);
  const onNowPlaying = (it) => { setNowItem(it); device?.setNowPlaying(it); health?.setItem(it); };
  // Fora do player de propósito (tarefa agendada): o vigia da imagem não confere.
  const away = !!handoffNow(manifest?.tasks || [], manifest?.hours || null, new Date(now));
  activeRef.current = !!(device && !perm.pending && phase === 'paired' && manifest && open && !away && !alert && !state.licenseBlocked && config.mode !== 'full' && !empty && !manifest.screen?.pin);
  useEffect(() => { if (manifest) tasks?.refresh(); }, [manifest, tasks]);
  // Manter o player na frente (configurado por tela no painel).
  const stayKey = `${!!manifest?.stayFront?.on}:${manifest?.stayFront?.sec || 30}`;
  useEffect(() => { if (manifest && can.stayFront) host.setStayFront(manifest.stayFront); }, [stayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Localização em tempo real (tela em veículo): liga/desliga pelo painel.
  const trackKey = manifest?.tracking?.on ? `on:${manifest.tracking.sec}` : 'off';
  useEffect(() => {
    if (!device || trackKey === 'off') return undefined;
    return startTracking({
      sec: manifest.tracking.sec,
      writePosition: (data) => device.writeLive('position', data),
      writeTrack: (date, points) => device.writeTrack(date, points),
    });
  }, [trackKey, device]); // eslint-disable-line react-hooks/exhaustive-deps
  // Saúde do aparelho a cada 15 min (espaço, memória, temperatura, quedas): previsão de falha no painel.
  useEffect(() => {
    if (!device || phase !== 'paired') return undefined;
    const run = () => collectVitals().then((v) => device.setVitals?.(v)).catch(() => {});
    const first = setTimeout(run, 60_000);
    const t = setInterval(run, 15 * 60_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [device, phase]);
  // Gatilhos da programação (clima, planilha, área do veículo): busca o que as mídias usam.
  const manifestNow = useRef(manifest);
  manifestNow.current = manifest;
  useEffect(() => watchTriggers(() => manifestNow.current), []);
  // Tela inicial padrão: confere ao abrir, a cada 10 min e quando o player volta para a frente.
  useEffect(() => {
    if (!device || phase !== 'paired' || !can.launcher) return undefined;
    const check = () => host.launcherState().then((h) => h && device.setHome(h)).catch(() => {});
    check();
    const t = setInterval(check, 10 * 60_000);
    const vis = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [device, phase]);
  // Sobreposição: dentro do player e, no Android, por cima de outros apps quando ele sai da frente.
  const showOverlay = phase === 'paired' && !!manifest?.overlays?.length && !state.licenseBlocked && open && config.mode !== 'full';
  // Som ambiente: no expediente, ou 24 h se a tela estiver configurada para tocar sempre.
  const ambientOn = (open || !!manifest?.ambient?.always) && !alert && !state.licenseBlocked && phase !== 'pairing';
  // Spots de voz: tocam de tempos em tempos (o som ambiente abaixa enquanto falam).
  const spotOn = useSpots(manifest?.spots, { enabled: open && !alert && !state.licenseBlocked && phase === 'paired', volume });
  useAmbient(manifest?.ambient, { enabled: ambientOn, duck: (open && hasSound(nowItem)) || spotOn, volume });

  let body;
  const sair = { detail: state.errorDetail, onRetry: () => device?.retry(), onReset: () => device?.resetData() };
  if (phase === 'boot') body = <SystemScreen variant="boot" network={network} {...sair} />;
  else if (phase === 'error' && !manifest) body = <SystemScreen variant="offline" network={network} {...sair} />;
  else if (phase === 'pairing') body = <SystemScreen variant="pairing" code={state.code} codeExpiresAt={state.codeExpiresAt} network={network} />;
  else if (state.licenseBlocked) body = <SystemScreen variant="blocked" network={network} screenCode={manifest?.screen?.code} companyName={manifest?.company?.name} />;
  else if (!manifest) body = <SystemScreen variant={network?.online === false ? 'offline' : 'boot'} network={network} />;
  else if (config.mode === 'full') {
    body = <OrderBoard board={board} config={config} latestId={latestId} companyName={manifest.company?.name} />;
  } else {
    const firstSync = state.sync?.status === 'syncing' && state.sync.done === 0 && network?.online === false;
    const content = (
      <>
        {!open ? (
          // Fora do expediente: nada toca (nem conta exibição).
          <ClosedScreen hours={manifest.hours} />
        ) : manifest.wall ? (
          <WallPlayback manifest={manifest} cache={cache} cacheVersion={state.cacheVersion} clockOffset={state.clockOffset || 0} onNowPlaying={onNowPlaying} onEmpty={setEmpty} onPlayed={(it, s) => stats?.record(it, s)} />
        ) : manifest.layout ? (
          <LayoutGrid
            layout={manifest.layout}
            logoSrc={manifest.layout.bar?.logo ? cache.src(manifest.layout.bar.logo) : null}
            main={<Playback manifest={manifest} cache={cache} cacheVersion={state.cacheVersion} volume={volume} onNowPlaying={onNowPlaying} onEmpty={setEmpty} onPlayed={(it, s) => stats?.record(it, s)} />}
            zone={(z) => <ZonePlayback items={manifest.layout.zones[z]} screen={manifest.screen} cache={cache} cacheVersion={state.cacheVersion} onPlayed={(it, s) => stats?.record(it, s)} />}
          />
        ) : (
          <Playback manifest={manifest} cache={cache} cacheVersion={state.cacheVersion} volume={volume} onNowPlaying={onNowPlaying} onEmpty={setEmpty} onPlayed={(it, s) => stats?.record(it, s)} />
        )}
        {open && empty && <SystemScreen variant={firstSync ? 'syncing' : 'empty'} network={network} screenCode={manifest.screen?.code} companyName={manifest.company?.name} />}
      </>
    );
    body = config.mode === 'sidebar' ? (
      <div className="tv tv-split"><div className="tv-split-media">{content}</div><OrderSidebar board={board} config={config} latestId={latestId} /></div>
    ) : (
      <div className="tv">{content}</div>
    );
  }

  if (perm.pending) body = <PermissionsScreen list={perm.list} refresh={perm.refresh} skip={perm.skip} />;

  return (
    <div className="tv-root" style={geo.root}>
      <div className="tv-stage" style={geo.stage}>
        {body}
        {showOverlay && <OverlayLayer layers={manifest.overlays} cache={cache} cacheVersion={state.cacheVersion} />}
        {config.mode === 'overlay' && queue[0] && <OrderOverlay key={chaveDoPronto(queue[0])} order={queue[0]} config={config} onDone={shift} />}
        {alert && phase !== 'pairing' && !state.licenseBlocked && <AlertScreen alert={alert} />}
        {calibrating && <Calibration display={display} screen={manifest?.screen} />}
      </div>
      <OperatorMenu state={state} device={device} updater={updater} remote={remote} openSignal={signals?.open} identifySignal={signals?.identify} />
      {can.window && <WindowBar />}
    </div>
  );
}

/**
 * Gira e posiciona o conteúdo conforme o painel.
 * A TV Box quase sempre manda sinal horizontal; numa TV pendurada na vertical o player
 * gira o conteúdo 90° ou 270° (depende de que lado ficou o botão da TV).
 */
function useGeometry(display) {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return useMemo(() => {
    const { w, h } = size;
    const r = display.rotation;
    const portrait = r === 90 || r === 270;
    const lw = portrait ? h : w;
    const lh = portrait ? w : h;
    const u = portrait ? Math.min(lw / 1080, lh / 1920) : Math.min(lw / 1920, lh / 1080);
    const rot = {
      0: 'none',
      90: 'rotate(90deg) translateY(-100%)',
      180: 'rotate(180deg) translate(-100%, -100%)',
      270: 'rotate(-90deg) translateX(-100%)',
    }[r];
    const z = display.zoom / 100;
    const moved = display.offsetX || display.offsetY || z !== 1;
    return {
      root: { width: lw, height: lh, transform: rot, '--u': `${u}px` },
      stage: moved ? { transform: `translate(${display.offsetX}%, ${display.offsetY}%) scale(${z})` } : undefined,
    };
  }, [size, display]);
}

/** true enquanto Date.now() < until (confere a cada 5 s). */
function useUntil(until) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!until || until < Date.now()) return undefined;
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [until]);
  return !!until && until > now;
}

/** Grade para acertar a posição olhando a TV: bordas, área segura, centro e "topo". */
function Calibration({ display, screen }) {
  return (
    <div className="tv-calib" aria-hidden>
      <div className="tv-calib-grid" />
      <div className="tv-calib-safe" />
      <div className="tv-calib-edge" />
      {['tl', 'tr', 'bl', 'br'].map((c) => <i key={c} className={`tv-calib-corner ${c}`} />)}
      <div className="tv-calib-cross" />
      <div className="tv-calib-top"><i />TOPO</div>
      <div className="tv-calib-info">
        <b>Ajuste de posição · {screen?.code || ''}</b>
        <span>{ROTATIONS[display.rotation]} · zoom {display.zoom}% · deslocamento {display.offsetX}% / {display.offsetY}%</span>
        <span>As bordas douradas devem encostar nos cantos da TV.</span>
      </div>
    </div>
  );
}

/** Zona do layout: a playlist dela, em repetição, sem som (o som fica com a principal). */
function ZonePlayback({ items, screen, cache, cacheVersion, onPlayed }) {
  const m = useMemo(() => ({ screen, slots: [], fallback: items || [] }), [items, screen]);
  if (!items?.length) return <div className="tv-zone-empty" />;
  return <Playback manifest={m} cache={cache} cacheVersion={cacheVersion} volume={0} onPlayed={onPlayed} />;
}

function useTick(ms) {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}

/** Alerta novo: sirene curta e a mensagem falada (uma vez por alerta). */
/** Mídia com som próprio: vídeo sem mudo, YouTube, cinema, TV ao vivo ou a própria rádio. */
function hasSound(it) {
  if (!it) return false;
  if (it.type === 'video') return !it.muted;
  if (it.type !== 'app') return false;
  const k = it.app?.kind;
  const c = it.app?.config || {};
  if (k === 'radio') return true;
  if (k === 'youtube' || k === 'cinema') return c.muted === false;
  if (k === 'stream') return !c.muted;
  return false;
}

/** Rádio de fundo: volume da tela × volume do horário; quase mudo enquanto outra mídia tem som. */
function useAmbient(ambient, { enabled, duck, volume }) {
  const level = ((ambient?.volume || 40) / 100) * (volume ?? 1);
  useAudio(enabled ? ambient?.url : null, { enabled: !!(enabled && ambient?.url), volume: duck ? 0 : level, muted: duck });
}

/** Fala o spot da vez (o mais atrasado) com a voz do aparelho, um de cada vez. Devolve se está falando. */
function useSpots(spots, { enabled, volume }) {
  const [on, setOn] = useState(false);
  const key = (spots || []).map((s) => `${s.id}:${s.text}:${s.everyMin}:${s.start}-${s.end}:${s.days.join('')}:${s.speed}:${s.chime}`).join('|');
  const volRef = useRef(volume);
  volRef.current = volume;
  useEffect(() => {
    if (!enabled || !spots?.length) return undefined;
    const last = local.get('spots:last') || {};
    // Spot novo: conta a partir de agora (não fala tudo de uma vez ao ligar).
    for (const s of spots) if (!last[s.id]) last[s.id] = Date.now();
    local.set('spots:last', last);
    let busy = false;
    let alive = true;
    const tick = async () => {
      if (busy || (volRef.current ?? 1) <= 0) return;
      const s = dueSpot(spots, last, Date.now());
      if (!s) return;
      busy = true;
      last[s.id] = Date.now();
      local.set('spots:last', last);
      setOn(true);
      try {
        if (s.chime) { dingDong(Math.min(0.6, volRef.current ?? 0.6)); await new Promise((r) => setTimeout(r, 1400)); }
        await speakAndWait(s.text, SPOT_RATE[s.speed] || 0.95);
      } finally {
        busy = false;
        if (alive) setOn(false);
      }
    };
    const id = setInterval(tick, 15_000);
    return () => { alive = false; clearInterval(id); try { window.speechSynthesis?.cancel(); } catch { /* sem voz */ } setOn(false); };
  }, [enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return on;
}

function useAlertSound(alert) {
  const key = alert ? `${alert.id}:${alert.startedAt}` : null;
  useEffect(() => {
    if (!key || !alert.sound) return;
    alarm(0.6);
    const t = setTimeout(() => speak(`${alert.title}. ${alert.text}`), 1500);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
