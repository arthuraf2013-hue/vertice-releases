// Campos do editor dos aplicativos do catálogo ampliado (loterias, quiz, cinema, agro, aniversariante,
// aulas, fitness, sala, pesquisa, Power BI, HTML e rádio).
import { useEffect, useState } from 'react';
import { useSoundtrack } from '../ui/Soundtrack.jsx';
import {
  LOTTERY_GAMES, AGRO_PRODUCTS, TRIBUTE_TEMPLATES, FITNESS_BACKS, parseQuiz, parseClasses, powerBiUrl, powerBiPages,
  audioKind, isInsecureAudio, safeHttpUrl, youtubeId, youtubePlaylistId, youtubeChannelId, CLOCK_DATE_FORMATS, WEEK_KEYS,
  SAFETY_TEMPLATES, HIGHLIGHT_TEMPLATES, safetyDays, safetyRecord, highlightPeriod,
  MURAL_TEMPLATES, NOTICE_CATEGORIES, MURAL_LIMITS, blankNotice, activeNotices,
  spotifyLink, spotifyOembedUrl, SPOTIFY_TYPES, MUSICVOTE_MODES, MUSICVOTE_LIMITS, musicTracks, liveQuestions, bankLines, LIVEQUIZ_TIMES, LIVEQUIZ_CHOICES, quizImageKey,
} from '@vertice/shared';
import { AppView } from '@vertice/shared/apps';
import { Button, Input, Select, Toggle, Segmented, PillGroup, Modal, MediaThumb } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { uploadMedia, mediaProblem } from '../data/mediaUpload.js';

const opt = (list, fmt = String) => list.map((n) => ({ value: String(n), label: fmt(n) }));
const secs = (list) => opt(list, (n) => `${n} segundos`);

/** Foto da biblioteca de Mídias (a TV baixa junto e mostra sem internet). */
export function PhotoField({ c, set, label = 'Foto', help }) {
  const { base } = useSession();
  const images = useCol(base ? `${base}/media` : null, { where: [['type', '==', 'image']] }) || [];
  const [picking, setPicking] = useState(false);
  const img = images.find((m) => m.id === c.imageMediaId);
  return (
    <div className="vx-field">
      <span className="vx-label">{label}</span>
      <div className="vx-studio-photo">
        {img?.url ? <img src={img.url} alt="" /> : <span className="vx-faint">Sem foto</span>}
        <Button size="sm" icon="image" onClick={() => setPicking(true)}>{c.imageMediaId ? 'Trocar' : 'Escolher da biblioteca'}</Button>
        {c.imageMediaId && <Button size="sm" variant="ghost" onClick={() => set({ imageMediaId: '' })}>Tirar</Button>}
      </div>
      {help && <span className="vx-help">{help}</span>}
      {picking && (
        <Modal open onClose={() => setPicking(false)} width={860} icon="image" title="Escolher foto" subtitle="Imagens enviadas em Mídias.">
          {images.length ? (
            <div className="vx-adv-picker">
              {images.map((m) => (
                <button key={m.id} type="button" className={`vx-adv-pick ${c.imageMediaId === m.id ? 'is-on' : ''}`} onClick={() => { set({ imageMediaId: m.id }); setPicking(false); }}>
                  <MediaThumb media={m} />
                  <span className="vx-ellipsis">{m.name}</span>
                </button>
              ))}
            </div>
          ) : <p className="vx-muted">Nenhuma imagem em Mídias ainda. Envie uma foto por lá.</p>}
        </Modal>
      )}
    </div>
  );
}

/**
 * Escolher uma imagem: da biblioteca (Mídias) ou enviando do computador/celular na hora (ela entra
 * na biblioteca também). `value` = id da mídia; `onChange(id | '')`.
 */
export function ImagePick({ value, onChange, label = 'Imagem', compact = false }) {
  const { base, member, company } = useSession();
  const images = useCol(base ? `${base}/media` : null, { where: [['type', '==', 'image']] }) || [];
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState('');
  const img = images.find((m) => m.id === value);
  const send = async (file) => {
    if (!file) return;
    const quota = Number(company?.storageQuotaMB) || 0;
    const problem = mediaProblem(file, quota > 0 ? Math.max(0, quota * 1048576 - (Number(company.storageUsedBytes) || 0)) : null);
    if (problem) { setErr(problem); return; }
    if (!/^image\//.test(file.type)) { setErr('Escolha uma imagem (JPG, PNG ou WEBP).'); return; }
    setErr(''); setBusy(0.01);
    try {
      const up = await uploadMedia({ base, file, actor: member?.name || '', onProgress: (p) => setBusy(Math.max(0.01, p)) });
      onChange(up.id);
      setPicking(false);
    } catch (e) { setErr(e.message || 'Não deu para enviar agora.'); } finally { setBusy(0); }
  };
  return (
    <div className={`vx-imgpick ${compact ? 'is-compact' : ''}`}>
      {!compact && <span className="vx-label">{label}</span>}
      <div className="vx-imgpick-row">
        <span className="vx-imgpick-thumb">{img?.url ? <img src={img.thumbUrl || img.url} alt="" /> : <Icon name="image" />}</span>
        <Button size="sm" icon="image" onClick={() => setPicking(true)}>{value ? 'Trocar' : compact ? 'Imagem' : 'Escolher imagem'}</Button>
        {value && <Button size="sm" variant="ghost" onClick={() => onChange('')}>Tirar</Button>}
      </div>
      {picking && (
        <Modal open onClose={() => setPicking(false)} width={860} icon="image" title="Escolher imagem" subtitle="Da biblioteca, ou envie uma nova (ela também fica em Mídias).">
          <label className="vx-imgpick-up">
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => send(e.target.files?.[0])} disabled={!!busy} />
            <Icon name="upload" />{busy ? `Enviando… ${Math.round(busy * 100)}%` : 'Enviar uma imagem do computador ou do celular'}
          </label>
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
          {images.length ? (
            <div className="vx-adv-picker">
              {images.map((m) => (
                <button key={m.id} type="button" className={`vx-adv-pick ${value === m.id ? 'is-on' : ''}`} onClick={() => { onChange(m.id); setPicking(false); }}>
                  <MediaThumb media={m} />
                  <span className="vx-ellipsis">{m.name}</span>
                </button>
              ))}
            </div>
          ) : <p className="vx-muted">Nenhuma imagem na biblioteca ainda.</p>}
        </Modal>
      )}
    </div>
  );
}

