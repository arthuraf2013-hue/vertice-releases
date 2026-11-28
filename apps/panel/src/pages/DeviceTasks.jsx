import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TASK_KINDS, TASK_WHEN, MAINTENANCE_ACTIONS, TASK_DEFAULTS, normalizeTask, taskProblem, taskSummary, targetLabel,
  hoursSource, validPackage, formatDateTime,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Card, Loading, EmptyState, useToast, useConfirm, Modal, Input, Select, PillGroup, IconButton, StatusBadge, Field, Segmented, Table,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Targets, reachCount, WEEKDAY_OPTIONS } from '../ui/Targets.jsx';

/** Apps comuns em TV Box (aparecem mesmo antes de a TV mandar a lista dela). */
const COMMON_APPS = [
  { pkg: 'com.google.android.youtube.tv', label: 'YouTube (TV)' },
  { pkg: 'com.google.android.youtube', label: 'YouTube' },
  { pkg: 'com.globo.globotv', label: 'Globoplay' },
  { pkg: 'com.netflix.ninja', label: 'Netflix (TV)' },
  { pkg: 'com.amazon.amazonvideo.livingroom', label: 'Prime Video (TV)' },
  { pkg: 'com.spotify.tv.android', label: 'Spotify (TV)' },
];
const KIND_ICON = { tv: 'monitor', app: 'apps', maintenance: 'sync' };

/**
 * Tarefas agendadas do launcher: o Vértice como tela inicial da TV Box troca sozinho entre o player e a
 * TV (ou um app) e faz a manutenção, seguindo o expediente do cliente ou o horário individual da tela.
 */
