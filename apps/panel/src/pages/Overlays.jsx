import { useMemo, useState } from 'react';
import {
  OVERLAY_KINDS, OVERLAY_POSITIONS, OVERLAY_GRID, OVERLAY_SIZES, OVERLAY_SPEEDS, OVERLAY_DEFAULTS, OVERLAY_FONTS, OVERLAY_ANIMS,
  OVERLAY_BG, OVERLAY_PRESETS, overlayAllowsBar, normalizeOverlay, overlayHtml, overlayVisible, overlayProblem, overlayLook,
  overlayMessages, targetLabel, formatDateTime,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Card, Loading, EmptyState, useToast, useConfirm, Modal, Input, Select, Toggle, PillGroup, IconButton, StatusBadge, Field, Segmented, Tabs,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Targets, reachCount, WEEKDAY_OPTIONS } from '../ui/Targets.jsx';

const KIND_ICON = { ticker: 'megaphone', text: 'message', logo: 'image', clock: 'clock', qr: 'qr', countdown: 'hourglass' };

/**
 * Sobreposição de tela: letreiro, aviso, logo ou relógio por cima de tudo que a TV mostra, sem mexer
 * na programação. No Android, fica também por cima de outro app aberto pelas tarefas agendadas.
 */
export function Overlays() {
  const { base, companyId, can, units } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const overlays = useCol(`${base}/overlays`, { orderBy: ['name', 'asc'] });
  const media = useCol(`${base}/media`);
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const [edit, setEdit] = useState(null);
  if (!overlays || !media || !groups || !screens) return <Loading />;
  const images = media.filter((m) => m.type === 'image' && m.url);
  const mediaById = new Map(media.map((m) => [m.id, m]));

  const toggle = async (o) => {
    await api.update(`${base}/overlays/${o.id}`, { active: o.active === false, updatedAt: api.NOW });
    await rebuildManifests(companyId);
    toast(o.active === false ? 'Sobreposição ligada. As telas já mostram.' : 'Sobreposição desligada.');
  };
  // Duplicar: a cópia nasce desligada, para ajustar sem mexer nas telas.
  const duplicate = async (o) => {
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = o;
    await api.add(`${base}/overlays`, { ...rest, name: `${o.name} (cópia)`.slice(0, 80), active: false, createdAt: api.NOW, updatedAt: api.NOW });
    toast(`Cópia criada desligada: "${o.name} (cópia)". Ajuste e ligue quando quiser.`);
  };
  const remove = async (o) => {
    if (!(await confirm({ title: `Excluir "${o.name}"?`, message: 'Ela some das telas em segundos.', confirmLabel: 'Excluir', danger: true }))) return;
    await api.remove(`${base}/overlays/${o.id}`);
    await rebuildManifests(companyId);
    toast('Sobreposição excluída.');
  };

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Sobreposição de tela" subtitle="Letreiro, aviso, logo, relógio, QR Code ou contagem por cima do que a TV mostra, do tamanho e no lugar que você escolher, sem mexer nas playlists."
        actions={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit({ ...OVERLAY_DEFAULTS, name: '' })}>Nova sobreposição</Button>} />
      {overlays.length === 0 ? (
        <Card><EmptyState icon="layers" title="Nenhuma sobreposição ainda">
          Use para a promoção do dia correndo embaixo, a logo da rede no canto, o relógio ou um aviso como "Wi-Fi: Loja123". Aparece por cima de qualquer programação, layout ou video wall.
        </EmptyState></Card>
      ) : (
        <div className="vx-layout-list">
          {overlays.map((o) => {
            const n = normalizeOverlay(o);
            const on = n.active && overlayVisible(n, new Date());
            return (
              <div key={o.id} className="vx-card vx-layout-row">
                <OverlayThumb overlay={n} image={mediaById.get(n.mediaId)} />
                <div className="vx-app-row-text">
                  <b>{o.name || OVERLAY_KINDS[n.kind]}</b>
                  <span className="vx-faint">{OVERLAY_KINDS[n.kind]} · {OVERLAY_POSITIONS[n.position]}{overlayLook(n) ? ` · ${overlayLook(n)}` : ''} · {targetLabel(n)} ({reachCount(n, screens)} {reachCount(n, screens) === 1 ? 'tela' : 'telas'}){n.start !== '00:00' || n.end !== '24:00' ? ` · ${n.start} às ${n.end}` : ''}{o.updatedAt ? ` · editado ${formatDateTime(o.updatedAt)}` : ''}</span>
                </div>
                {!n.active ? <StatusBadge status="offline">Desligada</StatusBadge> : on ? <StatusBadge status="online">No ar</StatusBadge> : <StatusBadge status="warning">Fora do horário</StatusBadge>}
                {can('editor') && (
                  <div className="vx-row-actions">
                    <Button size="sm" onClick={() => toggle(o)}>{o.active === false ? 'Ligar' : 'Desligar'}</Button>
                    <Button size="sm" icon="edit" onClick={() => setEdit({ ...o })}>Editar</Button>
                    <IconButton icon="copy" label={`Duplicar ${o.name}`} variant="ghost" onClick={() => duplicate(o)} />
                    <IconButton icon="trash" label={`Excluir ${o.name}`} variant="danger" onClick={() => remove(o)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="vx-help">Por cima de outros apps (TV, YouTube) só no player Android 0.3.9 ou mais novo, com "Sobrepor a outros apps" liberado no aparelho. QR Code, contagem regressiva e as novas opções de aparência precisam do player atualizado. Um alerta de emergência fica sempre por cima da sobreposição.</p>
      {edit && <OverlayEditor value={edit} images={images} mediaById={mediaById} units={units} groups={groups} screens={screens} onClose={() => setEdit(null)}
        onSaved={async () => { await rebuildManifests(companyId); toast('Sobreposição salva. As telas já recebem.'); setEdit(null); }} />}
      {confirmDialog}
    </div>
  );
}

function OverlayThumb({ overlay, image }) {
  const bar = overlay.position === 'top' || overlay.position === 'bottom';
  return (
    <div className={`vx-ov-thumb pos-${overlay.position}`} aria-hidden="true">
      <i style={{ background: overlay.kind === 'logo' || overlay.bgMode === 'none' ? 'transparent' : overlay.bgMode === 'gradient' ? `linear-gradient(90deg, ${overlay.bg}, ${overlay.bg2})` : overlay.bg, ...(overlay.width && !bar ? { width: `${Math.max(20, overlay.width * 0.72)}px` } : {}) }}>
        {overlay.kind === 'logo' && image?.url ? <img src={image.thumbUrl || image.url} alt="" /> : <Icon name={KIND_ICON[overlay.kind]} />}
      </i>
    </div>
  );
}

/** Prévia: o mesmo HTML que vai para a TV, por cima de uma tela de exemplo (horizontal ou vertical). */
export function OverlayPreview({ layers, vertical = false }) {
  const html = useMemo(() => overlayHtml(layers), [layers]);
  return (
    <div className={`vx-ov-preview${vertical ? ' is-vertical' : ''}`}>
      <div className="vx-ov-preview-bg"><span>Sua programação</span></div>
      <iframe title="Prévia da sobreposição" srcDoc={html} sandbox="allow-scripts" />
    </div>
  );
}

/** Cor com amostra e o código (#RRGGBB). */
function Color({ label, value, onChange }) {
  return (
    <label className="vx-ov-color">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      <span><small>{label}</small><b>{value.toUpperCase()}</b></span>
    </label>
  );
}

/** Controle deslizante com o valor ao lado. */
function Range({ label, value, min, max, step = 1, unit = '', onChange, help, zeroLabel }) {
  return (
    <Field label={<span className="vx-ov-range-lbl">{label}<b>{value === 0 && zeroLabel ? zeroLabel : `${value}${unit}`}</b></span>} help={help}>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="vx-range" />
    </Field>
  );
}

/** Grade 3×3 (e as duas faixas) para escolher a posição clicando. */
function PositionPicker({ value, kind, onChange }) {
  const bars = overlayAllowsBar(kind);
  return (
    <div className="vx-ov-pos" role="radiogroup" aria-label="Posição">
      {bars && <button type="button" role="radio" aria-checked={value === 'top'} className={`bar top${value === 'top' ? ' is-on' : ''}`} onClick={() => onChange('top')}>Faixa no alto</button>}
      <div className="grid">
        {OVERLAY_GRID.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={value === p} title={OVERLAY_POSITIONS[p]} aria-label={OVERLAY_POSITIONS[p]} className={value === p ? 'is-on' : ''} onClick={() => onChange(p)}><i /></button>
        ))}
      </div>
      {bars && <button type="button" role="radio" aria-checked={value === 'bottom'} className={`bar bottom${value === 'bottom' ? ' is-on' : ''}`} onClick={() => onChange('bottom')}>Faixa embaixo</button>}
    </div>
  );
}

const CYCLES = [
  { value: '0-0', label: 'O tempo todo' },
  { value: '15-45', label: '15 s a cada 1 min' },
  { value: '30-90', label: '30 s a cada 2 min' },
  { value: '20-280', label: '20 s a cada 5 min' },
  { value: '60-240', label: '1 min a cada 5 min' },
  { value: 'custom', label: 'Personalizado' },
];

function OverlayEditor({ value, images, mediaById, units, groups, screens, onClose, onSaved }) {
  const { base } = useSession();
  // O formulário guarda o que a pessoa digita; a versão normalizada vai para a prévia e para o banco.
  const [f, setF] = useState(() => normalizeOverlay(value));
  const [tab, setTab] = useState('conteudo');
  const [vertical, setVertical] = useState(false);
  const [cycleCustom, setCycleCustom] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const n = useMemo(() => normalizeOverlay(f), [f]);
  const bar = n.position === 'top' || n.position === 'bottom';
  const image = mediaById.get(n.mediaId);
  const multi = n.kind === 'ticker' || n.kind === 'text';
  const hasText = n.kind !== 'logo';
  // Na prévia a camada aparece mesmo fora do horário e sem o ciclo.
  const preview = useMemo(() => [{ ...n, days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00', validFrom: '', validTo: '', cycleOn: 0, cycleOff: 0, ...(image ? { image: { url: image.url } } : {}) }]
    .filter((o) => !overlayProblem(o)), [n, image]);
  const cycleVal = cycleCustom ? 'custom' : (CYCLES.find((c) => c.value === `${n.cycleOn}-${n.cycleOff}`)?.value || (n.cycleOn ? 'custom' : '0-0'));
  const presets = OVERLAY_PRESETS.filter((p) => p.kinds.includes(n.kind));

  const changeKind = (kind) => {
    const next = { kind };
    if (!overlayAllowsBar(kind) && (f.position === 'top' || f.position === 'bottom')) {
      next.position = f.position === 'top' ? 'tr' : 'br';
      next.margin = 36; next.shadow = true; next.width = 0; // de faixa para caixa: afasta da borda
    }
    if (kind === 'logo') next.bgMode = 'none';
    else if (f.kind === 'logo' && f.bgMode === 'none') next.bgMode = 'solid';
    set(next);
  };
  const changePosition = (position) => {
    const was = f.position === 'top' || f.position === 'bottom';
    const now = position === 'top' || position === 'bottom';
    const next = { position };
    // Ao trocar faixa ↔ caixa, ajusta margem e sombra para o padrão do novo formato.
    if (was !== now) { next.margin = now ? 0 : 36; next.shadow = !now; if (!now && f.kind === 'ticker' && !f.width) next.width = 36; }
    set(next);
  };

  const save = async () => {
    if (!n.name.trim()) { setTab('conteudo'); return setError('Dê um nome para a sobreposição.'); }
    const prob = overlayProblem(n);
    if (prob) { setTab('conteudo'); return setError(prob); }
    if (!n.days.length) { setTab('quando'); return setError('Escolha pelo menos um dia.'); }
    if (!n.allScreens && !n.unitIds.length && !n.groupIds.length && !n.screenIds.length) { setTab('quando'); return setError('Escolha onde ela aparece.'); }
    if (n.cycleOn && !n.cycleOff) { setTab('quando'); return setError('No "aparecer de tempos em tempos", diga também quanto tempo ela fica escondida.'); }
    setBusy(true);
    try {
      const { id, ...data } = n;
      if (value.id) await api.update(`${base}/overlays/${value.id}`, { ...data, updatedAt: api.NOW });
      else await api.add(`${base}/overlays`, { ...data, createdAt: api.NOW, updatedAt: api.NOW });
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const TABS = [{ id: 'conteudo', label: 'Conteúdo' }, { id: 'posicao', label: 'Posição e tamanho' }, { id: 'aparencia', label: 'Aparência' }, { id: 'quando', label: 'Quando e onde' }];
  return (
    <Modal open onClose={onClose} width={1040} icon="layers" title={value.id ? 'Editar sobreposição' : 'Nova sobreposição'}
      subtitle="Fica por cima de qualquer programação, do tamanho e no lugar que você escolher; some sozinha fora do horário."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="vx-ov-editor">
        <div className="vx-form">
          <Tabs tabs={TABS} value={tab} onChange={setTab} />

          {tab === 'conteudo' && (
            <>
              <Input label="Nome" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Promoção da semana" />
              <Field label="Tipo">
                <div className="vx-ov-kinds">
                  {Object.entries(OVERLAY_KINDS).map(([k, l]) => (
                    <button key={k} type="button" className={n.kind === k ? 'is-on' : ''} aria-pressed={n.kind === k} onClick={() => changeKind(k)}><Icon name={KIND_ICON[k]} />{l}</button>
                  ))}
                </div>
              </Field>
              {multi && (
                <Field label={n.kind === 'ticker' ? 'Mensagens (uma por linha)' : 'Mensagens (uma por linha; mais de uma vai alternando)'}>
                  {(id) => (
                    <textarea id={id} className="vx-input vx-textarea" rows={4} value={f.text} maxLength={n.kind === 'ticker' ? 600 : 400} onChange={(e) => set({ text: e.target.value })}
                      placeholder={n.kind === 'ticker' ? 'Pão francês R$ 14,90 o quilo\nPeça pelo WhatsApp (81) 99999-0000' : 'Wi-Fi: Loja123\nSiga @boamassa no Instagram'} />
                  )}
                </Field>
              )}
              {n.kind === 'ticker' && (
                <div className="vx-form-row">
                  <Select label="Velocidade" value={n.speed} onChange={(e) => set({ speed: e.target.value })} options={Object.entries(OVERLAY_SPEEDS).map(([v, l]) => ({ value: v, label: l }))} />
                  <Select label="Sentido" value={n.direction} onChange={(e) => set({ direction: e.target.value })} options={[{ value: 'left', label: 'Para a esquerda ←' }, { value: 'right', label: 'Para a direita →' }]} />
                  <Select label="Separador" value={n.separator} onChange={(e) => set({ separator: e.target.value })} options={['•', '|', '★', '◆', '—', '✦', ' '].map((v) => ({ value: v, label: v === ' ' ? 'Só espaço' : v }))} />
                </div>
              )}
              {n.kind === 'text' && overlayMessages(n.text).length > 1 && (
                <Range label="Trocar a mensagem a cada" value={n.rotateSec} min={3} max={60} unit=" s" onChange={(rotateSec) => set({ rotateSec })} />
              )}
              {multi && (
                <div className="vx-form-row">
                  <Input label="Etiqueta (opcional)" value={f.label} maxLength={24} placeholder="Ex.: OFERTA, AO VIVO, NOVIDADE" onChange={(e) => set({ label: e.target.value })} />
                  {n.label && <Field label="Cores da etiqueta"><div className="vx-ov-colors"><Color label="Fundo" value={n.labelBg} onChange={(labelBg) => set({ labelBg })} /><Color label="Texto" value={n.labelFg} onChange={(labelFg) => set({ labelFg })} /></div></Field>}
                </div>
              )}
              {n.kind === 'logo' && (
                <Select label="Imagem" value={n.mediaId} onChange={(e) => set({ mediaId: e.target.value })}
                  options={[{ value: '', label: images.length ? 'Escolha a imagem' : 'Envie a logo em Mídias (PNG com fundo transparente)' }, ...images.map((m) => ({ value: m.id, label: m.name }))]} />
              )}
              {n.kind === 'clock' && (
                <div className="vx-ov-toggles">
                  <Toggle label="24 horas" checked={n.clock24} onChange={(clock24) => set({ clock24 })} />
                  <Toggle label="Mostrar a data" checked={n.showDate} onChange={(showDate) => set({ showDate })} />
                  <Toggle label="Mostrar os segundos" checked={n.showSeconds} onChange={(showSeconds) => set({ showSeconds })} />
                </div>
              )}
              {n.kind === 'qr' && (
                <>
                  <Input label="Link ou texto do QR Code" value={f.qrText} maxLength={300} placeholder="https://instagram.com/sualoja" onChange={(e) => set({ qrText: e.target.value })} />
                  <Input label="Legenda (opcional)" value={f.text} maxLength={120} placeholder="Aponte a câmera e siga a gente" onChange={(e) => set({ text: e.target.value })} />
                </>
              )}
              {n.kind === 'countdown' && (
                <>
                  <div className="vx-form-row">
                    <Input label="Até" type="datetime-local" value={f.until} onChange={(e) => set({ until: e.target.value })} />
                    <Input label="Texto em cima (opcional)" value={f.text} maxLength={120} placeholder="Black Friday começa em" onChange={(e) => set({ text: e.target.value })} />
                  </div>
                  <Input label="Quando chegar a hora, mostrar" value={f.endText} maxLength={60} placeholder="Começou!" onChange={(e) => set({ endText: e.target.value })} help="Para sumir quando acabar, use a data de término em Quando e onde." />
                </>
              )}
              {presets.length > 0 && (
                <Field label="Modelos prontos" help="Aplicam a aparência e a posição; o texto fica.">
                  <div className="vx-ov-presets">
                    {presets.map((p) => <button key={p.id} type="button" onClick={() => set(p.set)}>{p.label}</button>)}
                  </div>
                </Field>
              )}
            </>
          )}

          {tab === 'posicao' && (
            <>
              <Field label="Onde fica na tela">
                <PositionPicker value={n.position} kind={n.kind} onChange={changePosition} />
              </Field>
              <p className="vx-help">{OVERLAY_POSITIONS[n.position]}. {bar ? 'A faixa ocupa a largura toda (menos a distância da borda).' : 'A caixa fica do tamanho do conteúdo, ou da largura que você escolher.'}</p>
              <Field label="Tamanho do texto e dos elementos">
                <Segmented value={n.size} onChange={(size) => set({ size })} options={Object.entries(OVERLAY_SIZES).map(([v, l]) => ({ value: v, label: l }))} />
              </Field>
              {!bar && (
                <Range label="Largura" value={n.width} min={0} max={100} step={2} unit="% da tela" zeroLabel="Automática" onChange={(width) => set({ width })}
                  help={n.kind === 'ticker' ? 'O letreiro corre só dentro da caixa. Automática = cerca de um terço da tela.' : 'Automática = do tamanho do conteúdo.'} />
              )}
              <Range label="Distância da borda" value={n.margin} min={0} max={200} step={4} unit=" px" onChange={(margin) => set({ margin })}
                help={bar ? 'Com distância, a faixa vira uma barra flutuante, sem encostar nas bordas.' : 'Em pixels de uma tela Full HD.'} />
            </>
          )}

          {tab === 'aparencia' && (
            <>
              {hasText && (
                <>
                  <Field label="Fundo"><Segmented value={n.bgMode} onChange={(bgMode) => set({ bgMode })} options={Object.entries(OVERLAY_BG).map(([v, l]) => ({ value: v, label: l }))} /></Field>
                  <div className="vx-ov-colors">
                    {n.bgMode !== 'none' && <Color label={n.bgMode === 'gradient' ? 'Fundo (início)' : 'Fundo'} value={n.bg} onChange={(bg) => set({ bg })} />}
                    {n.bgMode === 'gradient' && <Color label="Fundo (fim)" value={n.bg2} onChange={(bg2) => set({ bg2 })} />}
                    <Color label="Texto" value={n.fg} onChange={(fg) => set({ fg })} />
                  </div>
                  {n.bgMode !== 'none' && <Range label="Fundo visível" value={n.bgAlpha} min={0} max={100} step={5} unit="%" onChange={(bgAlpha) => set({ bgAlpha })} help="Menos de 100% deixa ver o conteúdo por trás do fundo, com o texto nítido." />}
                </>
              )}
              {n.kind === 'logo' && (
                <Field label="Fundo atrás da logo"><Segmented value={n.bgMode} onChange={(bgMode) => set({ bgMode })} options={[{ value: 'none', label: 'Sem fundo' }, { value: 'solid', label: 'Caixa de cor' }]} /></Field>
              )}
              {n.kind === 'logo' && n.bgMode === 'solid' && <div className="vx-ov-colors"><Color label="Cor da caixa" value={n.bg} onChange={(bg) => set({ bg })} /></div>}
              <Range label="Opacidade geral" value={n.opacity} min={20} max={100} step={5} unit="%" onChange={(opacity) => set({ opacity })} />
              {hasText && (
                <div className="vx-form-row">
                  <Select label="Letra" value={n.font} onChange={(e) => set({ font: e.target.value })} options={Object.entries(OVERLAY_FONTS).map(([v, l]) => ({ value: v, label: l }))} />
                  {(n.kind === 'text') && <Select label="Alinhamento" value={n.align} onChange={(e) => set({ align: e.target.value })} options={[{ value: 'left', label: 'À esquerda' }, { value: 'center', label: 'Centro' }, { value: 'right', label: 'À direita' }]} />}
                </div>
              )}
              {hasText && (
                <div className="vx-ov-toggles">
                  <Toggle label="Negrito" checked={n.bold} onChange={(bold) => set({ bold })} />
                  <Toggle label="LETRAS MAIÚSCULAS" checked={n.upper} onChange={(upper) => set({ upper })} />
                </div>
              )}
              <div className="vx-form-row">
                <Range label="Cantos arredondados" value={n.radius} min={0} max={80} step={2} unit=" px" onChange={(radius) => set({ radius })} help={bar && !n.margin ? 'Na faixa encostada na borda, os cantos ficam retos.' : undefined} />
                <Range label="Borda" value={n.borderWidth} min={0} max={12} unit=" px" zeroLabel="Sem borda" onChange={(borderWidth) => set({ borderWidth })} />
              </div>
              {n.borderWidth > 0 && <div className="vx-ov-colors"><Color label="Cor da borda" value={n.borderColor} onChange={(borderColor) => set({ borderColor })} /></div>}
              <div className="vx-ov-toggles">
                <Toggle label="Sombra" checked={n.shadow} onChange={(shadow) => set({ shadow })} />
                <Toggle label="Pulsar para chamar a atenção" checked={n.pulse} onChange={(pulse) => set({ pulse })} />
              </div>
              <Select label="Ao aparecer" value={n.anim} onChange={(e) => set({ anim: e.target.value })} options={Object.entries(OVERLAY_ANIMS).map(([v, l]) => ({ value: v, label: l }))} />
            </>
          )}

          {tab === 'quando' && (
            <>
              <PillGroup label="Dias" value={n.days} onChange={(days) => set({ days })} options={WEEKDAY_OPTIONS} />
              <div className="vx-form-row">
                <Input label="Das" type="time" value={n.start} onChange={(e) => set({ start: e.target.value })} />
                <Input label="Até" type="time" value={n.end === '24:00' ? '23:59' : n.end} onChange={(e) => set({ end: e.target.value === '23:59' ? '24:00' : e.target.value })} help="Pode virar a meia-noite (ex.: 22:00 às 02:00)." />
              </div>
              <div className="vx-form-row">
                <Input label="Começa em (opcional)" type="date" value={n.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
                <Input label="Termina em (opcional)" type="date" value={n.validTo} onChange={(e) => set({ validTo: e.target.value })} />
              </div>
              <Select label="Aparecer de tempos em tempos" value={cycleVal}
                onChange={(e) => { const v = e.target.value; if (v === 'custom') { setCycleCustom(true); if (!n.cycleOn) set({ cycleOn: 20, cycleOff: 100 }); } else { setCycleCustom(false); const [on, off] = v.split('-').map(Number); set({ cycleOn: on, cycleOff: off }); } }}
                options={CYCLES} help="Para não ficar o tempo todo por cima do conteúdo: aparece, some e volta. Todas as telas mostram ao mesmo tempo." />
              {cycleVal === 'custom' && (
                <div className="vx-form-row">
                  <Input label="Fica visível (segundos)" type="number" min={1} max={3600} value={f.cycleOn} onChange={(e) => set({ cycleOn: Number(e.target.value) })} />
                  <Input label="Fica escondida (segundos)" type="number" min={1} max={3600} value={f.cycleOff} onChange={(e) => set({ cycleOff: Number(e.target.value) })} />
                </div>
              )}
              <Field label="Onde aparece">
                <Targets value={n} onChange={(t) => set(t)} units={units} groups={groups} screens={screens} />
              </Field>
              <Toggle label="Também por cima de outros apps" help="Quando uma tarefa agendada abre a TV ou um app (Android)." checked={n.otherApps} onChange={(otherApps) => set({ otherApps })} />
            </>
          )}
          {error && <div className="vx-alert vx-alert-offline"><Icon name="alert" />{error}</div>}
        </div>
        <div className="vx-ov-side">
          <div className="vx-ov-side-head">
            <span className="vx-label">Prévia</span>
            <Segmented value={vertical ? 'v' : 'h'} onChange={(v) => setVertical(v === 'v')} options={[{ value: 'h', label: 'TV deitada' }, { value: 'v', label: 'Em pé' }]} />
          </div>
          <OverlayPreview layers={preview} vertical={vertical} />
          {!preview.length && <p className="vx-help vx-warn-text">{overlayProblem(n)}</p>}
          <p className="vx-help">É o mesmo desenho que vai para a TV.{n.cycleOn && n.cycleOff ? ` Na TV, aparece ${n.cycleOn} s e some ${n.cycleOff} s.` : ''}</p>
        </div>
      </div>
    </Modal>
  );
}
