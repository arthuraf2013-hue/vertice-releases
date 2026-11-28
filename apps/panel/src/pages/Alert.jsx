import { useState } from 'react';
import { ALERT_THEMES, ALERT_PRESETS, ALERT_MIN_VERSION, alertReach, normalizeAlert, formatDateTime } from '@vertice/shared';
import { AlertScreen } from '@vertice/shared/apps';
import { useSession } from '../session.jsx';
import { useCol, useNow } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { PageHeader, Button, Card, Input, Select, Toggle, Loading, Segmented, PillGroup, useToast, useConfirm, StatusBadge, Table } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const DURATIONS = [[15, '15 min'], [30, '30 min'], [60, '1 hora'], [120, '2 horas'], [0, 'Até eu encerrar']];

/** O alerta está valendo agora? */
export function activeAlert(company, now = Date.now()) {
  const a = normalizeAlert(company?.alert);
  return a && (!a.until || a.until > now) ? a : null;
}

/** Encerra o alerta em todas as telas (e marca no histórico). */
export async function endAlert(base, companyId, { id, by } = {}) {
  await api.update(base, { alert: { active: false, endedAt: Date.now() } });
  if (id) await api.set(`${base}/alertHistory/${id}`, { endedAt: Date.now(), endedBy: String(by || '').slice(0, 60) }, true).catch(() => {});
  await rebuildManifests(companyId);
}

/**
 * Alerta urgente: uma mensagem que toma as telas escolhidas na hora, por cima de tudo
 * (inclusive fora do expediente), com sirene e voz. Fica até o prazo ou até alguém encerrar.
 */