export function DeviceTasks() {
  const { base, companyId, can, units, company } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const [confirm, confirmDialog] = useConfirm();
  const tasks = useCol(`${base}/deviceTasks`, { orderBy: ['name', 'asc'] });
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const [edit, setEdit] = useState(null);
  // Apps que as TVs mandaram (Android) + os comuns.
  const apps = useMemo(() => {
    const m = new Map(COMMON_APPS.map((a) => [a.pkg, { ...a, screens: 0 }]));
    for (const s of screens || []) for (const a of s.apps || []) {
      if (a.home || !validPackage(a.pkg)) continue;
      const x = m.get(a.pkg) || { pkg: a.pkg, label: a.label || a.pkg, screens: 0 };
      x.label = a.label || x.label;
      x.screens += 1;
      m.set(a.pkg, x);
    }
    return [...m.values()].sort((a, b) => b.screens - a.screens || a.label.localeCompare(b.label));
  }, [screens]);
  if (!tasks || !groups || !screens) return <Loading />;
  const appName = (pkg) => apps.find((a) => a.pkg === pkg)?.label || '';

  const toggle = async (t) => {
    await api.update(`${base}/deviceTasks/${t.id}`, { active: t.active === false, updatedAt: api.NOW });
    await rebuildManifests(companyId);
    toast(t.active === false ? 'Tarefa ligada. As TVs já agendam.' : 'Tarefa desligada.');
  };
  const remove = async (t) => {
    if (!(await confirm({ title: `Excluir a tarefa "${t.name}"?`, message: 'As TVs tiram o agendamento na próxima sincronização.', confirmLabel: 'Excluir', danger: true }))) return;
    await api.remove(`${base}/deviceTasks/${t.id}`);
    await rebuildManifests(companyId);
    toast('Tarefa excluída.');
  };
  const unitOf = (s) => units.find((u) => u.id === s.unitId);
  const android = screens.filter((s) => s.platform === 'android').length;

  return (
    <div className="vx-page">
      <PageHeader overline="OPERAÇÃO" title="Tarefas agendadas" subtitle="O player como tela inicial da TV Box: troca sozinho entre a programação e a TV, abre apps em horário e faz a manutenção."
        actions={can('admin') && <Button variant="primary" icon="plus" onClick={() => setEdit({ ...TASK_DEFAULTS })}>Nova tarefa</Button>} />
      {tasks.length === 0 ? (
        <Card><EmptyState icon="calendar" title="Nenhuma tarefa ainda">
          Exemplos: fora do expediente a TV do salão volta para a TV normal; às 16h de domingo abre o YouTube no jogo e volta ao player às 18h; reiniciar o player todo dia às 4h.
        </EmptyState></Card>
      ) : (
        <div className="vx-layout-list">
          {tasks.map((t) => {
            const n = normalizeTask(t);
            const problem = taskProblem(n);
            return (
              <div key={t.id} className="vx-card vx-layout-row">
                <span className={`vx-task-ico is-${n.kind}`} aria-hidden="true"><Icon name={KIND_ICON[n.kind]} /></span>
                <div className="vx-app-row-text">
                  <b>{t.name}</b>
                  <span className="vx-faint">{taskSummary(n, appName(n.pkg))}{n.kind !== 'tv' || n.when === 'fixed' ? ` · ${n.days.length === 7 ? 'todo dia' : n.days.map((d) => WEEKDAY_OPTIONS[d].label).join(', ')}` : ''} · {targetLabel(n)} ({reachCount(n, screens)})</span>
                </div>
                {problem ? <StatusBadge status="warning">{problem}</StatusBadge> : n.active ? <StatusBadge status="online">Ligada</StatusBadge> : <StatusBadge status="offline">Desligada</StatusBadge>}
                {can('admin') && (
                  <div className="vx-row-actions">
                    <Button size="sm" onClick={() => toggle(t)}>{t.active === false ? 'Ligar' : 'Desligar'}</Button>
                    <Button size="sm" icon="edit" onClick={() => setEdit({ ...t })}>Editar</Button>
                    <IconButton icon="trash" label={`Excluir ${t.name}`} variant="danger" onClick={() => remove(t)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Card title="Expediente que cada tela segue" icon="clock" iconTone="neutral" pad={false}
        actions={<Button size="sm" onClick={() => nav('/empresa')}>Horário da empresa e das unidades</Button>}>
        <Table rows={screens} empty="Nenhuma tela pareada." columns={[
          { key: 'name', label: 'Tela', render: (s) => <b>{s.name}</b> },
          { key: 'unit', label: 'Unidade', render: (s) => <span className="vx-faint">{unitOf(s)?.name || '—'}</span> },
          { key: 'hours', label: 'Horário', render: (s) => <span className={s.hoursMode === 'own' ? 'vx-text-gold' : ''}>{hoursSource(company, unitOf(s), s)}</span> },
          { key: 'apps', label: 'Apps no aparelho', align: 'right', render: (s) => (s.apps?.length ? s.apps.filter((a) => !a.home).length : <span className="vx-faint">{s.platform === 'android' ? 'atualize o app' : 'não é Android'}</span>) },
          { key: 'act', label: '', align: 'right', render: (s) => <Button size="sm" onClick={() => nav(`/telas?tela=${s.id}`)}>Mudar</Button> },
        ]} />
      </Card>
      <p className="vx-help">
        Funciona nas TV Box Android com o player 0.3.9 ou mais novo ({android} {android === 1 ? 'tela Android' : 'telas Android'} aqui). Para sair e voltar sozinho, o aparelho precisa de "Sobrepor a outros apps" liberado (o mesmo de abrir no boot).
        Enquanto a TV está fora do player por uma tarefa, o aviso de tela fora do ar e de tela parada não dispara.
      </p>
      {edit && <TaskEditor value={edit} apps={apps} units={units} groups={groups} screens={screens} onClose={() => setEdit(null)}
        onSaved={async () => { await rebuildManifests(companyId); toast('Tarefa salva. As TVs agendam na próxima sincronização.'); setEdit(null); }} />}
      {confirmDialog}
    </div>
  );
}

function TaskEditor({ value, apps, units, groups, screens, onClose, onSaved }) {
  const { base } = useSession();
  const [f, setF] = useState(() => normalizeTask(value));
  const [outro, setOutro] = useState(() => !!value.pkg && !apps.some((a) => a.pkg === value.pkg));
  const [custom, setCustom] = useState(() => (outro ? value.pkg : ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p) => setF(normalizeTask({ ...f, ...p, id: value.id }));
  const appOptions = [
    ...(f.kind === 'tv' ? [{ value: '', label: 'Tela normal da TV (a outra tela inicial do aparelho)' }] : [{ value: '', label: 'Escolha o app' }]),
    ...apps.map((a) => ({ value: a.pkg, label: a.screens ? `${a.label} (em ${a.screens} ${a.screens === 1 ? 'TV' : 'TVs'})` : a.label })),
    { value: '__outro', label: 'Outro app (nome do pacote)' },
  ];
  const pkgSel = outro ? '__outro' : f.pkg;

  const save = async () => {
    const n = normalizeTask({ ...f, pkg: pkgSel === '__outro' ? custom.trim() : f.pkg, appLabel: apps.find((a) => a.pkg === f.pkg)?.label || '' });
    if (pkgSel === '__outro' && !validPackage(custom.trim())) return setError('Nome do pacote inválido. Ex.: com.google.android.youtube.tv');
    const p = taskProblem(n);
    if (p) return setError(p);
    setBusy(true);
    try {
      const { id, ...data } = n;
      if (value.id) await api.update(`${base}/deviceTasks/${value.id}`, { ...data, updatedAt: api.NOW });
      else await api.add(`${base}/deviceTasks`, { ...data, createdAt: api.NOW, updatedAt: api.NOW });
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} width={720} icon="calendar" title={value.id ? 'Editar tarefa' : 'Nova tarefa'}
      subtitle="A TV agenda no próprio aparelho: funciona mesmo sem internet na hora."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="vx-form">
        <Input label="Nome" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: TV do salão à noite" />
        <Field label="O que fazer">
          <Segmented value={f.kind} onChange={(kind) => set({ kind, pkg: '' })} options={Object.entries(TASK_KINDS).map(([v, l]) => ({ value: v, label: l }))} />
        </Field>

        {f.kind === 'tv' && (
          <Field label="Quando sair do player" help={f.when === 'hours' ? 'No expediente fica no player; fora dele vai para o destino. O expediente é o de cada tela: o do cliente (unidade ou empresa) ou o individual.' : 'Dentro deste período vai para o destino; no fim volta ao player.'}>
            <Segmented value={f.when} onChange={(when) => set({ when })} options={Object.entries(TASK_WHEN).map(([v, l]) => ({ value: v, label: l }))} />
          </Field>
        )}
        {f.kind !== 'maintenance' && (
          <div className="vx-form-row">
            <Select label={f.kind === 'tv' ? 'Para onde vai' : 'App'} value={pkgSel} onChange={(e) => { const v = e.target.value; setOutro(v === '__outro'); set({ pkg: v === '__outro' ? '' : v }); }} options={appOptions} />
            {pkgSel === '__outro' && <Input label="Pacote do app" value={custom} onChange={(e) => setCustom(e.target.value.trim())} placeholder="com.exemplo.app" help="Em Configurações › Apps no aparelho, ou na lista que a TV manda." />}
          </div>
        )}
        {f.kind === 'maintenance' && (
          <div className="vx-form-row">
            <Select label="Ação" value={f.action} onChange={(e) => set({ action: e.target.value })} options={Object.entries(MAINTENANCE_ACTIONS).map(([v, l]) => ({ value: v, label: l }))} />
            <Input label="Horário" type="time" value={f.at} onChange={(e) => set({ at: e.target.value })} help="De madrugada, com a loja fechada." />
          </div>
        )}
        {(f.kind === 'app' || (f.kind === 'tv' && f.when === 'fixed')) && (
          <div className="vx-form-row">
            <Input label="Das" type="time" value={f.start} onChange={(e) => set({ start: e.target.value })} />
            <Input label="Até" type="time" value={f.end} onChange={(e) => set({ end: e.target.value })} help="Pode virar a meia-noite." />
          </div>
        )}
        {(f.kind !== 'tv' || f.when === 'fixed') && <PillGroup label="Dias" value={f.days} onChange={(days) => set({ days })} options={WEEKDAY_OPTIONS} />}

        <Field label="Onde vale">
          <Targets value={f} onChange={(t) => set(t)} units={units} groups={groups} screens={screens} />
        </Field>
        <div className="vx-alert vx-alert-sync"><Icon name="check" /><span>{taskSummary({ ...f, pkg: pkgSel === '__outro' ? custom.trim() : f.pkg }, apps.find((a) => a.pkg === f.pkg)?.label)}.</span></div>
        {error && <div className="vx-alert vx-alert-offline"><Icon name="alert" />{error}</div>}
      </div>
    </Modal>
  );
}
