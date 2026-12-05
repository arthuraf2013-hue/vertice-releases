import { useMemo, useState } from 'react';
import {
  OVERLAY_KINDS, OVERLAY_POSITIONS, OVERLAY_SIZES, OVERLAY_SPEEDS, OVERLAY_DEFAULTS,
  normalizeOverlay, overlayHtml, overlayVisible, targetLabel, formatDateTime,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Card, Loading, EmptyState, useToast, useConfirm, Modal, Input, Select, Toggle, PillGroup, IconButton, StatusBadge, Field, Segmented,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Targets, reachCount, WEEKDAY_OPTIONS } from '../ui/Targets.jsx';

const KIND_ICON = { ticker: 'megaphone', text: 'message', logo: 'image', clock: 'clock' };

/**
 * Sobreposição de tela: letreiro, aviso, logo ou relógio por cima de tudo que a TV mostra, sem mexer
 * na programação. No Android, fica também por cima de outro app aberto pelas tarefas agendadas.
 */
export function Overlays() {
  const { base, companyId, can, units } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const overlays = useCol(`${base}/overlays`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`);
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const [edit, setEdit] = useState(null);
  if (!overlays || !media || !groups || !screens) return <Loading />;
  const images = media.filter((m) => m.type === 'image' && m.url);
  const mediaById = new Map(media.map((m) => [m.id, m]));

  const toggle = async (o) => {
    await api.update(`${base}/overlays/${o.id}`, { active: o.active === false, updatedAt: api.NOW });
    await rebuildManifests(companyId);
    toast(o.active === false ? 'Sobreposição ligada. As telas já mostram.' : 'Sobreposição desligada.');
  };
  // Duplicar: a cópia nasce desligada, para ajustar sem mexer nas telas.
  const duplicate = async (o) => {
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = o;
    await api.add(`${base}/overlays`, { ...rest, name: `${o.name} (cópia)`.slice(0, 80), active: false, createdAt: api.NOW, updatedAt: api.NOW });
    toast(`Cópia criada desligada: "${o.name} (cópia)". Ajuste e ligue quando quiser.`);
  };
  const remove = async (o) => {
    if (!(await confirm({ title: `Excluir "${o.name}"?`, message: 'Ela some das telas em segundos.', confirmLabel: 'Excluir', danger: true }))) return;
    await api.remove(`${base}/overlays/${o.id}`);
    await rebuildManifests(companyId);
    toast('Sobreposição excluída.');
  };

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Sobreposição de tela" subtitle="Letreiro, aviso, logo ou relógio por cima de tudo que a TV mostra, sem mexer nas playlists."
        actions={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit({ ...OVERLAY_DEFAULTS, name: '' })}>Nova sobreposição</Button>} />
      {overlays.length === 0 ? (
        <Card><EmptyState icon="layers" title="Nenhuma sobreposição ainda">
          Use para a promoção do dia correndo embaixo, a logo da rede no canto, o relógio ou um aviso como "Wi-Fi: Loja123". Aparece por cima de qualquer programação, layout ou video wall.
        </EmptyState></Card>
      ) : (
        <div className="vx-layout-list">
          {overlays.map((o) => {
            const n = normalizeOverlay(o);
            const on = n.active && overlayVisible(n, new Date());
            return (
              <div key={o.id} className="vx-card vx-layout-row">
                <OverlayThumb overlay={n} image={mediaById.get(n.mediaId)} />
                <div className="vx-app-row-text">
                  <b>{o.name || OVERLAY_KINDS[n.kind]}</b>
                  <span className="vx-faint">{OVERLAY_KINDS[n.kind]} · {OVERLAY_POSITIONS[n.position]} · {targetLabel(n)} ({reachCount(n, screens)} {reachCount(n, screens) === 1 ? 'tela' : 'telas'}){n.start !== '00:00' || n.end !== '24:00' ? ` · ${n.start} às ${n.end}` : ''}{o.updatedAt ? ` · editado ${formatDateTime(o.updatedAt)}` : ''}</span>
                </div>
                {!n.active ? <StatusBadge status="offline">Desligada</StatusBadge> : on ? <StatusBadge status="online">No ar</StatusBadge> : <StatusBadge status="warning">Fora do horário</StatusBadge>}
                {can('editor') && (
                  <div className="vx-row-actions">
                    <Button size="sm" onClick={() => toggle(o)}>{o.active === false ? 'Ligar' : 'Desligar'}</Button>
                    <Button size="sm" icon="edit" onClick={() => setEdit({ ...o })}>Editar</Button>
                    <IconButton icon="copy" label={`Duplicar ${o.name}`} variant="ghost" onClick={() => duplicate(o)} />
                    <IconButton icon="trash" label={`Excluir ${o.name}`} variant="danger" onClick={() => remove(o)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="vx-help">Por cima de outros apps (TV, YouTube) só no player Android 0.3.9 ou mais novo, com "Sobrepor a outros apps" liberado no aparelho. Um alerta de emergência fica sempre por cima da sobreposição.</p>
      {edit && <OverlayEditor value={edit} images={images} mediaById={mediaById} units={units} groups={groups} screens={screens} onClose={() => setEdit(null)}
        onSaved={async () => { await rebuildManifests(companyId); toast('Sobreposição salva. As telas já recebem.'); setEdit(null); }} />}
      {confirmDialog}
    </div>
  );
}

function OverlayThumb({ overlay, image }) {
  return (
    <div className={`vx-ov-thumb pos-${overlay.position}`} aria-hidden="true">
      <i style={{ background: overlay.kind === 'logo' ? 'transparent' : overlay.bg }}>
        {overlay.kind === 'logo' && image?.url ? <img src={image.thumbUrl || image.url} alt="" /> : <Icon name={KIND_ICON[overlay.kind]} />}
      </i>
    </div>
  );
}

/** Prévia: o mesmo HTML que vai para a TV, por cima de uma tela de exemplo. */
export function OverlayPreview({ layers }) {
  const html = useMemo(() => overlayHtml(layers), [layers]);
  return (
    <div className="vx-ov-preview">
      <div className="vx-ov-preview-bg"><span>Sua programação</span></div>
      <iframe title="Prévia da sobreposição" srcDoc={html} sandbox="allow-scripts" />
    </div>
  );
}

function OverlayEditor({ value, images, mediaById, units, groups, screens, onClose, onSaved }) {
  const { base } = useSession();
  const [f, setF] = useState(() => normalizeOverlay(value));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p) => setF(normalizeOverlay({ ...f, ...p }));
  const isBar = f.kind === 'ticker';
  const positions = Object.entries(OVERLAY_POSITIONS).filter(([k]) => (isBar ? k === 'top' || k === 'bottom' : k !== 'top' && k !== 'bottom'));
  const image = mediaById.get(f.mediaId);
  // Na prévia a camada aparece mesmo fora do horário.
  const preview = [{ ...f, days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00', validFrom: '', validTo: '', ...(image ? { image: { url: image.url } } : {}) }]
    .filter((o) => (o.kind === 'logo' ? !!o.image : o.kind === 'clock' || !!o.text));

  const save = async () => {
    const n = normalizeOverlay(f);
    if (!n.name.trim()) return setError('Dê um nome para a sobreposição.');
    if ((n.kind === 'ticker' || n.kind === 'text') && !n.text) return setError('Escreva o texto.');
    if (n.kind === 'logo' && !n.mediaId) return setError('Escolha a imagem da logo.');
    if (!n.days.length) return setError('Escolha pelo menos um dia.');
    if (!n.allScreens && !n.unitIds.length && !n.groupIds.length && !n.screenIds.length) return setError('Escolha onde ela aparece.');
    setBusy(true);
    try {
      const { id, ...data } = n;
      if (value.id) await api.update(`${base}/overlays/${value.id}`, { ...data, updatedAt: api.NOW });
      else await api.add(`${base}/overlays`, { ...data, createdAt: api.NOW, updatedAt: api.NOW });
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} width={900} icon="layers" title={value.id ? 'Editar sobreposição' : 'Nova sobreposição'}
      subtitle="Fica por cima de qualquer programação; some sozinha fora do horário escolhido."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="vx-ov-editor">
        <div className="vx-form">
          <Input label="Nome" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Promoção da semana" />
          <Field label="Tipo">
            <Segmented value={f.kind} onChange={(kind) => set({ kind })} options={Object.entries(OVERLAY_KINDS).map(([v, l]) => ({ value: v, label: l }))} />
          </Field>
          {(f.kind === 'ticker' || f.kind === 'text') && (
            <Input label="Texto" value={f.text} maxLength={f.kind === 'ticker' ? 400 : 120} onChange={(e) => set({ text: e.target.value })}
              placeholder={f.kind === 'ticker' ? 'Ex.: Pão francês R$ 14,90 o quilo  •  Peça pelo WhatsApp (81) 99999-0000' : 'Ex.: Wi-Fi: Loja123'} />
          )}
          {f.kind === 'logo' && (
            <Select label="Imagem" value={f.mediaId} onChange={(e) => set({ mediaId: e.target.value })}
              options={[{ value: '', label: images.length ? 'Escolha a imagem' : 'Envie a logo em Mídias (PNG com fundo transparente)' }, ...images.map((m) => ({ value: m.id, label: m.name }))]} />
          )}
          <div className="vx-form-row">
            <Select label="Posição" value={f.position} onChange={(e) => set({ position: e.target.value })} options={positions.map(([v, l]) => ({ value: v, label: l }))} />
            <Select label="Tamanho" value={f.size} onChange={(e) => set({ size: e.target.value })} options={Object.entries(OVERLAY_SIZES).map(([v, l]) => ({ value: v, label: l }))} />
          </div>
          <div className="vx-form-row">
            {isBar && <Select label="Velocidade" value={f.speed} onChange={(e) => set({ speed: e.target.value })} options={Object.entries(OVERLAY_SPEEDS).map(([v, l]) => ({ value: v, label: l }))} />}
            {f.kind !== 'logo' && (
              <Field label="Cores (fundo e texto)">
                <div className="vx-row vx-row-tight">
                  <input type="color" className="vx-color" value={f.bg} aria-label="Cor do fundo" onChange={(e) => set({ bg: e.target.value })} />
                  <input type="color" className="vx-color" value={f.fg} aria-label="Cor do texto" onChange={(e) => set({ fg: e.target.value })} />
                </div>
              </Field>
            )}
            <Field label={`Opacidade: ${f.opacity}%`}>
              <input type="range" min={20} max={100} step={5} value={f.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} className="vx-range" />
            </Field>
          </div>
          <PillGroup label="Dias" value={f.days} onChange={(days) => set({ days })} options={WEEKDAY_OPTIONS} />
          <div className="vx-form-row">
            <Input label="Das" type="time" value={f.start} onChange={(e) => set({ start: e.target.value })} />
            <Input label="Até" type="time" value={f.end === '24:00' ? '23:59' : f.end} onChange={(e) => set({ end: e.target.value === '23:59' ? '24:00' : e.target.value })} help="Pode virar a meia-noite (ex.: 22:00 às 02:00)." />
          </div>
          <div className="vx-form-row">
            <Input label="Começa em (opcional)" type="date" value={f.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
            <Input label="Termina em (opcional)" type="date" value={f.validTo} onChange={(e) => set({ validTo: e.target.value })} />
          </div>
          <Field label="Onde aparece">
            <Targets value={f} onChange={(t) => set(t)} units={units} groups={groups} screens={screens} />
          </Field>
          <Toggle label="Também por cima de outros apps" help="Quando uma tarefa agendada abre a TV ou um app (Android)." checked={f.otherApps} onChange={(otherApps) => set({ otherApps })} />
          {error && <div className="vx-alert vx-alert-offline"><Icon name="alert" />{error}</div>}
        </div>
        <div className="vx-ov-side">
          <span className="vx-label">Prévia</span>
          <OverlayPreview layers={preview} />
          <p className="vx-help">É o mesmo desenho que vai para a TV. Na TV vertical as posições acompanham a tela.</p>
        </div>
      </div>
    </Modal>
  );
}
