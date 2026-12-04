import { useState } from 'react';
import { layoutForScreen, normalizeLayout, templateBoxes, LAYOUT_TEMPLATES } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { Button, Select, useToast } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { LayoutEditor, LayoutThumb } from './Layouts.jsx';

/**
 * Layout e zonas da tela, dentro do próprio dispositivo: tela inteira, um layout existente ou um
 * layout só desta TV (desenhado no modo Livre). Um layout pode valer para várias telas; aqui a
 * escolha é desta tela (ela entra só nele e sai dos outros).
 */
export function ScreenLayout({ screen, screens = [], readOnly }) {
  const { base, companyId } = useSession();
  const toast = useToast();
  const layouts = useCol(`${base}/layouts`, { orderBy: ['name', 'asc'] });
  const playlists = useCol(`${base}/playlists`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`);
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!layouts || !playlists || !media || !groups) return <p className="vx-help">Carregando o layout…</p>;

  const current = screen.layoutOff ? null : layoutForScreen(layouts, screen);
  const fromGroup = current && !(current.screenIds || []).includes(screen.id);
  const reach = (l) => screens.filter((s) => (l.screenIds || []).includes(s.id) || (l.groupIds || []).some((g) => (s.groupIds || []).includes(g))).length;
  const others = current ? Math.max(0, reach(current) - 1) : 0;
  const groupLayout = layoutForScreen(layouts.map((l) => ({ ...l, screenIds: (l.screenIds || []).filter((id) => id !== screen.id) })), screen);

  /** Esta tela passa a usar só `id` (ou tela inteira, com id vazio). */
  const choose = async (id, list = layouts) => {
    setBusy(true);
    try {
      const ops = [];
      for (const l of list) {
        const has = (l.screenIds || []).includes(screen.id);
        if (l.id === id && !has) ops.push({ op: 'update', path: `${base}/layouts/${l.id}`, data: { screenIds: [...(l.screenIds || []), screen.id], active: true, updatedAt: api.NOW } });
        if (l.id !== id && has) ops.push({ op: 'update', path: `${base}/layouts/${l.id}`, data: { screenIds: l.screenIds.filter((x) => x !== screen.id), updatedAt: api.NOW } });
      }
      // Tela inteira com um layout vindo do grupo: a tela marca que não usa layout.
      ops.push({ op: 'update', path: `${base}/screens/${screen.id}`, data: { layoutOff: !id && !!groupLayout } });
      await api.batch(ops);
      await rebuildManifests(companyId, [screen.id]);
      toast(id ? 'Layout aplicado. A TV muda em segundos.' : 'Esta tela voltou para tela inteira.');
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy(false);
    }
  };

  const portrait = screen.orientation === 'portrait';
  const fresh = () => ({
    name: `Zonas de ${screen.name}`, template: 'custom', frame: portrait ? 'portrait' : 'landscape', grid: 24,
    boxes: templateBoxes('side', 30, {}).map((b, i) => ({ ...b, name: b.name || `Zona ${i + 1}` })),
    zones: {}, sideWidth: 30, bar: { enabled: false, clock: true, lines: [] }, groupIds: [], screenIds: [screen.id], active: true,
  });
  /** Cópia do layout atual só para esta tela (para mudar sem mexer nas outras). */
  const copyOf = (l) => ({ ...normalizeLayout(l), ...(l.boxes ? { boxes: l.boxes, frame: l.frame, grid: l.grid } : {}), id: undefined, name: `${l.name} (${screen.name})`, groupIds: [], screenIds: [screen.id], active: true });
  const n = current ? normalizeLayout(current) : null;

  return (
    <div className="vx-scr-layout">
      <div className="vx-scr-layout-now">
        {n ? <LayoutThumb template={n.template} bar={n.bar.enabled} side={n.sideWidth} boxes={n.boxes} /> : <span className="vx-lthumb vx-lthumb-md t-full" aria-hidden><span className="vx-lthumb-grid"><i className="z-main" /></span></span>}
        <div>
          <b>{current ? current.name : 'Tela inteira'}</b>
          <span className="vx-faint">
            {current
              ? `${LAYOUT_TEMPLATES[n.template]?.label || 'Layout'}${n.bar.enabled ? ' + barra' : ''}${fromGroup ? ' · vem do grupo da tela' : ''}${others ? ` · também em ${others} ${others === 1 ? 'outra tela' : 'outras telas'}` : ''}`
              : 'A programação ocupa a tela toda, sem zonas.'}
          </span>
        </div>
      </div>
      {!readOnly && (
        <div className="vx-scr-layout-actions">
          <Select label="Layout desta tela" value={current?.id || ''} disabled={busy} onChange={(e) => choose(e.target.value)}
            options={[{ value: '', label: 'Tela inteira (sem zonas)' }, ...layouts.map((l) => ({ value: l.id, label: `${l.name}${reach(l) ? ` · ${reach(l)} ${reach(l) === 1 ? 'tela' : 'telas'}` : ''}` }))]} />
          <div className="vx-row vx-row-tight">
            {current && <Button size="sm" icon="edit" onClick={() => setEdit({ value: { ...current }, shared: others > 0 })}>Editar zonas</Button>}
            {current && others > 0 && <Button size="sm" icon="copy" onClick={() => setEdit({ value: copyOf(current), copy: true })}>Mudar só nesta tela</Button>}
            <Button size="sm" variant={current ? 'ghost' : 'primary'} icon="plus" onClick={() => setEdit({ value: fresh(), copy: true })}>Desenhar zonas para esta tela</Button>
          </div>
          {edit?.shared && <p className="vx-help vx-help-warn"><Icon name="alert" />Este layout também está em {others} {others === 1 ? 'outra tela' : 'outras telas'}. O que mudar vale para todas; para mudar só aqui, use "Mudar só nesta tela".</p>}
        </div>
      )}
      {edit && (
        <LayoutEditor value={edit.value} playlists={playlists} media={media} groups={groups} screens={screens} forScreen={screen}
          onClose={() => setEdit(null)}
          onSaved={async (id) => {
            // Layout novo ou cópia: esta tela fica só nele.
            if (edit.copy) await choose(id, [...layouts, { id, screenIds: [screen.id] }]);
            else { await rebuildManifests(companyId); toast('Zonas salvas. As telas já recebem.'); }
            setEdit(null);
          }} />
      )}
    </div>
  );
}
