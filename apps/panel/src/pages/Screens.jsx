import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  networkSummary, screenStatus, ORIENTATIONS, ORDER_BOARD_MODES, ORDER_NAME_FORMATS, ORDER_BOARD_DEFAULTS,
  normalizePairingCode, isValidPairingCode, PAIRING_KIND, formatDateTime, timeAgo,
  screenDisplay, orientationOf, CALIBRATION_MS,
  HOURS_DEFAULTS, hoursSource, AUDIENCE_PLACEMENTS, clonePlan, cloneManyPlan, cloneSummary, CLONE_LISTS, linkModelOf, linkedFollowers,
  normalizeStayFront, stayFrontSummary, STAY_FRONT_DELAYS, STAY_FRONT_PAUSE_MIN, normalizeTracking, TRACKING_INTERVALS, positionState, normalizeVehicle, VEHICLE_KINDS, VEHICLE_SERVICES, VEHICLE_COLORS, formatPlate, validPlate,
  GROUP_ASPECTS, normalizeGroupTemplate, groupTemplatePatch, groupSaveOps,
} from '@vertice/shared';
import { useSession, useUnitFilter } from '../session.jsx';
import { useCol, useNow, useById, useDoc } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Tabs, MetricCard, DeviceCard, Table, Modal, Input, Select, PillGroup, Segmented,
  Toggle, ScreenStatus, EmptyState, Card, Loading, useToast, useConfirm, IconButton, Chip, Field, StatusBadge,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { ScreenDisplay } from './ScreenDisplay.jsx';
import { ScreenMediaBoard } from './ScreenMedia.jsx';
import { downloadCsv, copyText } from '../ui/download.js';
import { ScreenLayout } from './ScreenLayout.jsx';
import { ScreenRemote } from './ScreenRemote.jsx';
import { Units, HoursFields } from './CompanyExtra.jsx';
import { ScreenSim } from './ScreenSim.jsx';
import { SoundtrackZonePick, SoundtrackControls } from '../ui/Soundtrack.jsx';