/** Url da foto escolhida, para a prévia. */
export function usePhotoUrl(id) {
  const { base } = useSession();
  const images = useCol(base && id ? `${base}/media` : null, { where: [['type', '==', 'image']] }) || [];
  return images.find((m) => m.id === id)?.url || null;
}

/** Modelos em cartões com a miniatura de verdade (o mesmo desenho da TV). */
function ModelCards({ kind, c, set, templates, sample }) {
  const today = new Date();
  return (
    <div className="vx-field">
      <span className="vx-label">Modelo</span>
      <div className="vx-model-cards">
        {Object.entries(templates).map(([key, t]) => (
          <button key={key} type="button" className={`vx-model-card ${c.template === key ? 'is-on' : ''}`} onClick={() => set({ template: key })} aria-pressed={c.template === key}>
            <span className="vx-model-thumb"><AppView app={{ kind, config: { ...c, ...sample, template: key } }} now={today.getTime()} preview /></span>
            <b>{t.label}</b>
            <span className="vx-faint">{t.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const isoDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function SafetyFields({ c, set }) {
  const days = safetyDays(c.since);
  const record = safetyRecord(c, days);
  const reset = () => {
    // Houve acidente hoje: zera a contagem e guarda o recorde de antes.
    if (!window.confirm(`Zerar a contagem hoje? O recorde fica em ${record} ${record === 1 ? 'dia' : 'dias'}.`)) return;
    set({ since: isoDay(), record });
  };
  return (
    <>
      <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} placeholder="Segurança do trabalho" />
      <div className="vx-form-row">
        <Input label="Contar a partir de" type="date" value={c.since} max={isoDay()} onChange={(e) => set({ since: e.target.value })}
          help="O dia do último acidente (ou o dia em que começaram a contar). A TV soma um dia sozinha à meia-noite." />
        <Input label="Recorde (dias)" type="number" min={0} value={String(c.record || 0)} onChange={(e) => set({ record: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
          help={days > (Number(c.record) || 0) ? `A contagem atual (${days}) já é o recorde.` : 'O maior período que a empresa já ficou sem acidente.'} />
      </div>
      {c.since && <div className="vx-row vx-row-tight"><span className="vx-chip">{days} {days === 1 ? 'dia' : 'dias'} hoje</span><Button size="sm" variant="ghost" icon="sync" onClick={reset}>Houve um acidente: zerar hoje</Button></div>}
      <div className="vx-form-row">
        <Input label="Frase (opcional)" value={c.message} maxLength={70} onChange={(e) => set({ message: e.target.value })} placeholder="Segurança começa por você." />
        <Input label="Local ou setor (opcional)" value={c.place} maxLength={50} onChange={(e) => set({ place: e.target.value })} placeholder="Ex.: Fábrica, Centro de distribuição" />
      </div>
      <ModelCards kind="safety" c={c} set={set} templates={SAFETY_TEMPLATES} sample={{ since: c.since || isoDay(new Date(Date.now() - 128 * 86400000)), record: c.record || 412 }} />
      {c.template === 'institucional' && (
        <div className="vx-form-row">
          <label className="vx-field"><span className="vx-label">Cor da empresa</span>
            <input type="color" className="vx-color" value={/^#[0-9a-f]{6}$/i.test(c.accent || '') ? c.accent : '#1F5FBF'} onChange={(e) => set({ accent: e.target.value })} /></label>
          <PhotoField c={c} set={set} label="Logo (opcional)" help="Sem logo, aparece o escudo de segurança." />
        </div>
      )}
    </>
  );
}

function HighlightFields({ c, set }) {
  return (
    <>
      <div className="vx-form-row">
        <Input label="Nome" value={c.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Marcos Lima" />
        <Input label="Setor ou cargo (opcional)" value={c.role} maxLength={40} onChange={(e) => set({ role: e.target.value })} placeholder="Ex.: Caixa, Loja Centro" />
      </div>
      <label className="vx-field">
        <span className="vx-label">Por que é o destaque</span>
        <textarea className="vx-input vx-textarea" rows={3} maxLength={160} value={c.reason} onChange={(e) => set({ reason: e.target.value })} />
      </label>
      <div className="vx-form-row">
        <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} placeholder="Destaque do mês" />
        <Input label="Período (opcional)" value={c.period} maxLength={30} onChange={(e) => set({ period: e.target.value })} placeholder={highlightPeriod({})} help="Vazio, mostra o mês atual." />
      </div>
      <PhotoField c={c} set={set} help="Sem foto, aparece a inicial do nome. Fotos de rosto, na vertical, ficam melhores." />
      <ModelCards kind="highlight" c={c} set={set} templates={HIGHLIGHT_TEMPLATES} sample={{ name: c.name || 'Marcos Lima', role: c.role || 'Atendimento' }} />
    </>
  );
}

function NoticesFields({ c, set }) {
  const list = Array.isArray(c.notices) ? c.notices : [];
  const upd = (i, patch) => set({ notices: list.map((n, j) => (j === i ? { ...n, ...patch } : n)) });
  const move = (i, d) => {
    const to = i + d;
    if (to < 0 || to >= list.length) return;
    const next = [...list];
    [next[i], next[to]] = [next[to], next[i]];
    set({ notices: next });
  };
  const live = activeNotices(list).length;
  return (
    <>
      <div className="vx-form-row">
        <Input label="Título do mural" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} placeholder="Mural de Recados" />
        <Select label="Trocar de tela a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={secs([6, 8, 10, 15, 20])} />
      </div>
      <div className="vx-field">
        <span className="vx-label">Recados ({list.length}{list.length ? `, ${live} no ar agora` : ''})</span>
        <div className="vx-notices">
          {list.map((n, i) => (
            <div key={n.id || i} className={`vx-notice ${n.urgent ? 'is-urgent' : ''}`}>
              <div className="vx-form-row">
                <Select label="Categoria" value={n.category} onChange={(e) => upd(i, { category: e.target.value })} options={Object.entries(NOTICE_CATEGORIES).map(([value, v]) => ({ value, label: v.label }))} />
                <Input label="Título" value={n.title} maxLength={MURAL_LIMITS.title} onChange={(e) => upd(i, { title: e.target.value })} placeholder="Ex.: Reunião geral" />
              </div>
              <label className="vx-field">
                <span className="vx-label">Texto</span>
                <textarea className="vx-input vx-textarea" rows={2} maxLength={MURAL_LIMITS.text} value={n.text} onChange={(e) => upd(i, { text: e.target.value })} placeholder="Sexta-feira, às 9h, no auditório." />
              </label>
              <div className="vx-form-row">
                <Input label="Assinatura (opcional)" value={n.author} maxLength={MURAL_LIMITS.author} onChange={(e) => upd(i, { author: e.target.value })} placeholder="Ex.: RH" />
                <Input label="Sai do mural em (opcional)" type="datetime-local" value={n.until && n.until.length === 10 ? `${n.until}T23:59` : n.until} onChange={(e) => upd(i, { until: e.target.value })} help="Vazio: fica até você tirar." />
              </div>
              <div className="vx-row vx-row-tight">
                <Toggle label="Fixar no topo" checked={!!n.pinned} onChange={(v) => upd(i, { pinned: v })} />
                <Toggle label="Urgente (tela vermelha só dele)" checked={!!n.urgent} onChange={(v) => upd(i, { urgent: v })} />
                <span style={{ flex: 1 }} />
                <Button size="sm" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0}>↑ Subir</Button>
                <Button size="sm" variant="ghost" onClick={() => move(i, 1)} disabled={i === list.length - 1}>↓ Descer</Button>
                <Button size="sm" variant="ghost" icon="trash" onClick={() => set({ notices: list.filter((_, j) => j !== i) })}>Remover</Button>
              </div>
            </div>
          ))}
          {!list.length && <p className="vx-help">Nenhum recado ainda: a prévia usa três recados de exemplo. Depois de criar, ela mostra os recados do seu mural.</p>}
          <div><Button size="sm" icon="plus" onClick={() => set({ notices: [...list, blankNotice()] })} disabled={list.length >= MURAL_LIMITS.max}>Novo recado</Button></div>
        </div>
        <span className="vx-help">Recado vencido sai sozinho. O urgente passa primeiro, em tela vermelha, e some quando o prazo acabar (ou quando você desligar "Urgente").</span>
      </div>
      <ModelCards kind="notices" c={c} set={set} templates={MURAL_TEMPLATES} sample={{}} />
    </>
  );
}

export function MoreAppFields({ kind, c, set }) {
  switch (kind) {
    case 'notices':
      return <NoticesFields c={c} set={set} />;
    case 'safety':
      return <SafetyFields c={c} set={set} />;
    case 'highlight':
      return <HighlightFields c={c} set={set} />;
    case 'lottery':
      return (
        <>
          <PillGroup label="Modalidades (até 6)" value={c.games} onChange={(v) => set({ games: v.slice(0, 6) })} options={Object.entries(LOTTERY_GAMES).map(([value, g]) => ({ value, label: g.label }))} />
          <Select label="Trocar de modalidade a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={secs([6, 8, 10, 15])} />
          <p className="vx-help">Resultado oficial do portal de loterias da CAIXA, conferido a cada 30 minutos. Coloque o tempo na playlist como (modalidades × tempo de cada).</p>
        </>
      );
    case 'horoscope':
      return (
        <>
          <Select label="Trocar de signo a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={secs([4, 5, 6, 8])} />
          <p className="vx-help">Os doze signos em sequência, com amor, trabalho, dica, cor e número da sorte. O texto muda todo dia e é igual em todas as telas. Para entretenimento.</p>
        </>
      );
    case 'quiz':
      return <QuizFields c={c} set={set} />;
    case 'cinema':
      return <CinemaFields c={c} set={set} />;
    case 'agro':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
          <PillGroup label="Produtos (até 8)" value={(c.items || []).map(String)} onChange={(v) => set({ items: v.slice(0, 8).map(Number) })} options={Object.entries(AGRO_PRODUCTS).map(([value, p]) => ({ value, label: p.label }))} />
          <p className="vx-help">Indicadores diários do Cepea/Esalq-USP, com a fonte na tela. Atualiza a cada 2 horas. Funciona no player Android e Windows (a versão web do player não consegue ler essa fonte).</p>
        </>
      );
    case 'tribute':
      return (
        <>
          <div className="vx-form-row">
            <Input label="Nome" value={c.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Ana Souza" />
            <Input label="Setor ou cargo (opcional)" value={c.role} maxLength={40} onChange={(e) => set({ role: e.target.value })} placeholder="Ex.: Financeiro" />
          </div>
          <label className="vx-field">
            <span className="vx-label">Mensagem</span>
            <textarea className="vx-input vx-textarea" rows={3} maxLength={160} value={c.message} onChange={(e) => set({ message: e.target.value })} />
          </label>
          <Segmented label="Modelo" value={c.template} onChange={(v) => set({ template: v })} options={Object.entries(TRIBUTE_TEMPLATES).map(([value, t]) => ({ value, label: t.label }))} />
          <PhotoField c={c} set={set} help="Sem foto, aparece a inicial do nome." />
          <p className="vx-help">Para entrar só no dia certo, programe a playlist em Programação (ou use as datas de validade da mídia na playlist).</p>
        </>
      );
    case 'classes': {
      const n = parseClasses(c.list).length;
      return (
        <>
          <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
          <label className="vx-field">
            <span className="vx-label">Grade da semana</span>
            <textarea className="vx-input vx-textarea" rows={8} value={c.list} onChange={(e) => set({ list: e.target.value })}
              placeholder={'seg a sex 07:00-08:00 Spinning | Prof. Ana | Sala 2\nter qui 18:30-19:30 Pilates | Carla\nsab 09:00-10:00 Funcional\ntodo dia 06:00-06:45 Musculação livre'} />
            <span className="vx-help">Uma aula por linha: dias, horário de início e fim, nome | professor | sala. {n ? `${n} aula(s) entendida(s).` : ''}</span>
          </label>
        </>
      );
    }
    case 'fitness':
      return (
        <>
          <Segmented label="Fundo" value={c.back} onChange={(v) => set({ back: v })} options={Object.entries(FITNESS_BACKS).map(([value, b]) => ({ value, label: b.label }))} />
          <PhotoField c={c} set={set} label="Ou uma foto sua de fundo" help="A frase fica por cima, com uma sombra para dar leitura." />
          <div className="vx-form-row">
            <Select label="Frases por exibição" value={String(c.count)} onChange={(e) => set({ count: Number(e.target.value) })} options={opt([1, 2, 3, 4, 5])} />
            <Select label="Trocar a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={secs([5, 8, 10, 15])} />
          </div>
          <label className="vx-field">
            <span className="vx-label">Suas frases (opcional)</span>
            <textarea className="vx-input vx-textarea" rows={4} value={c.list} onChange={(e) => set({ list: e.target.value })} placeholder="Uma por linha. Em branco, usamos as frases prontas (trocam todo dia)." />
          </label>
        </>
      );
    case 'room':
      return (
        <>
          <Input label="Nome da sala" value={c.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
          <Input label="Agenda da sala (.ics)" value={c.url} onChange={(e) => set({ url: e.target.value.trim() })} placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics"
            help="Outlook: Configurações › Calendário › Calendários compartilhados › Publicar (ICS). Google Agenda: Configurações da agenda › Endereço público em formato iCal. A TV confere a cada 5 minutos." />
        </>
      );
    case 'survey':
      return <SurveyFields c={c} set={set} />;
    case 'powerbi': {
      const pages = powerBiPages(c.pages);
      return (
        <>
          <Input label="Link do relatório publicado" value={c.url} onChange={(e) => set({ url: e.target.value.trim() })} placeholder="https://app.powerbi.com/view?r=…"
            help={'No Power BI: Arquivo › Inserir relatório › Publicar na Web (público). Use só com dados que podem ficar públicos; relatórios com login não abrem na TV.'} />
          <label className="vx-field">
            <span className="vx-label">Páginas em rodízio (opcional)</span>
            <textarea className="vx-input vx-textarea" rows={3} value={c.pages} onChange={(e) => set({ pages: e.target.value })} placeholder={'ReportSection\nReportSection2'} />
            <span className="vx-help">O nome técnico de cada página aparece no endereço do relatório depois de "pageName=". {pages.length ? `${pages.length} página(s).` : 'Em branco: fica na primeira página.'}</span>
          </label>
          <div className="vx-form-row">
            <Select label="Trocar de página a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={secs([15, 20, 30, 45, 60])} />
            <Select label="Recarregar os dados" value={String(c.reloadMin)} onChange={(e) => set({ reloadMin: Number(e.target.value) })} options={[[0, 'Nunca'], [5, 'A cada 5 min'], [15, 'A cada 15 min'], [60, 'A cada 1 h']].map(([v, l]) => ({ value: String(v), label: l }))} />
          </div>
        </>
      );
    }
    case 'html':
      return (
        <>
          <label className="vx-field">
            <span className="vx-label">Código</span>
            <textarea className="vx-input vx-textarea vx-mono" rows={8} maxLength={50000} value={c.code} onChange={(e) => set({ code: e.target.value })} placeholder={'<iframe src="https://…" width="100%" height="100%" frameborder="0"></iframe>'} spellCheck={false} />
            <span className="vx-help">Roda isolado do Vértice (sem acesso ao painel nem à TV). Widgets que dependem de login podem não funcionar.</span>
          </label>
          <div className="vx-form-row">
            <Input label="Esquerda (%)" type="number" min={0} max={95} value={c.x} onChange={(e) => set({ x: Number(e.target.value) })} />
            <Input label="Topo (%)" type="number" min={0} max={95} value={c.y} onChange={(e) => set({ y: Number(e.target.value) })} />
            <Input label="Largura (%)" type="number" min={5} max={100} value={c.w} onChange={(e) => set({ w: Number(e.target.value) })} />
            <Input label="Altura (%)" type="number" min={5} max={100} value={c.h} onChange={(e) => set({ h: Number(e.target.value) })} />
          </div>
          <label className="vx-studio-color"><input type="color" value={c.bg || '#000000'} onChange={(e) => set({ bg: e.target.value })} /><span>Cor do fundo</span></label>
        </>
      );
    case 'spotify':
      return <SpotifyFields c={c} set={set} />;
    case 'nowplaying':
      return <NowPlayingFields c={c} set={set} />;
    case 'livequiz':
      return <LiveQuizFields c={c} set={set} />;
    case 'radio':
      return (
        <>
          <Input label="Link da rádio" value={c.url} onChange={(e) => set({ url: e.target.value.trim() })} placeholder="https://stream.suaradio.com.br/aovivo.mp3"
            help="O link direto do áudio (mp3, aac ou .m3u8), não o site da rádio. Toque só rádios que você tem direito de reproduzir no seu estabelecimento (ECAD)." />
          {isInsecureAudio(c.url) && <p className="vx-help vx-help-warn"><Icon name="alert" />Link com http (sem "s"): toca no player Android e Windows, mas não na versão web do player.</p>}
          <div className="vx-form-row">
            <Input label="Nome na tela" value={c.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Rádio da Loja" />
            <Input label="Frase (opcional)" value={c.slogan} maxLength={60} onChange={(e) => set({ slogan: e.target.value })} />
          </div>
          <PhotoField c={c} set={set} label="Logo (opcional)" />
          <p className="vx-help">Para tocar de fundo enquanto as mídias passam, escolha esta rádio em Telas › (tela) › Som ambiente.</p>
        </>
      );
    default:
      return null;
  }
}

/**
 * Playlist do Spotify: cola o link e o nome e a capa vêm sozinhos (oEmbed público, sem chave).
 * Não toca: o Spotify não pode ser tocado em estabelecimento comercial.
 */
/**
 * Quiz ao vivo: as perguntas (texto, IA ou banco), o tempo de cada uma e o ritmo.
 * O gabarito sai daqui para um documento só da equipe; o celular do público nunca o lê.
 */
function LiveQuizFields({ c, set }) {
  const { companyId } = useSession();
  const qs = liveQuestions(c.list, { shuffle: c.shuffle !== false });
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = (lines) => set({ list: [String(c.list || '').trim(), ...lines].filter(Boolean).join('\n') });
  const gen = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.aiText(companyId, { mode: 'quiz', topic, count: 10 });
      const lines = (r.questions || []).map((q) => q.join(' | '));
      if (!lines.length) throw new Error('A IA não trouxe perguntas. Tente outro tema.');
      add(lines);
    } catch (e) { setError(e.message || 'A IA não respondeu.'); } finally { setBusy(false); }
  };
  return (
    <>
      <Input label="Nome do jogo" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
      <label className="vx-field">
        <span className="vx-label">Perguntas ({qs.length} de 30)</span>
        <textarea className="vx-input vx-textarea" rows={7} value={c.list} onChange={(e) => set({ list: e.target.value })} placeholder={'Pergunta? | resposta certa | errada | errada | errada\nEm que ano a loja abriu? | 1998 | 2005 | 1990 | 2010'} />
        <span className="vx-help">Uma por linha: a pergunta, a certa e de 1 a 3 erradas, separadas por |. A certa é sempre a primeira aqui; na tela as alternativas trocam de lugar.</span>
      </label>
      <div className="vx-inline-search">
        <input className="vx-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Tema para a IA (ex.: futebol, café, nossa loja)" aria-label="Tema das perguntas" />
        <Button icon="sparkles" loading={busy} onClick={gen}>Criar 10 com IA</Button>
        <Button icon="plus" onClick={() => add(bankLines(5))}>5 do banco</Button>
      </div>
      {error && <p className="vx-help vx-help-warn"><Icon name="alert" />{error}</p>}
      {qs.length > 0 && (
        <div className="vx-lq-list">
          <span className="vx-label">Gabarito e imagens ({qs.length})</span>
          <ol>
            {qs.map((q, i) => {
              const k = quizImageKey(q.q);
              return (
                <li key={k + i}>
                  <span className="vx-lq-list-text"><b>{q.q}</b> <span className="vx-lq-right" style={{ '--c': LIVEQUIZ_CHOICES[q.correct].color }}>{q.options[q.correct]}</span></span>
                  <ImagePick compact value={(c.images || {})[k] || ''} onChange={(id) => set({ images: { ...(c.images || {}), [k]: id || undefined } })} />
                </li>
              );
            })}
          </ol>
          <span className="vx-help">A imagem aparece na TV ao lado das alternativas e no celular de quem joga. Mudou o texto da pergunta, escolha a imagem de novo.</span>
        </div>
      )}
      <ImagePick label="Capa da sala de espera (opcional)" value={c.coverMediaId || ''} onChange={(id) => set({ coverMediaId: id })} />
      <div className="vx-form-row">
        <Select label="Tempo por pergunta" value={String(c.timeSec)} onChange={(e) => set({ timeSec: Number(e.target.value) })} options={LIVEQUIZ_TIMES.map((s) => ({ value: String(s), label: `${s} segundos` }))} />
        <Select label="Resposta na tela" value={String(c.revealSec)} onChange={(e) => set({ revealSec: Number(e.target.value) })} options={[5, 7, 10, 15].map((s) => ({ value: String(s), label: `${s} segundos` }))} />
      </div>
      <Toggle label="Avançar sozinho" help="Acabou o tempo (ou todos responderam), mostra a resposta; depois passa para a próxima. Desligado, quem apresenta clica." checked={c.autoNext !== false} onChange={(v) => set({ autoNext: v })} />
      <Toggle label="Embaralhar as alternativas" checked={c.shuffle !== false} onChange={(v) => set({ shuffle: v })} />
      <p className="vx-help">Depois de salvar, clique em <b>Apresentar</b> na lista de aplicativos: dali você coloca o quiz na TV, vê quem entrou e comanda a partida pelo celular ou computador.</p>
    </>
  );
}

/** Tocando agora: a zona de som da Soundtrack e, se quiser, o QR do Pedido de música. */
function NowPlayingFields({ c, set }) {
  const { companyId, base } = useSession();
  const { st } = useSoundtrack(companyId);
  const songApps = (useCol(base ? `${base}/media` : null) || []).filter((m) => m.app?.kind === 'songs' && m.app?.config?.link);
  useEffect(() => { if (!c.server && api.mediaServerUrl) set({ server: api.mediaServerUrl }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return <p className="vx-help">Carregando a Soundtrack…</p>;
  if (!st.connected) return <p className="vx-help vx-help-warn"><Icon name="alert" />Ligue a Soundtrack (música licenciada) em Empresa › Integrações para escolher a zona de som.</p>;
  return (
    <>
      <Select label="Zona de som" value={c.zoneId} onChange={(e) => { const z = st.zones.find((x) => x.id === e.target.value); set({ zoneId: e.target.value, zoneName: z?.name || '', server: api.mediaServerUrl || c.server }); }}
        options={[{ value: '', label: 'Escolha a zona' }, ...st.zones.map((z) => ({ value: z.id, label: `${z.name}${z.location ? ` · ${z.location}` : ''}` }))]} />
      <Input label="Título" value={c.title} maxLength={30} onChange={(e) => set({ title: e.target.value })} />
      <Select label="QR do Pedido de música (opcional)" value={c.requestLink} onChange={(e) => set({ requestLink: e.target.value })}
        help={songApps.length ? 'O cliente vê a música e já pode pedir a próxima.' : 'Crie um app Pedido de música para mostrar o QR aqui.'}
        options={[{ value: '', label: 'Sem QR' }, ...songApps.map((m) => ({ value: m.app.config.link, label: m.name }))]} />
      <p className="vx-help">A TV pergunta ao servidor do Vértice a cada 20 segundos. O som toca no player da Soundtrack, no local.</p>
    </>
  );
}

function SpotifyFields({ c, set }) {
  const [state, setState] = useState('');
  const load = async (raw) => {
    const link = spotifyLink(raw);
    set({ url: raw.trim() });
    if (!link) { setState(raw.trim() ? 'invalid' : ''); return; }
    setState('loading');
    try {
      const r = await fetch(spotifyOembedUrl(link.url));
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      set({ url: link.url, title: String(d.title || '').slice(0, 80), cover: d.thumbnail_url || '' });
      setState('ok');
    } catch {
      set({ url: link.url });
      setState('error');
    }
  };
  const link = spotifyLink(c.url);
  return (
    <>
      <Input label="Link do Spotify" value={c.url} onChange={(e) => load(e.target.value)} placeholder="https://open.spotify.com/playlist/…"
        help="No Spotify: ⋯ › Compartilhar › Copiar link. Vale playlist, álbum, artista ou podcast. O nome e a capa vêm sozinhos." />
      {state === 'loading' && <p className="vx-help">Buscando o nome e a capa…</p>}
      {state === 'invalid' && <p className="vx-help vx-help-warn"><Icon name="alert" />Esse não parece um link do Spotify (open.spotify.com/playlist/…).</p>}
      {state === 'error' && <p className="vx-help vx-help-warn"><Icon name="alert" />Não consegui ler o nome e a capa agora. Escreva o nome abaixo; a capa pode ser uma foto sua.</p>}
      {link?.short && <p className="vx-help">Link curto (spotify.link): funciona no QR, mas o nome e a capa precisam ser colocados à mão. O link completo (open.spotify.com) traz tudo sozinho.</p>}
      <div className="vx-form-row">
        <Input label="Chamada" value={c.headline} maxLength={40} onChange={(e) => set({ headline: e.target.value })} placeholder="A trilha sonora da casa" />
        <Input label={`Nome ${link ? `d${link.type === 'playlist' || link.type === 'track' ? 'a' : 'o'} ${(SPOTIFY_TYPES[link.type] || 'playlist').toLowerCase()}` : 'da playlist'}`} value={c.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="vx-subsection">
        <Toggle label="Votação do público" checked={!!c.vote} onChange={(v) => set({ vote: v })}
          help="O cliente lê o QR da TV e vota no celular, sem baixar nada. A TV mostra o resultado ao vivo e você acompanha em Interação › Músicas." />
        {c.vote && (
          <>
            <Segmented label="Como votar" value={c.voteMode === 'duel' ? 'duel' : 'rank'} onChange={(voteMode) => set({ voteMode })}
              options={Object.entries(MUSICVOTE_MODES).map(([value, m]) => ({ value, label: m.label }))} />
            <p className="vx-help">{MUSICVOTE_MODES[c.voteMode === 'duel' ? 'duel' : 'rank'].help}{c.voteMode === 'duel' ? ' Quando a música escolhida começar, abra o próximo duelo em Interação › Músicas.' : ''}</p>
          </>
        )}
      </div>
      <label className="vx-field">
        <span className="vx-label">{c.vote ? `Músicas da votação (uma por linha, de 2 a ${MUSICVOTE_LIMITS.tracks})` : 'Faixas em destaque (opcional, uma por linha, até 5)'}</span>
        <textarea className="vx-input vx-textarea" rows={c.vote ? 8 : 4} value={c.tracks} onChange={(e) => set({ tracks: e.target.value })} placeholder={'Garota de Ipanema - Tom Jobim\nÁguas de Março - Elis Regina'} />
        {c.vote && <span className="vx-help">{musicTracks(c.tracks).length} {musicTracks(c.tracks).length === 1 ? 'música' : 'músicas'}. Escreva "Música - Artista". Mudar a lista zera os votos.</span>}
      </label>
      <div className="vx-form-row">
        <Toggle label={c.vote ? 'Mostrar QR da votação' : 'Mostrar QR para seguir a playlist'} checked={c.showQr !== false} onChange={(v) => set({ showQr: v })} />
        {!c.vote && <Input label="Texto do QR" value={c.subtitle} maxLength={60} onChange={(e) => set({ subtitle: e.target.value })} />}
      </div>
      {c.vote && <p className="vx-help"><Icon name="alert" />O Spotify não deixa outro aplicativo mudar a ordem da playlist da loja. A votação define a ordem na TV e no painel, e quem toca a música segue essa ordem.</p>}
      <PhotoField c={c} set={set} label="Capa própria (opcional)" help="Se escolher uma foto, ela entra no lugar da capa do Spotify e aparece mesmo sem internet." />
      <p className="vx-help vx-help-warn"><Icon name="alert" />A TV mostra a playlist, mas não toca: o Spotify é só para uso pessoal e não pode ser tocado em lojas, bares e restaurantes. Para som ambiente, ligue a Soundtrack (música licenciada) em Empresa › Integrações ou use uma rádio licenciada, com o ECAD em dia.</p>
    </>
  );
}

function QuizFields({ c, set }) {
  const { companyId } = useSession();
  const own = parseQuiz(c.list);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const gen = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.aiText(companyId, { mode: 'quiz', topic, count: 10 });
      const lines = (r.questions || []).map((q) => q.join(' | '));
      if (!lines.length) throw new Error('A IA não trouxe perguntas. Tente outro tema.');
      set({ list: [String(c.list || '').trim(), ...lines].filter(Boolean).join('\n') });
    } catch (e) { setError(e.message || 'A IA não respondeu.'); } finally { setBusy(false); }
  };
  return (
    <>
      <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
      <div className="vx-form-row">
        <Select label="Perguntas por dia" value={String(c.perDay)} onChange={(e) => set({ perDay: Number(e.target.value) })} options={opt([3, 5, 8, 10, 15, 20])} />
        <Select label="Tempo para pensar" value={String(c.thinkSec)} onChange={(e) => set({ thinkSec: Number(e.target.value) })} options={secs([6, 8, 10, 12, 15, 20])} />
        <Select label="Resposta na tela" value={String(c.revealSec)} onChange={(e) => set({ revealSec: Number(e.target.value) })} options={secs([3, 4, 5, 6, 8])} />
      </div>
      <Toggle label="Usar o banco de perguntas do Vértice" help="Conhecimentos gerais, conferidas, embaralhadas todo dia. As suas perguntas entram primeiro." checked={c.useBank !== false} onChange={(v) => set({ useBank: v })} />
      <label className="vx-field">
        <span className="vx-label">Suas perguntas (opcional)</span>
        <textarea className="vx-input vx-textarea" rows={6} value={c.list} onChange={(e) => set({ list: e.target.value })} placeholder={'Pergunta? | resposta certa | errada | errada | errada\nEm que ano a loja abriu? | 1998 | 2005 | 1990 | 2010'} />
        <span className="vx-help">Uma por linha: a pergunta, a certa e de 1 a 3 erradas, separadas por |. As alternativas trocam de lugar sozinhas. {own.length ? `${own.length} pergunta(s).` : ''}</span>
      </label>
      <div className="vx-inline-search">
        <input className="vx-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Tema para a IA (ex.: segurança no trabalho, futebol, café)" aria-label="Tema das perguntas" />
        <Button icon="sparkles" loading={busy} onClick={gen}>Criar 10 com IA</Button>
      </div>
      {error && <p className="vx-help vx-help-warn"><Icon name="alert" />{error}</p>}
      <p className="vx-help">Confira as perguntas da IA antes de salvar. Tempo na playlist: perguntas × (pensar + resposta) = {(Number(c.perDay) || 5) * ((Number(c.thinkSec) || 10) + (Number(c.revealSec) || 5))} s.</p>
    </>
  );
}

const RATINGS = ['L', '10', '12', '14', '16', '18'];

/** Nome do filme a partir do título do vídeo do YouTube ("Filme - Trailer Oficial | Distribuidora" → "Filme"). */
function cleanTrailerTitle(t = '') {
  return String(t)
    .replace(/\s*[\[(]?\s*(trailer|teaser|tr[aá]iler)\b.*$/i, '')
    .replace(/\s*[|·–—-]\s*(oficial|official|dublado|legendado|filme|movie).*$/i, '')
    .replace(/[\s|:–—-]+$/g, '')
    .trim()
    .slice(0, 60);
}
async function youtubeTitle(url) {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (!r.ok) return '';
    return cleanTrailerTitle((await r.json()).title);
  } catch { return ''; }
}

function CinemaFields({ c, set }) {
  const movies = Array.isArray(c.movies) ? c.movies : [];
  const upd = (i, p) => set({ movies: movies.map((m, k) => (k === i ? { ...m, ...p } : m)) });
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  // Colou um link e o nome está vazio: busca o nome sozinho.
  const onUrl = async (i, raw) => {
    const url = raw.trim();
    upd(i, { url });
    if (!movies[i]?.title && youtubeId(url)) {
      const t = await youtubeTitle(url);
      if (t) set({ movies: movies.map((m, k) => (k === i && !m.title ? { ...m, url, title: t } : m)) });
    }
  };
  const addLinks = async () => {
    const urls = [...new Set(paste.split(/\s+/).map((x) => x.trim()).filter((x) => youtubeId(x)))];
    const room = 10 - movies.length;
    if (!urls.length || room <= 0) return;
    setBusy(true);
    try {
      const novos = await Promise.all(urls.slice(0, room).map(async (url) => ({ title: await youtubeTitle(url), url, rating: '', genre: '', info: '' })));
      set({ movies: [...movies, ...novos] });
      setPaste('');
    } finally { setBusy(false); }
  };
  return (
    <>
      <div className="vx-form-row">
        <Input label="Título" value={c.title} maxLength={30} onChange={(e) => set({ title: e.target.value })} />
        <Select label="Tempo de cada filme" value={String(c.secPerMovie || 60)} onChange={(e) => set({ secPerMovie: Number(e.target.value) })} options={secs([30, 45, 60, 90, 120, 150])} />
      </div>
      <div className="vx-field">
        <span className="vx-label">Filmes (até 10)</span>
        {movies.length < 10 && (
          <div className="vx-cine-paste">
            <textarea className="vx-input" rows={2} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Cole aqui os links dos trailers do YouTube (um por linha). O nome do filme vem sozinho." aria-label="Links dos trailers" />
            <Button size="sm" icon="plus" loading={busy} disabled={!paste.trim()} onClick={addLinks}>Adicionar links</Button>
          </div>
        )}
        {movies.map((m, i) => (
          <div key={i} className="vx-cine-row">
            <div className="vx-form-row">
              <Input label="Filme" value={m.title} maxLength={60} onChange={(e) => upd(i, { title: e.target.value })} />
              <Input label="Trailer no YouTube" value={m.url} onChange={(e) => onUrl(i, e.target.value)} placeholder="https://youtu.be/…" error={m.url && !youtubeId(m.url) ? 'Link do YouTube inválido' : undefined} />
            </div>
            <div className="vx-form-row">
              <Select label="Classificação" value={m.rating || ''} onChange={(e) => upd(i, { rating: e.target.value })} options={[{ value: '', label: '—' }, ...RATINGS.map((r) => ({ value: r, label: r === 'L' ? 'Livre' : `${r} anos` }))]} />
              <Input label="Gênero" value={m.genre} maxLength={30} onChange={(e) => upd(i, { genre: e.target.value })} placeholder="Ex.: Animação" />
              <Input label="Sessões ou estreia" value={m.info} maxLength={50} onChange={(e) => upd(i, { info: e.target.value })} placeholder="Ex.: 14h · 16h30 · 19h" />
              <button type="button" className="vx-icon-btn" aria-label={`Tirar ${m.title || 'filme'}`} onClick={() => set({ movies: movies.filter((_, k) => k !== i) })}><Icon name="trash" /></button>
            </div>
          </div>
        ))}
        {movies.length < 10 && <button type="button" className="vx-chip-btn" onClick={() => set({ movies: [...movies, { title: '', url: '', rating: '', genre: '', info: '' }] })}><Icon name="plus" /> Filme</button>}
      </div>
      <Toggle label="Sem som" checked={c.muted !== false} onChange={(v) => set({ muted: v })} />
      <p className="vx-help">Use o trailer oficial publicado pela distribuidora no YouTube. Tempo na playlist: filmes × tempo de cada.</p>
    </>
  );
}

const Q_TYPES = [{ value: 'nps', label: 'Nota 0 a 10' }, { value: 'stars', label: 'Estrelas' }, { value: 'choice', label: 'Múltipla escolha' }, { value: 'text', label: 'Texto livre' }];

function SurveyFields({ c, set }) {
  const qs = Array.isArray(c.questions) ? c.questions : [];
  const upd = (i, p) => set({ questions: qs.map((q, k) => (k === i ? { ...q, ...p } : q)) });
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= qs.length) return;
    const next = [...qs];
    [next[i], next[j]] = [next[j], next[i]];
    set({ questions: next });
  };
  return (
    <>
      <div className="vx-form-row">
        <Input label="Título na tela" value={c.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} />
        <Input label="Chamada" value={c.subtitle} maxLength={50} onChange={(e) => set({ subtitle: e.target.value })} />
      </div>
      <div className="vx-field">
        <span className="vx-label">Perguntas (até 8)</span>
        {qs.map((q, i) => (
          <div key={i} className="vx-survey-q">
            <div className="vx-form-row">
              <Select label={`Pergunta ${i + 1}`} value={q.type} onChange={(e) => upd(i, { type: e.target.value })} options={Q_TYPES} />
              <div className="vx-row-actions">
                <button type="button" className="vx-icon-btn" aria-label="Subir" onClick={() => move(i, -1)}><Icon name="arrowUp" /></button>
                <button type="button" className="vx-icon-btn" aria-label="Descer" onClick={() => move(i, 1)}><Icon name="arrowDown" /></button>
                <button type="button" className="vx-icon-btn" aria-label={`Tirar pergunta ${i + 1}`} onClick={() => set({ questions: qs.filter((_, k) => k !== i) })}><Icon name="trash" /></button>
              </div>
            </div>
            <Input label="Texto da pergunta" value={q.text} maxLength={140} onChange={(e) => upd(i, { text: e.target.value })} />
            {q.type === 'choice' && (
              <label className="vx-field">
                <span className="vx-label">Respostas (uma por linha, de 2 a 6)</span>
                <textarea className="vx-input vx-textarea" rows={4} value={(q.options || []).join('\n')} onChange={(e) => upd(i, { options: e.target.value.split('\n').slice(0, 6).map((s) => s.slice(0, 40)) })} />
              </label>
            )}
          </div>
        ))}
        {qs.length < 8 && <button type="button" className="vx-chip-btn" onClick={() => set({ questions: [...qs, { type: 'stars', text: '' }] })}><Icon name="plus" /> Pergunta</button>}
      </div>
      <Toggle label="Mostrar o QR Code na tela" checked={c.showQr !== false} onChange={(v) => set({ showQr: v })} />
      <p className="vx-help">As respostas são anônimas (uma por aparelho). O relatório com a nota NPS, médias e sugestões fica em <b>Interação › Pesquisas</b>.</p>
    </>
  );
}

/** Campos extras de tipos que já existiam (relógio, YouTube, planilha, WOD da semana). */
export function ClockExtra({ c, set }) {
  return (
    <div className="vx-form-row">
      <Segmented label="Estilo" value={c.style || 'digital'} onChange={(v) => set({ style: v })} options={[{ value: 'digital', label: 'Digital' }, { value: 'analog', label: 'Ponteiros' }, { value: 'both', label: 'Os dois' }]} />
      <Select label="Data" value={c.dateFormat || 'long'} onChange={(e) => set({ dateFormat: e.target.value })} options={Object.entries(CLOCK_DATE_FORMATS).map(([value, label]) => ({ value, label }))} />
    </div>
  );
}

export function YoutubeFields({ c, set }) {
  const source = c.source || 'video';
  return (
    <>
      <Segmented label="O que tocar" value={source} onChange={(v) => set({ source: v })} options={[{ value: 'video', label: 'Um vídeo' }, { value: 'playlist', label: 'Uma playlist' }, { value: 'live', label: 'Canal ao vivo' }]} />
      {source === 'video' && <Input label="Link do vídeo" value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" />}
      {source === 'playlist' && <Input label="Link da playlist" value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://www.youtube.com/playlist?list=PL…" help="A playlist precisa ser pública ou não listada. Os vídeos tocam em sequência e repetem." />}
      {source === 'live' && <Input label="Canal" value={c.channel} onChange={(e) => set({ channel: e.target.value.trim() })} placeholder="https://www.youtube.com/channel/UC… ou o id UC…" help="Quando o canal está ao vivo, a transmissão entra sozinha. Fora do ar, o YouTube mostra o aviso dele. Programe o horário em Programação." />}
      <Toggle label="Sem som" help="Muitas TVs só tocam automático sem som." checked={c.muted !== false} onChange={(v) => set({ muted: v })} />
    </>
  );
}

export function SheetMode({ c, set }) {
  return (
    <>
      <Segmented label="Mostrar como" value={c.mode || 'table'} onChange={(v) => set({ mode: v })} options={[{ value: 'table', label: 'Tabela' }, { value: 'bars', label: 'Barras' }, { value: 'ranking', label: 'Ranking' }, { value: 'kpis', label: 'Indicadores' }]} />
      {c.mode && c.mode !== 'table' && <p className="vx-help">Coluna A: nome; coluna B: valor; coluna C (opcional): meta. Ex.: "Loja Centro | R$ 48.200 | R$ 45.000".</p>}
    </>
  );
}

export function WodWeek({ c, set }) {
  const [open, setOpen] = useState(Object.values(c.week || {}).some(Boolean));
  const week = c.week || {};
  if (!open) return <button type="button" className="vx-chip-btn" onClick={() => setOpen(true)}><Icon name="calendar" /> Treinos da semana (um por dia)</button>;
  return (
    <div className="vx-field">
      <span className="vx-label">Treinos da semana</span>
      <div className="vx-wod-week">
        {WEEK_KEYS.map(([k, label]) => (
          <label key={k} className="vx-field">
            <span className="vx-help">{label}</span>
            <textarea className="vx-input vx-textarea" rows={3} value={week[k] || ''} onChange={(e) => set({ week: { ...week, [k]: e.target.value } })} placeholder="Em branco: usa o WOD do dia acima" />
          </label>
        ))}
      </div>
    </div>
  );
}

/** Problema que impede salvar os tipos novos (ou null). */
export function validateMoreApp(kind, c) {
  if (kind === 'lottery' && !c.games?.length) return 'Escolha pelo menos uma modalidade.';
  if (kind === 'agro' && !c.items?.length) return 'Escolha pelo menos um produto.';
  if (kind === 'tribute' && !String(c.name || '').trim()) return 'Escreva o nome do aniversariante.';
  if (kind === 'safety' && !/^\d{4}-\d{2}-\d{2}$/.test(c.since || '')) return 'Escolha a data a partir da qual conta (o último acidente).';
  if (kind === 'highlight' && !String(c.name || '').trim()) return 'Escreva o nome da pessoa.';
  if (kind === 'notices' && (c.notices || []).some((n) => !String(n.title || '').trim() && !String(n.text || '').trim())) return 'Tem um recado vazio: escreva o título ou o texto, ou remova.';
  if (kind === 'classes' && !parseClasses(c.list).length) return 'Escreva pelo menos uma aula, por exemplo: seg 07:00-08:00 Spinning.';
  if (kind === 'room' && !safeHttpUrl(String(c.url || '').replace(/^webcal:/i, 'https:'))) return 'Cole o endereço público da agenda da sala (.ics).';
  if (kind === 'quiz' && c.useBank === false && !parseQuiz(c.list).length) return 'Escreva perguntas ou ligue o banco de perguntas.';
  if (kind === 'cinema' && !(c.movies || []).some((m) => m.title && youtubeId(m.url))) return 'Coloque pelo menos um filme com o trailer do YouTube.';
  if (kind === 'survey') {
    const qs = (c.questions || []).filter((q) => String(q.text || '').trim());
    if (!qs.length) return 'Escreva pelo menos uma pergunta.';
    if (qs.some((q) => q.type === 'choice' && (q.options || []).filter((o) => o.trim()).length < 2)) return 'Perguntas de múltipla escolha precisam de pelo menos 2 respostas.';
  }
  if (kind === 'powerbi' && !powerBiUrl(c.url)) return 'Cole o link de "Publicar na Web" do Power BI (app.powerbi.com/view?r=…).';
  if (kind === 'html' && !String(c.code || '').trim()) return 'Cole o código.';
  if (kind === 'livequiz' && !liveQuestions(c.list).length) return 'Escreva pelo menos uma pergunta (pergunta | certa | errada).';
  if (kind === 'nowplaying' && !c.zoneId) return 'Escolha a zona de som da Soundtrack.';
  if (kind === 'spotify' && !spotifyLink(c.url)) return 'Cole o link da playlist do Spotify (open.spotify.com/playlist/…).';
  if (kind === 'spotify' && c.vote && musicTracks(c.tracks).length < 2) return 'Para a votação, escreva pelo menos 2 músicas (uma por linha).';
  if (kind === 'radio' && !audioKind(c.url)) return 'Cole o link direto do áudio da rádio (começando com https://).';
  if (kind === 'youtube') {
    if (c.source === 'playlist' && !youtubePlaylistId(c.url)) return 'Cole o link de uma playlist do YouTube (com list=…).';
    if (c.source === 'live' && !youtubeChannelId(c.channel)) return 'Cole o link do canal (youtube.com/channel/UC…) ou o id que começa com UC.';
  }
  return null;
}
