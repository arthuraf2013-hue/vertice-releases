import { useRef, useState } from 'react';
import {
  LAYOUT_FRAMES, LAYOUT_GRIDS, ZONE_ROTATIONS, ZONE_COLORS, MAX_BOXES, LAYOUT_TEMPLATES,
  boxesOverlap, boxPx, templateBoxes,
} from '@vertice/shared';
import { Button, Input, Select, Segmented, Modal, MediaThumb } from '../ui/kit.jsx';
import { useSession } from '../session.jsx';
import { uploadMedia, mediaProblem } from '../data/mediaUpload.js';
import { Icon } from '../ui/Icon.jsx';

const pct = (u, n) => Math.round((u / n) * 100 * 1e4) / 1e4;
const fits = (b) => b.x >= -0.01 && b.y >= -0.01 && b.x + b.w <= 100.01 && b.y + b.h <= 100.01 && b.w >= 2 && b.h >= 2;
const free = (boxes, b, ignore) => boxes.every((o) => o.id === ignore || !boxesOverlap(o, b));
const newId = () => `z${Date.now().toString(36)}${Math.floor(Math.random() * 100)}`;

/**
 * Editor de zonas livres: a tela de referência com uma grade; arraste numa área vazia para
 * criar uma zona, arraste a zona para mover, puxe o canto para mudar o tamanho.
 * As zonas ficam em % (servem em qualquer resolução); a grade é só o encaixe.
 *
 * @param {{ value: { boxes, frame, grid }, playlists: object[], onChange: (v) => void }} p
 */
