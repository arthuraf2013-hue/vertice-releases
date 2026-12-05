import { useEffect, useMemo, useRef, useState } from 'react';
import { expandPlaylist, totalDuration, formatDuration, formatDateTime, mediaSeconds, gifAutoSeconds } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useById } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests, screensUsingPlaylist } from '../data/manifests.js';
import { PageHeader, Button, Card, MediaThumb, Loading, EmptyState, useToast, useConfirm, IconButton, Modal, Input, Chip } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { LibraryPicker } from '../ui/LibraryPicker.jsx';
import { Apps } from './Apps.jsx';

export function Playlists() {
  const { base, companyId, can } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const playlists = useCol(`${base}/playlists`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`, { orderBy: ['createdAt', 'desc'] });
  const schedules = useCol(`${base}/schedules`);
  const mediaById = useById(media);
  const [editing, setEditing] = useState(null); // playlist | {new}
  const [q, setQ] = useState('');
  const [ordem, setOrdem] = useState(() => localStorage.getItem('vx:pl:ordem') || 'nome');
  const screens = useCol(`${base}/screens`);

  if (!playlists || !media || !schedules) return <Loading />;

  const usedBy = (pid) => schedules.filter((s) => s.fallbackPlaylistId === pid || (s.slots || []).some((sl) => sl.playlistId === pid));

  // Telas que passam a playlist (pela grade publicada ou por uma zona do layout).
  const telasDe = (pid) => {
    const gs = usedBy(pid).filter((x) => x.status === 'published');
    return (screens || []).filter((sc) => gs.some((g) => (g.screenIds || []).includes(sc.id) || (g.groupIds || []).some((x) => (sc.groupIds || []).includes(x)))).length;
  };
  // Duplicar: mesma sequência, nome "(cópia)"; abre já para editar.
  const duplicate = async (p) => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = p;
    const id = await api.add(`${base}/playlists`, { ...rest, name: `${p.name} (cópia)`.slice(0, 80), items: p.items || [], createdAt: api.NOW, updatedAt: api.NOW });
    toast(`Cópia criada: "${p.name} (cópia)".`);
    setEditing({ ...rest, id, name: `${p.name} (cópia)`.slice(0, 80), items: p.items || [] });
  };
  const termo = q.trim().toLowerCase();
  const voltaDe = (p) => totalDuration(expandPlaylist(p, mediaById));
  const lista = playlists
    .filter((p) => !termo || p.name.toLowerCase().includes(termo) || (p.items || []).some((it) => mediaById.get(it.mediaId)?.name?.toLowerCase().includes(termo)))
    .sort((a, b) => (ordem === 'recentes' ? (b.updatedAt?.seconds || b.updatedAt || 0) - (a.updatedAt?.seconds || a.updatedAt || 0)
      : ordem === 'uso' ? telasDe(b.id) - telasDe(a.id) || a.name.localeCompare(b.name)
        : ordem === 'duracao' ? voltaDe(b) - voltaDe(a) : a.name.localeCompare(b.name, 'pt-BR')));
  const setOrdemSalva = (v) => { setOrdem(v); try { localStorage.setItem('vx:pl:ordem', v); } catch { /* sem espaço */ } };

  const remove = async (p) => {
    const used = usedBy(p.id);
    if (used.length) {
      return confirm({ title: 'Esta playlist está em uso', confirmLabel: 'Entendi', message: `Ela aparece nas grades ${used.map((s) => `"${s.name}"`).join(', ')}. Troque a playlist nessas grades antes de excluir.` });
    }
    const ok = await confirm({ title: `Excluir "${p.name}"?`, danger: true, confirmLabel: 'Excluir', message: 'As mídias continuam na biblioteca.' });
    if (!ok) return;
    await api.remove(`${base}/playlists/${p.id}`);
    toast('Playlist excluída.');
  };

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Playlists" subtitle="Sequências de mídias com duração e validade. Use as playlists nas grades de programação."
        actions={can('editor') && <Button variant="primary" icon="plus" data-guide="playlist-new" onClick={() => setEditing({ name: '', items: [] })}>Nova playlist</Button>} />
      {playlists.length > 0 && (
        <div className="vx-list-tools">
          <div className="vx-search"><Icon name="search" /><input className="vx-input" placeholder="Buscar playlist ou mídia dentro dela" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar playlist" /></div>
          <label className="vx-sort"><span>Ordenar</span>
            <select className="vx-input" value={ordem} onChange={(e) => setOrdemSalva(e.target.value)}>
              <option value="nome">Nome</option><option value="recentes">Editadas por último</option><option value="uso">Em mais telas</option><option value="duracao">Mais longas</option>
            </select>
          </label>
          <span className="vx-faint">{lista.length} de {playlists.length}</span>
        </div>
      )}
      {playlists.length && !lista.length ? <Card><EmptyState icon="search" title="Nada encontrado">Nenhuma playlist com "{q}".</EmptyState></Card> : null}
      {playlists.length ? (
        <div className="vx-grid-playlists">
          {lista.map((p) => {
            const tourTarget = p.id === (playlists.find((x) => !(x.items || []).length) || playlists[0])?.id;
            const items = expandPlaylist(p, mediaById);
            const used = usedBy(p.id);
            const nTelas = telasDe(p.id);
            const vencidos = (p.items || []).filter((it) => it.validTo && it.validTo < hojeISO()).length;
            return (
              <article key={p.id} className="vx-card vx-playlist-card">
                <div className="vx-playlist-strip">
                  {items.slice(0, 4).map((it) => <MediaThumb key={it.key} media={mediaById.get(it.mediaId)} />)}
                  {!items.length && <div className="vx-thumb vx-thumb-empty"><Icon name="playlist" /></div>}
                </div>
                <div className="vx-playlist-body">
                  <h3 className="vx-card-title">{p.name}</h3>
                  <div className="vx-faint">{items.length} {items.length === 1 ? 'item' : 'itens'} · {formatDuration(totalDuration(items))} por volta · {nTelas ? `em ${nTelas} ${nTelas === 1 ? 'tela' : 'telas'}` : 'em nenhuma tela'}</div>
                  {vencidos > 0 && <div className="vx-pl-warn"><Icon name="alert" />{vencidos} {vencidos === 1 ? 'item venceu' : 'itens venceram'} e já não aparece{vencidos === 1 ? '' : 'm'}</div>}
                  {!items.length && p.notes && <div className="vx-pl-notes"><Icon name="sparkles" />O que colocar: {p.notes}</div>}
                  <div className="vx-row vx-row-tight">
                    {used.length ? used.map((s) => <Chip key={s.id} tone={s.status === 'published' ? 'online' : undefined}>{s.name}</Chip>) : <span className="vx-faint">Fora das grades</span>}
                  </div>
                  <div className="vx-playlist-foot">
                    <span className="vx-faint">Editada {formatDateTime(p.updatedAt)}</span>
                    {can('editor') && (
                      <div className="vx-row vx-row-tight">
                        <IconButton icon="trash" label="Excluir" variant="danger" onClick={() => remove(p)} />
                        <IconButton icon="copy" label="Duplicar playlist" variant="ghost" onClick={() => duplicate(p)} />
                        <Button size="sm" icon="edit" data-guide={tourTarget ? 'playlist-edit' : undefined} onClick={() => setEditing(p)}>Editar</Button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Card><EmptyState icon="playlist" title="Nenhuma playlist" action={can('editor') && <Button variant="primary" icon="plus" data-guide="playlist-new" onClick={() => setEditing({ name: '', items: [] })}>Nova playlist</Button>}>
          Monte a sequência do que passa na tela: escolha as mídias, a ordem e quanto tempo cada imagem fica.
        </EmptyState></Card>
      )}
      {editing && (
        <PlaylistEditor playlist={editing} media={media} mediaById={mediaById} onClose={() => setEditing(null)}
          onSaved={async (id) => {
            const ids = await screensUsingPlaylist(companyId, id);
            if (ids.length) await rebuildManifests(companyId, ids);
            toast(ids.length ? `Playlist salva. ${ids.length} ${ids.length > 1 ? 'telas recebem' : 'tela recebe'} a mudança agora.` : 'Playlist salva.');
          }} />
      )}
      {confirmDialog}
    </div>
  );
}

function PlaylistEditor({ playlist, media, mediaById, onClose, onSaved }) {
  const { base } = useSession();
  const [name, setName] = useState(playlist.name || '');
  const [items, setItems] = useState(() => (playlist.items || []).map((it) => ({ ...it, _k: Math.random() })));
  const [picker, setPicker] = useState(!(playlist.items || []).length);
  const [busy, setBusy] = useState(false);
  const [editApp, setEditApp] = useState(null);
  const [arrastando, setArrastando] = useState(null);
  const [tempoTodas, setTempoTodas] = useState('');
  const [confirmSair, sairDialog] = useConfirm();
  const inicial = useRef(JSON.stringify({ n: playlist.name || '', i: (playlist.items || []).map(({ mediaId, durationSec, validFrom, validTo }) => [mediaId, durationSec || null, validFrom || null, validTo || null]) }));
  const mudou = () => JSON.stringify({ n: name, i: items.map(({ mediaId, durationSec, validFrom, validTo }) => [mediaId, durationSec ? Number(durationSec) : null, validFrom || null, validTo || null]) }) !== inicial.current;
  // Fechar com alterações não salvas pergunta antes (Esc, X, Cancelar ou clique fora).
  const fechar = async () => {
    if (!mudou() || await confirmSair({ title: 'Sair sem salvar?', danger: true, confirmLabel: 'Sair sem salvar', message: 'As mudanças nesta playlist serão perdidas.' })) onClose();
  };
  // Arrastar para mudar a ordem (além das setas).
  const soltar = (alvo) => {
    if (arrastando == null || arrastando === alvo) return setArrastando(null);
    setItems((xs) => { const a = [...xs]; const [x] = a.splice(arrastando, 1); a.splice(alvo, 0, x); return a; });
    setArrastando(null);
  };
  const repetir = (i) => setItems((xs) => { const a = [...xs]; a.splice(i + 1, 0, { ...xs[i], _k: Math.random() }); return a; });
  // Mesmo tempo para todas as imagens e apps (vídeo segue com o tempo dele).
  const aplicarTempo = () => {
    const v = Number(tempoTodas);
    if (!v || v < 1) return;
    setItems((xs) => xs.map((x) => (mediaById.get(x.mediaId)?.type === 'video' ? x : { ...x, durationSec: v })));
  };

  const expanded = useMemo(() => expandPlaylist({ id: 'x', items }, mediaById), [items, mediaById]);
  const move = (i, d) => setItems((xs) => {
    const a = [...xs];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    return a;
  });
  const patch = (i, p) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  // Sem tempo próprio: o item usa o tempo da mídia, e o campo já mostra esse tempo.
  const add = (m) => setItems((xs) => [...xs, { mediaId: m.id, durationSec: null, _k: Math.random() }]);

  const save = async () => {
    setBusy(true);
    const clean = items.map(({ _k, ...it }) => ({
      mediaId: it.mediaId,
      durationSec: it.durationSec ? Number(it.durationSec) : null,
      validFrom: it.validFrom || null,
      validTo: it.validTo || null,
    }));
    const data = { name: name.trim() || 'Playlist sem nome', items: clean, updatedAt: api.NOW };
    let id = playlist.id;
    if (id) await api.update(`${base}/playlists/${id}`, data);
    else id = await api.add(`${base}/playlists`, { ...data, createdAt: api.NOW });
    await onSaved(id);
    setBusy(false);
    onClose();
  };
  // Ctrl+S / Cmd+S salva a playlist.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (items.length && !busy) saveRef.current(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [items.length, busy]);

  return (
    <Modal open onClose={fechar} width={980} icon="playlist" title={playlist.id ? 'Editar playlist' : 'Nova playlist'}
      subtitle={`${items.length} ${items.length === 1 ? 'item' : 'itens'} · ${formatDuration(totalDuration(expanded))} por volta`}
      footer={<><span className="vx-faint vx-hide-sm">Ctrl+S salva</span><Button onClick={fechar}>Cancelar</Button><Button variant="primary" data-guide="playlist-save" onClick={save} loading={busy} disabled={!items.length}>Salvar playlist</Button></>}>
      <div className="vx-form">
        <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Café da manhã" />
        {playlist?.notes && <p className="vx-pl-notes"><Icon name="sparkles" />O que colocar neste bloco: {playlist.notes}</p>}
        <div className={`vx-pl-editor ${picker ? 'with-picker' : ''}`}>
          <div>
            <div className="vx-section-head">
              <span className="vx-label">Sequência</span>
              {items.length > 1 && (
                <span className="vx-pl-bulk">
                  <input className="vx-input" type="number" min="1" max="3600" placeholder="seg." value={tempoTodas} onChange={(e) => setTempoTodas(e.target.value)} aria-label="Segundos para todas" />
                  <Button size="sm" variant="ghost" disabled={!Number(tempoTodas)} onClick={aplicarTempo} title="Vídeos continuam com o tempo deles">Mesmo tempo em todas</Button>
                </span>
              )}
              <Button size="sm" icon={picker ? 'x' : 'plus'} data-guide={picker ? undefined : 'playlist-add'} onClick={() => setPicker(!picker)}>{picker ? 'Fechar biblioteca' : 'Adicionar mídias e apps'}</Button>
            </div>
            {items.length ? (
              <ol className="vx-pl-items">
                {items.map((it, i) => {
                  const m = mediaById.get(it.mediaId);
                  return (
                    <li key={it._k} className={`vx-pl-item ${arrastando === i ? 'is-dragging' : ''} ${it.validTo && it.validTo < hojeISO() ? 'is-expired' : ''}`}
                      draggable onDragStart={(e) => { setArrastando(i); e.dataTransfer.effectAllowed = 'move'; }}
                      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); soltar(i); }} onDragEnd={() => setArrastando(null)}>
                      <span className="vx-pl-pos vx-num" title="Arraste para mudar a ordem"><Icon name="grip" />{i + 1}</span>
                      <MediaThumb media={m} className="vx-pl-thumb" />
                      <div className="vx-pl-info">
                        <b title={m?.name}>{m?.name || 'Mídia removida'}{it.validTo && it.validTo < hojeISO() && <Chip tone="warn">Vencido</Chip>}{it.validFrom && it.validFrom > hojeISO() && <Chip>Começa {it.validFrom.split('-').reverse().join('/')}</Chip>}</b>
                        <div className="vx-pl-fields">
                          <label className="vx-mini-field">
                            <span>{m?.type === 'video' ? 'Duração' : it.durationSec ? 'Segundos' : `Segundos · ${autoLabel(m)}`}</span>
                            {m?.type === 'video'
                              ? <span className="vx-mini-static">{formatDuration(m.durationSec)} (vídeo inteiro)</span>
                              : <SecondsField media={m} value={it.durationSec} onChange={(v) => patch(i, { durationSec: v })} />}
                          </label>
                          <label className="vx-mini-field"><span>Exibir a partir de</span><input className="vx-input" type="date" value={it.validFrom || ''} onChange={(e) => patch(i, { validFrom: e.target.value })} /></label>
                          <label className="vx-mini-field"><span>Até</span><input className="vx-input" type="date" value={it.validTo || ''} onChange={(e) => patch(i, { validTo: e.target.value })} /></label>
                        </div>
                      </div>
                      <div className="vx-pl-actions">
                        {m?.type === 'app' && <IconButton icon="edit" label={`Personalizar ${m.name}`} variant="ghost" onClick={() => setEditApp(m.id)} />}
                        <IconButton icon="copy" label="Repetir este item logo abaixo" variant="ghost" onClick={() => repetir(i)} />
                        <IconButton icon="arrowUp" label="Subir" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} />
                        <IconButton icon="arrowDown" label="Descer" variant="ghost" disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                        <IconButton icon="trash" label="Remover da playlist" variant="danger" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <EmptyState icon="playlist" title="Sequência vazia">Clique nas mídias e nos aplicativos da biblioteca para adicionar. Eles podem ficar misturados na mesma playlist.</EmptyState>
            )}
          </div>
          {picker && (
            <aside className="vx-pl-picker">
              <LibraryPicker media={media} onPick={add} added={items.map((x) => x.mediaId)} onEditApp={(m) => setEditApp(m.id)} />
            </aside>
          )}
        </div>
      </div>
      {editApp && <Apps editId={editApp} onDone={() => setEditApp(null)} />}
      {sairDialog}
    </Modal>
  );
}

/** De onde vem o tempo automático do item. */
function autoLabel(m) {
  if (m?.type === 'app') return 'do app';
  if (m && !m.defaultDurationSec && gifAutoSeconds(m.animSec)) return 'do GIF';
  return 'da mídia';
}

/**
 * Segundos do item: já vem com o tempo da mídia. Digitar outro valor vale só para esta playlist;
 * apagar volta ao tempo da mídia.
 */
function SecondsField({ media, value, onChange }) {
  const [typing, setTyping] = useState(false);
  const auto = mediaSeconds(media) ?? '';
  return (
    <input className={`vx-input ${value ? '' : 'is-auto'}`} type="number" min={2} max={600} step="any"
      value={value || (typing ? '' : auto)}
      title={value ? 'Tempo próprio desta playlist. Apague para voltar ao tempo da mídia.' : 'Tempo da mídia. Digite outro valor para mudar só nesta playlist.'}
      onFocus={(e) => { if (!value) e.target.select(); }}
      onBlur={() => setTyping(false)}
      onChange={(e) => { setTyping(true); onChange(e.target.value); }} />
  );
}

/** Hoje no formato dos campos de data (aaaa-mm-dd), no fuso do navegador. */
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
