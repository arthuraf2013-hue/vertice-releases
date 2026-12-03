import { useMemo, useState } from 'react';
import {
  WALL_LIMITS, WALL_NUMBERING, IDENTIFY_MS, normalizeWall, wallCrop, wallNumbers, wallSectors, sectorOfCell, sectorOrder, isRect,
  normalizeComposite, compositePieces, piecesForSector,
  screenStatus, totalDuration, expandPlaylist, formatDuration,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useById, useNow } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Card, Loading, EmptyState, useToast, useConfirm, Modal, Input, Select, Toggle, ScreenStatus, Segmented,
} from '../ui/kit.jsx';
import { Slider } from './ScreenDisplay.jsx';
import { Icon } from '../ui/Icon.jsx';
import { PieceImage } from '../ui/PieceImage.jsx';

const SECTOR_COLORS = ['#E8A93A', '#1160D6', '#2E8B57', '#B3141B', '#6A4CC2', '#0A8A8A', '#C2410C', '#64748B'];
const NEW_WALL = (playlists) => ({ name: 'Vitrine', rows: 1, cols: 2, cells: [], bezel: 1, playlistId: playlists[0]?.id || '', active: true, numbering: 'reading', mode: 'whole', sectors: [] });

/** Primeira mídia visual de uma playlist (para a prévia). */
function firstVisual(playlist, mediaById) {
  for (const it of playlist?.items || []) {
    const m = mediaById.get(it.mediaId);
    if (m?.type === 'image' && m.url) return m;
    if (m?.type === 'video' && (m.thumbUrl || m.url)) return m;
  }
  return null;
}
const srcOf = (m) => (m?.type === 'video' ? m.thumbUrl : m?.url) || m?.thumbUrl || null;

/**
 * Prévia do wall: cada TV com o número dela e o que mostra (pedaço do setor ou pedaço da arte).
 * Em setores, cada setor ganha uma cor.
 */
