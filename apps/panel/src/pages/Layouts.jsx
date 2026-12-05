import { useMemo, useState } from 'react';
import { LAYOUT_TEMPLATES, ZONE_LABEL, BAR_THEMES, BORDER_WIDTHS, BORDER_RADII, ZONE_COLORS, normalizeLayout, normalizeBoxes, templateBoxes, expandPlaylist, formatDateTime } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Card, Loading, EmptyState, useToast, useConfirm, Modal, Input, Select, Toggle, PillGroup, IconButton, Chip, StatusBadge, Field,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { TvPreview } from '../ui/TvPreview.jsx';
import { ZoneDesigner, ZoneContent } from './ZoneDesigner.jsx';

/**
 * Layouts: a tela dividida em zonas (a programação na principal e playlists fixas nas outras)
 * e a barra inferior com logo, avisos e relógio. Vale para os grupos ou telas escolhidos.
 */
export function Layouts() {
  const { base, companyId, can } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const layouts = useCol(`${base}/layouts`, { orderBy: ['name', 'asc'] });
  const playlists = useCol(`${base}/playlists`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`);
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const [edit, setEdit] = useState(null);
  if (!layouts || !playlists || !media || !groups || !screens) return <Loading />;

  const reach = (l) => screens.filter((s) => (l.screenIds || []).includes(s.id) || (l.groupIds || []).some((g) => (s.groupIds || []).includes(g))).length;
  const toggle = async (l) => {
    await api.update(`${base}/layouts/${l.id}`, { active: l.active === false, updatedAt: api.NOW });
    await rebuildManifests(companyId);
    toast(l.active === false ? 'Layout ligado. As telas já mudam.' : 'Layout desligado. As telas voltam à tela inteira.');
  };
  // Duplicar: a cópia nasce desligada, para ajustar sem mexer nas telas.
  const duplicate = async (l) => {
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = l;
    await api.add(`${base}/layouts`, { ...rest, name: `${l.name} (cópia)`.slice(0, 80), active: false, createdAt: api.NOW, updatedAt: api.NOW });
    toast(`Cópia criada desligada: "${l.name} (cópia)". Ajuste e ligue quando quiser.`);
  };
  const remove = async (l) => {
    if (!(await confirm({ title: `Excluir o layout "${l.name}"?`, message: 'As telas dele voltam a mostrar só a programação, em tela inteira.', confirmLabel: 'Excluir', danger: true }))) return;
    await api.remove(`${base}/layouts/${l.id}`);
    await rebuildManifests(companyId);
    toast('Layout excluído.');
  };

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Layouts e barra inferior" subtitle="Divida a tela em zonas e coloque uma barra fixa com logo, avisos e relógio."
        actions={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit({ name: '', template: 'side', zones: {}, sideWidth: 30, bar: { enabled: true, clock: true, lines: [] }, groupIds: [], screenIds: [], active: true })}>Novo layout</Button>} />
      {layouts.length === 0 ? (
        <Card><EmptyState icon="layout" title="Nenhum layout ainda">
          Sem layout, cada tela mostra a programação na tela inteira. Crie um para ter, por exemplo, vídeos à esquerda, o Wi-Fi à direita e avisos correndo embaixo.
        </EmptyState></Card>
      ) : (
        <div className="vx-layout-list">
          {layouts.map((l) => {
            const n = normalizeLayout(l);
            return (
              <div key={l.id} className="vx-card vx-layout-row">
                <LayoutThumb template={n.template} bar={n.bar.enabled} side={n.sideWidth} boxes={n.boxes} />
                <div className="vx-app-row-text">
                  <b>{l.name}</b>
                  <span className="vx-faint">{LAYOUT_TEMPLATES[n.template].label}{n.boxes ? ` · ${n.boxes.length} ${n.boxes.length === 1 ? 'zona' : 'zonas'}` : ''}{n.bar.enabled ? ' + barra inferior' : ''} · {reach(l)} {reach(l) === 1 ? 'tela' : 'telas'}{l.updatedAt ? ` · editado ${formatDateTime(l.updatedAt)}` : ''}</span>
                </div>
                {l.active === false ? <StatusBadge status="offline">Desligado</StatusBadge> : <StatusBadge status="online">Ligado</StatusBadge>}
                {can('editor') && (
                  <div className="vx-row-actions">
                    <Button size="sm" onClick={() => toggle(l)}>{l.active === false ? 'Ligar' : 'Desligar'}</Button>
                    <Button size="sm" icon="edit" onClick={() => setEdit({ ...l })}>Editar</Button>
                    <IconButton icon="copy" label={`Duplicar ${l.name}`} variant="ghost" onClick={() => duplicate(l)} />
                    <IconButton icon="trash" label={`Excluir ${l.name}`} variant="danger" onClick={() => remove(l)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {edit && <LayoutEditor value={edit} playlists={playlists} media={media} groups={groups} screens={screens} onClose={() => setEdit(null)}
        onSaved={async () => { await rebuildManifests(companyId); toast('Layout salvo. As telas já recebem.'); setEdit(null); }} />}
      {confirmDialog}
    </div>
  );
}

/** Desenho pequeno do modelo (lista e escolha). */
export function LayoutThumb({ template, bar, side = 30, size = 'md', boxes = null }) {
  const zones = LAYOUT_TEMPLATES[template]?.zones || [];
  if (template === 'custom') {
    const list = boxes || [{ x: 0, y: 0, w: 55, h: 100 }, { x: 55, y: 0, w: 17, h: 30 }, { x: 55, y: 30, w: 17, h: 70 }, { x: 72, y: 0, w: 28, h: 100 }];
    return (
      <span className={`vx-lthumb vx-lthumb-${size} t-custom`} aria-hidden>
        <span className="vx-lthumb-free">
          {list.map((b, i) => <i key={i} style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, background: ZONE_COLORS[i % ZONE_COLORS.length] }} />)}
        </span>
        {bar && <span className="vx-lthumb-bar" />}
      </span>
    );
  }
  return (
    <span className={`vx-lthumb vx-lthumb-${size} t-${template}`} style={{ '--side': `${side}%` }} aria-hidden>
      <span className="vx-lthumb-grid">
        <i className="z-main" />
        {zones.map((z) => <i key={z} className={`z-${z}`} />)}
      </span>
      {bar && <span className="vx-lthumb-bar" />}
    </span>
  );
}

export function LayoutEditor({ value, playlists, media, groups, screens, onClose, onSaved, forScreen = null }) {
  const [f, setF] = useState(() => ({ ...value, bar: { ...value.bar, lines: value.bar?.lines || [] } }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { base } = useSession();
  const n = normalizeLayout(f);
  const mediaById = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const plById = useMemo(() => new Map(playlists.map((p) => [p.id, p])), [playlists]);
  const images = media.filter((m) => m.type === 'image');
  const setBar = (p) => setF({ ...f, bar: { ...f.bar, ...p } });
  const setBorder = (p) => setF({ ...f, border: { ...n.border, ...p } });
  // Zona do modelo: uma playlist ("pl:id") ou uma mídia só, como um aplicativo ("m:id").
  const setZone = (z, v) => setF({ ...f, zones: { ...(f.zones || {}), [z]: v.startsWith('m:') ? { mediaId: v.slice(2) } : { playlistId: v.replace(/^pl:/, '') } } });
  const zoneVal = (z) => (n.zones[z]?.mediaId ? `m:${n.zones[z].mediaId}` : n.zones[z]?.playlistId ? `pl:${n.zones[z].playlistId}` : '');
  const hasZone = (cfg) => !!(cfg?.playlistId || cfg?.mediaId);
  const custom = n.template === 'custom';
  // Escolher "Livre": as zonas do modelo atual viram o ponto de partida (com as playlists).
  const pickTemplate = (k) => {
    if (k === 'custom' && !(f.boxes || []).length) {
      setF({ ...f, template: k, frame: f.frame || 'landscape', grid: f.grid || 24, boxes: templateBoxes(n.template, n.sideWidth, n.zones).map((b, i) => ({ ...b, name: b.name || `Zona ${i + 1}` })) });
    } else setF({ ...f, template: k });
  };

  const preview = useMemo(() => {
    const zones = {};
    for (const z of Object.keys(n.zones)) {
      const cfg = n.zones[z];
      zones[z] = expandPlaylist(cfg?.mediaId ? { id: `zona-${z}`, items: [{ mediaId: cfg.mediaId, durationSec: 3600 }] } : plById.get(cfg?.playlistId), mediaById);
    }
    const logo = mediaById.get(n.bar.logoMediaId);
    const boxes = n.boxes ? n.boxes.map(({ id, x, y, w, h, content, rotate }) => ({ id, x, y, w, h, main: content === 'main', rotate })) : undefined;
    return { screen: { id: 'preview' }, layout: { template: n.template, sideWidth: n.sideWidth, zones, boxes, border: n.border, bar: n.bar.enabled ? { ...n.bar, logo: logo?.url ? { url: logo.url } : null } : null } };
  }, [JSON.stringify(n), plById, mediaById]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!f.name?.trim()) return setError('Dê um nome para o layout.');
    if (!forScreen && !f.groupIds.length && !f.screenIds.length) return setError('Escolha pelo menos um grupo ou uma tela.');
    const missing = LAYOUT_TEMPLATES[n.template].zones.find((z) => !hasZone(n.zones[z]));
    if (missing) return setError(`Escolha o que aparece na zona "${ZONE_LABEL[missing]}".`);
    if (custom) {
      if (!n.boxes.length) return setError('Desenhe pelo menos uma zona.');
      if (n.boxes.length < (f.boxes || []).length) return setError('Alguma zona ficou pequena demais ou em cima de outra. Ajuste antes de salvar.');
      const noPl = n.boxes.find((b) => b.content !== 'main' && !b.playlistId && !b.mediaId);
      if (noPl) return setError(`Escolha o que aparece na "${noPl.name || 'zona'}".`);
    }
    if (n.bar.enabled && !n.bar.lines.length && !n.bar.clock && !n.bar.logoMediaId && !n.bar.title) return setError('A barra está vazia: escreva um aviso, ligue o relógio ou escolha o logo.');
    setBusy(true);
    try {
      const data = {
        name: f.name.trim(), template: n.template, sideWidth: n.sideWidth, zones: custom ? {} : n.zones, bar: n.bar, border: n.border,
        ...(custom ? { boxes: normalizeBoxes(f.boxes), frame: n.frame, grid: n.grid } : {}),
        groupIds: f.groupIds || [], screenIds: forScreen ? [...new Set([...(f.screenIds || []), forScreen.id])] : f.screenIds, active: f.active !== false, updatedAt: api.NOW,
      };
      let id = f.id;
      if (id) await api.update(`${base}/layouts/${id}`, data);
      else id = await api.add(`${base}/layouts`, { ...data, createdAt: api.NOW });
      await onSaved(id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} width={1100} icon="layout" title={forScreen ? `Layout de ${forScreen.name}` : f.id ? 'Editar layout' : 'Novo layout'} subtitle={forScreen ? 'Divida esta TV em zonas: a zona da programação mostra a grade da tela; as outras tocam a playlist escolhida, sem som.' : 'A zona principal mostra a programação de cada tela. As outras zonas tocam a playlist escolhida, sem som.'}
      footer={<>
        {error && <span className="vx-field-error vx-mr-auto"><Icon name="alert" />{error}</span>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" icon="send" loading={busy} onClick={save}>Salvar e atualizar telas</Button>
      </>}>
      <div className="vx-form vx-layout-top">
          <Input label="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Caixas com Wi-Fi e avisos" />
          <Field label="Modelo">
            <div className="vx-template-pick">
              {Object.entries(LAYOUT_TEMPLATES).map(([k, t]) => (
                <button key={k} type="button" className={`vx-template ${n.template === k ? 'is-on' : ''}`} aria-pressed={n.template === k} onClick={() => pickTemplate(k)}>
                  <LayoutThumb template={k} bar={n.bar.enabled} side={n.sideWidth} size="sm" boxes={k === 'custom' ? n.boxes : null} />
                  <b>{t.label}</b>
                  <span>{t.desc}</span>
                </button>
              ))}
            </div>
          </Field>
      </div>
      {custom && (
        <ZoneDesigner value={{ boxes: f.boxes || [], frame: n.frame, grid: n.grid }} playlists={playlists} media={media}
          onChange={(v) => setF((x) => ({ ...x, boxes: v.boxes, frame: v.frame, grid: v.grid }))} />
      )}
      <div className="vx-app-editor">
        <div className="vx-form">
          {(n.template === 'side' || n.template === 'lshape') && (
            <Field label={`Largura da coluna: ${n.sideWidth}%`}>
              <input type="range" min={20} max={40} step={1} value={n.sideWidth} onChange={(e) => setF({ ...f, sideWidth: Number(e.target.value) })} className="vx-range" />
            </Field>
          )}
          {LAYOUT_TEMPLATES[n.template].zones.map((z) => (
            <ZoneContent key={z} label={ZONE_LABEL[z]} value={zoneVal(z)} onChange={(v) => setZone(z, v)} playlists={playlists} media={media} main={false}
              help={z === 'side' ? 'Boa para um app (clima, classificação, Wi-Fi, senhas) ou uma playlist.' : z === 'foot' ? 'Faixa baixa: um app (loterias, cotações, relógio) se ajusta sozinho à faixa.' : undefined} />
          ))}
          {n.template !== 'full' && (
            <>
              <Toggle label="Borda entre as zonas" help="Uma linha separando as partes da tela, na cor que o cliente quiser." checked={n.border.enabled} onChange={(v) => setBorder({ enabled: v })} />
              {n.border.enabled && (
                <div className="vx-border-opts">
                  <Field label="Cor">
                    <div className="vx-row vx-row-tight">
                      <input type="color" className="vx-border-color" value={n.border.color} onChange={(e) => setBorder({ color: e.target.value })} aria-label="Cor da borda" />
                      {['#FFFFFF', '#000000', '#E3A72F', '#13294B', '#B8401F'].map((c) => (
                        <button key={c} type="button" className={`vx-swatch ${n.border.color === c ? 'is-on' : ''}`} style={{ background: c }} onClick={() => setBorder({ color: c })} aria-label={c} />
                      ))}
                    </div>
                  </Field>
                  <div className="vx-form-row">
                    <Select label="Espessura" value={String(n.border.width)} onChange={(e) => setBorder({ width: Number(e.target.value) })}
                      options={BORDER_WIDTHS.map((w) => ({ value: String(w), label: { 2: 'Fina', 4: 'Leve', 8: 'Média', 12: 'Grossa', 20: 'Bem grossa' }[w] }))} />
                    <Select label="Cantos" value={String(n.border.radius)} onChange={(e) => setBorder({ radius: Number(e.target.value) })}
                      options={BORDER_RADII.map((r) => ({ value: String(r), label: { 0: 'Retos', 12: 'Levemente arredondados', 24: 'Arredondados', 40: 'Bem arredondados' }[r] }))} />
                  </div>
                  <Toggle label="Moldura em volta da tela toda" checked={n.border.outer} onChange={(v) => setBorder({ outer: v })} />
                </div>
              )}
            </>
          )}

          <div className="vx-divider" />
          <Toggle label="Barra inferior" help="Faixa fixa embaixo, por cima de qualquer layout." checked={n.bar.enabled} onChange={(v) => setBar({ enabled: v })} />
          {n.bar.enabled && (
            <>
              <label className="vx-field">
                <span className="vx-label">Avisos que correm (um por linha)</span>
                <textarea className="vx-input vx-textarea" rows={3} value={(f.bar.lines || []).join('\n')} onChange={(e) => setBar({ lines: e.target.value.split('\n').slice(0, 12) })} placeholder={'Encomendas de Natal até 20/12\nAceitamos Pix'} />
              </label>
              <div className="vx-form-row">
                <Input label="Nome ao lado do logo (opcional)" value={f.bar.title || ''} maxLength={30} onChange={(e) => setBar({ title: e.target.value })} />
                <Select label="Logo" value={f.bar.logoMediaId || ''} onChange={(e) => setBar({ logoMediaId: e.target.value })}
                  options={[{ value: '', label: 'Sem logo' }, ...images.map((m) => ({ value: m.id, label: m.name }))]} help="Uma imagem da biblioteca (PNG com fundo transparente fica melhor)." />
              </div>
              <div className="vx-form-row">
                <Select label="Cores" value={n.bar.theme} onChange={(e) => setBar({ theme: e.target.value })} options={Object.entries(BAR_THEMES).map(([k, t]) => ({ value: k, label: t.label }))} />
                <Select label="Velocidade" value={n.bar.speed} onChange={(e) => setBar({ speed: e.target.value })} options={[{ value: 'slow', label: 'Devagar' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Rápido' }]} />
              </div>
              <div className="vx-form-row">
                <Toggle label="Relógio" checked={n.bar.clock} onChange={(v) => setBar({ clock: v })} />
                <Toggle label="Data embaixo do relógio" checked={n.bar.date} onChange={(v) => setBar({ date: v })} />
              </div>
            </>
          )}
          {!forScreen && <div className="vx-divider" />}
          {!forScreen && <PillGroup label="Grupos de telas" value={f.groupIds} onChange={(groupIds) => setF({ ...f, groupIds })} options={groups.map((g) => ({ value: g.id, label: g.name }))} />}
          {!forScreen && <PillGroup label="Telas avulsas" value={f.screenIds} onChange={(screenIds) => setF({ ...f, screenIds })} options={screens.map((s) => ({ value: s.id, label: s.name }))} help="Se a tela estiver em dois layouts, vale o marcado direto nela." />}
        </div>
        <div className="vx-app-preview">
          <div className="vx-section-head"><span className="vx-label">Prévia na TV</span><Chip>{LAYOUT_TEMPLATES[n.template].label}</Chip></div>
          <TvPreview manifest={preview} mainLabel="Programação da tela" portrait={custom && n.frame === 'portrait'} />
          <p className="vx-help">{custom ? 'A zona com a programação da tela mostra a grade de cada TV. As outras tocam a playlist delas.' : 'A zona principal mostra a grade de cada tela. Em TVs em pé, as zonas ficam uma embaixo da outra.'}</p>
        </div>
      </div>
    </Modal>
  );
}