export function ZoneDesigner({ value, playlists, media = [], onChange }) {
  const boxes = value.boxes || [];
  const frame = LAYOUT_FRAMES[value.frame] ? value.frame : 'landscape';
  const N = LAYOUT_GRIDS.includes(Number(value.grid)) ? Number(value.grid) : 24;
  const F = LAYOUT_FRAMES[frame];
  const [sel, setSel] = useState(boxes[0]?.id || null);
  const [drag, setDrag] = useState(null); // { mode, id?, sx, sy, orig?, ghost?, ok }
  const [err, setErr] = useState('');
  const canvas = useRef(null);
  const set = (p) => onChange({ ...value, ...p });
  const setBoxes = (list) => set({ boxes: list });
  const colorOf = (id) => ZONE_COLORS[Math.max(0, boxes.findIndex((b) => b.id === id)) % ZONE_COLORS.length];
  const plName = (id) => playlists.find((p) => p.id === id)?.name;
  // O que a zona mostra, em palavras (programação, playlist, app ou mídia).
  const whatOf = (b) => (b.content === 'main' ? 'Programação da tela'
    : b.content === 'media' ? (media.find((m) => m.id === b.mediaId)?.name || 'Mídia apagada')
      : plName(b.playlistId) || '');
  const selected = boxes.find((b) => b.id === sel) || null;

  // Ponto do mouse em células da grade (0…N), encaixado.
  const cellAt = (e, round = Math.round) => {
    const r = canvas.current.getBoundingClientRect();
    const gx = Math.min(N, Math.max(0, round(((e.clientX - r.left) / r.width) * N)));
    const gy = Math.min(N, Math.max(0, round(((e.clientY - r.top) / r.height) * N)));
    return { gx, gy };
  };
  const rectFrom = (a, b) => {
    const x0 = Math.min(a.gx, b.gx);
    const y0 = Math.min(a.gy, b.gy);
    const x1 = Math.max(a.gx, b.gx, x0 + 1);
    const y1 = Math.max(a.gy, b.gy, y0 + 1);
    return { x: pct(x0, N), y: pct(y0, N), w: pct(Math.min(N, x1) - x0, N), h: pct(Math.min(N, y1) - y0, N) };
  };

  const onDown = (e) => {
    if (e.button !== 0) return;
    const target = e.target.closest('[data-zone]');
    const handle = e.target.closest('[data-handle]');
    if (e.target.closest('[data-del]')) return;
    canvas.current.setPointerCapture?.(e.pointerId);
    setErr('');
    if (target) {
      const id = target.getAttribute('data-zone');
      setSel(id);
      const orig = boxes.find((b) => b.id === id);
      setDrag({ mode: handle ? 'resize' : 'move', id, start: cellAt(e), orig, ghost: orig, ok: true });
      return;
    }
    if (boxes.length >= MAX_BOXES) { setErr(`No máximo ${MAX_BOXES} zonas.`); return; }
    const start = cellAt(e, Math.floor);
    const ghost = rectFrom(start, { gx: start.gx + 1, gy: start.gy + 1 });
    setDrag({ mode: 'draw', start, ghost, ok: free(boxes, ghost) });
  };
  const onMove = (e) => {
    if (!drag) return;
    const c = cellAt(e);
    let ghost;
    if (drag.mode === 'draw') {
      const end = { gx: c.gx >= drag.start.gx ? Math.max(c.gx, drag.start.gx + 1) : c.gx, gy: c.gy >= drag.start.gy ? Math.max(c.gy, drag.start.gy + 1) : c.gy };
      ghost = rectFrom(drag.start, end);
    } else {
      const dx = pct(c.gx - drag.start.gx, N);
      const dy = pct(c.gy - drag.start.gy, N);
      const o = drag.orig;
      if (drag.mode === 'move') {
        ghost = { ...o, x: Math.min(100 - o.w, Math.max(0, o.x + dx)), y: Math.min(100 - o.h, Math.max(0, o.y + dy)) };
      } else {
        ghost = { ...o, w: Math.min(100 - o.x, Math.max(pct(1, N), o.w + dx)), h: Math.min(100 - o.y, Math.max(pct(1, N), o.h + dy)) };
      }
    }
    setDrag({ ...drag, ghost, ok: fits(ghost) && free(boxes, ghost, drag.id) });
  };
  const onUp = () => {
    if (!drag) return;
    const { mode, ghost, ok, id } = drag;
    setDrag(null);
    if (!ok) { setErr(mode === 'draw' ? 'Essa área encosta em outra zona. Desenhe num espaço livre.' : 'Ali já tem outra zona.'); return; }
    if (mode === 'draw') {
      const hasMain = boxes.some((b) => b.content === 'main');
      let k = boxes.length + 1;
      while (boxes.some((b) => b.name === `Zona ${k}`)) k += 1;
      const nb = { id: newId(), name: `Zona ${k}`, ...ghost, content: hasMain ? 'playlist' : 'main', playlistId: hasMain ? playlists[0]?.id || '' : '', rotate: 0 };
      setBoxes([...boxes, nb]);
      setSel(nb.id);
    } else setBoxes(boxes.map((b) => (b.id === id ? { ...b, x: ghost.x, y: ghost.y, w: ghost.w, h: ghost.h } : b)));
  };

  const editBox = (id, patch) => {
    const cur = boxes.find((b) => b.id === id);
    const next = { ...cur, ...patch };
    if (['x', 'y', 'w', 'h'].some((k) => k in patch) && (!fits(next) || !free(boxes, next, id))) {
      setErr('Com essa medida a zona sai da tela ou entra em outra zona.');
      return;
    }
    setErr('');
    // Só uma zona mostra a programação da tela: a que era vira playlist.
    const list = boxes.map((b) => (b.id === id ? next : patch.content === 'main' && b.content === 'main' ? { ...b, content: 'playlist', playlistId: b.playlistId || playlists[0]?.id || '' } : b));
    setBoxes(list);
  };
  const removeBox = (id) => {
    setBoxes(boxes.filter((b) => b.id !== id));
    if (sel === id) setSel(null);
  };
  const px = selected ? boxPx(selected, frame) : null;
  const setPx = (k, v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    const total = k === 'x' || k === 'w' ? F.w : F.h;
    editBox(selected.id, { [k]: Math.round((n / total) * 100 * 1e4) / 1e4 });
  };
  const fromTemplate = (t) => {
    const list = templateBoxes(t, 30, {}).map((b, i) => ({ ...b, id: `${b.id}${Date.now().toString(36).slice(-3)}`, name: b.name || `Zona ${i + 1}`, playlistId: b.content === 'main' ? '' : playlists[0]?.id || '' }));
    setBoxes(list);
    setSel(list[0]?.id || null);
  };
  const covered = boxes.reduce((a, b) => a + b.w * b.h, 0) / 100;

  const ghost = drag?.ghost;
  return (
    <div className="vx-zd">
      <div className="vx-zd-head">
        <span className="vx-label"><Icon name="monitor" />Prévia da composição</span>
        <div className="vx-zd-tools">
          <span className="vx-faint">Começar de um modelo:</span>
          {['full', 'side', 'split', 'lshape'].map((t) => (
            <Button key={t} size="sm" variant="ghost" onClick={() => fromTemplate(t)}>{LAYOUT_TEMPLATES[t].label}</Button>
          ))}
        </div>
      </div>
      <div className={`vx-zd-stage ${frame === 'portrait' ? 'is-portrait' : ''}`}>
        <div ref={canvas} className="vx-zd-canvas" style={{ aspectRatio: `${F.w} / ${F.h}`, '--n': N }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
          {boxes.map((b) => {
            const show = drag && drag.id === b.id ? ghost : b;
            const p = boxPx(show, frame);
            const c = colorOf(b.id);
            return (
              <div key={b.id} data-zone={b.id} className={`vx-zd-zone ${sel === b.id ? 'is-sel' : ''} ${drag?.id === b.id && !drag.ok ? 'is-bad' : ''}`}
                style={{ left: `${show.x}%`, top: `${show.y}%`, width: `${show.w}%`, height: `${show.h}%`, '--c': c }}>
                <span className="vx-zd-tag"><b>{b.name || 'Zona'}</b><small>{p.w} × {p.h} px</small></span>
                <span className="vx-zd-what">{whatOf(b) || 'Escolha o conteúdo'}{b.rotate ? ` · ${b.rotate}°` : ''}</span>
                <button type="button" data-del className="vx-zd-del" onClick={() => removeBox(b.id)} aria-label={`Excluir ${b.name}`}><Icon name="x" /></button>
                <span data-handle className="vx-zd-handle" aria-hidden />
              </div>
            );
          })}
          {drag?.mode === 'draw' && ghost && (
            <div className={`vx-zd-ghost ${drag.ok ? '' : 'is-bad'}`} style={{ left: `${ghost.x}%`, top: `${ghost.y}%`, width: `${ghost.w}%`, height: `${ghost.h}%` }}>
              <small>{boxPx(ghost, frame).w} × {boxPx(ghost, frame).h} px</small>
            </div>
          )}
          {!boxes.length && !drag && <div className="vx-zd-empty"><Icon name="layout" />Clique e arraste aqui para desenhar a primeira zona</div>}
        </div>
      </div>
      <div className="vx-zd-foot">
        <Segmented value={frame} onChange={(f) => set({ frame: f })} options={[{ value: 'landscape', label: 'TV deitada' }, { value: 'portrait', label: 'TV em pé' }]} />
        <span className="vx-faint"><Icon name="layers" />Referência {LAYOUT_FRAMES[frame].label}</span>
        <label className="vx-zd-prec">
          <span className="vx-faint">Precisão da grade</span>
          <select className="vx-input vx-select" value={String(N)} onChange={(e) => set({ grid: Number(e.target.value) })} aria-label="Precisão da grade">
            {LAYOUT_GRIDS.map((g) => <option key={g} value={g}>{g} × {g} células</option>)}
          </select>
        </label>
        {covered < 99.9 && boxes.length > 0 && <span className="vx-help vx-help-warn">{Math.round(100 - covered)}% da tela sem zona (fica preto).</span>}
      </div>
      {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}

      {boxes.length > 0 && (
        <div className="vx-zd-list">
          <span className="vx-label">Suas zonas</span>
          <span className="vx-help">Selecione uma zona para editar. Para criar outra, arraste numa área livre da prévia.</span>
          <div className="vx-zd-chips">
            {boxes.map((b) => {
              const p = boxPx(b, frame);
              return (
                <button key={b.id} type="button" className={`vx-zd-chip ${sel === b.id ? 'is-on' : ''}`} style={{ '--c': colorOf(b.id) }} onClick={() => setSel(b.id)}>
                  <i aria-hidden />
                  <span><b>{b.name || 'Zona'}</b><small>{whatOf(b) || 'Sem conteúdo'}</small></span>
                  <em>{p.w} × {p.h} px</em>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selected && (
        <div className="vx-zd-config" style={{ '--c': colorOf(selected.id) }}>
          <div className="vx-zd-config-head">
            <span className="vx-label"><i aria-hidden />Configuração da zona</span>
            <Button size="sm" variant="ghost" icon="trash" onClick={() => removeBox(selected.id)}>Excluir zona</Button>
          </div>
          <div className="vx-zd-grid4">
            <Input label="Nome" value={selected.name} maxLength={30} onChange={(e) => editBox(selected.id, { name: e.target.value })} />
            <ZoneContent label="O que aparece nesta zona" value={zoneValue(selected)} playlists={playlists} media={media}
              onChange={(v) => editBox(selected.id, zonePatch(v))} />
            <Select label="Giro do conteúdo" value={String(selected.rotate || 0)} onChange={(e) => editBox(selected.id, { rotate: Number(e.target.value) })}
              options={Object.entries(ZONE_ROTATIONS).map(([v, label]) => ({ value: v, label }))} />
          </div>
          <div className="vx-zd-grid4">
            <Input label="Largura (px)" type="number" value={px.w} onChange={(e) => setPx('w', e.target.value)} />
            <Input label="Altura (px)" type="number" value={px.h} onChange={(e) => setPx('h', e.target.value)} />
            <Input label="Posição X (px)" type="number" value={px.x} onChange={(e) => setPx('x', e.target.value)} />
            <Input label="Posição Y (px)" type="number" value={px.y} onChange={(e) => setPx('y', e.target.value)} />
          </div>
          <span className="vx-help">{selected.content === 'main' ? 'Mostra a grade de programação de cada tela, com som. Só uma zona pode ter a programação da tela.' : selected.content === 'media' ? 'Fica sempre nesta zona, sem som. Aplicativos se ajustam sozinhos ao formato da zona (faixa, coluna ou quadro).' : 'Toca a playlist em repetição, sem som.'}{selected.rotate ? ' Giro: útil quando a TV está instalada virada ou para escrever de lado.' : ''}</span>
        </div>
      )}
    </div>
  );
}

/* ---------------- O que vai numa zona ---------------- */

/** Valor do seletor: "__main", "pl:<playlist>" ou "m:<mídia>". */
export const zoneValue = (b) => (b.content === 'main' ? '__main' : b.content === 'media' ? (b.mediaId ? `m:${b.mediaId}` : '') : (b.playlistId ? `pl:${b.playlistId}` : ''));
export function zonePatch(v) {
  if (v === '__main') return { content: 'main' };
  if (v.startsWith('m:')) return { content: 'media', mediaId: v.slice(2), playlistId: '' };
  if (v.startsWith('pl:')) return { content: 'playlist', playlistId: v.slice(3), mediaId: '' };
  return { content: 'playlist', playlistId: '', mediaId: '' };
}
/**
 * Opções: programação, aplicativos criados e playlists. Imagem e vídeo não entram na lista (seriam
 * centenas): vêm de "Escolher imagem ou vídeo…", que abre a biblioteca; a escolhida aparece aqui.
 */
export function zoneOptions(playlists, media, value, { main = true } = {}) {
  const apps = media.filter((m) => m.type === 'app').sort((a, b) => a.name.localeCompare(b.name));
  const cur = value?.startsWith('m:') ? media.find((m) => m.id === value.slice(2)) : null;
  return [
    ...(main ? [{ value: '__main', label: 'Programação da tela (com som)' }] : []),
    ...(!value ? [{ value: '', label: 'Escolha o que aparece' }] : []),
    ...apps.map((m) => ({ value: `m:${m.id}`, label: `App: ${m.name}` })),
    ...playlists.map((p) => ({ value: `pl:${p.id}`, label: `Playlist: ${p.name}` })),
    ...(cur && cur.type !== 'app' ? [{ value: value, label: `${cur.type === 'video' ? 'Vídeo' : 'Imagem'}: ${cur.name}` }] : []),
    { value: '__file', label: 'Escolher imagem ou vídeo…' },
  ];
}

/** Seletor do conteúdo da zona, com a biblioteca de imagens e vídeos (e envio na hora) à parte. */
export function ZoneContent({ label, value, onChange, playlists, media, main = true, help }) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      <Select label={label} value={value} help={help}
        onChange={(e) => (e.target.value === '__file' ? setPicking(true) : onChange(e.target.value))}
        options={zoneOptions(playlists, media, value, { main })} />
      {picking && <MediaPick media={media} value={value} onPick={(id) => { onChange(`m:${id}`); setPicking(false); }} onClose={() => setPicking(false)} />}
    </>
  );
}

function MediaPick({ media, value, onPick, onClose }) {
  const { base, member, company } = useSession();
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const files = media.filter((m) => (m.type === 'image' || m.type === 'video') && (!q || m.name.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const send = async (file) => {
    if (!file) return;
    const quota = Number(company?.storageQuotaMB) || 0;
    const problem = mediaProblem(file, quota > 0 ? Math.max(0, quota * 1048576 - (Number(company.storageUsedBytes) || 0)) : null);
    if (problem) { setErr(problem); return; }
    setErr(''); setBusy(0.01);
    try {
      const up = await uploadMedia({ base, file, actor: member?.name || '', onProgress: (x) => setBusy(Math.max(0.01, x)) });
      onPick(up.id);
    } catch (e) { setErr(e.message || 'Não deu para enviar agora.'); } finally { setBusy(0); }
  };
  return (
    <Modal open onClose={onClose} width={900} icon="image" title="Imagem ou vídeo para a zona" subtitle="Escolha da biblioteca ou envie um arquivo novo (ele também fica em Mídias).">
      <div className="vx-row">
        <label className="vx-imgpick-up vx-grow">
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={(e) => send(e.target.files?.[0])} disabled={!!busy} />
          <Icon name="upload" />{busy ? `Enviando… ${Math.round(busy * 100)}%` : 'Enviar do computador ou do celular'}
        </label>
        <div className="vx-search"><Icon name="search" /><input className="vx-input" placeholder="Buscar na biblioteca" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar mídia" /></div>
      </div>
      {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
      {files.length ? (
        <div className="vx-adv-picker">
          {files.map((m) => (
            <button key={m.id} type="button" className={`vx-adv-pick ${value === `m:${m.id}` ? 'is-on' : ''}`} onClick={() => onPick(m.id)}>
              <MediaThumb media={m} />
              <span className="vx-ellipsis">{m.name}</span>
            </button>
          ))}
        </div>
      ) : <p className="vx-muted">{q ? 'Nada com esse nome.' : 'Nenhuma imagem ou vídeo na biblioteca ainda.'}</p>}
    </Modal>
  );
}
