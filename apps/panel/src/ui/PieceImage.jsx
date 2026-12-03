import { pieceCrop } from '@vertice/shared';

const srcOf = (m) => (m?.type === 'video' ? m.thumbUrl : m?.url) || m?.thumbUrl || null;

/** Um pedaço de uma arte feita para várias TVs (P1, P2…): recorte do arquivo único ou o arquivo próprio. */
export function PieceImage({ media, composite, piece, mediaById }) {
  if (!media || piece < 0) return null;
  if (composite.parts) {
    const part = mediaById?.get(composite.parts[piece]);
    return part ? <img src={srcOf(part)} alt="" className="vx-piece-img" /> : null;
  }
  return <img src={srcOf(media)} alt="" style={{ position: 'absolute', ...pieceCrop(composite, piece, 0), objectFit: 'fill', maxWidth: 'none' }} />;
}

/** Arte cortada com os números dos pedaços por cima. */
export function CompositePreview({ media, composite, mediaById }) {
  return (
    <div className="vx-comp-preview" style={{ gridTemplateColumns: `repeat(${composite.cols}, 1fr)` }}>
      {Array.from({ length: composite.cols * composite.rows }, (_, p) => (
        <div key={p} className="vx-piece">
          <PieceImage media={media} composite={composite} piece={p} mediaById={mediaById} />
          <span className="vx-piece-tag">P{p + 1}</span>
        </div>
      ))}
    </div>
  );
}