function WallPreview({ wall, screenById, playlistById, mediaById, now, showLabels = true }) {
  const w = normalizeWall(wall);
  const numbers = wallNumbers(w);
  const sectors = wallSectors(w);
  const gap = Math.max(4, w.bezel * 2);
  return (
    <div className="vx-wall-grid" style={{ gridTemplateColumns: `repeat(${w.cols}, 1fr)`, gap }}>
      {w.cells.map((sid, i) => {
        const s = sid ? screenById.get(sid) : null;
        const sector = sectorOfCell(sectors, i);
        const si = sectors.filter((x) => !x.auto).indexOf(sector);
        const media = firstVisual(playlistById.get(sector.playlistId), mediaById);
        const comp = normalizeComposite(media?.composite);
        const row = Math.floor(i / w.cols) - sector.r0;
        const col = (i % w.cols) - sector.c0;
        let content = null;
        if (media && s) {
          if (comp) {
            const piece = piecesForSector({ sector, wall: w, numbers, composite: comp, map: w.pieceMaps?.[media.id] })[sid] ?? -1;
            content = <PieceImage media={media} composite={comp} piece={piece} mediaById={mediaById} />;
          } else {
            content = <img src={srcOf(media)} alt="" style={{ position: 'absolute', ...wallCrop({ rows: sector.rows, cols: sector.cols, row, col, bezel: w.bezel }), objectFit: 'cover', maxWidth: 'none' }} />;
          }
        }
        return (
          <div key={i} className={`vx-wall-cell ${s ? '' : 'is-empty'} ${si >= 0 ? 'in-sector' : ''}`} style={si >= 0 ? { '--sec': SECTOR_COLORS[si % SECTOR_COLORS.length] } : undefined}>
            {content}
            {numbers[i] != null && <span className="vx-wall-num">{numbers[i]}</span>}
            {showLabels && (
              <span className="vx-wall-cell-label">
                {s ? <><b>{s.name}</b><ScreenStatus screen={s} now={now} /></> : <span className="vx-faint">Vazio</span>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Video wall: várias TVs formando uma imagem só, ou divididas em setores.
 * Cada TV tem um número (para saber qual é qual na parede), e artes feitas para várias TVs
 * aparecem em pedaços (P1, P2…) que dá para arrastar até a TV certa.
 */
export function VideoWalls() {
  const { base, companyId, can } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const now = useNow();
  const walls = useCol(`${base}/videowalls`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const playlists = useCol(`${base}/playlists`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`);
  const screenById = useById(screens);
  const playlistById = useById(playlists);
  const mediaById = useById(media);
  const [edit, setEdit] = useState(null);

  if (!walls || !screens || !playlists || !media) return <Loading />;

  const save = async (w) => {
    const n = normalizeWall(w);
    const sectors = (w.mode === 'sectors' ? wallSectors(n).filter((s) => !s.auto) : []).map((s) => ({ id: s.id, name: s.name.slice(0, 30), cells: s.cells, playlistId: s.playlistId || n.playlistId || '' }));
    const numbers = w.numbering === 'custom' ? wallNumbers(n) : null;
    const data = {
      name: n.name.trim() || 'Video wall', rows: n.rows, cols: n.cols, cells: n.cells, bezel: n.bezel, playlistId: n.playlistId || '', active: n.active,
      numbering: WALL_NUMBERING[w.numbering] ? w.numbering : 'reading', numbers: numbers ? numbers.map((x) => x ?? 0) : [],
      mode: w.mode === 'sectors' ? 'sectors' : 'whole', sectors,
      pieceMaps: w.pieceMaps || {}, updatedAt: api.NOW,
    };
    if (w.id) await api.update(`${base}/videowalls/${w.id}`, data);
    else await api.add(`${base}/videowalls`, { ...data, createdAt: api.NOW });
    const k = await rebuildManifests(companyId);
    setEdit(null);
    toast(`Video wall salvo. ${k} ${k === 1 ? 'tela atualizada' : 'telas atualizadas'}.`);
  };

  const remove = async (w) => {
    const ok = await confirm({ title: `Excluir "${w.name}"?`, danger: true, confirmLabel: 'Excluir', message: 'As telas voltam para a programação delas.' });
    if (!ok) return;
    await api.remove(`${base}/videowalls/${w.id}`);
    await rebuildManifests(companyId);
    toast('Video wall excluído. As telas voltaram para a programação delas.');
  };

  // As TVs do wall mostram o número grande por 20 s (para quem está montando saber qual é qual).
  const identify = async (w) => {
    await api.update(`${base}/videowalls/${w.id}`, { identifyUntil: Date.now() + IDENTIFY_MS });
    await rebuildManifests(companyId, normalizeWall(w).cells.filter(Boolean));
    toast('As TVs do wall estão mostrando o número delas por 20 segundos.');
  };

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Video wall" subtitle="Junte várias TVs numa imagem só, ou divida em setores. Cada TV tem um número e todas trocam juntas."
        actions={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit(NEW_WALL(playlists))}>Novo video wall</Button>} />

      {walls.length ? (
        <div className="vx-walls">
          {walls.map((w) => {
            const n = normalizeWall(w);
            const pl = playlistById.get(w.playlistId);
            const dur = pl ? totalDuration(expandPlaylist(pl, mediaById)) : 0;
            const filled = n.cells.filter(Boolean);
            const offline = filled.filter((id) => screenStatus(screenById.get(id) || {}, now).key === 'offline').length;
            const nSectors = n.mode === 'sectors' ? wallSectors(n).filter((s) => !s.auto).length : 0;
            return (
              <Card key={w.id} title={w.name} icon="wall" className="vx-wall-card"
                actions={can('editor') && (
                  <div className="vx-row-actions">
                    <Button size="sm" icon="eye" onClick={() => identify(w)} title="Cada TV mostra o número dela por 20 segundos">Identificar TVs</Button>
                    <Button size="sm" icon="edit" onClick={() => setEdit({ ...w })}>Editar</Button>
                    <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(w)} aria-label={`Excluir ${w.name}`} />
                  </div>
                )}>
                <WallPreview wall={w} screenById={screenById} playlistById={playlistById} mediaById={mediaById} now={now} />
                <div className="vx-wall-meta">
                  <span><Icon name="wall" /> {n.cols}×{n.rows} · {filled.length} {filled.length === 1 ? 'TV' : 'TVs'}</span>
                  {nSectors > 0 && <span><Icon name="layout" /> {nSectors} {nSectors === 1 ? 'setor' : 'setores'}</span>}
                  <span><Icon name="playlist" /> {pl ? `${pl.name} · ${formatDuration(dur)}` : 'Sem playlist'}</span>
                  {!n.active && <span className="vx-state vx-state-idle"><i />Desligado</span>}
                  {n.active && offline > 0 && <span className="vx-state vx-state-offline"><i />{offline} offline</span>}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="wall" title="Nenhum video wall ainda" action={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit(NEW_WALL(playlists))}>Montar video wall</Button>}>
          Coloque 2 ou mais TVs lado a lado (ou em grade), pareie todas e monte o wall aqui. Depois dá para dividir em setores e usar artes feitas para várias TVs.
        </EmptyState>
      )}

      {edit && <WallEditor value={edit} onChange={setEdit} walls={walls} screens={screens} screenById={screenById} playlists={playlists} playlistById={playlistById} mediaById={mediaById} now={now} onClose={() => setEdit(null)} onSave={save} />}
      {confirmDialog}
    </div>
  );
}

function WallEditor({ value, onChange, walls, screens, screenById, playlists, playlistById, mediaById, now, onClose, onSave }) {
  const [busy, setBusy] = useState(false);
  const [clicking, setClicking] = useState(null); // numeração clicando: posições na ordem clicada
  const [sel, setSel] = useState([]); // posições escolhidas para juntar em setor
  const w = normalizeWall(value);
  const set = (p) => onChange({ ...value, ...p });
  const numbers = wallNumbers(w);
  const sectors = wallSectors({ ...w, mode: value.mode });
  const realSectors = sectors.filter((s) => !s.auto);

  const resize = (rows, cols) => {
    // Mantém cada tela (e cada setor) na mesma linha/coluna quando a grade cresce ou diminui.
    const remap = (i) => {
      const r = Math.floor(i / w.cols);
      const c = i % w.cols;
      return r < rows && c < cols ? r * cols + c : null;
    };
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(r < w.rows && c < w.cols ? w.cells[r * w.cols + c] : null);
    const secs = (value.sectors || []).map((s) => ({ ...s, cells: (s.cells || []).map(remap) })).filter((s) => s.cells.every((x) => x != null));
    set({ rows, cols, cells, sectors: secs, numbering: value.numbering === 'custom' ? 'reading' : value.numbering, numbers: [] });
    setSel([]);
  };
  const setCell = (i, sid) => set({ cells: w.cells.map((x, j) => (j === i ? sid || null : x === sid ? null : x)) });
  const swapCells = (a, b) => {
    if (a === b) return;
    const cells = [...w.cells];
    [cells[a], cells[b]] = [cells[b], cells[a]];
    set({ cells });
  };
  const dupNames = useMemo(() => {
    const seen = new Set();
    const dup = new Set();
    for (const s of screens) (seen.has(s.name) ? dup : seen).add(s.name);
    return dup;
  }, [screens]);
  const busyElsewhere = useMemo(() => {
    const m = new Map();
    for (const o of walls) if (o.id !== value.id && o.active !== false) for (const sid of o.cells || []) if (sid) m.set(sid, o.name);
    return m;
  }, [walls, value.id]);

  // Numerar clicando: cada clique dá o próximo número; quando todas as TVs têm número, grava.
  const clickNumber = (i) => {
    if (!w.cells[i] || clicking.includes(i)) return;
    const next = [...clicking, i];
    const filled = w.cells.map((x, j) => (x ? j : null)).filter((x) => x != null);
    if (next.length >= filled.length) {
      const nums = w.cells.map((_, j) => (next.includes(j) ? next.indexOf(j) + 1 : null));
      set({ numbering: 'custom', numbers: nums });
      setClicking(null);
    } else setClicking(next);
  };

  // Setores: junta as posições escolhidas (precisa ser um retângulo); setor antigo que encostar sai.
  const selRect = sel.length > 0 && isRect(sel, w.cols);
  const joinSector = () => {
    const kept = (value.sectors || []).filter((s) => !(s.cells || []).some((c) => sel.includes(c)));
    const id = `s${Date.now().toString(36)}`;
    const name = `Setor ${kept.length + 1}`;
    set({ mode: 'sectors', sectors: [...kept, { id, name, cells: [...sel].sort((a, b) => a - b), playlistId: w.playlistId || '' }] });
    setSel([]);
  };
  const editSector = (id, patch) => set({ sectors: (value.sectors || []).map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const dropSector = (id) => set({ sectors: (value.sectors || []).filter((s) => s.id !== id) });

  const pl = playlistById.get(w.playlistId);
  const items = pl ? expandPlaylist(pl, mediaById) : [];
  const videosNoDuration = items.filter((it) => it.type === 'video' && !it.durationSec).length;
  const filled = w.cells.filter(Boolean).length;
  const err = !w.name?.trim() ? 'Dê um nome.' : filled < 2 ? 'Escolha pelo menos 2 telas.' : !pl ? 'Escolha a playlist principal.' : null;
  const submit = async () => { setBusy(true); try { await onSave(value); } finally { setBusy(false); } };
  const shownNumbers = clicking ? w.cells.map((_, j) => (clicking.includes(j) ? clicking.indexOf(j) + 1 : null)) : numbers;

  return (
    <Modal open onClose={onClose} width={1100} icon="wall" title={value.id ? `Editar ${value.name}` : 'Novo video wall'}
      subtitle="As telas do wall deixam a programação delas e passam a mostrar o conteúdo do wall."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={submit} loading={busy} disabled={!!err} title={err || undefined}>Salvar video wall</Button></>}>
      <div className="vx-app-editor">
        <div className="vx-form">
          <div className="vx-form-row">
            <Input label="Nome" value={value.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
            <Select label="Playlist principal" value={w.playlistId || ''} onChange={(e) => set({ playlistId: e.target.value })}
              options={[{ value: '', label: 'Escolher…' }, ...playlists.map((p) => ({ value: p.id, label: p.name }))]} />
          </div>
          <div className="vx-form-row">
            <Select label="Colunas (TVs lado a lado)" value={String(w.cols)} onChange={(e) => resize(w.rows, Number(e.target.value))}
              options={Array.from({ length: WALL_LIMITS.cols[1] }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
            <Select label="Linhas (TVs empilhadas)" value={String(w.rows)} onChange={(e) => resize(Number(e.target.value), w.cols)}
              options={Array.from({ length: WALL_LIMITS.rows[1] }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
          </div>

          <div className="vx-field">
            <span className="vx-label">Qual TV fica em cada posição (olhando de frente)</span>
            <div className="vx-wall-cells" style={{ gridTemplateColumns: `repeat(${w.cols}, 1fr)` }}>
              {w.cells.map((sid, i) => (
                <div key={i} className={`vx-wall-pos ${clicking ? 'is-clicking' : ''} ${clicking?.includes(i) ? 'is-done' : ''}`}
                  draggable={!clicking && !!sid} onDragStart={(e) => e.dataTransfer.setData('text/vx-cell', String(i))}
                  onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const from = e.dataTransfer.getData('text/vx-cell'); if (from !== '') swapCells(Number(from), i); }}
                  onClick={clicking ? () => clickNumber(i) : undefined}>
                  <span className={`vx-wall-pos-num ${shownNumbers[i] == null ? 'is-off' : ''}`} title={sid ? `TV número ${shownNumbers[i] ?? '?'}` : 'Sem TV'}>{shownNumbers[i] ?? '·'}</span>
                  {clicking ? (
                    <span className="vx-wall-pos-name">{sid ? screenById.get(sid)?.name || '—' : 'vazio'}</span>
                  ) : (
                    <select className="vx-input vx-select" value={sid || ''} onChange={(e) => setCell(i, e.target.value)} aria-label={`Linha ${Math.floor(i / w.cols) + 1}, coluna ${(i % w.cols) + 1}`}>
                      <option value="">— vazio —</option>
                      {screens.map((s) => (
                        <option key={s.id} value={s.id} disabled={busyElsewhere.has(s.id)}>
                          {s.name}{dupNames.has(s.name) ? ` (${s.code})` : ''}{busyElsewhere.has(s.id) ? ` · no wall ${busyElsewhere.get(s.id)}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
            <span className="vx-help">{clicking ? `Clique nas TVs na ordem que quiser: ${clicking.length} de ${filled} numeradas.` : 'Arraste uma posição para outra para trocar as TVs de lugar.'}</span>
          </div>

          <div className="vx-field">
            <Segmented label="Número de cada TV" value={WALL_NUMBERING[value.numbering] ? value.numbering : 'reading'}
              onChange={(numbering) => { setClicking(null); if (numbering === 'custom') setClicking([]); else set({ numbering, numbers: [] }); }}
              options={Object.entries(WALL_NUMBERING).map(([v, label]) => ({ value: v, label }))} />
            {clicking && <div className="vx-row-actions"><Button size="sm" variant="ghost" onClick={() => setClicking(null)}>Cancelar a numeração</Button></div>}
            {!clicking && value.numbering === 'custom' && <div className="vx-row-actions"><Button size="sm" icon="edit" onClick={() => setClicking([])}>Numerar de novo clicando</Button></div>}
            <span className="vx-help">{value.numbering === 'custom' ? '' : 'Leitura: da esquerda para a direita, de cima para baixo. '}O número aparece na TV em "Identificar TVs" e decide a ordem dos pedaços das artes feitas para várias TVs.</span>
          </div>

          <div className="vx-field">
            <Segmented label="O que o wall mostra" value={value.mode === 'sectors' ? 'sectors' : 'whole'}
              onChange={(mode) => { set({ mode }); setSel([]); }}
              options={[{ value: 'whole', label: 'Uma imagem no wall todo' }, { value: 'sectors', label: 'Dividido em setores' }]} />
          </div>

          {value.mode === 'sectors' && (
            <div className="vx-wall-sectors">
              <span className="vx-label">Escolha as TVs vizinhas e junte num setor</span>
              <div className="vx-wall-secgrid" style={{ gridTemplateColumns: `repeat(${w.cols}, 1fr)` }}>
                {w.cells.map((sid, i) => {
                  const sec = sectorOfCell(sectors, i);
                  const si = realSectors.indexOf(sec);
                  const on = sel.includes(i);
                  return (
                    <button type="button" key={i} className={`vx-wall-secbtn ${on ? 'is-on' : ''} ${si >= 0 ? 'in-sector' : ''}`}
                      style={si >= 0 ? { '--sec': SECTOR_COLORS[si % SECTOR_COLORS.length] } : undefined}
                      onClick={() => setSel(on ? sel.filter((x) => x !== i) : [...sel, i])} aria-pressed={on}>
                      <b>{numbers[i] ?? '·'}</b>
                      <small>{si >= 0 ? sec.name || `Setor ${si + 1}` : sid ? 'Sozinha' : 'Vazio'}</small>
                    </button>
                  );
                })}
              </div>
              <div className="vx-row-actions">
                <Button size="sm" icon="layers" onClick={joinSector} disabled={!selRect} title={sel.length && !selRect ? 'As TVs precisam formar um retângulo' : undefined}>Juntar em setor</Button>
                {sel.length > 0 && <Button size="sm" variant="ghost" onClick={() => setSel([])}>Limpar escolha</Button>}
                {sel.length > 0 && !selRect && <span className="vx-help vx-help-warn">As TVs escolhidas precisam formar um retângulo.</span>}
              </div>
              {realSectors.map((s, k) => (
                <div key={s.id} className="vx-wall-seccard" style={{ '--sec': SECTOR_COLORS[k % SECTOR_COLORS.length] }}>
                  <i aria-hidden />
                  <Input label="Nome do setor" value={(value.sectors || []).find((x) => x.id === s.id)?.name ?? s.name} maxLength={30} onChange={(e) => editSector(s.id, { name: e.target.value })} />
                  <Select label={`Playlist (${s.cols}×${s.rows}, TVs ${sectorOrder(s, numbers).map((c) => numbers[c]).join(', ')})`} value={s.playlistId} onChange={(e) => editSector(s.id, { playlistId: e.target.value })}
                    options={playlists.map((p) => ({ value: p.id, label: p.name }))} />
                  <Button size="sm" variant="ghost" icon="x" onClick={() => dropSector(s.id)} aria-label={`Separar ${s.name}`}>Separar</Button>
                </div>
              ))}
              <span className="vx-help">TV fora de setor mostra a playlist principal sozinha, sem cortar a imagem.</span>
            </div>
          )}

          <div className="vx-field">
            <Slider label="Moldura entre as TVs" value={w.bezel} min={WALL_LIMITS.bezel[0]} max={WALL_LIMITS.bezel[1]} step={0.5} unit="%" onChange={(v) => set({ bezel: v })} />
            <span className="vx-help">Compensa a borda das TVs: a imagem "passa por trás" da moldura e as linhas retas continuam retas.</span>
          </div>
          <Toggle label="Wall ligado" help="Desligado, as TVs voltam para a programação delas sem perder a montagem." checked={w.active} onChange={(v) => set({ active: v })} />
          {videosNoDuration > 0 && <p className="vx-help vx-help-warn"><Icon name="alert" />{videosNoDuration} vídeo(s) sem duração conhecida contam 30 s. Defina o tempo na playlist para a troca sair certinha.</p>}
          <p className="vx-help">Dica: para esticar no wall todo, use mídias do tamanho do wall ({w.cols * 1920}×{w.rows * 1080} px para TVs Full HD deitadas). O som sai só da TV de número 1.</p>
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
        </div>
        <div className="vx-app-preview">
          <div className="vx-section-head"><span className="vx-label">Como fica</span></div>
          <WallPreview wall={value} screenById={screenById} playlistById={playlistById} mediaById={mediaById} now={now} />
          <p className="vx-help">{filled} de {w.rows * w.cols} posições com TV · playlist principal de {formatDuration(totalDuration(items))}</p>
          <CompositeMappers wall={value} sectors={sectors} numbers={numbers} screenById={screenById} playlistById={playlistById} mediaById={mediaById}
            onChange={(pieceMaps) => set({ pieceMaps })} />
        </div>
      </div>
    </Modal>
  );
}

/** Para cada setor, as artes feitas para várias TVs que tocam nele, com os pedaços para arrastar. */
function CompositeMappers({ wall, sectors, numbers, screenById, playlistById, mediaById, onChange }) {
  const w = normalizeWall(wall);
  const blocks = [];
  for (const s of sectors) {
    // TV sozinha fora de setor só mostra o P1: os pedaços se arrumam nos setores e no wall inteiro.
    if (!s.cells.some((i) => w.cells[i]) || (s.auto && s.id !== 'all')) continue;
    const seen = new Set();
    for (const it of playlistById.get(s.playlistId)?.items || []) {
      const m = mediaById.get(it.mediaId);
      const comp = normalizeComposite(m?.composite);
      if (!comp || seen.has(m.id) || (m.type !== 'image' && m.type !== 'video')) continue;
      seen.add(m.id);
      blocks.push({ sector: s, media: m, comp });
    }
  }
  if (!blocks.length) {
    return <p className="vx-help vx-wall-tip"><Icon name="layers" />Arte feita para várias TVs (por exemplo, 7680×1080 para 4 TVs lado a lado)? Marque em Mídias › Ajustar › "Arte para várias TVs" e ponha numa playlist do wall: os pedaços aparecem aqui para você arrastar até a TV certa.</p>;
  }
  const maps = w.pieceMaps || {};
  return (
    <div className="vx-pieces-list">
      <div className="vx-section-head"><span className="vx-label">Artes para várias TVs</span></div>
      {blocks.map(({ sector, media, comp }) => (
        <PieceMapper key={`${sector.id}:${media.id}`} wall={w} sector={sector} numbers={numbers} media={media} comp={comp} screenById={screenById} mediaById={mediaById}
          map={maps[media.id]} onChange={(m) => {
            const next = { ...maps };
            if (m) next[media.id] = { ...(maps[media.id] || {}), ...m };
            else if (next[media.id]) {
              // Encaixe automático: tira só as TVs deste setor do mapa.
              const keep = Object.fromEntries(Object.entries(next[media.id]).filter(([sid]) => !sector.cells.some((c) => w.cells[c] === sid)));
              if (Object.keys(keep).length) next[media.id] = keep; else delete next[media.id];
            }
            onChange(next);
          }} />
      ))}
    </div>
  );
}

function PieceMapper({ wall, sector, numbers, media, comp, screenById, mediaById, map, onChange }) {
  const [over, setOver] = useState(null);
  const n = compositePieces(comp);
  const current = piecesForSector({ sector, wall, numbers, composite: comp, map });
  const tvs = sectorOrder(sector, numbers);
  const used = new Set(Object.values(current).filter((p) => p >= 0));
  const left = Array.from({ length: n }, (_, p) => p).filter((p) => !used.has(p));
  const blank = tvs.filter((c) => current[wall.cells[c]] < 0);
  const custom = map && sector.cells.some((c) => wall.cells[c] && Object.prototype.hasOwnProperty.call(map, wall.cells[c]));

  const put = (sid, piece) => {
    const next = { ...current };
    const prevHolder = Object.keys(next).find((k) => next[k] === piece);
    if (prevHolder && prevHolder !== sid) next[prevHolder] = next[sid] ?? -1; // troca de lugar
    next[sid] = piece;
    onChange(next);
  };
  const onDrop = (sid) => (e) => {
    e.preventDefault();
    setOver(null);
    const p = e.dataTransfer.getData('text/vx-piece');
    if (p !== '') put(sid, Number(p));
  };

  return (
    <div className="vx-pieces">
      <div className="vx-pieces-head">
        <b>{media.name}</b>
        <span className="vx-faint">{n} pedaços ({comp.cols}×{comp.rows}) · {sector.auto && sector.id === 'all' ? 'wall inteiro' : sector.name || 'setor'} ({sector.cols}×{sector.rows})</span>
      </div>
      <div className="vx-pieces-strip" style={{ gridTemplateColumns: `repeat(${comp.cols}, 1fr)` }}>
        {Array.from({ length: n }, (_, p) => (
          <div key={p} className={`vx-piece ${used.has(p) ? '' : 'is-left'}`} draggable onDragStart={(e) => e.dataTransfer.setData('text/vx-piece', String(p))} title={`Arraste o P${p + 1} até uma TV`}>
            <PieceImage media={media} composite={comp} piece={p} mediaById={mediaById} />
            <span className="vx-piece-tag">P{p + 1}</span>
          </div>
        ))}
      </div>
      <div className="vx-pieces-tvs" style={{ gridTemplateColumns: `repeat(${sector.cols}, 1fr)` }}>
        {Array.from({ length: sector.rows * sector.cols }, (_, k) => {
          const cell = (sector.r0 + Math.floor(k / sector.cols)) * wall.cols + sector.c0 + (k % sector.cols);
          const sid = wall.cells[cell];
          const piece = sid ? current[sid] : -1;
          return (
            <div key={cell} className={`vx-piece-tv ${sid ? '' : 'is-empty'} ${over === cell ? 'is-over' : ''}`}
              onDragOver={sid ? (e) => { e.preventDefault(); setOver(cell); } : undefined} onDragLeave={() => setOver(null)} onDrop={sid ? onDrop(sid) : undefined}>
              {sid && piece >= 0 && (
                <div className="vx-piece" draggable onDragStart={(e) => e.dataTransfer.setData('text/vx-piece', String(piece))}>
                  <PieceImage media={media} composite={comp} piece={piece} mediaById={mediaById} />
                  <span className="vx-piece-tag">P{piece + 1}</span>
                </div>
              )}
              {sid && piece < 0 && <span className="vx-piece-empty">solte um pedaço</span>}
              <span className="vx-piece-tvnum">TV {numbers[cell] ?? '·'}{sid ? ` · ${screenById.get(sid)?.name || ''}` : ''}</span>
              {sid && piece >= 0 && <button type="button" className="vx-piece-clear" onClick={() => put(sid, -1)} aria-label={`Tirar o pedaço da TV ${numbers[cell]}`}><Icon name="x" /></button>}
            </div>
          );
        })}
      </div>
      <div className="vx-row-actions">
        {custom && <Button size="sm" icon="sync" onClick={() => onChange(null)}>Encaixe automático</Button>}
        {left.length > 0 && <span className="vx-help vx-help-warn">{left.map((p) => `P${p + 1}`).join(', ')} {left.length === 1 ? 'não aparece' : 'não aparecem'}: {left.length === 1 ? 'sobrou' : 'sobraram'} pedaço{left.length === 1 ? '' : 's'}.</span>}
        {blank.length > 0 && <span className="vx-help vx-help-warn">{blank.length === 1 ? 'A TV' : 'As TVs'} {blank.map((c) => numbers[c]).join(', ')} {blank.length === 1 ? 'fica preta' : 'ficam pretas'} nesta arte.</span>}
        {!custom && !left.length && !blank.length && <span className="vx-help">{comp.cols === sector.cols && comp.rows === sector.rows ? 'Mesma forma do setor: cada pedaço na sua posição.' : 'Forma diferente do setor: P1 na TV de menor número, P2 na seguinte… Arraste para mudar.'}</span>}
      </div>
    </div>
  );
}
