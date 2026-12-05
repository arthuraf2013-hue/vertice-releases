import { useState } from 'react';
import { APP_PALETTES, APP_FONTS, STYLE_OPTIONS, STYLE_DEFAULTS, normalizeStyle, styleColors, appTheme } from '@vertice/shared';
import { Illustration, ART_NAMES } from '@vertice/shared/apps';
import { Button, Select, Segmented, Toggle } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { ImagePick } from './MoreFields.jsx';

const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));

/**
 * Aparência do aplicativo: as mesmas 33 opções para todos os tipos. Fica em config.style e a TV
 * aplica tudo por cima do desenho do app (paleta, cores, fundo, ilustração, texto, cartões,
 * moldura, espaço, animação e logo).
 */
export function AppStyleFields({ kind, c, set }) {
  const st = normalizeStyle(c.style);
  const raw = c.style || {};
  const put = (patch) => set({ style: { ...raw, ...patch } });
  const [open, setOpen] = useState('cores');
  const colors = styleColors(appTheme(c.theme), raw);
  const changed = Object.keys(raw).some((k) => raw[k] !== STYLE_DEFAULTS[k] && raw[k] !== '' && raw[k] != null);
  const group = (id, icon, title, children) => (
    <div className={`vx-sty-group ${open === id ? 'is-open' : ''}`}>
      <button type="button" className="vx-sty-head" onClick={() => setOpen(open === id ? '' : id)} aria-expanded={open === id}>
        <Icon name={icon} /><b>{title}</b><Icon name="chevronDown" />
      </button>
      {open === id && <div className="vx-sty-body">{children}</div>}
    </div>
  );
  const range = (label, key, min, max, step = 1, unit = '') => (
    <label className="vx-sty-range">
      <span>{label}<b className="vx-num">{st[key]}{unit}</b></span>
      <input type="range" min={min} max={max} step={step} value={st[key]} onChange={(e) => put({ [key]: Number(e.target.value) })} className="vx-range" />
    </label>
  );
  const color = (label, key, fallback) => (
    <label className="vx-sty-color">
      <input type="color" value={st[key] || fallback} onChange={(e) => put({ [key]: e.target.value })} aria-label={label} />
      <span>{label}</span>
      {st[key] && <button type="button" className="vx-link" onClick={() => put({ [key]: '' })}>usar a da paleta</button>}
    </label>
  );

  return (
    <div className="vx-sty">
      <div className="vx-sty-top">
        <span className="vx-label"><Icon name="palette" />Aparência</span>
        {changed && <Button size="sm" variant="ghost" onClick={() => set({ style: {} })}>Voltar ao padrão</Button>}
      </div>
      <div className="vx-sty-palettes" role="radiogroup" aria-label="Paleta de cores">
        {Object.entries(APP_PALETTES).map(([k, p]) => {
          const on = (st.palette || c.theme) === k;
          return (
            <button key={k} type="button" className={`vx-sty-pal ${on ? 'is-on' : ''}`} aria-pressed={on} title={p.label}
              onClick={() => ('theme' in c ? set({ theme: k, style: { ...raw, palette: '' } }) : put({ palette: k }))}>
              <span style={{ background: p.bg }}><i style={{ background: p.accent }} /><i style={{ background: p.fg }} /></span>
              <small>{p.label}</small>
            </button>
          );
        })}
      </div>

      {group('cores', 'palette', 'Cores próprias', (
        <div className="vx-sty-colors">
          {color('Fundo', 'bg', colors.bg)}
          {color('Texto', 'fg', colors.fg)}
          {color('Destaque', 'accent', colors.accent)}
        </div>
      ))}

      {group('fundo', 'image', 'Fundo e textura', (
        <>
          <Segmented value={st.bgMode} onChange={(bgMode) => put({ bgMode })} options={opts(STYLE_OPTIONS.bgMode)} />
          {st.bgMode === 'gradient' && (
            <div className="vx-form-row">
              {color('Segunda cor do degradê', 'bg2', colors.accent)}
              {range('Direção', 'gradAngle', 0, 360, 15, '°')}
            </div>
          )}
          {st.bgMode === 'image' && (
            <>
              <ImagePick label="Imagem de fundo" value={st.bgImageMediaId} onChange={(id) => put({ bgImageMediaId: id })} />
              <div className="vx-form-row">
                {range('Escurecer', 'bgDim', 0, 90, 5, '%')}
                {range('Desfocar', 'bgBlur', 0, 30, 1, 'px')}
              </div>
            </>
          )}
          <div className="vx-form-row">
            <Select label="Textura" value={st.pattern} onChange={(e) => put({ pattern: e.target.value })} options={opts(STYLE_OPTIONS.pattern)} />
            {st.pattern !== 'none' && range('Intensidade da textura', 'patternOpacity', 2, 30, 1, '%')}
          </div>
        </>
      ))}

      {group('ilustracao', 'sparkles', 'Ilustração e brilho', (
        <>
          <div className="vx-form-row">
            <Toggle label="Ilustração no fundo" checked={st.deco} onChange={(deco) => put({ deco })} />
            <Toggle label="Brilho na cor de destaque" checked={st.glow} onChange={(glow) => put({ glow })} />
          </div>
          {st.deco && (
            <>
              <div className="vx-sty-arts">
                {[['', 'Do app'], ...Object.entries(ART_NAMES)].map(([k, label]) => (
                  <button key={k || 'auto'} type="button" className={`vx-sty-art ${st.decoArt === k ? 'is-on' : ''}`} onClick={() => put({ decoArt: k })} title={label} aria-pressed={st.decoArt === k}>
                    <Illustration kind={k || kind} /><small>{label}</small>
                  </button>
                ))}
              </div>
              <div className="vx-form-row">
                <Select label="Posição" value={st.decoPos} onChange={(e) => put({ decoPos: e.target.value })} options={opts(STYLE_OPTIONS.decoPos)} />
                {range('Tamanho', 'decoSize', 20, 100, 2, '%')}
              </div>
              {range('Intensidade', 'decoOpacity', 0, 40, 1, '%')}
            </>
          )}
        </>
      ))}

      {group('texto', 'file', 'Texto', (
        <>
          <Select label="Fonte" value={st.font} onChange={(e) => put({ font: e.target.value })} options={Object.entries(APP_FONTS).map(([value, f]) => ({ value, label: f.label }))} />
          <p className="vx-sty-sample" style={{ fontFamily: APP_FONTS[st.font].display }}>Pão quentinho às 16h</p>
          {range('Tamanho do texto', 'scale', 70, 150, 5, '%')}
          <div className="vx-form-row">
            <Segmented label="Peso" value={st.weight} onChange={(weight) => put({ weight })} options={opts(STYLE_OPTIONS.weight)} />
            <Segmented label="Títulos" value={st.titleCase} onChange={(titleCase) => put({ titleCase })} options={opts(STYLE_OPTIONS.titleCase)} />
          </div>
          <Select label="Alinhamento" value={st.align} onChange={(e) => put({ align: e.target.value })} options={opts(STYLE_OPTIONS.align)} />
        </>
      ))}

      {group('cartoes', 'layers', 'Cartões e moldura', (
        <>
          <Segmented label="Cartões" value={st.card} onChange={(card) => put({ card })} options={opts(STYLE_OPTIONS.card)} />
          <div className="vx-form-row">
            {range('Cantos arredondados', 'radius', 0, 60, 2, 'px')}
            <Select label="Sombra" value={st.shadow} onChange={(e) => put({ shadow: e.target.value })} options={opts(STYLE_OPTIONS.shadow)} />
          </div>
          <div className="vx-form-row">
            <Select label="Moldura" value={st.frame} onChange={(e) => put({ frame: e.target.value })} options={opts(STYLE_OPTIONS.frame)} />
            {st.frame !== 'none' && color('Cor da moldura', 'frameColor', colors.accent)}
          </div>
        </>
      ))}

      {group('mais', 'more', 'Espaço, animação e logo', (
        <>
          <div className="vx-form-row">
            <Segmented label="Espaçamento" value={st.pad} onChange={(pad) => put({ pad })} options={opts(STYLE_OPTIONS.pad)} />
            <Select label="Ao aparecer" value={st.anim} onChange={(e) => put({ anim: e.target.value })} options={opts(STYLE_OPTIONS.anim)} />
          </div>
          <ImagePick label="Logo no canto (opcional)" value={st.logoMediaId} onChange={(id) => put({ logoMediaId: id })} />
          {st.logoMediaId && (
            <div className="vx-form-row">
              <Select label="Canto do logo" value={st.logoPos} onChange={(e) => put({ logoPos: e.target.value })} options={opts(STYLE_OPTIONS.logoPos)} />
              {range('Tamanho do logo', 'logoSize', 5, 30, 1, '%')}
            </div>
          )}
          <Select label="Em zonas estreitas (faixa ou coluna)" value={st.compact} onChange={(e) => put({ compact: e.target.value })} options={opts(STYLE_OPTIONS.compact)} />
        </>
      ))}
    </div>
  );
}
