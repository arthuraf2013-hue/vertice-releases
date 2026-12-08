import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadCsv } from '../ui/download.js';
import { formatBytes, formatDateTime, formatDuration, gifAnimationSeconds, gifAutoSeconds, folderCounts, inFolder, folderName, suggestedFolders, FOLDER_COLORS, companyProfile, normalizeComposite, detectComposite, COMPOSITE_MAX } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { syncQrLink } from '@vertice/shared';
import { PageHeader, Button, Card, MediaThumb, Loading, EmptyState, useToast, useConfirm, IconButton, Segmented, Modal, Input, Select } from '../ui/kit.jsx';
import { VideoFotosModal } from './VideoFotos.jsx';
import { Icon } from '../ui/Icon.jsx';
import { MediaSettings } from './MediaSettings.jsx';
import { MediaWhere } from './MediaWhere.jsx';
import { CompositePreview } from '../ui/PieceImage.jsx';
import { mediaScreens } from '@vertice/shared';
import { useSearchParams } from 'react-router-dom';
import { MEDIA_ACCEPT, MEDIA_MAX_BYTES, mediaProblem, uploadMedia, isAbort } from '../data/mediaUpload.js';

/** Sem progresso por este tempo, o envio aparece como parado e ganha o botão Recomeçar. */
const STUCK_MS = 20_000;

const ACCEPT = MEDIA_ACCEPT;
const PICK = `${ACCEPT},application/pdf`;
// pdf.js vem da CDN só quando alguém envia um PDF (o painel está online nessa hora).
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
const PDF_MAX_PAGES = 40;

/**
 * PDF → uma imagem por página (1920 px de largura, JPEG), no próprio navegador.
 * Chama `onPage(blob, n, total)` a cada página pronta.
 */
async function pdfPages(file, onPage) {
  const pdfjs = await import(/* @vite-ignore */ PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const total = Math.min(doc.numPages, PDF_MAX_PAGES);
  for (let n = 1; n <= total; n++) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const portrait = v1.height > v1.width;
    const scale = (portrait ? 1080 : 1920) / v1.width;
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.88));
    await onPage(blob, n, total, canvas.width, canvas.height);
    page.cleanup();
  }
  return { total, all: doc.numPages };
}

