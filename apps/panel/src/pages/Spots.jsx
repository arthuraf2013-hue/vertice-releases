// Spots de voz: a própria TV lê o recado com a voz do aparelho, de tempos em tempos, por cima da
// rádio de fundo (que abaixa enquanto fala). Sem API paga e sem arquivo de áudio.
import { useState } from 'react';
import { SPOT_SPEEDS, SPOT_RATE, normalizeSpot } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { PageHeader, Button, Card, Loading, EmptyState, Modal, Input, Select, Toggle, PillGroup, IconButton, useToast, useConfirm } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Targets, reachCount, WEEKDAY_OPTIONS } from '../ui/Targets.jsx';

const IDEIAS = [
  'Bem-vindo à Padaria Boa Massa! Hoje tem pão quentinho saindo a cada meia hora.',
  'Aproveite: na compra de dois cafés, o terceiro sai pela metade do preço. Peça no balcão.',
  'Atenção, clientes: a loja fecha às vinte horas. Obrigado pela preferência!',
];
/** Fala no navegador, com a voz em português do computador (a TV usa a voz dela). */
function falar(text, speed, onEnd) {
  const s = window.speechSynthesis;
  if (!s) return false;
  s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  u.rate = SPOT_RATE[speed] || 0.95;
  const v = s.getVoices().find((x) => /^pt(-|_)BR/i.test(x.lang));
  if (v) u.voice = v;
  u.onend = onEnd; u.onerror = onEnd;
  s.speak(u);
  return true;
}
const dias = (d) => (d.length === 7 ? 'todos os dias' : d.map((x) => WEEKDAY_OPTIONS[x].label).join(', '));

