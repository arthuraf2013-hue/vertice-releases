import { useMemo, useState } from 'react';
import { APP_KINDS } from '@vertice/shared';
import { MediaThumb } from './kit.jsx';
import { Icon } from './Icon.jsx';

const FILTROS = [
  { value: 'all', label: 'Tudo' },
  { value: 'app', label: 'Aplicativos', icon: 'apps' },
  { value: 'image', label: 'Imagens', icon: 'image' },
  { value: 'video', label: 'Vídeos', icon: 'video' },
];

/**
 * Biblioteca para montar a playlist: mídias e aplicativos juntos (uma playlist pode misturar os dois),
 * com busca e filtro. Clique adiciona.
 */
export function LibraryPicker({ media = [], onPick, added = [], onEditApp = null }) {
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('all');
  const conta = useMemo(() => ({
    all: media.length,
    app: media.filter((m) => m.type === 'app').length,
    image: media.filter((m) => m.type === 'image').length,
    video: media.filter((m) => m.type === 'video').length,
  }), [media]);
  const termo = q.trim().toLowerCase();
  const lista = media.filter((m) => (tipo === 'all' || m.type === tipo)
    && (!termo || `${m.name} ${m.type === 'app' ? APP_KINDS[m.app?.kind]?.label || '' : ''}`.toLowerCase().includes(termo)));
  return (
    <div className="vx-lib">
      <div className="vx-search"><Icon name="search" /><input className="vx-input" placeholder="Buscar mídias e aplicativos" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="vx-seg vx-lib-filter" role="radiogroup">
        {FILTROS.filter((f) => f.value === 'all' || conta[f.value]).map((f) => (
          <button key={f.value} type="button" role="radio" aria-checked={tipo === f.value} className={`vx-seg-item ${tipo === f.value ? 'is-on' : ''}`} onClick={() => setTipo(f.value)}>
            {f.icon && <Icon name={f.icon} />}{f.label} <small className="vx-faint">{conta[f.value]}</small>
          </button>
        ))}
      </div>
      <div className="vx-pl-picker-grid" data-guide="playlist-pick">
        {lista.map((m) => (
          <button key={m.id} type="button" className={`vx-pl-pick ${added.includes(m.id) ? 'is-added' : ''}`} onClick={() => onPick(m)} title={`Adicionar ${m.name}`}>
            <MediaThumb media={m} />
            <span>{m.name}</span>
            <span className="vx-pl-pick-add"><Icon name="plus" /></span>
            {added.includes(m.id) && <span className="vx-pl-pick-in"><Icon name="check" /></span>}
            {onEditApp && m.type === 'app' && (
              <span role="button" tabIndex={0} className="vx-pl-pick-edit" title={`Personalizar ${m.name}`}
                onClick={(e) => { e.stopPropagation(); onEditApp(m); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onEditApp(m); } }}>
                <Icon name="edit" />Personalizar
              </span>
            )}
          </button>
        ))}
        {!lista.length && <p className="vx-help">{media.length ? 'Nada encontrado.' : 'Envie mídias em Mídias ou crie um aplicativo em Aplicativos.'}</p>}
      </div>
    </div>
  );
}
