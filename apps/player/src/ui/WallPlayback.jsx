// Video wall: esta TV mostra só o seu pedaço da imagem.
import { resolveHere } from '../services/gatilhos.js';
// O que tocar sai do relógio (hora do servidor), igual em todas as TVs do wall:
// não precisa de uma TV "mestre" nem de rede entre elas. Rodízio, cascata e passeio também
// saem do relógio: cada TV calcula sozinha onde as coisas estão.
import { useEffect, useMemo, useRef, useState } from 'react';
import { wallPosition, wallCrop, pieceCrop, wallStep, ringIndex, travelPosition } from '@vertice/shared';
import { AppItem } from './Playback.jsx';

export function WallPlayback({ manifest, cache, cacheVersion, clockOffset = 0, onNowPlaying, onPlayed, onEmpty }) {
  const wall = manifest.wall;
  const [, setTick] = useState(0);
  const offsetRef = useRef(clockOffset);
  offsetRef.current = clockOffset;
  const now = () => Date.now() + (offsetRef.current || 0);

  const t = now();
  const slot = Math.max(0, Number(wall.slot) || 0);
  // Cascata: esta TV vive um pouquinho no passado, conforme a ordem dela (efeito dominó).
  const tvNow = t - (Number(wall.cascadeMs) || 0) * slot;
  const rotateSec = Number(wall.rotateSec) || 0;
  const step = wallStep(tvNow, rotateSec);
  const live = wall.live && Number(wall.live.until) > t ? wall.live : null;

  // Itens válidos agora (validade de/até continua valendo no wall).
  const items = resolveHere(manifest, new Date(t))?.items || [];
  const view = pickView({ wall, live, items, tvNow, step, slot });
  const key = view ? view.key : 'none';

  useEffect(() => { onEmpty?.(!view); }, [!view]); // eslint-disable-line react-hooks/exhaustive-deps

  // Acorda na próxima troca: fim do item, próximo passo do rodízio, fim do ao vivo ou da identificação.
  useEffect(() => {
    const waits = [30_000];
    if (view?.remaining != null) waits.push(view.remaining * 1000);
    if (rotateSec > 0) waits.push(rotateSec * 1000 - (tvNow % (rotateSec * 1000)));
    if (live) waits.push(Number(live.until) - t);
    if (Number(wall.identifyUntil) > t) waits.push(Number(wall.identifyUntil) - t);
    const ms = Math.max(50, Math.min(...waits) + 20);
    const timer = setTimeout(() => setTick((x) => x + 1), ms);
    return () => clearTimeout(timer);
  }, [key, cacheVersion, manifest]); // eslint-disable-line react-hooks/exhaustive-deps

  // Avisa o painel o que está passando e conta a exibição (Relatórios) quando ela termina.
  useEffect(() => {
    if (!view) return undefined;
    onNowPlaying?.(view.item);
    const started = Date.now();
    const item = view.item;
    return () => onPlayed?.(item, (Date.now() - started) / 1000);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rodízio: o que estava na TV sai deslizando enquanto o novo entra (como uma esteira).
  const prevRef = useRef(null);
  const [outgoing, setOutgoing] = useState(null);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = view;
    if (!view?.slide || !prev || prev.key === view.key) return undefined;
    setOutgoing(prev);
    const tm = setTimeout(() => setOutgoing(null), 750);
    return () => clearTimeout(tm);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recorte desta TV: no setor dela (ou no wall inteiro, quando não há setores).
  const area = wall.sector ? { ...wall.sector, bezel: wall.bezel } : wall;
  const crop = useMemo(() => wallCrop(area), [area.rows, area.cols, area.row, area.col, area.bezel]); // eslint-disable-line react-hooks/exhaustive-deps
  const wholeCrop = useMemo(() => wallCrop(wall), [wall.rows, wall.cols, wall.row, wall.col, wall.bezel]); // eslint-disable-line react-hooks/exhaustive-deps
  const identifying = Number(wall.identifyUntil) > t;
  // Som só numa TV (a de menor número), senão o mesmo áudio sai de todas, com eco.
  const leader = wall.audio ?? (wall.row === 0 && wall.col === 0);

  return (
    <div className="tv-play tv-wall">
      {outgoing && outgoing.key !== key && <WallContent view={{ ...outgoing, slide: false }} out cache={cache} leader={false} bezel={wall.bezel} crop={outgoing.whole ? wholeCrop : crop} />}
      {view && <WallContent view={view} cache={cache} leader={leader} bezel={wall.bezel} crop={view.whole ? wholeCrop : crop} />}
      {wall.travel && <WallTravel wall={wall} now={now} cache={cache} />}
      {identifying && <WallIdentify wall={wall} />}
    </div>
  );
}

/**
 * O que esta TV mostra agora:
 * - ao vivo numa TV: a mídia inteira; ao vivo no wall todo: o pedaço dela;
 * - "uma mídia por TV": a mídia da vez (no rodízio, a que estava na TV anterior);
 * - senão: o item da playlist esticado no setor, ou o pedaço da arte (no rodízio, o pedaço anda).
 */
function pickView({ wall, live, items, tvNow, step, slot }) {
  if (live?.tv) return { key: `live:tv:${live.tv.mediaId}:${live.until}`, item: live.tv, mode: 'full' };
  if (live?.all) {
    const it = live.all;
    return { key: `live:all:${it.mediaId}:${live.until}`, item: it, mode: it.composite ? 'piece' : 'stretch', piece: it.piece, whole: true };
  }
  if (!items.length) return null;
  if (wall.tiles) {
    const idx = ringIndex(slot, step, items.length);
    const it = items[idx];
    return { key: `tile:${step}:${it.key}`, item: it, mode: 'full', slide: Number(wall.rotateSec) > 0 };
  }
  const pos = wallPosition(items, tvNow);
  if (!pos) return null;
  const it = pos.item;
  if (it.composite) {
    const rotating = Number(wall.rotateSec) > 0 && Array.isArray(it.pieces) && it.pieces.length > 1;
    const piece = rotating ? it.pieces[ringIndex(slot, step, it.pieces.length)] : it.piece;
    return { key: `${pos.round}:${pos.index}:${it.key}${rotating ? `:${step}` : ''}`, item: it, mode: 'piece', piece, offset: pos.offset, remaining: pos.remaining, slide: rotating };
  }
  return { key: `${pos.round}:${pos.index}:${it.key}`, item: it, mode: 'stretch', offset: pos.offset, remaining: pos.remaining };
}

function WallContent({ view, cache, leader, bezel, crop, out = false }) {
  const { item: it, key } = view;
  const slide = out ? ' tv-wall-slide-out' : view.slide ? ' tv-wall-slide' : '';
  const media = (fit, startAt = 0) => (
    it.type === 'app' ? <AppItem key={key} item={it} cache={cache} />
      : it.type === 'video' ? <WallVideo key={key} src={cache.src(it)} startAt={startAt} muted={!leader || it.muted !== false} fit={fit} />
        : <img key={key} className={`tv-media fit-${fit}`} src={cache.src(it)} alt="" />
  );
  if (view.mode === 'full') {
    return <div key={key} className={`tv-wall-full${slide}`}>{media(it.fit || 'cover')}</div>;
  }
  if (view.mode === 'piece') {
    // Arte feita para várias TVs: esta TV mostra o pedaço dela (P1, P2…), inteiro.
    const piece = Number.isInteger(view.piece) ? view.piece : -1;
    if (piece < 0) return null;
    const part = it.composite.parts?.[piece];
    return (
      <div key={key} className={`tv-wall-full${slide}`}>
        {part ? <img className="tv-media fit-fill" src={cache.src(part)} alt="" /> : (
          <div className="tv-wall-canvas" style={pieceCrop(it.composite, piece, bezel)}>{media('fill', view.offset || 0)}</div>
        )}
      </div>
    );
  }
  return <div className="tv-wall-canvas" style={crop}>{media(it.fit || 'cover', view.offset || 0)}</div>;
}

/**
 * Passeio: uma imagem atravessa o wall todo. Cada TV desenha o wall inteiro (com as molduras)
 * e mostra o seu recorte; a posição é recalculada a cada quadro pela hora do servidor.
 */
function WallTravel({ wall, now, cache }) {
  const box = useRef(null);
  const img = useRef(null);
  const tr = wall.travel;
  const crop = useMemo(() => wallCrop(wall), [wall.rows, wall.cols, wall.row, wall.col, wall.bezel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let raf = 0;
    let timer = 0;
    const b = (Number(wall.bezel) || 0) / 100;
    const H = wall.rows + (wall.rows - 1) * b;
    const tick = () => {
      const t = now();
      const pos = travelPosition(tr, t, wall.rows);
      const el = img.current;
      const bx = box.current;
      if (!el || !bx) return;
      if (!pos) {
        el.style.visibility = 'hidden';
        const left = tr.everySec * 1000 - (t % (tr.everySec * 1000));
        timer = setTimeout(() => { raf = requestAnimationFrame(tick); }, Math.max(30, left - 30));
        return;
      }
      const cw = bx.clientWidth;
      const ch = bx.clientHeight;
      const tvH = ch / H;
      const h = (tr.size / 100) * tvH;
      el.style.height = `${h}px`;
      const iw = el.offsetWidth || h;
      const seg = Math.min(wall.rows - 1, Math.floor(pos.y * wall.rows));
      const yc = tr.path === 'line' ? ch / 2 : (seg * (1 + b) + 0.5) * tvH;
      const x = pos.x * (cw + iw) - iw;
      el.style.visibility = 'visible';
      el.style.transform = `translate3d(${x}px, ${yc - h / 2}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [tr.mediaId, tr.everySec, tr.sec, tr.path, tr.size, wall.rows, wall.bezel]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tv-wall-canvas tv-wall-travel" style={crop} ref={box}>
      <img ref={img} src={cache.src(tr.item)} alt="" style={{ visibility: 'hidden' }} />
    </div>
  );
}

/** "Identificar TVs" do painel: número grande da TV, para quem está montando saber qual é qual. */
function WallIdentify({ wall }) {
  return (
    <div className="vx-op-identify tv-wall-id" role="status">
      <b>{wall.number ?? '?'}</b>
      <span>{wall.name}{wall.sector?.name ? ` · ${wall.sector.name}` : ''}</span>
      <small>Linha {wall.row + 1}, coluna {wall.col + 1}</small>
    </div>
  );
}

/** Vídeo que começa no segundo em que o wall está (entrou atrasado? pula para o ponto certo). */
function WallVideo({ src, startAt, muted, fit }) {
  const ref = useRef(null);
  const t0 = useRef(Date.now());
  return (
    <video
      ref={ref}
      className={`tv-media fit-${fit}`}
      src={src}
      autoPlay
      muted={muted}
      playsInline
      onLoadedMetadata={(e) => {
        const v = e.currentTarget;
        const at = startAt + (Date.now() - t0.current) / 1000;
        if (at > 0.3 && at < (v.duration || Infinity)) v.currentTime = at;
      }}
    />
  );
}
