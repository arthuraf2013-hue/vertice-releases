import { LayoutGrid } from '@vertice/shared/apps';
import { PreviewApp } from './TvPreview.jsx';
import { Icon } from './Icon.jsx';

/**
 * Um item da programação desenhado como sai na TV: orientação da tela, preenchimento (da mídia,
 * do ajuste nesta tela ou o padrão da tela), tamanho e posição ajustados, fundo desfocado e,
 * com layout, dentro da área principal (as outras zonas aparecem paradas, só para dar a noção).
 *
 * @param {{ item: object, manifest: object, portrait: boolean, playing?: boolean, poster?: string|null }} p
 */
export function ItemOnTv({ item, manifest, portrait, playing = false, poster = null }) {
  const main = <ItemMedia item={item} defaultFit={manifest?.screen?.display?.fit} playing={playing} poster={poster} />;
  const layout = manifest?.layout;
  return (
    <div className={`vx-tv vx-ontv ${portrait ? 'is-portrait' : ''}`}>
      <div className="vx-tv-in">
        {layout
          ? <LayoutGrid layout={layout} logoSrc={layout.bar?.logo?.url || null} main={main} zone={(z) => <ZoneStill items={layout.zones?.[z]} />} />
          : main}
      </div>
    </div>
  );
}

/** A mídia em si, com as mesmas regras do player (Playback.jsx). */
export function ItemMedia({ item, defaultFit, playing, poster }) {
  if (!item) return <div className="vx-tv-empty">Nada programado</div>;
  if (item.type === 'app') return item.app ? <PreviewApp app={item.app} /> : <div className="vx-tv-empty">Aplicativo</div>;
  const fit = item.fit || defaultFit || 'cover';
  const a = item.adjust;
  const style = {
    objectFit: fit === 'blur' ? 'contain' : fit,
    ...(a ? { transform: `translate(${a.offsetX}%, ${a.offsetY}%) scale(${a.zoom / 100})` } : {}),
  };
  if (item.type === 'video') {
    return (
      <div className="vx-ontv-wrap">
        <video className="vx-ontv-media" style={{ ...style, objectFit: fit === 'blur' ? 'contain' : fit }} src={`${item.url}#t=0.5`}
          poster={poster || undefined} muted playsInline loop preload="metadata" autoPlay={playing} />
        <span className="vx-ontv-tag"><Icon name="play" />Vídeo</span>
      </div>
    );
  }
  return (
    <div className="vx-ontv-wrap">
      {fit === 'blur' && <img className="vx-ontv-media vx-ontv-bg" src={item.url} alt="" aria-hidden />}
      <img className="vx-ontv-media" style={style} src={item.url} alt="" loading="lazy" />
    </div>
  );
}

/** Zona do layout parada: a primeira imagem dela, ou só o nome do conteúdo. */
function ZoneStill({ items }) {
  const it = (items || []).find((x) => x.type === 'image') || (items || [])[0];
  if (!it) return <div className="vx-ontv-zone" />;
  if (it.type === 'image') return <img className="vx-ontv-media vx-ontv-dim" src={it.url} alt="" loading="lazy" />;
  return <div className="vx-ontv-zone"><Icon name={it.type === 'video' ? 'video' : 'apps'} /></div>;
}
