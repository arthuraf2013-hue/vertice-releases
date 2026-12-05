import { useMemo, useState } from 'react';
import { screenPlaylists, filesSummary, moveItem, slotUseLabel, FILE_STATUS, formatDuration, mediaAdjust } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useDoc } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests, screensUsingPlaylist } from '../data/manifests.js';
import { Button, Chip, StatusBadge, Modal, useToast } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { ItemOnTv } from '../ui/ItemOnTv.jsx';
import { MediaAdjustModal } from './ScreenMediaAdjust.jsx';
import { LibraryPicker } from '../ui/LibraryPicker.jsx';
import { Apps } from './Apps.jsx';

/**
 * "Mídias desta tela": o que a TV toca, cada mídia desenhada como sai na tela (orientação,
 * preenchimento, ajuste e layout), com a situação do arquivo no aparelho. Arrastar (ou as
 * setas) muda a ordem da playlist; ao salvar, todas as telas que usam a playlist recebem.
 */
export function ScreenMediaBoard({ screen, mediaById, display, readOnly }) {
  const { base, companyId } = useSession();
  const toast = useToast();
  const manifest = useDoc(`${base}/manifests/${screen.id}`);
  const playlists = useCol(`${base}/playlists`);
  const [perm, setPerm] = useState({});
  const [shared, setShared] = useState({});
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(null);
  const [big, setBig] = useState(null);
  const [adjust, setAdjust] = useState(null);
  const [adding, setAdding] = useState(null);
  const [justAdded, setJustAdded] = useState([]);
  const [editApp, setEditApp] = useState(null);
  const [overrides, setOverrides] = useState(() => screen.mediaOverrides || {});

  const groups = useMemo(() => screenPlaylists(manifest, playlists || [], { files: screen.files }), [manifest, playlists, screen.files]);
  const sum = filesSummary(groups);
  const portrait = display.rotation === 90 || display.rotation === 270;

  if (manifest === undefined || playlists === undefined) return <p className="vx-help">Carregando o que a tela exibe…</p>;
  if (!groups.length) return <p className="vx-help">Esta tela ainda não tem mídias na programação. Publique uma grade para ela em Programação.</p>;

  const ordered = (g) => {
    const p = perm[g.playlistId];
    if (!p) return g.rows;
    const byIdx = new Map(g.rows.map((r) => [r.idx, r]));
    return p.map((i) => byIdx.get(i)).filter(Boolean);
  };
  const move = async (g, from, to) => {
    const cur = ordered(g).map((r) => r.idx);
    setPerm((x) => ({ ...x, [g.playlistId]: moveItem(cur, from, to) }));
    if (shared[g.playlistId] === undefined) {
      setShared((x) => ({ ...x, [g.playlistId]: null }));
      const ids = await screensUsingPlaylist(companyId, g.playlistId).catch(() => []);
      setShared((x) => ({ ...x, [g.playlistId]: ids.filter((id) => id !== screen.id).length }));
    }
  };
  const changed = (g) => {
    const p = perm[g.playlistId];
    return !!p && p.some((v, i) => v !== g.rows[i]?.idx);
  };
  const save = async (g) => {
    const pl = (playlists || []).find((p) => p.id === g.playlistId);
    if (!pl) return;
    setBusy(g.playlistId);
    try {
      const items = perm[g.playlistId].map((i) => pl.items[i]).filter(Boolean);
      await api.update(`${base}/playlists/${pl.id}`, { items, updatedAt: api.NOW });
      const ids = await screensUsingPlaylist(companyId, pl.id).catch(() => [screen.id]);
      await rebuildManifests(companyId, ids.length ? ids : [screen.id]);
      setPerm((x) => { const n = { ...x }; delete n[g.playlistId]; return n; });
      toast(`Ordem salva. ${ids.length > 1 ? `As ${ids.length} telas com esta playlist recebem` : 'A TV recebe'} em segundos.`);
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy('');
    }
  };

  // Adiciona mídia ou aplicativo no fim da playlist (vale para todas as telas que a usam).
  const addTo = async (g, m) => {
    const pl = (playlists || []).find((p) => p.id === g.playlistId);
    if (!pl) return;
    setBusy(g.playlistId);
    try {
      const items = [...(pl.items || []), { mediaId: m.id, durationSec: null, validFrom: null, validTo: null }];
      await api.update(`${base}/playlists/${pl.id}`, { items, updatedAt: api.NOW });
      const ids = await screensUsingPlaylist(companyId, pl.id).catch(() => [screen.id]);
      await rebuildManifests(companyId, ids.length ? ids : [screen.id]);
      setJustAdded((x) => [...x, m.id]);
      toast(`"${m.name}" entrou no fim de "${g.name}". A TV recebe em segundos.`);
    } catch (e) {
      toast(e.message, 'offline');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="vx-smb">
      <div className="vx-smb-sum">
        {sum.unknown
          ? <span className="vx-help"><Icon name="alert" />O player desta TV ainda não informa o que já baixou. Atualize o player para ver a situação de cada mídia.</span>
          : (
            <>
              <StatusBadge status={sum.ready === sum.total ? 'online' : sum.failed ? 'offline' : 'sync'}>{sum.ready} de {sum.total} {sum.total === 1 ? 'mídia baixada' : 'mídias baixadas'}</StatusBadge>
              {sum.failed > 0 && <Chip tone="offline">{sum.failed} com falha</Chip>}
              {sum.downloading > 0 && <Chip>{sum.downloading} baixando</Chip>}
              {screen.files?.at && <span className="vx-faint">conferido {new Date(screen.files.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>}
            </>
          )}
      </div>
      {manifest?.wall && <p className="vx-help"><Icon name="wall" />Esta tela faz parte de um video wall: ela mostra o pedaço dela da playlist do wall.</p>}

      {groups.map((g) => {
        const rows = ordered(g);
        const can = !readOnly && g.editable && !manifest?.wall;
        return (
          <div key={g.playlistId} className={`vx-smb-group ${g.current ? 'is-current' : ''}`}>
            <div className="vx-smb-head">
              <div>
                <b><Icon name="playlist" />{g.name}</b>
                {g.current && <Chip tone="online">No ar agora</Chip>}
                <div className="vx-faint">{g.uses.map((u) => slotUseLabel(u)).join(' · ')}</div>
              </div>
              {can && !changed(g) && (
                <Button size="sm" icon="plus" onClick={() => { setJustAdded([]); setAdding(g); }}>Adicionar mídia ou app</Button>
              )}
              {changed(g) && (
                <div className="vx-row vx-row-tight">
                  <Button size="sm" onClick={() => setPerm((x) => { const n = { ...x }; delete n[g.playlistId]; return n; })}>Desfazer</Button>
                  <Button size="sm" variant="primary" icon="check" loading={busy === g.playlistId} onClick={() => save(g)}>Salvar ordem</Button>
                </div>
              )}
            </div>
            {changed(g) && shared[g.playlistId] > 0 && (
              <p className="vx-help vx-help-warn"><Icon name="alert" />Esta playlist também toca em {shared[g.playlistId] === 1 ? 'outra tela' : `outras ${shared[g.playlistId]} telas`}. A nova ordem vale para todas.</p>
            )}
            <ol className={`vx-smb-grid ${portrait ? 'is-portrait' : ''}`}>
              {rows.map((r, pos) => {
                const m = mediaById?.get(r.mediaId);
                const item = r.item || (m ? { key: r.key, mediaId: m.id, name: m.name, type: m.type, url: m.url, app: m.app, fit: m.fit } : null);
                const st = FILE_STATUS[r.status];
                const onAir = g.current && screen.nowPlaying?.mediaId === r.mediaId;
                const adjusted = !!mediaAdjust(overrides[r.mediaId]);
                return (
                  <li key={r.key} className={`vx-smb-card ${r.item ? '' : 'is-off'} ${onAir ? 'is-air' : ''} ${drag?.pid === g.playlistId && drag.pos === pos ? 'is-drag' : ''}`}
                    draggable={can}
                    onDragStart={(e) => { setDrag({ pid: g.playlistId, pos }); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragOver={(e) => { if (drag?.pid === g.playlistId) e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); if (drag?.pid === g.playlistId) move(g, drag.pos, pos); setDrag(null); }}
                    onDragEnd={() => setDrag(null)}>
                    <button type="button" className="vx-smb-tv" onClick={() => item && setBig({ item, name: m?.name || item.name })} aria-label={`Ver ${m?.name || item?.name || 'mídia'} maior`}>
                      {item ? <ItemOnTv item={item} manifest={manifest} portrait={portrait} playing={onAir} poster={m?.thumbUrl} /> : <div className="vx-tv"><div className="vx-tv-empty">Mídia apagada</div></div>}
                      <span className="vx-smb-pos">{pos + 1}</span>
                      {onAir && <span className="vx-smb-air"><Icon name="broadcast" />No ar</span>}
                    </button>
                    <div className="vx-smb-info">
                      <span className="vx-smb-name" title={m?.name || item?.name}>{can && <Icon name="grip" />}{m?.name || item?.name || 'Mídia apagada'}</span>
                      <span className="vx-smb-meta">
                        <StatusBadge status={st.tone}>{st.label}</StatusBadge>
                        {r.item?.durationSec ? <small className="vx-num">{formatDuration(r.item.durationSec)}</small> : r.item?.type === 'video' ? <small>vídeo inteiro</small> : null}
                        {adjusted && <small className="vx-smb-adj">ajustada aqui</small>}
                      </span>
                      <span className="vx-smb-actions">
                        {can && <Button size="sm" variant="ghost" icon="arrowUp" aria-label="Tocar antes" disabled={pos === 0} onClick={() => move(g, pos, pos - 1)} />}
                        {can && <Button size="sm" variant="ghost" icon="arrowDown" aria-label="Tocar depois" disabled={pos === rows.length - 1} onClick={() => move(g, pos, pos + 1)} />}
                        {!readOnly && m && m.type !== 'app' && <Button size="sm" variant="ghost" icon="maximize" onClick={() => setAdjust(m)}>Ajustar</Button>}
                        {!readOnly && m?.type === 'app' && <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditApp(m.id)}>Personalizar</Button>}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}

      {big && (
        <Modal open onClose={() => setBig(null)} width={portrait ? 520 : 960} icon="eye" title={big.name} subtitle={`Como aparece em ${screen.name}`}>
          <ItemOnTv item={big.item} manifest={manifest} portrait={portrait} playing />
        </Modal>
      )}
      {adding && (
        <Modal open onClose={() => setAdding(null)} width={760} icon="plus" title={`Adicionar em "${adding.name}"`}
          subtitle="Mídias e aplicativos podem ficar juntos na mesma playlist. Entra no fim; depois ajuste a ordem com as setas."
          footer={<Button variant="primary" onClick={() => setAdding(null)}>Pronto</Button>}>
          <LibraryPicker media={[...(mediaById?.values?.() || [])]} added={justAdded}
            onPick={(m) => busy !== adding.playlistId && addTo(adding, m)} onEditApp={(m) => setEditApp(m.id)} />
        </Modal>
      )}
      {editApp && <Apps editId={editApp} onDone={() => setEditApp(null)} />}
      {adjust && (
        <MediaAdjustModal screen={screen} media={adjust} display={display} overrides={overrides}
          onSaved={setOverrides} onClose={() => setAdjust(null)} />
      )}
    </div>
  );
}