export function Spots() {
  const { base, companyId, can } = useSession();
  const spots = useCol(`${base}/voiceSpots`, { orderBy: ['name', 'asc'] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const groups = useCol(`${base}/groups`, { orderBy: ['name', 'asc'] });
  const units = useCol(`${base}/units`, { orderBy: ['name', 'asc'] });
  const [edit, setEdit] = useState(null);
  const [playing, setPlaying] = useState('');
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  if (!spots || !screens || !groups || !units) return <Loading />;

  const ouvir = (s) => {
    if (playing === s.id) { window.speechSynthesis?.cancel(); setPlaying(''); return; }
    if (falar(s.text, s.speed, () => setPlaying(''))) setPlaying(s.id);
    else toast('Este navegador não tem voz para ouvir a prévia.', 'offline');
  };
  const toggle = async (s) => {
    await api.update(`${base}/voiceSpots/${s.id}`, { active: s.active === false, updatedAt: api.NOW });
    await rebuildManifests(companyId);
  };
  const remove = async (s) => {
    if (!(await confirm({ title: `Excluir o spot "${s.name}"?`, danger: true, confirmLabel: 'Excluir', message: 'Ele para de tocar nas TVs.' }))) return;
    await api.remove(`${base}/voiceSpots/${s.id}`);
    await rebuildManifests(companyId);
    toast('Spot excluído.');
  };

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Spots de voz" subtitle="Escreva o recado: a TV lê em voz alta de tempos em tempos, com a voz do próprio aparelho."
        actions={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit({ name: '', text: '', speed: 'normal', chime: true, everyMin: 30, days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '20:00', allScreens: true, unitIds: [], groupIds: [], screenIds: [] })}>Novo spot</Button>} />
      {spots.length ? (
        <div className="vx-spots">
          {spots.map((s) => {
            const n = normalizeSpot(s);
            return (
              <Card key={s.id} className={`vx-spot ${s.active === false ? 'is-off' : ''}`}>
                <div className="vx-spot-top">
                  <button type="button" className={`vx-spot-play ${playing === s.id ? 'is-on' : ''}`} onClick={() => ouvir(s)} aria-label={playing === s.id ? 'Parar' : 'Ouvir'}>
                    <Icon name={playing === s.id ? 'pause' : 'play'} />
                  </button>
                  <div className="vx-spot-info">
                    <b>{s.name}</b>
                    <span className="vx-faint">{n.chime ? 'Com aviso sonoro · ' : ''}a cada {n.everyMin} min · {dias(n.days)}, {n.start}–{n.end} · {reachCount(s, screens)} {reachCount(s, screens) === 1 ? 'tela' : 'telas'}</span>
                  </div>
                  {can('editor') && (
                    <div className="vx-row-actions">
                      <Toggle label="" aria-label="Ligado" checked={s.active !== false} onChange={() => toggle(s)} />
                      <Button size="sm" icon="edit" onClick={() => setEdit({ ...s })}>Editar</Button>
                      <IconButton icon="trash" label="Excluir" variant="danger" onClick={() => remove(s)} />
                    </div>
                  )}
                </div>
                <p className="vx-spot-text">“{s.text}”</p>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="volume" title="Nenhum spot ainda"
          action={can('editor') && <Button variant="primary" icon="plus" onClick={() => setEdit({ name: '', text: IDEIAS[0], speed: 'normal', chime: true, everyMin: 30, days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '20:00', allScreens: true, unitIds: [], groupIds: [], screenIds: [] })}>Criar o primeiro</Button>}>
          Recados falados no som da loja: promoções, horários, boas-vindas. A TV lê o texto com a voz dela, por cima da rádio de fundo, que abaixa enquanto fala.
        </EmptyState>
      )}
      <p className="vx-help">A TV precisa estar com o som ligado e com a voz em português instalada (Android: Configurações › Idioma › Saída de texto para fala). Os spots tocam dentro do horário de funcionamento, um de cada vez.</p>
      {edit && <SpotEditor value={edit} onClose={() => setEdit(null)} screens={screens} groups={groups} units={units}
        onSaved={(msg) => { setEdit(null); toast(msg); }} />}
      {confirmDialog}
    </div>
  );
}

function SpotEditor({ value, onClose, onSaved, screens, groups, units }) {
  const { base, companyId } = useSession();
  const [f, setF] = useState(value);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [falando, setFalando] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));

  const ouvir = () => {
    if (falando) { window.speechSynthesis?.cancel(); setFalando(false); return; }
    if (falar(f.text.trim(), f.speed, () => setFalando(false))) setFalando(true);
  };
  const salvar = async () => {
    setErr('');
    if (f.text.trim().length < 3) { setErr('Escreva o texto do spot.'); return; }
    if (!f.days.length || f.start >= f.end) { setErr('Escolha os dias e um horário de início antes do fim.'); return; }
    setBusy(true);
    try {
      const n = normalizeSpot(f);
      const data = {
        name: (f.name.trim() || f.text.trim().slice(0, 40)), ...n, active: f.active !== false,
        allScreens: f.allScreens !== false, unitIds: f.unitIds || [], groupIds: f.groupIds || [], screenIds: f.screenIds || [], updatedAt: api.NOW,
      };
      if (f.id) await api.update(`${base}/voiceSpots/${f.id}`, data);
      else await api.add(`${base}/voiceSpots`, { ...data, createdAt: api.NOW });
      await rebuildManifests(companyId);
      onSaved(f.id ? 'Spot salvo. As TVs recebem em segundos.' : 'Spot criado. Ele começa a tocar no próximo intervalo.');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} width={860} icon="volume" title={f.id ? 'Editar spot' : 'Novo spot de voz'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={salvar}>Salvar spot</Button></>}>
      <div className="vx-form">
        <Input label="Nome" value={f.name} maxLength={60} placeholder="Ex.: Promoção do café" onChange={(e) => set({ name: e.target.value })} />
        <label className="vx-field">
          <span className="vx-label">Texto falado ({f.text.length}/400)</span>
          <textarea className="vx-input vx-textarea" rows={3} maxLength={400} value={f.text} onChange={(e) => set({ text: e.target.value })} />
          <span className="vx-help">Escreva como se fala: números e horários por extenso soam melhor ("vinte horas", "dois reais e noventa").</span>
        </label>
        {!f.text && <div className="vx-chips">{IDEIAS.map((t) => <button key={t} type="button" className="vx-chip-btn" onClick={() => set({ text: t })}>{t.slice(0, 48)}…</button>)}</div>}
        <div className="vx-form-row">
          <Select label="Velocidade" value={f.speed || 'normal'} onChange={(e) => set({ speed: e.target.value })} options={Object.entries(SPOT_SPEEDS).map(([value, label]) => ({ value, label }))} />
          <div className="vx-field">
            <span className="vx-label">Prévia</span>
            <Button icon={falando ? 'pause' : 'play'} disabled={f.text.trim().length < 3} onClick={ouvir}>{falando ? 'Parar' : 'Ouvir aqui'}</Button>
          </div>
        </div>
        <Toggle label="Aviso sonoro antes (plim-plom)" checked={f.chime !== false} onChange={(chime) => set({ chime })} />
        <div className="vx-form-row">
          <Select label="Toca a cada" value={String(f.everyMin)} onChange={(e) => set({ everyMin: Number(e.target.value) })} options={[5, 10, 15, 20, 30, 45, 60, 90, 120, 180].map((m) => ({ value: String(m), label: m < 60 ? `${m} minutos` : `${m / 60} ${m === 60 ? 'hora' : 'horas'}` }))} />
          <Input label="Das" type="time" value={f.start} onChange={(e) => set({ start: e.target.value })} />
          <Input label="Até as" type="time" value={f.end === '24:00' ? '23:59' : f.end} onChange={(e) => set({ end: e.target.value })} />
        </div>
        <PillGroup label="Dias" value={f.days} onChange={(days) => set({ days: days.map(Number).sort() })} options={WEEKDAY_OPTIONS} />
        <h4 className="vx-dm-sub">Onde toca</h4>
        <Targets value={f} onChange={(t) => set(t)} units={units} groups={groups} screens={screens} />
        <p className="vx-help">A prévia usa a voz do seu computador; na TV, a voz é a do aparelho (o tom pode mudar um pouco).</p>
        {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
      </div>
    </Modal>
  );
}