export function Alert() {
  const { base, companyId, company, member, user, can, units } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const history = useCol(`${base}/alertHistory`, { orderBy: ['startedAt', 'desc'], limit: 12 });
  const now = useNow();
  const [f, setF] = useState({ preset: '', title: 'Atenção', text: '', theme: 'red', minutes: 30, sound: true, scope: 'all', unitId: '', groupIds: [], screenIds: [] });
  const [busy, setBusy] = useState(false);
  const [showOld, setShowOld] = useState(false);
  if (!groups || !screens) return <Loading />;
  const active = activeAlert(company, now);
  const targets = f.scope === 'all' ? null
    : f.scope === 'unit' ? screens.filter((s) => s.unitId === f.unitId).map((s) => s.id)
      : screens.filter((s) => f.screenIds.includes(s.id) || f.groupIds.some((g) => (s.groupIds || []).includes(g))).map((s) => s.id);
  const reach = alertReach(screens, targets);
  const unitName = units.find((u) => u.id === f.unitId)?.name;
  const scopeLabel = f.scope === 'all' ? 'Todas as telas' : f.scope === 'unit' ? `Unidade ${unitName || ''}`.trim() : `${targets.length} ${targets.length === 1 ? 'tela escolhida' : 'telas escolhidas'}`;
  const preset = ALERT_PRESETS.find((p) => p.key === f.preset);

  const send = async () => {
    if (!f.title.trim()) return toast('Escreva o título do alerta.');
    if (f.scope === 'unit' && !f.unitId) return toast('Escolha a unidade.');
    if (targets && !targets.length) return toast('Não há telas nessa escolha.');
    const n = targets ? targets.length : screens.length;
    const warn = reach.old.length ? ` ${reach.old.length} ${reach.old.length === 1 ? 'tela tem' : 'telas têm'} player antigo e não ${reach.old.length === 1 ? 'mostra' : 'mostram'}.` : '';
    if (!(await confirm({ title: `Mostrar o alerta em ${n} ${n === 1 ? 'tela' : 'telas'}?`, message: `Ele cobre tudo que estiver passando, na hora, até o prazo ou até você encerrar.${warn}`, confirmLabel: 'Disparar alerta', danger: f.theme === 'red' }))) return;
    setBusy(true);
    try {
      const startedAt = Date.now();
      const alert = {
        active: true, id: `a${startedAt.toString(36)}`, title: f.title.trim().slice(0, 40), text: f.text.trim().slice(0, 220), theme: f.theme,
        sound: f.sound, startedAt, until: f.minutes ? startedAt + f.minutes * 60_000 : 0, screenIds: targets || [], by: member?.name || user?.name || '',
      };
      // Trocar o alerta encerra o anterior no histórico.
      if (active?.id) await api.set(`${base}/alertHistory/${active.id}`, { endedAt: startedAt, endedBy: alert.by.slice(0, 60) }, true).catch(() => {});
      await api.update(base, { alert });
      await api.set(`${base}/alertHistory/${alert.id}`, {
        title: alert.title, text: alert.text, theme: alert.theme, startedAt, until: alert.until, screenIds: alert.screenIds,
        screenCount: n, scope: scopeLabel.slice(0, 60), by: alert.by.slice(0, 60), endedAt: null,
      }).catch(() => {});
      await rebuildManifests(companyId);
      toast('Alerta enviado. As telas mostram em segundos.');
    } finally { setBusy(false); }
  };
  const stop = async () => {
    setBusy(true);
    try { await endAlert(base, companyId, { id: active?.id, by: member?.name || user?.name }); toast('Alerta encerrado. As telas voltam à programação.'); } finally { setBusy(false); }
  };

  const preview = { ...f, title: f.title || 'Atenção', startedAt: Date.now(), until: f.minutes ? Date.now() + f.minutes * 60_000 : 0 };
  return (
    <div className="vx-page">
      <PageHeader overline="OPERAÇÃO" title="Alerta de emergência" subtitle="Uma mensagem em tela cheia em todas as telas escolhidas, por cima de qualquer conteúdo, até alguém encerrar: evacuação, incêndio, criança perdida, aviso importante." />
      {active && (
        <Card className="vx-alert-live" title="Alerta nas telas agora" icon="siren" actions={can('editor') && <Button variant="alert" icon="x" loading={busy} onClick={stop}>Encerrar alerta</Button>}>
          <div className="vx-alert-live-body">
            <StatusBadge status="offline">No ar</StatusBadge>
            <div><b>{active.title}</b>{active.text ? ` · ${active.text}` : ''}</div>
            <span className="vx-faint">Desde {formatDateTime(active.startedAt)}{active.by ? ` · por ${active.by}` : ''} · {active.until ? `termina ${formatDateTime(active.until)}` : 'até encerrar'} · {active.screenIds ? `${active.screenIds.length} telas` : 'todas as telas'}</span>
          </div>
        </Card>
      )}
      <div className="vx-app-editor">
        <Card title="Novo alerta" icon="siren">
          <fieldset className="vx-form" disabled={!can('editor')}>
            <span className="vx-label">Disparar alerta</span>
            <div className="vx-chips">
              {ALERT_PRESETS.map((p) => (
                <button key={p.key} type="button" className={`vx-chip-btn ${p.emergency ? 'is-emergency' : ''} ${f.preset === p.key ? 'is-active' : ''}`}
                  onClick={() => setF({ ...f, preset: p.key, title: p.title, text: p.text, theme: p.theme, minutes: p.minutes })}>
                  {p.title.replace(/^EMERGÊNCIA: /, '').replace(/: .*$/, '').toLowerCase().replace(/^./, (c) => c.toUpperCase())}
                </button>
              ))}
            </div>
            {preset?.hint && <p className="vx-help"><Icon name="edit" /> {preset.hint}</p>}
            <Input label="Título" value={f.title} maxLength={40} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <label className="vx-field">
              <span className="vx-label">Mensagem</span>
              <textarea className="vx-input vx-textarea" rows={3} maxLength={220} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="Ex.: Deixe o local pela saída mais próxima, com calma." />
            </label>
            <div className="vx-form-row">
              <Select label="Cor" value={f.theme} onChange={(e) => setF({ ...f, theme: e.target.value })} options={Object.entries(ALERT_THEMES).map(([k, t]) => ({ value: k, label: t.label }))} />
              <Select label="Por quanto tempo" value={String(f.minutes)} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} options={DURATIONS.map(([v, l]) => ({ value: String(v), label: l }))} />
            </div>
            <Toggle label="Sirene e mensagem falada" help="A TV toca um aviso curto e lê o alerta em voz alta (se tiver som ligado)." checked={f.sound} onChange={(v) => setF({ ...f, sound: v })} />
            <Segmented label="Onde aparece" value={f.scope} onChange={(scope) => setF({ ...f, scope })} options={[{ value: 'all', label: `Todas as telas (${screens.length})` }, { value: 'unit', label: 'Uma unidade' }, { value: 'some', label: 'Telas escolhidas' }]} />
            {f.scope === 'unit' && (
              <Select label="Unidade" value={f.unitId} onChange={(e) => setF({ ...f, unitId: e.target.value })}
                options={[{ value: '', label: 'Escolha a unidade' }, ...units.map((u) => ({ value: u.id, label: `${u.name} (${screens.filter((s) => s.unitId === u.id).length} telas)` }))]} />
            )}
            {f.scope === 'some' && (
              <>
                <PillGroup label="Grupos" value={f.groupIds} onChange={(groupIds) => setF({ ...f, groupIds })} options={groups.map((g) => ({ value: g.id, label: g.name }))} />
                <PillGroup label="Telas" value={f.screenIds} onChange={(screenIds) => setF({ ...f, screenIds })} options={screens.map((s) => ({ value: s.id, label: s.name }))} />
              </>
            )}
            <div className={`vx-reach ${reach.old.length ? 'is-partial' : ''}`}>
              <Icon name={reach.old.length ? 'alert' : 'check'} />
              <div>
                <b>{reach.shows} de {reach.total} {reach.total === 1 ? 'tela mostra' : 'telas mostram'} o alerta.</b>
                {reach.old.length > 0 && (
                  <>
                    {' '}<button type="button" className="vx-link-btn" onClick={() => setShowOld((x) => !x)}>{reach.old.length} não {reach.old.length === 1 ? 'mostra' : 'mostram'}</button>
                    <span className="vx-faint"> (player anterior à versão {ALERT_MIN_VERSION}; atualize em Downloads › Atualização das telas)</span>
                    {showOld && <div className="vx-faint">{reach.old.map((s) => `${s.name}${s.appVersion ? ` (v${s.appVersion})` : ''}`).join(', ')}</div>}
                  </>
                )}
              </div>
            </div>
            {can('editor') && <div><Button variant="alert" icon="siren" loading={busy} onClick={send}>{active ? 'Trocar o alerta' : 'Disparar alerta'}</Button></div>}
          </fieldset>
        </Card>
        <div className="vx-app-preview">
          <div className="vx-section-head"><span className="vx-label">Como aparece na TV</span></div>
          <div className="vx-tv"><div className="vx-tv-in"><AlertScreen alert={preview} /></div></div>
          <p className="vx-help"><Icon name="alert" /> O alerta aparece mesmo fora do expediente e por cima do video wall. TVs sem internet mostram quando a conexão voltar.</p>
        </div>
      </div>
      <Card title="Histórico" icon="history" iconTone="neutral">
        {!history ? <Loading /> : !history.length ? <p className="vx-help">Nenhum alerta disparado ainda.</p> : (
          <Table rows={history} columns={[
            { key: 'title', label: 'Alerta', render: (h) => <span className="vx-hist-title"><i className={`vx-dot-theme is-${h.theme}`} />{h.title}</span> },
            { key: 'scope', label: 'Alcance', render: (h) => `${h.scope || 'Todas as telas'}${h.screenCount ? ` · ${h.screenCount} ${h.screenCount === 1 ? 'tela' : 'telas'}` : ''}` },
            { key: 'theme', label: 'Cor', render: (h) => ALERT_THEMES[h.theme]?.label.split(' (')[0] || '' },
            { key: 'startedAt', label: 'Disparado', render: (h) => <>{formatDateTime(h.startedAt)}<span className="vx-faint"> · {h.by || '—'}</span></> },
            { key: 'endedAt', label: 'Encerrado', render: (h) => (h.endedAt ? formatDateTime(h.endedAt) : h.until && h.until < now ? `${formatDateTime(h.until)} (prazo)` : active?.id === h.id ? <StatusBadge status="offline">No ar</StatusBadge> : '—') },
          ]} />
        )}
        <p className="vx-help">O alerta de emergência e a captura de tela preta ou congelada funcionam em telas Android, Windows e TV box com o player {ALERT_MIN_VERSION} ou mais novo.</p>
      </Card>
      {confirmDialog}
    </div>
  );
}