export function Screens() {
  const { base, can, units } = useSession();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('overview');
  const [sim, setSim] = useState(null);
  const [copyOpen, setCopyOpen] = useState(null); // null = fechado; '' ou id da tela modelo
  const all = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const screens = useUnitFilter(all);
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`);
  const mediaById = useById(media);
  const unitById = useById(units);
  const groupById = useById(groups);
  const summary = useMemo(() => networkSummary(screens || [], now), [screens, now]);
  const toast = useToast();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [ordem, setOrdem] = useState('code');

  const pairOpen = params.get('parear') === '1';
  const editingId = params.get('tela');
  const editing = all?.find((s) => s.id === editingId);
  const setParam = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };

  if (!all || !groups) return <Loading />;

  // Busca (nome, código, unidade) + situação + ordem: valem na visão geral e na lista.
  const termo = q.trim().toLowerCase();
  const stKey = (s) => { const k = screenStatus(s, now).key; return k === 'sync' ? 'online' : k; };
  const PESO = { offline: 0, warn: 1, idle: 2, online: 3 };
  const shown = screens
    .filter((s) => (status === 'all' || stKey(s) === status)
      && (!termo || `${s.name} ${s.code} ${unitById.get(s.unitId)?.name || ''}`.toLowerCase().includes(termo)))
    .sort((a, b) => (ordem === 'name' ? String(a.name).localeCompare(String(b.name), 'pt-BR')
      : ordem === 'status' ? PESO[stKey(a)] - PESO[stKey(b)] || String(a.name).localeCompare(String(b.name))
        : ordem === 'seen' ? (b.lastSeen || 0) - (a.lastSeen || 0) : String(a.code).localeCompare(String(b.code))));
  const contagem = { all: screens.length, online: 0, warn: 0, offline: 0, idle: 0 };
  for (const s of screens) contagem[stKey(s)]++;
  const exportar = () => downloadCsv(`telas-${new Date().toISOString().slice(0, 10)}.csv`, shown, [
    { label: 'Código', value: 'code' }, { label: 'Tela', value: 'name' },
    { label: 'Unidade', value: (s) => unitById.get(s.unitId)?.name || '' },
    { label: 'Grupos', value: (s) => (s.groupIds || []).map((g) => groupById.get(g)?.name).filter(Boolean).join(', ') },
    { label: 'Situação', value: (s) => screenStatus(s, now).reason },
    { label: 'Último contato', value: (s) => (s.lastSeen ? new Date(s.lastSeen).toLocaleString('pt-BR') : '') },
    { label: 'Versão do player', value: (s) => s.appVersion || '' },
  ]);
  const ferramentas = screens.length > 0 && (
    <div className="vx-list-tools">
      <div className="vx-search"><Icon name="search" /><input className="vx-input" placeholder="Buscar por nome, código ou unidade" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar tela" /></div>
      <div className="vx-filter-chips">
        {[['all', 'Todas'], ['online', 'Online'], ['warn', 'Atenção'], ['offline', 'Offline'], ['idle', 'Aguardando']].filter(([v]) => v === 'all' || contagem[v]).map(([v, l]) => (
          <button key={v} type="button" className={status === v ? 'is-on' : ''} onClick={() => setStatus(v)}>{l} <small>{contagem[v]}</small></button>
        ))}
      </div>
      <label className="vx-sort"><span>Ordenar</span>
        <select className="vx-input" value={ordem} onChange={(e) => setOrdem(e.target.value)}>
          <option value="code">Código</option><option value="name">Nome</option><option value="status">Com problema primeiro</option><option value="seen">Último contato</option>
        </select>
      </label>
      <Button size="sm" variant="ghost" icon="download" onClick={exportar}>Exportar planilha</Button>
    </div>
  );

  return (
    <div className="vx-page">
      <PageHeader overline="OPERAÇÃO" title="Telas" subtitle="Cadastre, organize por grupo e unidade, e configure o que cada TV mostra."
        actions={<>
          <Button icon="eye" onClick={() => setSim('')}>Ver como na tela</Button>
          {can('admin') && all.length > 1 && <Button icon="link" onClick={() => setCopyOpen('')}>Telas iguais</Button>}
          {can('admin') && <Button variant="primary" icon="plus" data-guide="pair-open" onClick={() => setParam('parear', '1')}>Parear tela</Button>}
        </>} />
      {sim != null && <ScreenSim screenId={sim} onClose={() => setSim(null)} />}
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Visão geral' },
        { id: 'list', label: 'Lista', count: screens.length },
        { id: 'groups', label: 'Grupos', count: groups.length },
        { id: 'units', label: 'Unidades', count: units.length },
      ]} />

      {tab === 'overview' && (
        <>
          <div className="vx-grid-4">
            <MetricCard icon="screen" label="Telas cadastradas" value={summary.total} note={`${all.length} na empresa toda`} dot="sync" />
            <MetricCard icon="check" label="Online" value={summary.healthy} bar={summary.healthyPct} note={`${summary.healthyPct}% da seleção`} />
            <MetricCard icon="alert" label="Atenção" value={summary.warn} dot="warn" note="Sem contato há mais de 15 min ou app antigo" />
            <MetricCard icon="xCircle" label="Offline" value={summary.offline} dot="offline" note="Sem contato há mais de 60 min" />
          </div>
          {ferramentas}
          {screens.length && !shown.length ? <Card><EmptyState icon="search" title="Nenhuma tela com esse filtro" /></Card> : null}
          {screens.length ? (
            <div className="vx-grid-devices" data-guide="screens-list">
              {shown.map((s) => (
                <DeviceCard key={s.id} screen={s} now={now} media={mediaById.get(s.nowPlaying?.mediaId)} unitName={unitById.get(s.unitId)?.name} onClick={() => setParam('tela', s.id)} />
              ))}
            </div>
          ) : (
            <Card><EmptyState icon="screen" title="Nenhuma tela nesta seleção" action={can('admin') && <Button variant="primary" icon="plus" data-guide="pair-open" onClick={() => setParam('parear', '1')}>Parear tela</Button>}>
              Instale o player Vértice na TV Box ou Smart TV. Ele mostra um código de 6 caracteres: é só digitar aqui.
            </EmptyState></Card>
          )}
        </>
      )}

      {tab === 'list' && ferramentas}
      {tab === 'list' && (
        <Card pad={false}>
          <Table rows={shown} onRowClick={(s) => setParam('tela', s.id)}
            empty={<EmptyState icon="screen" title="Nenhuma tela nesta seleção" />}
            columns={[
              { key: 'code', label: 'Código', width: 130, render: (s) => (
                <span className="vx-code-copy">
                  <span className="vx-mono">{s.code}</span>
                  <button type="button" className="vx-copy-btn" title="Copiar código" onClick={async (e) => { e.stopPropagation(); if (await copyText(s.code)) toast(`Código ${s.code} copiado.`); }}><Icon name="copy" /></button>
                </span>
              ) },
              { key: 'name', label: 'Tela', render: (s) => <b>{s.name}</b> },
              { key: 'unit', label: 'Unidade', render: (s) => unitById.get(s.unitId)?.name || <span className="vx-faint">—</span> },
              { key: 'groups', label: 'Grupos', render: (s) => <div className="vx-row vx-row-tight">{(s.groupIds || []).map((g) => groupById.get(g) && <Chip key={g}>{groupById.get(g).name}</Chip>)}</div> },
              { key: 'link', label: 'Igual a', render: (s) => { const m = linkModelOf(s, all); const n = linkedFollowers(s.id, all).length; return m ? <Chip>Segue {m.name}</Chip> : n ? <Chip>Modelo de {n}</Chip> : <span className="vx-faint">—</span>; } },
              { key: 'orders', label: 'Pedidos', render: (s) => s.orderBoard?.mode && s.orderBoard.mode !== 'off' ? ORDER_BOARD_MODES[s.orderBoard.mode] : <span className="vx-faint">—</span> },
              { key: 'status', label: 'Situação', render: (s) => <ScreenStatus screen={s} now={now} /> },
            ]} />
        </Card>
      )}

      {tab === 'groups' && <SimpleCrud kind="groups" title="Grupos de telas" items={groups} screens={all} field="groupIds"
        help="Opcional. Grupos juntam telas para publicar e configurar todas de uma vez (ex.: Caixas, Vitrines). Sem grupo, escolha as telas direto nas grades, nas sobreposições e em Mídias › Onde passa." />}
      {tab === 'units' && <Units />}

      <PairModal open={pairOpen} screens={all} onClose={() => setParam('parear', null)} onPaired={(id) => setParams({ tela: id }, { replace: true })} />
      {copyOpen != null && <CopyConfig screens={all} groups={groups} units={units} initialSource={copyOpen} onClose={() => setCopyOpen(null)} />}
      {editing && <ScreenEditor key={editing.id} screen={editing} screens={all} groups={groups} now={now} mediaById={mediaById} onClose={() => setParam('tela', null)}
        onLink={can('admin') ? () => { setParam('tela', null); setCopyOpen(editing.id); } : null} />}
    </div>
  );
}

/* ---------- Parear tela ---------- */
function PairModal({ open, onClose, onPaired, screens = [] }) {
  const { companyId, units, unitId } = useSession();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [like, setLike] = useState('');
  const [keepLinked, setKeepLinked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) {
      setCode(''); setName(''); setError(''); setLike('');
      setUnit(unitId !== 'all' ? unitId : units[0]?.id || '');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const norm = normalizePairingCode(code);
  const submit = async (e) => {
    e?.preventDefault();
    if (!isValidPairingCode(norm)) return setError('O código tem 6 caracteres, como aparece na TV.');
    setBusy(true);
    setError('');
    try {
      const { id } = await api.claimPairing({ companyId, code: norm, kind: PAIRING_KIND.SCREEN, name: name.trim(), unitId: unit || null });
      const picked = like && screens.find((x) => x.id === like);
      const source = picked ? linkModelOf(picked, screens) || picked : null;
      if (source && keepLinked) await linkScreens({ companyId, model: source, targets: [{ id }] });
      else if (source) await copyScreenConfig({ companyId, source, targets: [{ id }] });
      else await rebuildManifests(companyId, [id]);
      toast(source ? `Tela conectada e igual a "${source.name}"${keepLinked ? ' (muda junto com ela)' : ''}. Ela já começa a baixar o conteúdo.` : 'Tela conectada. Ela já começa a baixar o conteúdo.');
      onPaired(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Parear tela" icon="screen" width={600}
      subtitle="Abra o player Vértice na TV. Ele mostra um código de 6 caracteres."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" data-guide="pair-submit" onClick={submit} loading={busy} disabled={norm.length < 6}>Conectar tela</Button></>}>
      <form onSubmit={submit} className="vx-form">
        <div className="vx-pair-code">
          <label className="vx-label" htmlFor="pair-code">Código da TV</label>
          <input id="pair-code" data-guide="pair-code" className="vx-input vx-input-code" value={norm.length > 3 ? `${norm.slice(0, 3)}-${norm.slice(3)}` : norm}
            onChange={(e) => setCode(e.target.value)} placeholder="4F7-K2Q" autoComplete="off" spellCheck={false} inputMode="text" maxLength={7} />
          <div className="vx-help">Não diferencia maiúsculas. O código vale por 30 minutos e a TV gera outro sozinha.</div>
        </div>
        <div className="vx-form-row">
          <Input label="Nome da tela" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Caixa 1, Vitrine" />
          <Select label="Unidade" value={unit} onChange={(e) => setUnit(e.target.value)}
            options={[{ value: '', label: 'Sem unidade' }, ...units.map((u) => ({ value: u.id, label: u.name }))]} />
        </div>
        {screens.length > 0 && (
          <Select label="Configurar igual a (opcional)" value={like} onChange={(e) => setLike(e.target.value)}
            help="A TV nova já sai com os grupos, as grades, o layout, a posição na tela e o horário da escolhida."
            options={[{ value: '', label: 'Não, começar do zero' }, ...screens.map((x) => ({ value: x.id, label: `${x.name} (${x.code})` }))]} />
        )}
        {like && <Toggle label="Manter vinculada: muda junto quando a outra tela mudar" checked={keepLinked} onChange={setKeepLinked} />}
        {error && <div className="vx-alert vx-alert-offline"><Icon name="alert" />{error}</div>}
      </form>
    </Modal>
  );
}

/** O que o aparelho informou sobre a tela inicial (launcher) e a permissão de sobrepor. */
function LauncherInfo({ screen }) {
  const h = screen.home;
  const android = (screen.platform || '').toLowerCase().includes('android') || h?.kind === 'android';
  if (!h) {
    return <p className="vx-help">{android || !screen.platform
      ? 'Tela inicial do aparelho: ainda sem informação (chega com o player 0.3.10). Para o botão início cair no player, use no menu do operador "Usar o Vértice como tela inicial".'
      : ''}</p>;
  }
  if (h.kind === 'windows') {
    return <p className="vx-help">{h.isDefault ? '✓ Abre sozinho quando o Windows liga.' : 'Atenção: o player não abre sozinho quando o Windows liga. No menu do operador: "Abrir junto com o Windows".'}</p>;
  }
  return (
    <p className="vx-help">
      {h.isDefault ? '✓ O Vértice é a tela inicial deste aparelho: o botão início cai direto no player.' : `Tela inicial do aparelho: ${h.name || 'nenhuma escolhida'}. No menu do operador da TV: "Usar o Vértice como tela inicial".`}
      {h.owner
        ? ' ✓ Dono do dispositivo: tela inicial fixa, abre ao ligar, volta sozinho e atualiza sem perguntar.'
        : h.overlay === false && ' Falta liberar "Sobrepor a outros apps" (menu do operador › Tela inicial): sem isso o Android não deixa o player voltar sozinho para a frente.'}
    </p>
  );
}

/* ---------- Configurar tela ---------- */
function ScreenEditor({ screen, screens = [], groups, now, mediaById, onClose, onLink }) {
  const { base, companyId, units, can, company } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [f, setF] = useState(() => ({
    name: screen.name || '', unitId: screen.unitId || '', groupIds: screen.groupIds || [],
    display: screenDisplay(screen), orderBoard: { ...ORDER_BOARD_DEFAULTS, ...(screen.orderBoard || {}) },
    ambientMediaId: screen.ambientMediaId || '', ambientVolume: Number(screen.ambientVolume) || 40, ambientAlways: !!screen.ambientAlways, soundtrackZone: screen.soundtrackZone || null,
    hoursMode: ['own', 'client'].includes(screen.hoursMode) ? screen.hoursMode : 'always',
    hours: { ...HOURS_DEFAULTS, ...(screen.hours || {}), enabled: true },
    placement: screen.audienceSetup?.placement || 'interna',
    stayFront: normalizeStayFront(screen.stayFront),
    tracking: normalizeTracking(screen.tracking),
    vehicle: normalizeVehicle(screen.vehicle || {}),
  }));
  const radios = [...(mediaById?.values?.() || [])].filter((m) => m.app?.kind === 'radio');
  const [calibUntil, setCalibUntil] = useState(() => Number(screen.calibrateUntil) || 0);
  const [calibBusy, setCalibBusy] = useState(false);
  const calibrating = calibUntil > now;
  const liveTimer = useRef(null);
  const [busy, setBusy] = useState(false);
  const ob = f.orderBoard;
  const setOb = (patch) => setF({ ...f, orderBoard: { ...ob, ...patch } });
  const readOnly = !can('admin');
  const st = screenStatus(screen, now);

  const joined = groups.filter((g) => f.groupIds.includes(g.id) && !(screen.groupIds || []).includes(g.id) && normalizeGroupTemplate(g.template) && g.template.screenId !== screen.id);
  const joinedPatch = joined.reduce((acc, g) => ({ ...acc, ...(groupTemplatePatch(g.template, screens) || {}) }), {});
  const save = async () => {
    setBusy(true);
    try {
      await api.update(`${base}/screens/${screen.id}`, {
        name: f.name.trim() || screen.code, unitId: f.unitId || null, groupIds: f.groupIds,
        display: f.display, orientation: orientationOf(f.display.rotation), calibrateUntil: 0,
        orderBoard: { ...ob, overlaySec: Number(ob.overlaySec), readyTtlMin: Number(ob.readyTtlMin) },
        ambientMediaId: f.ambientMediaId || null, ambientVolume: Number(f.ambientVolume) || 40, ambientAlways: !!(f.ambientMediaId && f.ambientAlways), soundtrackZone: f.soundtrackZone || null,
        // Horário: o do cliente (unidade/empresa) ou o individual desta tela.
        hoursMode: f.hoursMode, hours: f.hoursMode === 'own' ? { ...f.hours } : (screen.hours || null),
        audienceSetup: { ...(screen.audienceSetup || {}), placement: f.placement },
        stayFront: normalizeStayFront(f.stayFront),
        tracking: normalizeTracking(f.tracking),
        vehicle: f.tracking.on ? normalizeVehicle(f.vehicle) : (screen.vehicle || null),
        // Entrou num grupo que replica a configuração: recebe a do modelo do grupo.
        ...joinedPatch,
      });
      await rebuildManifests(companyId, [screen.id]);
      toast('Tela atualizada. A TV recebe a mudança em segundos.');
      onClose();
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy(false);
    }
  };
  /** Grade de ajuste: liga/desliga na TV. Enquanto ligada, mudanças de posição vão ao vivo. */
  const calibrate = async (on) => {
    setCalibBusy(true);
    try {
      const until = on ? Date.now() + CALIBRATION_MS : 0;
      await api.update(`${base}/screens/${screen.id}`, { calibrateUntil: until, display: f.display, orientation: orientationOf(f.display.rotation) });
      await rebuildManifests(companyId, [screen.id]);
      setCalibUntil(until);
      if (on) toast('Grade enviada. Ela aparece na TV em alguns segundos.');
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setCalibBusy(false);
    }
  };
  const changeDisplay = (display) => {
    setF((x) => ({ ...x, display }));
    if (!calibrating) return;
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(async () => {
      try {
        await api.update(`${base}/screens/${screen.id}`, { display, orientation: orientationOf(display.rotation) });
        await rebuildManifests(companyId, [screen.id]);
      } catch (e) {
        toast(e.message, 'offline');
      }
    }, 600);
  };
  useEffect(() => () => clearTimeout(liveTimer.current), []);
  // Fechar sem salvar com a grade ligada: tira a grade da TV.
  const close = () => {
    if (calibrating) calibrate(false);
    onClose();
  };

  const unpair = async () => {
    const ok = await confirm({
      title: `Desconectar ${screen.name}?`, danger: true, confirmLabel: 'Desconectar',
      message: 'A TV para de exibir o conteúdo e volta para a tela de pareamento. O código VTX não é reaproveitado.',
    });
    if (!ok) return;
    // O contador de telas do plano desce junto (as regras conferem que é a mesma tela).
    const company = await api.getDoc(base);
    const count = company?.screenCount || 0;
    await api.batch([
      { op: 'delete', path: `${base}/screens/${screen.id}` },
      { op: 'delete', path: `${base}/manifests/${screen.id}` },
      ...(screen.deviceUid ? [{ op: 'delete', path: `devices/${screen.deviceUid}` }] : []),
      ...(count > 0 ? [{ op: 'update', path: base, data: { screenCount: count - 1, screenOp: screen.id } }] : []),
    ]);
    toast('Tela desconectada.');
    onClose();
  };

  return (
    <Modal open onClose={close} width={880} icon="screen" title={screen.name}
      subtitle={<span className="vx-row vx-row-tight"><span className="vx-mono">{screen.code}</span><ScreenStatus screen={screen} now={now} /></span>}
      footer={readOnly ? <Button onClick={close}>Fechar</Button> : (
        <>
          <Button variant="destructive" icon="trash" onClick={unpair} className="vx-mr-auto">Desconectar tela</Button>
          <Button onClick={close}>Cancelar</Button>
          <Button variant="primary" onClick={save} loading={busy}>Salvar</Button>
        </>
      )}>
      <fieldset disabled={readOnly} className="vx-form">
        <div className="vx-info-strip">
          <div><span className="vx-overline">SITUAÇÃO</span><b>{st.reason}</b></div>
          <div><span className="vx-overline">ÚLTIMO CONTATO</span><b>{screen.lastSeen ? timeAgo(screen.lastSeen, now) : 'nunca'}</b></div>
          <div><span className="vx-overline">APP</span><b className="vx-mono">{screen.appVersion ? `v${screen.appVersion}` : '—'}</b></div>
          <div><span className="vx-overline">NO AR</span><b>{screen.nowPlaying?.name || '—'}</b></div>
        </div>

        <ScreenRemote base={base} screen={screen} now={now} readOnly={readOnly} />
        {onLink && <LinkInfo screen={screen} screens={screens} onManage={onLink} />}

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="layout" />Layout e zonas</h3>
          <p className="vx-help">Divida esta TV em zonas (programação numa, clima, Wi-Fi ou cardápio nas outras) ou deixe a programação em tela inteira.</p>
          <ScreenLayout screen={screen} screens={screens} readOnly={readOnly} />
        </div>

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="image" />Mídias desta tela</h3>
          <p className="vx-help">Cada mídia como aparece nesta TV, na ordem em que toca. Arraste (ou use as setas) para mudar a ordem; "Ajustar" muda o preenchimento, o tamanho e a posição só aqui.</p>
          <ScreenMediaBoard screen={screen} mediaById={mediaById} display={f.display} readOnly={readOnly} />
        </div>

        <div className="vx-form-row">
          <Input label="Nome da tela" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Select label="Unidade" value={f.unitId} onChange={(e) => setF({ ...f, unitId: e.target.value })}
            options={[{ value: '', label: 'Sem unidade' }, ...units.map((u) => ({ value: u.id, label: u.name }))]} />
        </div>
        <PillGroup label="Grupos" value={f.groupIds} onChange={(groupIds) => setF({ ...f, groupIds })}
          options={groups.map((g) => ({ value: g.id, label: g.name }))}
          help={groups.length ? 'Opcional. A tela recebe as grades publicadas para estes grupos.' : 'Opcional: crie grupos na aba Grupos para replicar em várias telas de uma vez.'} />
        {joined.length > 0 && <p className="vx-help vx-where-sum"><Icon name="check" />Ao salvar, esta tela recebe a configuração do grupo {joined.map((g) => `"${g.name}"`).join(', ')} ({joined.flatMap((g) => normalizeGroupTemplate(g.template).aspects.map((a) => GROUP_ASPECTS[a].short)).join(', ')}).</p>}

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="clock" />Horário desta tela</h3>
          <Segmented value={f.hoursMode} onChange={(hoursMode) => setF({ ...f, hoursMode })} options={[
            { value: 'always', label: 'Exibir sempre' },
            { value: 'own', label: 'Definir horário' },
            { value: 'client', label: 'Seguir o horário da empresa' },
          ]} />
          <p className="vx-help">{f.hoursMode === 'always'
            ? 'A TV mostra a programação o tempo todo, sem escurecer.'
            : f.hoursMode === 'client'
              ? `Agora: ${hoursSource(company, units.find((u) => u.id === f.unitId), null)}. Vale para o escurecer fora do expediente e para as tarefas agendadas.`
              : 'Só esta tela: escolha os dias e o horário em que ela exibe. Fora dele, a tela escurece (ou mostra o relógio ou o aviso).'}</p>
          {f.hoursMode === 'own' && <HoursFields value={f.hours} onChange={(hours) => setF({ ...f, hours })} disabled={readOnly} />}
        </div>

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="maximize" />Manter o player na frente</h3>
          <Toggle label="Voltar sozinho para o player" checked={f.stayFront.on} disabled={readOnly}
            onChange={(on) => setF({ ...f, stayFront: { ...f.stayFront, on } })}
            help="Se alguém apertar o botão de início do controle, abrir outro app ou minimizar, o player volta para a tela. Vale para Android e Windows." />
          {f.stayFront.on && (
            <div className="vx-form-row">
              <Select label="Volta depois de" value={String(f.stayFront.sec)} disabled={readOnly}
                onChange={(e) => setF({ ...f, stayFront: { ...f.stayFront, sec: Number(e.target.value) } })}
                options={STAY_FRONT_DELAYS.map((v) => ({ value: String(v), label: v < 60 ? `${v} segundos` : v === 60 ? '1 minuto' : `${v / 60} minutos` }))} />
              <Field label="Exceções">
                <div className="vx-help">Tarefas agendadas (TV ou app em horário) continuam tirando o player da frente. Abrir as configurações do aparelho pelo menu do operador (Wi-Fi, data) dá {STAY_FRONT_PAUSE_MIN} minutos livres. Na TV não tem como desligar: só aqui.</div>
              </Field>
            </div>
          )}
          <p className="vx-help">{stayFrontSummary(f.stayFront)}</p>
          <LauncherInfo screen={screen} />
        </div>

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="pin" />Localização em tempo real</h3>
          <Toggle label="Tela em veículo (carro de aplicativo, ônibus, food truck)" checked={f.tracking.on} disabled={readOnly}
            onChange={(on) => setF({ ...f, tracking: { ...f.tracking, on } })}
            help="O aparelho manda onde está pelo GPS e o painel mostra no Mapa de telas, com o trajeto do dia. Na primeira vez, a TV pede a permissão de localização." />
          {f.tracking.on && (
            <div className="vx-form-row">
              <Select label="Atualizar a posição a cada" value={String(f.tracking.sec)} disabled={readOnly}
                onChange={(e) => setF({ ...f, tracking: { ...f.tracking, sec: Number(e.target.value) } })}
                options={TRACKING_INTERVALS.map((v) => ({ value: String(v), label: v < 60 ? `${v} segundos` : '1 minuto' }))} />
              <Field label="Agora"><LivePosition screen={screen} sec={f.tracking.sec} /></Field>
            </div>
          )}
          {f.tracking.on && <VehicleFields value={f.vehicle} onChange={(vehicle) => setF({ ...f, vehicle })} disabled={readOnly} />}
        </div>

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="users" />Audiência</h3>
          <DensitySnapshot screen={screen} />
          <div className="vx-form-row">
            <Select label="Onde a TV está" value={f.placement} onChange={(e) => setF({ ...f, placement: e.target.value })}
              options={Object.entries(AUDIENCE_PLACEMENTS).map(([value, p]) => ({ value, label: p.label }))}
              help="Define quem vê (clientes ou quem passa na rua) e por quanto tempo. A estimativa e o preço ficam em Comercial › Audiência." />
            <Field label="Última estimativa">
              <div className="vx-help">{screen.audience?.viewersDay
                ? `${Number(screen.audience.viewersDay).toLocaleString('pt-BR')} espectadores por dia, R$ ${Number(screen.audience.pricePerSlot || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} por inserção no mês`
                : 'Ainda não estimada.'}</div>
            </Field>
          </div>
        </div>

        {!readOnly && !screen.linkedTo && <CloneFrom screen={screen} screens={screens} base={base} companyId={companyId} onDone={onClose} />}

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="radio" />Som ambiente</h3>
          <p className="vx-help">Uma rádio tocando de fundo pela própria TV (some sozinha quando entra um vídeo com som; fora do expediente para, ou toca 24 h se você ligar), ou a música licenciada da Soundtrack, que toca no player dela e você controla daqui.</p>
          <div className="vx-form-row">
            <Select label="Rádio de fundo" value={f.ambientMediaId} disabled={readOnly} onChange={(e) => setF({ ...f, ambientMediaId: e.target.value })}
              options={[{ value: '', label: radios.length ? 'Sem som ambiente' : 'Crie uma rádio em Aplicativos' }, ...radios.map((m) => ({ value: m.id, label: m.name }))]} />
            <Select label="Volume" value={String(f.ambientVolume)} disabled={readOnly || !f.ambientMediaId} onChange={(e) => setF({ ...f, ambientVolume: Number(e.target.value) })}
              options={[15, 25, 40, 60, 80, 100].map((v) => ({ value: String(v), label: `${v}%` }))} />
          </div>
          {f.ambientMediaId && (
            <>
              <Toggle label="Tocar 24 horas (também com a loja fechada)" checked={!!f.ambientAlways} disabled={readOnly}
                onChange={(ambientAlways) => setF({ ...f, ambientAlways })} />
              <p className="vx-help">{f.ambientAlways
                ? 'A música não para: segue tocando fora do expediente e com a tela de "Fechado". Se a rádio cair, o player reconecta sozinho. Arquivo de música (mp3) repete sem parar.'
                : 'Fora do expediente a música para e volta sozinha quando a loja abre.'}</p>
            </>
          )}
          <SoundtrackZonePick companyId={companyId} value={f.soundtrackZone} disabled={readOnly} onChange={(soundtrackZone) => setF({ ...f, soundtrackZone })} />
          {f.soundtrackZone && <SoundtrackControls companyId={companyId} zone={f.soundtrackZone} canEdit={!readOnly} />}
        </div>

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="monitor" />Posição na TV</h3>
          <p className="vx-help">Gire o conteúdo conforme a TV foi instalada e acerte as bordas se a TV cortar a imagem.</p>
          <ScreenDisplay value={f.display} onChange={changeDisplay} disabled={readOnly} appVersion={screen.appVersion}
            calibrating={calibrating} calibBusy={calibBusy} onCalibrate={calibrate} />
        </div>

        <div className="vx-subsection">
          <h3 className="vx-subtitle"><Icon name="receipt" />Painel de pedidos (GerenciaAI)</h3>
          <p className="vx-help">Quando o GerenciaAI marca um pedido como pronto, a TV mostra o número e o nome do cliente.</p>
          <div className="vx-board-modes">
            {Object.entries(ORDER_BOARD_MODES).map(([value, label]) => (
              <button key={value} type="button" className={`vx-board-mode ${ob.mode === value ? 'is-on' : ''}`} onClick={() => setOb({ mode: value })} aria-pressed={ob.mode === value}>
                <BoardModeArt mode={value} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {ob.mode !== 'off' && (
            <>
              <div className="vx-form-row">
                <Select label="Como mostrar o cliente" value={ob.nameFormat} onChange={(e) => setOb({ nameFormat: e.target.value })}
                  options={Object.entries(ORDER_NAME_FORMATS).map(([value, label]) => ({ value, label }))} help="Nome e inicial protege a privacidade do cliente (LGPD)." />
                {ob.mode === 'overlay'
                  ? <Input label="Duração do aviso (segundos)" type="number" min={5} max={60} value={ob.overlaySec} onChange={(e) => setOb({ overlaySec: e.target.value })} />
                  : <Input label="Pedido pronto some após (min)" type="number" min={1} max={60} value={ob.readyTtlMin} onChange={(e) => setOb({ readyTtlMin: e.target.value })} />}
              </div>
              <div className="vx-form-row">
                <Toggle label="Tocar aviso sonoro" checked={ob.chime} onChange={(chime) => setOb({ chime })} help="Um toque curto quando um pedido fica pronto." />
                {ob.mode !== 'overlay' && <Toggle label="Mostrar pedidos em preparo" checked={ob.showPreparing} onChange={(showPreparing) => setOb({ showPreparing })} />}
              </div>
            </>
          )}
        </div>

        <div className="vx-meta-line">
          Pareada {formatDateTime(screen.pairedAt)} · {screen.platform || 'plataforma desconhecida'}{screen.resolution ? ` · ${screen.resolution}` : ''}
        </div>
      </fieldset>
      {confirmDialog}
    </Modal>
  );
}

/** Desenho pequeno de cada modo do painel de pedidos. */
function BoardModeArt({ mode }) {
  return (
    <svg viewBox="0 0 96 54" className="vx-board-art" aria-hidden>
      <rect width="96" height="54" rx="6" fill="var(--vetta-night)" />
      {mode === 'off' && <rect x="6" y="6" width="84" height="42" rx="3" fill="var(--vetta-navy)" />}
      {mode === 'overlay' && (<><rect x="6" y="6" width="84" height="42" rx="3" fill="var(--vetta-navy)" opacity=".35" /><rect x="22" y="14" width="52" height="26" rx="3" fill="#050a1a" stroke="var(--vetta-gold)" /><rect x="34" y="20" width="28" height="8" rx="2" fill="#eef2f7" /><rect x="38" y="31" width="20" height="3" rx="1.5" fill="var(--vetta-gold)" /></>)}
      {mode === 'sidebar' && (<><rect x="6" y="6" width="58" height="42" rx="3" fill="var(--vetta-navy)" /><rect x="68" y="6" width="22" height="42" rx="3" fill="#050a1a" /><rect x="71" y="10" width="16" height="6" rx="1.5" fill="#eef2f7" /><rect x="71" y="19" width="16" height="4" rx="1.5" fill="#5a6a82" /><rect x="71" y="26" width="16" height="4" rx="1.5" fill="#5a6a82" /></>)}
      {mode === 'full' && (<><rect x="6" y="6" width="40" height="42" rx="3" fill="#050a1a" /><rect x="50" y="6" width="40" height="42" rx="3" fill="#050a1a" stroke="var(--vetta-gold)" /><rect x="10" y="12" width="20" height="4" rx="1.5" fill="#5a6a82" /><rect x="10" y="20" width="20" height="4" rx="1.5" fill="#5a6a82" /><rect x="54" y="12" width="28" height="8" rx="2" fill="#eef2f7" /><rect x="54" y="24" width="28" height="8" rx="2" fill="#eef2f7" opacity=".7" /></>)}
    </svg>
  );
}

/* ---------- Grupos e Unidades ---------- */
function SimpleCrud({ kind, title, items, screens, field, help, withAddress }) {
  const { base, companyId, can } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [edit, setEdit] = useState(null); // {id?, name, address}
  const countFor = (id) => screens.filter((s) => (field === 'groupIds' ? (s.groupIds || []).includes(id) : s.unitId === id)).length;
  const label = kind === 'groups' ? 'grupo' : 'unidade';

  const save = async () => {
    const data = { name: edit.name.trim(), ...(withAddress ? { address: (edit.address || '').trim() } : {}) };
    if (!data.name) return;
    if (edit.id) await api.update(`${base}/${kind}/${edit.id}`, data);
    else await api.add(`${base}/${kind}`, { ...data, createdAt: api.NOW });
    setEdit(null);
    toast(kind === 'groups' ? 'Grupo salvo.' : 'Unidade salva.');
  };
  const remove = async (item) => {
    const n = countFor(item.id);
    const ok = await confirm({
      title: `Excluir ${label} "${item.name}"?`, danger: true, confirmLabel: 'Excluir',
      message: n ? `${n} ${n > 1 ? 'telas saem' : 'tela sai'} deste ${label}. As telas continuam pareadas.` : 'Nenhuma tela usa este cadastro.',
    });
    if (!ok) return;
    const ops = [{ op: 'delete', path: `${base}/${kind}/${item.id}` }];
    for (const s of screens) {
      if (field === 'groupIds' && (s.groupIds || []).includes(item.id)) ops.push({ op: 'update', path: `${base}/screens/${s.id}`, data: { groupIds: s.groupIds.filter((g) => g !== item.id) } });
      if (field === 'unitId' && s.unitId === item.id) ops.push({ op: 'update', path: `${base}/screens/${s.id}`, data: { unitId: null } });
    }
    await api.batch(ops);
    if (field === 'groupIds' && ops.length > 1) await rebuildManifests(companyId);
    toast('Excluído.');
  };

  return (
    <Card pad={false} title={title} actions={can('admin') && <Button size="sm" icon="plus" onClick={() => setEdit({ name: '', address: '' })}>{kind === 'groups' ? 'Novo grupo' : 'Nova unidade'}</Button>}>
      <p className="vx-help vx-card-help">{help}</p>
      <Table rows={items} empty={<EmptyState icon={kind === 'groups' ? 'layers' : 'pin'} title={kind === 'groups' ? 'Nenhum grupo' : 'Nenhuma unidade'} />}
        columns={[
          { key: 'name', label: 'Nome', render: (i) => <b>{i.name}</b> },
          ...(withAddress ? [{ key: 'address', label: 'Endereço', render: (i) => i.address || <span className="vx-faint">—</span> }] : []),
          { key: 'n', label: 'Telas', width: 90, render: (i) => <span className="vx-num">{countFor(i.id)}</span> },
          ...(kind === 'groups' ? [{ key: 't', label: 'Replica', render: (i) => {
            const t = normalizeGroupTemplate(i.template);
            const m = t && screens.find((x) => x.id === t.screenId);
            return m ? <span>De <b>{m.name}</b>: {t.aspects.map((a) => GROUP_ASPECTS[a].short).join(', ')}</span> : <span className="vx-faint">—</span>;
          } }] : []),
          { key: 'a', label: '', width: 100, align: 'right', render: (i) => can('admin') && (
            <div className="vx-row vx-row-tight vx-row-end">
              <IconButton icon="edit" label="Editar" variant="ghost" onClick={() => setEdit(i)} />
              <IconButton icon="trash" label="Excluir" variant="danger" onClick={() => remove(i)} />
            </div>
          ) },
        ]} />
      {kind === 'groups' && edit && <GroupEditor group={edit} screens={screens} base={base} companyId={companyId} onClose={() => setEdit(null)} />}
      <Modal open={!!edit && kind !== 'groups'} onClose={() => setEdit(null)} title={edit?.id ? `Editar ${label}` : 'Nova unidade'} width={480}
        footer={<><Button onClick={() => setEdit(null)}>Cancelar</Button><Button variant="primary" onClick={save} disabled={!edit?.name?.trim()}>Salvar</Button></>}>
        <form className="vx-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Input label="Nome" value={edit?.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          {withAddress && <Input label="Endereço" value={edit?.address || ''} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />}
        </form>
      </Modal>
      {confirmDialog}
    </Card>
  );
}


/* ---------- Grupo de telas (opcional): telas do grupo e configuração replicada ---------- */
function GroupEditor({ group, screens, base, companyId, onClose }) {
  const toast = useToast();
  const [name, setName] = useState(group.name || '');
  const [members, setMembers] = useState(() => screens.filter((s) => group.id && (s.groupIds || []).includes(group.id)).map((s) => s.id));
  const t0 = normalizeGroupTemplate(group.template);
  const [rep, setRep] = useState(!!t0);
  const [model, setModel] = useState(t0?.screenId || '');
  const [aspects, setAspects] = useState(t0?.aspects || ['posicao', 'horario', 'frente']);
  const [busy, setBusy] = useState(false);
  const template = rep && model && aspects.length ? { screenId: model, aspects } : null;
  const targets = members.filter((id) => id !== model).length;

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      let id = group.id;
      const data = { name: name.trim(), template: template || null };
      if (id) await api.update(`${base}/groups/${id}`, data);
      else id = await api.add(`${base}/groups`, { ...data, createdAt: api.NOW });
      const ops = groupSaveOps({ groupId: id, memberIds: members, template, screens, base });
      if (ops.length) {
        await api.batch(ops);
        await rebuildManifests(companyId);
      }
      toast(template && targets
        ? `Grupo salvo. ${targets} ${targets === 1 ? 'tela recebeu' : 'telas receberam'} a configuração do modelo.`
        : 'Grupo salvo.');
      onClose();
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} width={640} icon="layers" title={group.id ? `Grupo "${group.name}"` : 'Novo grupo'}
      subtitle="Opcional: junte telas para publicar e configurar todas de uma vez."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={save}>Salvar</Button></>}>
      <div className="vx-form">
        <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Caixas, Vitrines" />
        <PillGroup label="Telas do grupo" value={members} onChange={setMembers} options={screens.map((s) => ({ value: s.id, label: s.name }))}
          help="Grades, layouts, sobreposições e tarefas publicadas para o grupo já valem para todas estas telas." />
        <Toggle label="Replicar a configuração de uma tela modelo" checked={rep} onChange={setRep}
          help="As telas do grupo ficam iguais ao modelo no que você marcar, sem ajustar uma por uma. Quem entrar no grupo depois também recebe." />
        {rep && (
          <>
            <Select label="Tela modelo" value={model} onChange={(e) => setModel(e.target.value)}
              options={[{ value: '', label: 'Escolha a tela modelo' }, ...screens.filter((s) => members.includes(s.id)).map((s) => ({ value: s.id, label: s.name }))]} />
            <PillGroup label="O que replicar" value={aspects} onChange={setAspects}
              options={Object.entries(GROUP_ASPECTS).map(([value, a]) => ({ value, label: a.label }))} />
            {template && <p className="vx-help vx-where-sum"><Icon name="check" />Ao salvar, {targets} {targets === 1 ? 'tela fica igual' : 'telas ficam iguais'} ao modelo nisso.</p>}
            {rep && !members.length && <p className="vx-help">Marque as telas do grupo para escolher o modelo.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

/* ---------- Copiar a configuração de outra tela ---------- */
function CloneFrom({ screen, screens, base, companyId, onDone }) {
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [src, setSrc] = useState('');
  const [withUnit, setWithUnit] = useState(false);
  const [busy, setBusy] = useState(false);
  const others = screens.filter((s) => s.id !== screen.id);
  const run = async () => {
    const source = others.find((s) => s.id === src);
    if (!source) return;
    setBusy(true);
    try {
      const lists = {};
      for (const col of Object.keys(CLONE_LISTS)) lists[col] = await api.getCol(`${base}/${col}`);
      const media = await api.getCol(`${base}/media`);
      const plan = clonePlan({ source, target: screen, lists, media, base, withUnit });
      const ok = await confirm({
        title: `Copiar a configuração de "${source.name}"?`,
        message: `"${screen.name}" continua com o nome, o código e o pareamento${withUnit ? '' : ' e a unidade'}, e passa a ter: ${cloneSummary(plan.counts)}, além da posição na TV, dos ajustes por mídia, do som ambiente, do painel de pedidos e do horário. O que só esta tela tinha sai.`,
        confirmLabel: 'Copiar',
      });
      if (!ok) return;
      await api.batch([{ op: 'update', path: `${base}/screens/${screen.id}`, data: plan.screen }, ...plan.ops]);
      await rebuildManifests(companyId, [screen.id]);
      toast(`Configuração de "${source.name}" copiada. A TV recebe em segundos.`);
      onDone();
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vx-subsection">
      <h3 className="vx-subtitle"><Icon name="copy" />Copiar a configuração de outra tela</h3>
      <p className="vx-help">Mantém o nome desta tela e puxa os grupos, as grades, o layout, as sobreposições e as tarefas da outra. Bom para a TV nova ou a que trocou de aparelho.</p>
      <div className="vx-form-row">
        <Select label="Copiar de" value={src} onChange={(e) => setSrc(e.target.value)}
          options={[{ value: '', label: others.length ? 'Escolha a tela' : 'Nenhuma outra tela' }, ...others.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))]} />
        <Field label=" ">
          <div className="vx-row">
            <Toggle label="Também a unidade" checked={withUnit} onChange={setWithUnit} />
            <Button icon="copy" onClick={run} loading={busy} disabled={!src}>Copiar configuração</Button>
          </div>
        </Field>
      </div>
      {confirmDialog}
    </div>
  );
}

/* ---------- Telas iguais: vincular (mudam junto) ou copiar uma vez ---------- */

/** Lê o que aponta telas, monta o plano para todos os destinos, grava numa leva e atualiza as TVs. */
async function copyScreenConfig({ companyId, source, targets, withUnit = false, dry = false }) {
  const base = `companies/${companyId}`;
  const lists = {};
  for (const col of Object.keys(CLONE_LISTS)) lists[col] = await api.getCol(`${base}/${col}`);
  const media = await api.getCol(`${base}/media`);
  const plan = cloneManyPlan({ source, targets, lists, media, base, withUnit });
  if (dry) return plan;
  await api.batch([...plan.screens.map((x) => ({ op: 'update', path: `${base}/screens/${x.id}`, data: x.data })), ...plan.ops]);
  await rebuildManifests(companyId, plan.screens.map((x) => x.id));
  return plan;
}

/**
 * Vincula telas a uma modelo: a recompilação dos manifestos deixa cada uma igual à modelo e repete
 * isso sempre que algo muda (veja linkSyncPlan). Unidade copiada só se pedido.
 */
async function linkScreens({ companyId, model, targets, withUnit = false }) {
  const base = `companies/${companyId}`;
  await api.batch(targets.map((t) => ({ op: 'update', path: `${base}/screens/${t.id}`, data: { linkedTo: model.id, ...(withUnit ? { unitId: model.unitId || null } : {}) } })));
  await rebuildManifests(companyId, [model.id, ...targets.map((t) => t.id)]);
}

async function unlinkScreens({ companyId, ids }) {
  const base = `companies/${companyId}`;
  await api.batch(ids.map((id) => ({ op: 'update', path: `${base}/screens/${id}`, data: { linkedTo: null } })));
}

/**
 * Lista para marcar telas: busca, marcar todas, atalhos por unidade e grupo. Mostra a unidade e se a
 * tela já segue outra modelo. `value` = Set de ids.
 */
function ScreenChecklist({ screens, units = [], groups = [], value, onChange, all = [] }) {
  const [q, setQ] = useState('');
  const unitName = (id) => units.find((u) => u.id === id)?.name;
  const term = q.trim().toLowerCase();
  const shown = screens.filter((s) => !term || `${s.name} ${s.code} ${unitName(s.unitId) || ''}`.toLowerCase().includes(term));
  const set = (ids, on) => { const n = new Set(value); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); onChange(n); };
  const allOn = shown.length > 0 && shown.every((s) => value.has(s.id));
  const quick = [
    ...units.map((u) => ({ key: `u${u.id}`, label: u.name, ids: screens.filter((s) => s.unitId === u.id).map((s) => s.id) })),
    ...groups.map((g) => ({ key: `g${g.id}`, label: g.name, ids: screens.filter((s) => (s.groupIds || []).includes(g.id)).map((s) => s.id) })),
  ].filter((x) => x.ids.length);
  return (
    <div className="vx-checklist">
      <div className="vx-checklist-bar">
        <input className="vx-input" placeholder="Buscar tela, código ou unidade" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button size="sm" onClick={() => set(shown.map((s) => s.id), !allOn)}>{allOn ? 'Desmarcar todas' : `Marcar ${term ? 'as encontradas' : 'todas'}`}</Button>
      </div>
      {quick.length > 0 && (
        <div className="vx-checklist-quick">
          <span className="vx-faint">Marcar de uma vez:</span>
          {quick.map((x) => <button key={x.key} type="button" className="vx-chip-btn" onClick={() => set(x.ids, !x.ids.every((id) => value.has(id)))}>{x.label} <b>{x.ids.length}</b></button>)}
        </div>
      )}
      <div className="vx-checklist-list">
        {shown.map((s) => {
          const model = s.linkedTo ? all.find((x) => x.id === s.linkedTo) : null;
          return (
            <label key={s.id} className={`vx-checklist-row ${value.has(s.id) ? 'is-on' : ''}`}>
              <input type="checkbox" checked={value.has(s.id)} onChange={(e) => set([s.id], e.target.checked)} />
              <span className="vx-checklist-name"><b>{s.name}</b><small className="vx-mono">{s.code}</small></span>
              <span className="vx-faint">{unitName(s.unitId) || 'Sem unidade'}</span>
              {model ? <Chip>Segue {model.name}</Chip> : <span />}
            </label>
          );
        })}
        {!shown.length && <p className="vx-help">Nenhuma tela com esse nome.</p>}
      </div>
      <p className="vx-reach-line">{value.size ? `${value.size} ${value.size === 1 ? 'tela marcada' : 'telas marcadas'}.` : 'Marque as telas que ficam iguais à modelo.'}</p>
    </div>
  );
}

function CopyConfig({ screens, groups, units, initialSource = '', onClose }) {
  const { companyId } = useSession();
  const toast = useToast();
  const [src, setSrc] = useState(initialSource);
  const [picked, setPicked] = useState(() => new Set(initialSource ? linkedFollowers(initialSource, screens).map((s) => s.id) : []));
  const [mode, setMode] = useState('link');
  const [withUnit, setWithUnit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null);
  const chosen = screens.find((s) => s.id === src);
  const source = chosen ? linkModelOf(chosen, screens) || chosen : null;
  const dests = screens.filter((s) => picked.has(s.id) && s.id !== source?.id);
  const before = source ? linkedFollowers(source.id, screens) : [];
  const dropped = mode === 'link' ? before.filter((f) => !picked.has(f.id) && f.linkedTo === source.id) : [];

  const pickSource = (id) => {
    setSrc(id);
    const s = screens.find((x) => x.id === id);
    const root = s ? linkModelOf(s, screens) || s : null;
    setPicked(new Set(root ? linkedFollowers(root.id, screens).map((x) => x.id) : []));
    setPlan(null);
  };
  const review = async () => {
    setBusy(true);
    try { setPlan(await copyScreenConfig({ companyId, source, targets: dests, withUnit, dry: true })); } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const run = async () => {
    setBusy(true);
    try {
      if (mode === 'link') {
        if (dropped.length) await unlinkScreens({ companyId, ids: dropped.map((d) => d.id) });
        if (dests.length) await linkScreens({ companyId, model: source, targets: dests, withUnit });
        toast(dests.length
          ? `${dests.length} ${dests.length === 1 ? 'tela segue' : 'telas seguem'} "${source.name}". Mude a modelo e ${dests.length === 1 ? 'ela acompanha' : 'elas acompanham'}.`
          : 'Vínculos removidos.');
      } else {
        await copyScreenConfig({ companyId, source, targets: dests, withUnit });
        toast(`Configuração de "${source.name}" copiada para ${dests.length} ${dests.length === 1 ? 'tela' : 'telas'}. As TVs recebem em segundos.`);
      }
      onClose();
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy(false);
    }
  };
  const can = source && (dests.length || dropped.length);

  return (
    <Modal open onClose={onClose} width={760} icon="copy" title="Telas iguais"
      subtitle="Configure uma tela e deixe as outras iguais a ela. Cada uma mantém o nome, o código e o pareamento."
      footer={plan ? (
        <><Button onClick={() => setPlan(null)}>Voltar</Button><Button variant="primary" icon={mode === 'link' ? 'link' : 'copy'} loading={busy} onClick={run}>
          {mode === 'link' ? (dests.length ? `Vincular ${dests.length} ${dests.length === 1 ? 'tela' : 'telas'}` : 'Salvar') : `Copiar para ${dests.length} ${dests.length === 1 ? 'tela' : 'telas'}`}
        </Button></>
      ) : (
        <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!can} onClick={() => (dests.length ? review() : run())}>Continuar</Button></>
      )}>
      {plan ? (
        <div className="vx-copy-review">
          <p><b>{dests.map((d) => d.name).join(', ')}</b> {dests.length === 1 ? 'fica igual' : 'ficam iguais'} a <b>{source.name}</b>:</p>
          <ul>
            <li>{cloneSummary(plan.counts)}</li>
            <li>posição na TV, horário, som ambiente, painel de pedidos e ajustes por mídia</li>
            {withUnit && <li>a mesma unidade</li>}
          </ul>
          {mode === 'link'
            ? <p className="vx-help"><b>Vinculadas:</b> quando você mudar "{source.name}" (grade, layout, posição, horário…), {dests.length === 1 ? 'a outra muda' : 'as outras mudam'} junto. Para mexer numa só, desvincule ela.{dropped.length ? ` ${dropped.map((d) => d.name).join(', ')} ${dropped.length === 1 ? 'deixa' : 'deixam'} de seguir a modelo.` : ''}</p>
            : <p className="vx-help"><b>Cópia única:</b> fica igual agora; depois cada tela segue o caminho dela.</p>}
          <p className="vx-help">O que só essas telas tinham sai. Nome, código e pareamento ficam{withUnit ? '' : ', e cada uma continua na unidade dela'}.</p>
        </div>
      ) : (
        <>
          <section className="vx-where-sec">
            <h3><span>1</span>Tela modelo (a que você configura)</h3>
            <Select label="Modelo" value={src} onChange={(e) => pickSource(e.target.value)}
              options={[{ value: '', label: 'Escolha a tela que já está certa' }, ...screens.filter((s) => !s.linkedTo).map((s) => ({ value: s.id, label: `${s.name} (${s.code})${linkedFollowers(s.id, screens).length ? ` · ${linkedFollowers(s.id, screens).length} vinculadas` : ''}` }))]} />
          </section>
          {source && (
            <>
              <section className="vx-where-sec">
                <h3><span>2</span>Telas que ficam iguais</h3>
                <ScreenChecklist screens={screens.filter((s) => s.id !== source.id)} all={screens} units={units} groups={groups} value={picked} onChange={setPicked} />
              </section>
              <section className="vx-where-sec">
                <h3><span>3</span>Como</h3>
                <Segmented value={mode} onChange={setMode} options={[{ value: 'link', label: 'Vincular (mudam junto)' }, { value: 'copy', label: 'Copiar uma vez' }]} />
                <p className="vx-help">{mode === 'link' ? 'Recomendado para muitas telas: configure só a modelo e as vinculadas acompanham sozinhas.' : 'Fica igual agora e cada tela segue independente depois.'}</p>
                <Toggle label="Também a unidade da tela modelo" checked={withUnit} onChange={setWithUnit} />
              </section>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

/** No editor da tela: de quem ela segue, ou quem segue ela. */
function LinkInfo({ screen, screens, onManage }) {
  const { companyId } = useSession();
  const toast = useToast();
  const model = linkModelOf(screen, screens);
  const followers = linkedFollowers(screen.id, screens);
  if (model) {
    return (
      <div className="vx-link-banner">
        <Icon name="link" />
        <span>Esta tela segue <b>{model.name}</b>: grades, layout, posição, horário e o resto vêm de lá. Mude na modelo e ela acompanha.</span>
        <Button size="sm" onClick={async () => { await unlinkScreens({ companyId, ids: [screen.id] }); toast(`"${screen.name}" desvinculada. A configuração atual fica, e agora ela segue o caminho dela.`); }}>Desvincular</Button>
      </div>
    );
  }
  return (
    <div className="vx-subsection">
      <h3 className="vx-subtitle"><Icon name="link" />Telas iguais a esta</h3>
      <p className="vx-help">{followers.length ? `${followers.length} ${followers.length === 1 ? 'tela segue' : 'telas seguem'} esta: o que você muda aqui vale para ${followers.length === 1 ? 'ela' : 'elas'} também.` : 'Marque outras telas para ficarem iguais a esta e mudarem junto. Bom quando são muitas telas com a mesma função.'}</p>
      {followers.length > 0 && <div className="vx-row vx-row-tight">{followers.map((f) => <Chip key={f.id}>{f.name}</Chip>)}</div>}
      <div><Button icon="link" onClick={onManage}>{followers.length ? 'Escolher as telas iguais' : 'Vincular telas'}</Button></div>
    </div>
  );
}

/** Posição ao vivo da tela em veículo (screens/{id}/live/position). */
/** Movimento de pessoas estimado pela localização da tela (calculado no Mapa de telas). */
function DensitySnapshot({ screen }) {
  const { base } = useSession();
  const d = useDoc(`${base}/densidadeTelas/${screen.id}`);
  const fmt = (n) => Math.round(n || 0).toLocaleString('pt-BR');
  const link = <Link to={`/mapa?tela=${screen.id}`}>Ver no Mapa de telas</Link>;
  if (d === undefined) return null;
  if (!d) return <p className="vx-help vx-dens-snap"><Icon name="pulse" />Movimento de pessoas em volta: ainda não calculado. {link}</p>;
  if (d.kind === 'veiculo') {
    return <p className="vx-help vx-dens-snap"><Icon name="pulse" />Pelo trajeto: em média <b>≈ {fmt(d.avgPeople)} pessoas cruzadas</b> e {String(d.avgKm || 0).replace('.', ',')} km por dia rodado ({(d.days || []).length} {(d.days || []).length === 1 ? 'dia' : 'dias'} dos últimos 7). {link}</p>;
  }
  return <p className="vx-help vx-dens-snap"><Icon name="pulse" />Pela localização: <b>≈ {fmt(d.perDay?.util)} pessoas/dia útil</b> a até {d.radiusM} m (sáb {fmt(d.perDay?.sab)} · dom {fmt(d.perDay?.dom)}), pico às {String(d.peakHour).padStart(2, '0')}h. {link}</p>;
}

function LivePosition({ screen, sec }) {
  const { base } = useSession();
  const pos = useDoc(`${base}/screens/${screen.id}/live/position`);
  const now = useNow();
  const st = positionState(pos, now, sec);
  const tone = { moving: 'online', stopped: 'online', stale: 'warn', error: 'offline', none: 'idle' }[st.key];
  return (
    <div className="vx-livepos">
      <StatusBadge status={tone}>{st.label}</StatusBadge>
      {st.at ? <span className="vx-faint">atualizada {timeAgo(st.at, now)}{pos?.acc ? ` · precisão ${pos.acc} m` : ''}</span> : <span className="vx-faint">{st.key === 'error' ? 'Libere na TV (a tela de permissões mostra o que falta).' : 'Aparece aqui assim que a TV mandar a primeira posição.'}</span>}
      {pos?.lat != null && <Link className="vx-link" to={`/mapa?tela=${screen.id}`}>Ver no mapa</Link>}
    </div>
  );
}

/** Cadastro do veículo onde a tela está (aparece no mapa e nos relatórios). */
function VehicleFields({ value: v, onChange, disabled }) {
  const set = (patch) => onChange({ ...v, ...patch });
  const placaRuim = v.plate && !validPlate(v.plate);
  return (
    <div className="vx-vehicle">
      <div className="vx-vehicle-head"><Icon name="cart" /><b>Veículo</b><span className="vx-faint">aparece no mapa com a placa e o motorista</span></div>
      <div className="vx-form-row">
        <Select label="Tipo" value={v.kind} disabled={disabled} onChange={(e) => set({ kind: e.target.value })}
          options={Object.entries(VEHICLE_KINDS).map(([value, label]) => ({ value, label }))} />
        <Input label="Placa" value={v.plate} disabled={disabled} maxLength={8} placeholder="ABC1D23" onChange={(e) => set({ plate: formatPlate(e.target.value) })}
          error={placaRuim ? 'Placa no formato ABC-1234 ou ABC1D23' : undefined} />
        <Input label="Modelo" value={v.model} disabled={disabled} maxLength={60} placeholder="Ex.: Onix, HB20, Spin" onChange={(e) => set({ model: e.target.value })} />
      </div>
      <div className="vx-form-row">
        <Field label="Cor">
          <div className="vx-vehicle-colors" role="radiogroup" aria-label="Cor do veículo">
            {Object.entries(VEHICLE_COLORS).map(([k, c]) => (
              <button key={k} type="button" role="radio" aria-checked={v.color === k} title={k} disabled={disabled}
                className={v.color === k ? 'is-on' : ''} style={{ '--c': c }} onClick={() => set({ color: v.color === k ? '' : k })} />
            ))}
          </div>
        </Field>
        <Input label="Ano" value={v.year} disabled={disabled} maxLength={4} inputMode="numeric" placeholder="2023" onChange={(e) => set({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
      </div>
      <div className="vx-form-row">
        <Input label="Motorista" value={v.driver} disabled={disabled} maxLength={60} placeholder="Nome de quem dirige" onChange={(e) => set({ driver: e.target.value })} />
        <Input label="Telefone do motorista" value={v.phone} disabled={disabled} maxLength={20} inputMode="tel" placeholder="(81) 99999-0000" onChange={(e) => set({ phone: e.target.value })} />
        <Select label="Trabalha com" value={v.service} disabled={disabled} onChange={(e) => set({ service: e.target.value })}
          options={[{ value: '', label: '—' }, ...VEHICLE_SERVICES.map((x) => ({ value: x, label: x }))]} />
      </div>
      <Input label="Observações" value={v.notes} disabled={disabled} maxLength={200} placeholder="Ex.: tablet no encosto do banco do motorista" onChange={(e) => set({ notes: e.target.value })} />
    </div>
  );
}