export function Media() {
  const { base, companyId, company, can, member, user } = useSession();
  const toast = useToast();
  const [videoFotos, setVideoFotos] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const allMedia = useCol(`${base}/media`, { orderBy: ['createdAt', 'desc'] });
  const advertisers = useCol(`${base}/advertisers`, { orderBy: ['name', 'asc'] });
  // Aplicativos também são "mídias" (entram nas playlists), mas moram em Aplicativos e Price.
  const media = useMemo(() => allMedia && allMedia.filter((m) => m.type !== 'app'), [allMedia]);
  const mediaById = useMemo(() => new Map((allMedia || []).map((m) => [m.id, m])), [allMedia]);
  const playlists = useCol(`${base}/playlists`);
  const foldersRaw = useCol(`${base}/mediaFolders`);
  const folders = useMemo(() => (foldersRaw || []).slice().sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name)), [foldersRaw]);
  const [folderEdit, setFolderEdit] = useState(null); // { id?, name, color }
  const [dropOn, setDropOn] = useState(null);
  const schedules = useCol(`${base}/schedules`);
  const screensAll = useCol(`${base}/screens`);
  const [where, setWhere] = useState(null); // ids das mídias em "Onde passa"
  const [compose, setCompose] = useState(null); // ids das imagens a juntar numa arte de várias TVs
  const [params, setParams] = useSearchParams();
  const semTela = params.has('sem-tela');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const [ordem, setOrdem] = useState(() => localStorage.getItem('vx:media:ordem') || 'novas');
  const [uploads, setUploads] = useState([]); // { id, name, file, progress, phase, lastAt, error }
  const ctrls = useRef(new Map()); // id da linha → AbortController do envio
  const dropped = useRef(new Set()); // linhas canceladas antes de começar (na fila)
  const [now, setNow] = useState(() => Date.now());
  const sending = uploads.some((u) => !u.error);
  useEffect(() => {
    if (!sending) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sending]);
  const [drag, setDrag] = useState(false);
  const [settings, setSettings] = useState(null); // ids das mídias em ajuste
  const [selected, setSelected] = useState(() => new Set());
  const selecting = selected.size > 0;
  const toggleSel = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const inputRef = useRef(null);

  const reach = useMemo(() => {
    const m = new Map();
    if (!media || !schedules || !screensAll || !playlists) return m;
    for (const x of media) m.set(x.id, mediaScreens(x.id, { screens: screensAll, schedules, playlists, media }).length);
    return m;
  }, [media, schedules, screensAll, playlists]);
  const orphans = media && reach.size ? media.filter((m) => !reach.get(m.id)).length : 0;

  const usage = useMemo(() => {
    const m = new Map();
    for (const p of playlists || []) for (const it of p.items || []) m.set(it.mediaId, (m.get(it.mediaId) || new Set()).add(p.name));
    return m;
  }, [playlists]);

  // GIFs enviados antes desta versão: lê a duração da animação uma vez e atualiza as TVs.
  const gifsTried = useRef(new Set());
  const canEdit = can('editor');
  useEffect(() => {
    if (!canEdit || !media) return;
    const pending = media.filter((m) => m.type === 'image' && m.ext === 'gif' && m.animSec == null && m.url && !gifsTried.current.has(m.id));
    if (!pending.length) return;
    pending.forEach((m) => gifsTried.current.add(m.id));
    (async () => {
      const ops = [];
      for (const m of pending) {
        try {
          const bytes = new Uint8Array(await (await fetch(m.url)).arrayBuffer());
          ops.push({ op: 'update', path: `${base}/media/${m.id}`, data: { animSec: gifAnimationSeconds(bytes) || 0 } });
        } catch { /* sem acesso ao arquivo agora: tenta na próxima vez que o painel abrir */ }
      }
      if (!ops.length) return;
      await api.batch(ops);
      if (ops.some((o) => o.data.animSec > 0)) await rebuildManifests(companyId);
    })().catch(() => {});
  }, [media, canEdit, base, companyId]);

  if (!media) return <Loading />;
  const quota = (company.storageQuotaMB || 0) * 1024 * 1024;
  const used = company.storageUsedBytes || 0;
  const pct = quota ? Math.round((used / quota) * 100) : 0;
  // Pasta aberta (?pasta=id, none = sem pasta). Busca vale para todas as pastas.
  const folder = params.get('pasta') || 'all';
  const setFolder = (f) => { const n = new URLSearchParams(params); if (f === 'all') n.delete('pasta'); else n.set('pasta', f); setParams(n, { replace: true }); setSelected(new Set()); };
  const counts = folderCounts(media, folders);
  const current = folders.find((f) => f.id === folder);
  const ts = (m) => m.createdAt?.seconds ? m.createdAt.seconds * 1000 : Number(m.createdAt) || 0;
  const shown = inFolder(media, q ? 'all' : folder, folders).filter((m) => (type === 'all' || m.type === type) && m.name.toLowerCase().includes(q.toLowerCase()) && (!semTela || !reach.get(m.id)))
    .sort((a, b) => (ordem === 'nome' ? a.name.localeCompare(b.name, 'pt-BR', { numeric: true })
      : ordem === 'antigas' ? ts(a) - ts(b) : ordem === 'tamanho' ? (b.sizeBytes || 0) - (a.sizeBytes || 0) : ts(b) - ts(a)));
  const intoFolder = current ? { folderId: current.id } : {};

  /** Move mídias para uma pasta (null = sem pasta). */
  const moveTo = async (ids, folderId) => {
    const list = [...ids];
    if (!list.length) return;
    await api.batch(list.map((id) => ({ op: 'update', path: `${base}/media/${id}`, data: { folderId: folderId || null } })));
    const name = folderId ? folders.find((f) => f.id === folderId)?.name : 'Sem pasta';
    toast(`${list.length} ${list.length === 1 ? 'mídia movida' : 'mídias movidas'} para "${name}".`);
    setSelected(new Set());
  };
  const saveFolder = async () => {
    const f = folderEdit;
    const name = f.id ? f.name.trim().slice(0, 40) : folderName(f.name, folders);
    if (!name) return;
    if (f.id) await api.update(`${base}/mediaFolders/${f.id}`, { name, color: f.color });
    else {
      const id = await api.add(`${base}/mediaFolders`, { name, color: f.color, order: folders.length, createdAt: api.NOW });
      if (f.move?.length) await moveTo(f.move, id);
      setFolder(id);
    }
    setFolderEdit(null);
  };
  const removeFolder = async (f) => {
    const n = counts[f.id] || 0;
    if (!(await confirm({ title: `Apagar a pasta "${f.name}"?`, message: n ? `As ${n} mídias dela não são apagadas: vão para "Sem pasta".` : 'A pasta está vazia.', confirmLabel: 'Apagar pasta', danger: true }))) return;
    const ops = media.filter((m) => m.folderId === f.id).map((m) => ({ op: 'update', path: `${base}/media/${m.id}`, data: { folderId: null } }));
    await api.batch([...ops, { op: 'delete', path: `${base}/mediaFolders/${f.id}` }]);
    if (folder === f.id) setFolder('all');
    toast('Pasta apagada.');
  };
  const createSuggested = async () => {
    const list = suggestedFolders(companyProfile(company));
    await api.batch(list.map((x, i) => ({ op: 'set', path: `${base}/mediaFolders/${api.newId(`${base}/mediaFolders`)}`, data: { ...x, order: i, createdAt: api.NOW } })));
    toast(`${list.length} pastas criadas. Arraste as mídias para elas ou selecione e use "Mover".`);
  };
  const dragIds = (id) => (selected.has(id) ? [...selected] : [id]);
  const folderDrop = (fid) => ({
    onDragOver: (e) => { if (canEdit && e.dataTransfer.types.includes('text/vx-media')) { e.preventDefault(); e.stopPropagation(); setDropOn(fid); } },
    onDragLeave: () => setDropOn((x) => (x === fid ? null : x)),
    onDrop: (e) => {
      const raw = e.dataTransfer.getData('text/vx-media');
      if (!raw) return;
      e.preventDefault(); e.stopPropagation(); setDropOn(null);
      moveTo(JSON.parse(raw), fid === 'none' ? null : fid);
    },
  });

  // Envios em andamento: cada linha guarda o arquivo (para tentar de novo) e o controle de cancelar.
  const patchUpload = (id, p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const dropUpload = (id) => { ctrls.current.delete(id); dropped.current.add(id); setUploads((u) => u.filter((x) => x.id !== id)); };

  /** Envia uma linha. Devolve o id da mídia criada, ou null (erro ou cancelado). */
  const runUpload = async (row) => {
    if (dropped.current.has(row.id) && !row.restart?.current && !row.retrying) return null;
    const ctrl = new AbortController();
    ctrls.current.set(row.id, ctrl);
    patchUpload(row.id, { progress: 0, error: null, phase: 'preparing', lastAt: Date.now() });
    try {
      const problem = mediaProblem(row.file, quota ? Math.max(0, quota - used) : null);
      if (problem) throw new Error(problem);
      const up = await uploadMedia({
        base, file: row.file, actor: member?.name || user?.email, extra: intoFolder, signal: ctrl.signal,
        onProgress: (p) => patchUpload(row.id, { progress: p, lastAt: Date.now() }),
        onPhase: (phase) => patchUpload(row.id, { phase, lastAt: Date.now() }),
      });
      dropUpload(row.id);
      return up?.id || null;
    } catch (e) {
      if (isAbort(e)) {
        // Recomeçar também cancela: aí a linha continua e o envio volta do zero.
        if (!row.restart?.current) { dropUpload(row.id); toast(`Envio de "${row.name}" cancelado.`); }
        return null;
      }
      patchUpload(row.id, { error: e.message, phase: null });
      return null;
    } finally {
      if (ctrls.current.get(row.id) === ctrl) ctrls.current.delete(row.id);
    }
  };
  const cancelUpload = (u) => { if (ctrls.current.has(u.id)) ctrls.current.get(u.id).abort(); else dropUpload(u.id); };
  /** Recomeçar (travou) ou tentar de novo (deu erro): o mesmo arquivo, do zero. */
  const retryUpload = async (u) => {
    if (ctrls.current.has(u.id)) {
      u.restart.current = true;
      ctrls.current.get(u.id).abort();
      await new Promise((r) => setTimeout(r, 50));
      u.restart.current = false;
    }
    const id = await runUpload(u);
    if (id) setWhere([id]);
  };

  const handleFiles = async (files) => {
    if (!can('editor')) return;
    const novas = [];
    const rows = [];
    for (const file of [...files]) {
      if (file.type === 'application/pdf') { await importPdf(file); continue; }
      rows.push({ id: Math.random(), name: file.name, file, progress: 0, phase: 'waiting', restart: { current: false } });
    }
    setUploads((u) => [...u, ...rows]);
    for (const row of rows) {
      const id = await runUpload(row);
      if (id) novas.push(id);
    }
    // Logo depois de enviar: o caminho até a TV (telas e bloco), para a mídia não ficar parada.
    if (novas.length) setWhere(novas);
  };

  /**
   * PDF: cada página vira uma imagem na biblioteca e o arquivo vira uma playlist pronta,
   * com as páginas em ordem (10 s cada). A TV toca offline, como qualquer imagem.
   */
  const importPdf = async (file) => {
    const row = { id: Math.random(), name: file.name, progress: 0 };
    setUploads((u) => [...u, row]);
    const patch = (p) => setUploads((u) => u.map((x) => (x.id === row.id ? { ...x, ...p } : x)));
    const title = file.name.replace(/\.pdf$/i, '');
    const items = [];
    let bytes = 0;
    try {
      const r = await pdfPages(file, async (blob, n, total, width, height) => {
        if (quota && used + bytes + blob.size > quota) throw new Error('Sem espaço no plano para todas as páginas.');
        const id = api.newId(`${base}/media`);
        const storagePath = `${base}/media/${id}.jpg`;
        const { url } = await api.upload(storagePath, new File([blob], `${id}.jpg`, { type: 'image/jpeg' }), (p) => patch({ progress: (n - 1 + p) / total }));
        await api.set(`${base}/media/${id}`, {
          name: `${title} · pág. ${n}`, type: 'image', url, thumbUrl: url, ext: 'jpg', sizeBytes: blob.size, storagePath, thumbPath: null,
          width, height, durationSec: null, defaultDurationSec: 10, sourcePdf: file.name, createdAt: api.NOW, createdBy: member?.name || user?.email, ...intoFolder,
        });
        bytes += blob.size;
        items.push({ mediaId: id });
      });
      await api.batch([
        { op: 'update', path: base, data: { storageUsedBytes: api.inc(bytes) } },
        { op: 'set', path: `${base}/playlists/${api.newId(`${base}/playlists`)}`, data: { name: title, items, createdAt: api.NOW, updatedAt: api.NOW } },
      ]);
      setUploads((u) => u.filter((x) => x.id !== row.id));
      toast(`${r.total} ${r.total === 1 ? 'página virou' : 'páginas viraram'} imagens e a playlist "${title}" foi criada.${r.all > r.total ? ` O PDF tem ${r.all} páginas; entraram as ${r.total} primeiras.` : ''}`);
    } catch (e) {
      if (bytes) await api.update(base, { storageUsedBytes: api.inc(bytes) }).catch(() => {});
      patch({ error: /fetch|import|module/i.test(String(e.message)) ? 'Não deu para abrir o leitor de PDF (precisa de internet).' : e.message });
    }
  };

  /** Exclui uma ou várias mídias (tira das playlists e recompila as telas). */
  const removeMany = async (list) => {
    const ids = new Set(list.map((m) => m.id));
    const lists = [...new Set(list.flatMap((m) => [...(usage.get(m.id) || [])]))];
    const one = list.length === 1;
    const ok = await confirm({
      title: one ? `Excluir "${list[0].name}"?` : `Excluir ${list.length} mídias?`, danger: true, confirmLabel: one ? 'Excluir mídia' : 'Excluir mídias',
      message: lists.length ? `${one ? 'Ela sai' : 'Elas saem'} das playlists ${lists.join(', ')} e das telas em seguida.` : `${one ? 'Ela não está' : 'Nenhuma delas está'} em playlist.`,
    });
    if (!ok) return;
    const bytes = list.reduce((a, m) => a + (m.sizeBytes || 0), 0);
    const ops = [
      ...list.map((m) => ({ op: 'delete', path: `${base}/media/${m.id}` })),
      { op: 'update', path: base, data: { storageUsedBytes: api.inc(-bytes) } },
    ];
    for (const p of playlists || []) {
      if ((p.items || []).some((it) => ids.has(it.mediaId))) {
        ops.push({ op: 'update', path: `${base}/playlists/${p.id}`, data: { items: p.items.filter((it) => !ids.has(it.mediaId)), updatedAt: api.NOW } });
      }
    }
    await api.batch(ops);
    await Promise.all(list.flatMap((m) => [m.storagePath && api.deleteFile(m.storagePath), m.thumbPath && api.deleteFile(m.thumbPath)]));
    if (lists.length) await rebuildManifests(companyId);
    setSelected(new Set());
    toast(one ? 'Mídia excluída.' : `${list.length} mídias excluídas.`);
  };

  /** Grava os ajustes (uma ou várias mídias) e atualiza as TVs. */
  const saveSettings = async (changes, { clearPlaylistDurations }) => {
    const ops = changes.map((c) => ({ op: 'update', path: `${base}/media/${c.id}`, data: c.patch }));
    const clear = new Set(clearPlaylistDurations);
    if (clear.size) {
      for (const p of playlists || []) {
        if ((p.items || []).some((it) => clear.has(it.mediaId) && it.durationSec)) {
          ops.push({ op: 'update', path: `${base}/playlists/${p.id}`, data: {
            items: p.items.map((it) => (clear.has(it.mediaId) ? { ...it, durationSec: null } : it)), updatedAt: api.NOW,
          } });
        }
      }
    }
    if (!ops.length) return;
    // QR na tela: o link de contagem é do servidor de mídias; o destino fica num documento público.
    for (const c of changes) {
      if (c.patch.qr) c.patch.qr.link = api.mediaServerUrl ? `${api.mediaServerUrl.replace(/\/$/, '')}/q/${companyId}/${c.id}` : '';
    }
    await api.batch(ops);
    for (const c of changes) if (c.patch.qr) await syncQrLink({ store: api, cid: companyId, NOW: api.NOW }, c.id, c.patch.qr);
    await rebuildManifests(companyId);
    toast(changes.length > 1 ? `${changes.length} mídias ajustadas. As TVs recebem em segundos.` : 'Ajustes salvos. As TVs recebem em segundos.');
    setSelected(new Set());
  };

  return (
    <div className="vx-page" onDragOver={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setDrag(true); }} onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={(e) => { if (!e.dataTransfer.files?.length) return; e.preventDefault(); setDrag(false); handleFiles(e.dataTransfer.files); }}>
      <PageHeader overline="CONTEÚDO" title="Mídias" subtitle="Imagens, vídeos e PDF (cada página vira uma imagem). As TVs baixam só o que está na programação delas."
        actions={can('editor') && <><Button icon="video" onClick={() => setVideoFotos(true)}>Vídeo com fotos</Button><Button variant="primary" icon="upload" data-guide="media-upload" onClick={() => inputRef.current?.click()}>{current ? `Enviar para "${current.name}"` : 'Enviar mídias'}</Button></>} />
      {videoFotos && <VideoFotosModal images={(media || []).filter((m) => m.type === 'image')} onClose={() => setVideoFotos(false)} onDone={(up) => { setVideoFotos(false); toast(`Vídeo "${up.name}" criado em Mídias. Coloque numa playlist para passar nas TVs.`); }} />}
      <input ref={inputRef} type="file" multiple accept={PICK} hidden onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }} />

      <Card className="vx-storage">
        <div className="vx-storage-row">
          <span className="vx-tile"><Icon name="storage" /></span>
          <div className="vx-storage-text">
            <b>{formatBytes(used)} de {formatBytes(quota)}</b>
            <span className="vx-faint">{media.length} mídias · {media.filter((m) => m.type === 'video').length} vídeos · {media.filter((m) => m.type === 'image').length} imagens</span>
          </div>
          <span className="vx-metric-delta" style={{ color: pct >= 80 ? 'var(--status-warn)' : undefined }}>{pct}%</span>
        </div>
        <div className="vx-bar"><i style={{ width: `${pct}%`, background: pct >= 80 ? 'var(--status-warn)' : undefined }} /></div>
      </Card>

      {uploads.length > 0 && (
        <Card title="Enviando" icon="upload"
          actions={uploads.length > 1 && <Button size="sm" variant="ghost" icon="x" onClick={() => uploads.forEach(cancelUpload)}>Cancelar todos</Button>}>
          <ul className="vx-uploads">
            {uploads.map((u) => {
              const stuck = !u.error && u.phase && u.phase !== 'waiting' && now - (u.lastAt || now) > STUCK_MS;
              const label = u.error ? null
                : stuck ? `Parado há ${Math.round((now - u.lastAt) / 1000)} s`
                  : { waiting: 'Na fila', preparing: 'Preparando…', saving: 'Salvando…' }[u.phase] || `${Math.round(u.progress * 100)}%`;
              return (
                <li key={u.id} className={stuck ? 'is-stuck' : ''}>
                  <span className="vx-upload-name" title={u.name}>{u.name}</span>
                  {u.error ? (
                    <span className="vx-badge vx-badge-offline vx-upload-err"><Icon name="alert" />{u.error}</span>
                  ) : (
                    <>
                      <div className="vx-bar vx-upload-bar"><i style={{ width: `${Math.round((u.progress || 0) * 100)}%`, background: stuck ? 'var(--status-warn)' : 'var(--status-sync)' }} /></div>
                      <span className={`vx-num ${stuck ? 'vx-upload-stuck' : 'vx-faint'}`}>{label}</span>
                    </>
                  )}
                  <span className="vx-upload-actions">
                    {u.file && (u.error || stuck) && <Button size="sm" variant={stuck ? 'primary' : 'secondary'} icon="sync" onClick={() => retryUpload(u)}>{u.error ? 'Tentar de novo' : 'Recomeçar'}</Button>}
                    {u.file && !u.error && !stuck && u.phase !== 'waiting' && <IconButton icon="sync" label={`Recomeçar ${u.name}`} variant="ghost" onClick={() => retryUpload(u)} />}
                    <IconButton icon="x" label={u.error ? `Dispensar ${u.name}` : `Cancelar envio de ${u.name}`} variant="ghost" onClick={() => cancelUpload(u)} />
                  </span>
                </li>
              );
            })}
          </ul>
          {uploads.some((u) => u.phase === 'waiting') && <p className="vx-help">Os arquivos sobem um de cada vez. Cancelar um não para os outros.</p>}
        </Card>
      )}

      <div className="vx-media-layout">
      <nav className="vx-folders" aria-label="Pastas">
        <div className="vx-folders-head"><span>Pastas</span>{can('editor') && <IconButton icon="plus" label="Nova pasta" variant="ghost" onClick={() => setFolderEdit({ name: '', color: FOLDER_COLORS[folders.length % FOLDER_COLORS.length] })} />}</div>
        <button type="button" className={`vx-folder ${folder === 'all' ? 'is-on' : ''}`} onClick={() => setFolder('all')}>
          <Icon name="layers" /><span>Todas as mídias</span><span className="vx-num">{counts.all}</span>
        </button>
        {folders.map((f) => (
          <div key={f.id} className={`vx-folder-row ${dropOn === f.id ? 'is-drop' : ''}`} {...folderDrop(f.id)}>
            <button type="button" className={`vx-folder ${folder === f.id ? 'is-on' : ''}`} onClick={() => setFolder(f.id)} style={{ '--folder': f.color || '#64748b' }}>
              <Icon name="folder" /><span>{f.name}</span><span className="vx-num">{counts[f.id] || 0}</span>
            </button>
            {can('editor') && (
              <span className="vx-folder-act">
                <IconButton icon="edit" label={`Renomear ${f.name}`} variant="ghost" onClick={() => setFolderEdit({ id: f.id, name: f.name, color: f.color || FOLDER_COLORS[0] })} />
                <IconButton icon="trash" label={`Apagar ${f.name}`} variant="ghost" onClick={() => removeFolder(f)} />
              </span>
            )}
          </div>
        ))}
        {folders.length > 0 && (
          <div className={`vx-folder-row ${dropOn === 'none' ? 'is-drop' : ''}`} {...folderDrop('none')}>
            <button type="button" className={`vx-folder is-none ${folder === 'none' ? 'is-on' : ''}`} onClick={() => setFolder('none')}>
              <Icon name="image" /><span>Sem pasta</span><span className="vx-num">{counts.none}</span>
            </button>
          </div>
        )}
        {can('editor') && !folders.length && (
          <div className="vx-folders-empty">
            <p className="vx-help">Organize a biblioteca em pastas: promoções, cardápio, avisos…</p>
            <Button size="sm" icon="sparkles" onClick={createSuggested}>Criar pastas sugeridas</Button>
            <Button size="sm" variant="ghost" icon="plus" onClick={() => setFolderEdit({ name: '', color: FOLDER_COLORS[0] })}>Pasta em branco</Button>
          </div>
        )}
        {can('editor') && <p className="vx-help vx-folders-tip">Limite: {MEDIA_MAX_BYTES / 1048576} MB por arquivo. JPG, PNG, WEBP, GIF, MP4 ou WEBM. Vídeos grandes enviam melhor comprimidos (MP4 H.264).</p>}
        {can('editor') && folders.length > 0 && <p className="vx-help vx-folders-tip">Arraste as mídias para uma pasta, ou selecione e use "Mover".</p>}
      </nav>
      <div className="vx-media-main">
      {current && !q && <div className="vx-folder-title" style={{ '--folder': current.color || '#64748b' }}><Icon name="folder" /><b>{current.name}</b><span className="vx-faint">{counts[current.id] || 0} mídias · o que você enviar agora entra nesta pasta</span></div>}
      <div className="vx-toolbar">
        <div className="vx-search"><Icon name="search" /><input className="vx-input" placeholder="Buscar mídia" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar mídia" /></div>
        <Segmented value={type} onChange={setType} options={[{ value: 'all', label: 'Todas' }, { value: 'image', label: 'Imagens', icon: 'image' }, { value: 'video', label: 'Vídeos', icon: 'video' }]} />
        <label className="vx-sort"><span>Ordenar</span>
          <select className="vx-input" value={ordem} onChange={(e) => { setOrdem(e.target.value); try { localStorage.setItem('vx:media:ordem', e.target.value); } catch { /* sem espaço */ } }}>
            <option value="novas">Mais novas</option><option value="antigas">Mais antigas</option><option value="nome">Nome</option><option value="tamanho">Maiores arquivos</option>
          </select>
        </label>
        <IconButton icon="download" label="Exportar planilha das mídias" variant="ghost" onClick={() => downloadCsv(`midias-${new Date().toISOString().slice(0, 10)}.csv`, shown, [
          { label: 'Nome', value: 'name' }, { label: 'Tipo', value: (m) => (m.type === 'video' ? 'Vídeo' : 'Imagem') },
          { label: 'Pasta', value: (m) => folders.find((f) => f.id === m.folderId)?.name || '' },
          { label: 'Tamanho (MB)', value: (m) => ((m.sizeBytes || 0) / 1048576).toFixed(2).replace('.', ',') },
          { label: 'Resolução / duração', value: (m) => (m.type === 'video' ? formatDuration(m.durationSec) : `${m.width || '?'}×${m.height || '?'}`) },
          { label: 'Passa em telas', value: (m) => (reach.get(m.id) ? 'Sim' : 'Não') },
          { label: 'Enviada em', value: (m) => (ts(m) ? new Date(ts(m)).toLocaleString('pt-BR') : '') },
        ])} />
        {(orphans > 0 || semTela) && (
          <button type="button" className={`vx-chip-btn ${semTela ? 'is-on' : ''}`} onClick={() => { const n = new URLSearchParams(params); if (semTela) n.delete('sem-tela'); else n.set('sem-tela', ''); setParams(n, { replace: true }); }}>
            <Icon name="alert" />Não passam em nenhuma tela ({orphans})
          </button>
        )}
      </div>

      {selecting && (
        <div className="vx-selbar" role="toolbar" aria-label="Mídias selecionadas">
          <b>{selected.size} {selected.size === 1 ? 'selecionada' : 'selecionadas'}</b>
          <button type="button" className="vx-link-btn" onClick={() => setSelected(new Set(shown.map((m) => m.id)))}>Selecionar as {shown.length} visíveis</button>
          <span className="vx-mr-auto" />
          {can('editor') && (
            <Select aria-label="Mover para a pasta" value="" onChange={(e) => {
              const v = e.target.value;
              if (v === '__nova') setFolderEdit({ name: '', color: FOLDER_COLORS[folders.length % FOLDER_COLORS.length], move: [...selected] });
              else if (v) moveTo([...selected], v === '__sem' ? null : v);
            }}
              options={[{ value: '', label: 'Mover para…' }, ...folders.map((f) => ({ value: f.id, label: f.name })), ...(folders.length ? [{ value: '__sem', label: 'Sem pasta' }] : []), { value: '__nova', label: '+ Pasta nova' }]} />
          )}
          {can('editor') && <Button size="sm" icon="monitor" onClick={() => setWhere([...selected])}>Onde passa</Button>}
          {can('editor') && selected.size >= 2 && selected.size <= COMPOSITE_MAX && [...selected].every((id) => mediaById.get(id)?.type === 'image' && !mediaById.get(id)?.composite) && (
            <Button size="sm" icon="wall" onClick={() => setCompose([...selected])} title="Arquivos que juntos formam uma imagem só no video wall">Juntar em arte de várias TVs</Button>
          )}
          <Button size="sm" variant="primary" icon="edit" onClick={() => setSettings([...selected])}>Ajustar</Button>
          {can('editor') && <Button size="sm" variant="destructive" icon="trash" onClick={() => removeMany(media.filter((m) => selected.has(m.id)))}>Excluir</Button>}
          <IconButton icon="x" label="Limpar seleção" variant="ghost" onClick={() => setSelected(new Set())} />
        </div>
      )}

      {drag && can('editor') && <div className="vx-dropzone is-active"><Icon name="upload" />Solte os arquivos para enviar</div>}

      {shown.length ? (
        <div className="vx-grid-media" data-guide="media-grid">
          {shown.map((m) => {
            const lists = [...(usage.get(m.id) || [])];
            return (
              <article key={m.id} className={`vx-card vx-media-card ${selected.has(m.id) ? 'is-selected' : ''} ${selecting ? 'is-selecting' : ''}`}
                draggable={canEdit} onDragStart={(e) => { e.dataTransfer.setData('text/vx-media', JSON.stringify(dragIds(m.id))); e.dataTransfer.effectAllowed = 'move'; }}>
                <label className="vx-media-check" title="Selecionar">
                  <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggleSel(m.id)} aria-label={`Selecionar ${m.name}`} />
                  <span aria-hidden><Icon name="check" /></span>
                </label>
                <button type="button" className="vx-media-open" onClick={() => (selecting ? toggleSel(m.id) : setSettings([m.id]))} aria-label={selecting ? `Selecionar ${m.name}` : `Ajustar ${m.name}`}>
                  <MediaThumb media={m} />
                  {(m.fit || m.validFrom || m.validTo || m.muted || m.defaultDurationSec) && <span className="vx-media-flag" title="Tem ajustes próprios"><Icon name="edit" /></span>}
                  <MultiBadge media={m} />
                </button>
                <div className="vx-media-body">
                  <div className="vx-media-name" title={m.name}>{m.name}</div>
                  {(folder === 'all' || q) && m.folderId && folders.find((f) => f.id === m.folderId) && (
                    <div className="vx-media-folder" style={{ '--folder': folders.find((f) => f.id === m.folderId).color || '#64748b' }}><Icon name="folder" />{folders.find((f) => f.id === m.folderId).name}</div>
                  )}
                  <div className="vx-faint vx-media-meta">
                    {m.type === 'video' ? formatDuration(m.durationSec) : `${m.width}×${m.height}`} · {formatBytes(m.sizeBytes)}
                    {m.type === 'image' && m.defaultDurationSec ? ` · ${m.defaultDurationSec} s` : ''}
                    {m.type === 'image' && !m.defaultDurationSec && gifAutoSeconds(m.animSec) ? ` · GIF ${String(gifAutoSeconds(m.animSec)).replace('.', ',')} s` : ''}
                    {m.validTo ? ` · até ${m.validTo.split('-').reverse().slice(0, 2).join('/')}` : ''}
                  </div>
                  <div className="vx-media-foot">
                    <button type="button" className={`vx-media-use ${reach.get(m.id) ? '' : 'is-unused'}`} disabled={!can('editor')} onClick={() => setWhere([m.id])}
                      title={lists.length ? `Blocos: ${lists.join(', ')}` : 'Fora dos blocos'}>
                      <Icon name="monitor" />{reach.get(m.id) ? `Passa em ${reach.get(m.id)} ${reach.get(m.id) > 1 ? 'telas' : 'tela'}` : lists.length ? 'Bloco sem tela' : 'Não passa ainda'}{m.onlyAt ? ' · segmentada' : ''}
                    </button>
                    {can('editor') && <IconButton icon="trash" label="Excluir" variant="danger" onClick={() => removeMany([m])} />}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState icon="image" title={media.length ? 'Nada encontrado' : 'Sua biblioteca está vazia'}
            action={can('editor') && !media.length && <Button variant="primary" icon="upload" data-guide="media-upload" onClick={() => inputRef.current?.click()}>Enviar mídias</Button>}>
            {media.length ? (current ? 'Pasta vazia. Arraste mídias para ela ou envie direto aqui.' : 'Tente outro nome ou filtro.') : 'Arraste imagens e vídeos para cá. Recomendado: 1920×1080 (horizontal) ou 1080×1920 (vertical), MP4 H.264.'}
          </EmptyState>
        </Card>
      )}
      </div>
      </div>

      {folderEdit && (
        <Modal open onClose={() => setFolderEdit(null)} title={folderEdit.id ? 'Renomear pasta' : 'Nova pasta'} icon="folder" width={440}
          footer={<><Button onClick={() => setFolderEdit(null)}>Cancelar</Button><Button variant="primary" disabled={!folderEdit.name.trim()} onClick={saveFolder}>{folderEdit.id ? 'Salvar' : folderEdit.move?.length ? `Criar e mover ${folderEdit.move.length}` : 'Criar pasta'}</Button></>}>
          <div className="vx-form">
            <Input label="Nome" value={folderEdit.name} maxLength={40} autoFocus onChange={(e) => setFolderEdit({ ...folderEdit, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && folderEdit.name.trim()) saveFolder(); }} placeholder="Ex.: Promoções de dezembro" />
            <div className="vx-field"><span className="vx-label">Cor</span>
              <div className="vx-folder-colors">
                {FOLDER_COLORS.map((c) => <button key={c} type="button" aria-label={`Cor ${c}`} className={folderEdit.color === c ? 'is-on' : ''} style={{ background: c }} onClick={() => setFolderEdit({ ...folderEdit, color: c })} />)}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {where && <MediaWhere mediaIds={where} onClose={() => setWhere(null)} title={where.length === 1 ? `Onde "${media.find((m) => m.id === where[0])?.name || 'a mídia'}" passa` : undefined} />}
      {settings && (
        <MediaSettings items={media.filter((m) => settings.includes(m.id))} readOnly={!can('editor')} advertisers={advertisers || []}
          mediaById={mediaById} onClose={() => setSettings(null)} onSave={saveSettings} />
      )}
      {compose && (
        <ComposeModal items={compose.map((id) => mediaById.get(id)).filter(Boolean)} mediaById={mediaById} onClose={() => setCompose(null)}
          onSave={async ({ name, cols, rows, parts }) => {
            const first = mediaById.get(parts[0]);
            const id = await api.add(`${base}/media`, {
              name, type: 'image', url: first.url, thumbUrl: first.thumbUrl || first.url, ext: first.ext || 'jpg', sizeBytes: 0,
              width: (first.width || 1920) * cols, height: (first.height || 1080) * rows, composite: { cols, rows, gaps: false, parts }, compositeChecked: true,
              createdAt: api.NOW, createdBy: member?.name || user?.email, ...intoFolder,
            });
            setCompose(null);
            setSelected(new Set());
            toast(`"${name}" criada com ${parts.length} pedaços. Ponha numa playlist do video wall.`);
            return id;
          }} />
      )}
      {confirmDialog}
    </div>
  );
}

/** Selo no cartão: arte para várias TVs, ou "parece" (pela proporção) enquanto ninguém confirmou. */
function MultiBadge({ media }) {
  const c = normalizeComposite(media.composite);
  if (c) return <span className="vx-media-multi" title={c.parts ? `${c.parts.length} arquivos, um por TV` : 'Cortada em pedaços para o video wall'}><Icon name="wall" />{c.cols * c.rows} TVs</span>;
  if (media.compositeChecked || (media.type !== 'image' && media.type !== 'video')) return null;
  const g = detectComposite(media).suggestion;
  return g ? <span className="vx-media-multi is-guess" title="Pela proporção, parece uma arte para várias TVs. Clique para confirmar."><Icon name="wall" />Parece {g.cols * g.rows} TVs?</span> : null;
}

/** Vários arquivos (um por TV) que juntos formam uma imagem só no video wall. */
function ComposeModal({ items, mediaById, onClose, onSave }) {
  const sorted = useMemo(() => [...items].sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR', { numeric: true })), [items]);
  const n = sorted.length;
  const [order, setOrder] = useState(sorted.map((m) => m.id));
  const [cols, setCols] = useState(n);
  const [name, setName] = useState(String(sorted[0]?.name || 'Arte').replace(/[\s_-]*\d+(\.[a-z0-9]+)?$/i, '').replace(/\.[a-z0-9]+$/i, '') || 'Arte para várias TVs');
  const [busy, setBusy] = useState(false);
  const divisors = Array.from({ length: n }, (_, i) => i + 1).filter((c) => n % c === 0);
  const rows = n / cols;
  const composite = { cols, rows, gaps: false, parts: order };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };
  return (
    <Modal open onClose={onClose} width={720} icon="wall" title="Juntar em arte de várias TVs"
      subtitle={`${n} imagens viram uma arte só: cada uma é um pedaço (P1, P2…) e vai para uma TV do video wall.`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={async () => { setBusy(true); try { await onSave({ name: name.trim().slice(0, 80), cols, rows, parts: order }); } finally { setBusy(false); } }}>Criar arte</Button></>}>
      <div className="vx-form">
        <Input label="Nome da arte" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <Select label="Como as TVs ficam" value={String(cols)} onChange={(e) => setCols(Number(e.target.value))}
          options={divisors.map((c) => ({ value: String(c), label: `${c} lado a lado × ${n / c} ${n / c === 1 ? 'linha' : 'linhas'}` }))} />
        <CompositePreview media={mediaById.get(order[0])} composite={composite} mediaById={mediaById} />
        <div className="vx-field">
          <span className="vx-label">Ordem dos pedaços (pelo número no nome do arquivo)</span>
          <ol className="vx-compose-list">
            {order.map((id, i) => (
              <li key={id}>
                <b>P{i + 1}</b><span>{mediaById.get(id)?.name}</span>
                <IconButton icon="arrowUp" label="Subir" variant="ghost" onClick={() => move(i, -1)} />
                <IconButton icon="arrowDown" label="Descer" variant="ghost" onClick={() => move(i, 1)} />
              </li>
            ))}
          </ol>
        </div>
        <p className="vx-help">Os arquivos continuam na biblioteca; a arte nova só aponta para eles. Não exclua os arquivos enquanto a arte estiver em uso.</p>
      </div>
    </Modal>
  );
}
