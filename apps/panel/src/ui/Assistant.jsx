import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  agentToolsFor, toolSpec, isAgentAction, agentTool, runAgentRead, planAgentAction, execAgentAction,
  agentSystemPrompt, normalizeAgentSettings, AGENT_SUGGESTIONS, AGENT_PERSONA, AGENT_ROLE_INTRO, ROLE_LABEL,
  coachSteps, coachActive, countLogin, normalizeCoach, coachGreeting, coachNext, VERA_COACH_LOGINS, formatBytes, formatDuration,
  companyProfile, businessProfile, TOUR_TITLES,
} from '@vertice/shared';
import { AppView } from '@vertice/shared/apps';
import { useSession } from '../session.jsx';
import { api } from '../data/api.js';
import { useCol } from '../data/hooks.js';
import { rebuildManifests } from '../data/manifests.js';
import { MEDIA_ACCEPT, mediaProblem, uploadMedia, visionThumb } from '../data/mediaUpload.js';
import { Icon } from './Icon.jsx';
import { useGuide } from './SetupGuide.jsx';
import { useTour } from './Tour.jsx';

const MAX_STEPS = 10;
const MAX_FILES = 10;
const MAX_VISION = 6; // miniaturas que a Vera "vê" por mensagem
const loginKey = (uid, cid) => `vx-vera-entrada:${uid}:${cid}`;
const pauseKey = (uid, cid) => `vx-vera-pausa:${uid}:${cid}`;
const sessionFlag = (k, set) => {
  try {
    if (set) { sessionStorage.setItem(k, '1'); return true; }
    return sessionStorage.getItem(k) === '1';
  } catch { return false; }
};

/** Abre a Vera de qualquer lugar do painel (guia, cartões, ajuda). Com `text`, já manda o pedido. */
export function openVera(text = '') {
  window.dispatchEvent(new CustomEvent('vx-vera', { detail: { text } }));
}

const helloKey = (uid, cid) => `vx-vera-ola:${uid}:${cid}`;

/**
 * Assistente de IA: a pessoa pede em texto ("quais telas estão fora do ar?", "reinicie a TV do caixa")
 * e confirma as ações com um clique. A IA só escolhe as ferramentas; quem executa é o painel, com o
 * login de quem pediu (as regras do Firestore conferem o papel de novo).
 */
export function Assistant() {
  const { company, companyId, member, user, role, profile, base, can } = useSession();
  const guide = useGuide();
  const tourApi = useTour();
  const navigate = useNavigate();
  const settings = normalizeAgentSettings(company?.assistant);
  const [open, setOpen] = useState(false);
  const [hello, setHello] = useState(false); // balão de boas-vindas do perfil (primeira entrada)
  const [msgs, setMsgs] = useState([]); // conversa no formato da API
  const [view, setView] = useState([]); // o que aparece na tela
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false); // resposta chegando aos poucos
  const [pending, setPending] = useState(null); // { plan, resolve }
  const [input, setInput] = useState('');
  const [left, setLeft] = useState(null);
  const listRef = useRef(null);
  const fileRef = useRef(null);
  const [files, setFiles] = useState([]); // anexos: { key, name, size, progress, error, media, preview, b64 }
  const [drag, setDrag] = useState(false);

  // Acompanhamento dos primeiros acessos: lê o cadastro em tempo real para saber o passo.
  const coachOn = !!(company && companyId && user?.uid);
  const cMedia = useCol(coachOn ? `${base}/media` : null);
  const cPlaylists = useCol(coachOn ? `${base}/playlists` : null);
  const cSchedules = useCol(coachOn ? `${base}/schedules` : null);
  const cScreens = useCol(coachOn ? `${base}/screens` : null);
  const loaded = !!(cMedia && cPlaylists && cSchedules && cScreens && profile);
  const steps = useMemo(() => coachSteps({ media: cMedia || [], playlists: cPlaylists || [], schedules: cSchedules || [], screens: cScreens || [], company: company || {} }), [cMedia, cPlaylists, cSchedules, cScreens, company?.profile?.segment]); // eslint-disable-line react-hooks/exhaustive-deps
  const segment = companyProfile(company);
  // Tutorial na tela (um plano acima do painel): a Vera fecha o chat, mostra onde clicar e volta no fim.
  const startTour = (id) => {
    const has = { media: (cMedia || []).length, playlists: (cPlaylists || []).length, schedules: (cSchedules || []).length };
    setOpen(false);
    setHello(false);
    tourApi.start(id, { segment, has }, (finished) => {
      if (!finished) return;
      setView((v) => [...v, { k: `tour-${Date.now()}`, who: 'bot', text: `Pronto, terminamos "${TOUR_TITLES[id]}". Quando quiser, eu mostro o próximo passo na tela ou faço junto com você aqui.` }]);
      setOpen(true);
    });
  };
  const coach = normalizeCoach(profile?.vera?.[companyId]);
  const coaching = loaded && coachActive(coach, steps);
  const [coachHidden, setCoachHidden] = useState(() => (user?.uid && companyId ? sessionFlag(pauseKey(user.uid, companyId)) : false));
  const [coachSmall, setCoachSmall] = useState(false);
  const saveCoach = (patch) => api.update(`users/${user.uid}`, { vera: { ...(profile?.vera || {}), [companyId]: { ...coach, ...patch } } }).catch(() => {});

  const tools = useMemo(() => agentToolsFor(role, settings).map(toolSpec), [role, company?.assistant]); // eslint-disable-line react-hooks/exhaustive-deps
  const actor = member?.name || user?.name || user?.email || '';
  const ctx = useMemo(() => ({
    store: api, cid: companyId, role, actor, now: () => Date.now(), NOW: api.NOW, mediaServerUrl: api.mediaServerUrl || '',
    rebuild: (ids) => rebuildManifests(companyId, ids), qrStats: api.qrStats ? () => api.qrStats(companyId) : null,
    showTour: (id) => setTimeout(() => startTourRef.current?.(id), 600),
  }), [companyId, role, actor]);
  const startTourRef = useRef(null);
  startTourRef.current = startTour;

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [view, pending, busy]);

  // Pedidos de outras partes do painel (guia da primeira tela, ajuda): abre e, se vier texto, já pergunta.
  const sendRef = useRef(null);
  useEffect(() => {
    const on = (e) => {
      setOpen(true);
      setHello(false);
      const t = e.detail?.text;
      if (t) setTimeout(() => sendRef.current?.(t), 50);
    };
    window.addEventListener('vx-vera', on);
    return () => window.removeEventListener('vx-vera', on);
  }, []);

  // Primeira entrada desta pessoa nesta empresa: a Vera se apresenta para o perfil dela.
  // Com o guia da primeira tela aberto, quem apresenta a Vera é o guia (sem dois balões ao mesmo tempo).
  const guideOn = !!(guide?.state?.active && !guide.state.min);
  useEffect(() => {
    if (!user?.uid || !companyId || !settings.enabled || guideOn || !loaded || coaching) return;
    try {
      if (localStorage.getItem(helloKey(user.uid, companyId))) return;
      localStorage.setItem(helloKey(user.uid, companyId), String(Date.now()));
    } catch { return; }
    const t = setTimeout(() => setHello(true), 1500);
    return () => clearTimeout(t); // eslint-disable-line consistent-return
  }, [user?.uid, companyId, settings.enabled, guideOn, loaded, coaching]);

  // Conta a entrada (uma por sessão do navegador).
  const counted = useRef(false);
  const [entry, setEntry] = useState(null); // estado do acompanhamento depois de contar esta entrada
  useEffect(() => {
    if (!loaded || counted.current || !settings.enabled) return;
    counted.current = true;
    const key = loginKey(user.uid, companyId);
    let next = coach;
    if (!sessionFlag(key)) {
      sessionFlag(key, true);
      next = countLogin(coach);
      if (!coach.dismissed && !coach.doneAt && coach.logins <= VERA_COACH_LOGINS) saveCoach(next);
    }
    setEntry(next);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // No acompanhamento a Vera abre sozinha uma vez por sessão; se o guia da primeira tela estiver na
  // frente, espera ele fechar ou minimizar (ele mesmo apresenta a Vera).
  const autoOpened = useRef(false);
  // O guia da primeira tela cuida de instalar e parear a TV; do cadastro de conteúdo em diante, a Vera assume.
  const guideStep = guide?.progress?.next?.id || null;
  const handOff = guideOn && ['media', 'playlist', 'publish'].includes(guideStep);
  useEffect(() => {
    if (!entry || autoOpened.current || (guideOn && !handOff) || !coachActive(entry, steps) || sessionFlag(pauseKey(user.uid, companyId))) return;
    const t = setTimeout(() => {
      autoOpened.current = true;
      if (handOff) guide.stop();
      setHello(false);
      setView((v) => (v.length ? v : [{ k: 'coach-hi', who: 'bot', text: coachGreeting({ first: (actor || '').split(' ')[0], login: entry.logins, steps }) }]));
      // Nos primeiros acessos a Vera ensina por cima da tela: abre o tutorial do próximo passo.
      const nx = coachNext(steps);
      if (nx && can('editor')) startTour(nx.id);
      else setOpen(true);
    }, 1200);
    return () => clearTimeout(t); // eslint-disable-line consistent-return
  }, [entry, guideOn, handOff]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tudo cadastrado durante o acompanhamento: marca como concluído (a Vera para de abrir sozinha).
  useEffect(() => {
    if (loaded && coach.logins >= 1 && !coach.doneAt && !coach.dismissed && coach.logins <= VERA_COACH_LOGINS && steps.every((x) => x.done)) {
      saveCoach({ doneAt: Date.now() });
      setView((v) => (v.length ? [...v, { k: 'coach-done', who: 'tool', text: 'Primeiros passos concluídos: mídias, blocos e grade prontos, e as telas já seguem a programação.' }] : v));
    }
  }, [loaded, steps]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!company || !settings.enabled) return null;
  const intro = AGENT_ROLE_INTRO[role] || AGENT_ROLE_INTRO.viewer;
  const first = actor ? actor.split(' ')[0] : '';
  const canAttach = can('editor');

  const show = (item) => setView((v) => [...v, { k: `${Date.now()}-${Math.random()}`, ...item }]);
  const system = agentSystemPrompt({
    companyName: company.name, userName: actor, role, timezone: 'America/Recife', whatsapp: company.phone || '',
    today: new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
    coaching: coaching && !coachHidden ? { login: coach.logins, max: VERA_COACH_LOGINS, steps } : null,
    business: segment ? businessProfile(segment) : null,
  });

  /** Espera a pessoa confirmar ou cancelar o cartão da ação. */
  const askConfirm = (plan) => new Promise((resolve) => setPending({ plan, resolve }));

  async function converse(history) {
    let h = history;
    for (let step = 0; step < MAX_STEPS; step++) {
      // O texto aparece conforme a IA escreve: uma mensagem "viva" que o fim da resposta só confirma.
      let liveKey = null;
      let acc = '';
      const onText = (d) => {
        acc += d;
        if (!acc.trim()) return;
        if (!liveKey) {
          liveKey = `live-${Date.now()}-${Math.random()}`;
          const k = liveKey;
          setLive(true);
          setView((v) => [...v, { k, who: 'bot', text: acc.trimStart() }]);
        } else {
          const k = liveKey;
          const t = acc.trimStart();
          setView((v) => v.map((m) => (m.k === k ? { ...m, text: t } : m)));
        }
      };
      let r;
      try { r = await api.aiAgent(companyId, { system, tools, messages: lighten(h) }, onText); } finally { setLive(false); }
      if (r.left != null) setLeft(r.left);
      const content = r.content || [];
      h = [...h, { role: 'assistant', content }];
      setMsgs(h);
      const finalText = content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (liveKey) {
        const k = liveKey;
        setView((v) => (finalText ? v.map((m) => (m.k === k ? { ...m, text: finalText } : m)) : v.filter((m) => m.k !== k)));
      } else {
        for (const b of content) if (b.type === 'text' && b.text.trim()) show({ who: 'bot', text: b.text.trim() });
      }
      const uses = content.filter((b) => b.type === 'tool_use');
      if (!uses.length) return;
      const results = [];
      for (const u of uses) {
        const t = agentTool(u.name);
        if (!t) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Ferramenta desconhecida.', is_error: true }); continue; }
        if (!isAgentAction(u.name)) {
          show({ who: 'tool', text: `${t.title}…` });
          const out = await runAgentRead(u.name, u.input, ctx);
          results.push({ type: 'tool_result', tool_use_id: u.id, content: out.text, is_error: !out.ok });
          continue;
        }
        const plan = await planAgentAction(u.name, u.input, ctx, company.assistant);
        if (!plan.ok) { results.push({ type: 'tool_result', tool_use_id: u.id, content: plan.text, is_error: true }); continue; }
        const ok = await askConfirm({ ...plan, title: t.title });
        setPending(null);
        if (!ok) {
          show({ who: 'tool', text: 'Cancelado. Nada foi mudado.' });
          results.push({ type: 'tool_result', tool_use_id: u.id, content: 'A pessoa cancelou. Nada foi feito.' });
          continue;
        }
        show({ who: 'tool', text: `${t.title}: confirmado por ${actor || 'você'}` });
        try {
          const done = await execAgentAction(u.name, plan.plan, ctx, company.assistant);
          results.push({ type: 'tool_result', tool_use_id: u.id, content: done.text, is_error: !done.ok });
        } catch (e) {
          results.push({ type: 'tool_result', tool_use_id: u.id, content: `Não deu certo: ${e.message}`, is_error: true });
        }
      }
      h = [...h, { role: 'user', content: results }];
      setMsgs(h);
    }
  }

  async function send(textIn) {
    const t = String(textIn ?? input).trim();
    const ready = textIn == null ? files.filter((f) => f.media) : [];
    if ((!t && !ready.length) || busy || uploading) return;
    setInput('');
    if (ready.length) setFiles((fs) => fs.filter((f) => !f.media));
    setCoachSmall(true);
    show({ who: 'me', text: t || (ready.length === 1 ? 'Anexei um arquivo.' : `Anexei ${ready.length} arquivos.`), files: ready.map((f) => ({ key: f.key, name: f.name, preview: f.preview, type: f.media.type })) });
    setBusy(true);
    try {
      let content = t;
      if (ready.length) {
        const lines = ready.map((f) => {
          const m = f.media;
          const kind = m.type === 'video' ? `vídeo ${m.width}×${m.height}${m.durationSec ? `, ${formatDuration(m.durationSec)}` : ''}` : `imagem ${m.width}×${m.height}`;
          return `- [id:${m.id}] ${m.name} (${kind}, ${formatBytes(m.sizeBytes)})`;
        });
        const head = t || 'Anexei estes arquivos. Me ajuda a cadastrar?';
        content = [
          { type: 'text', text: `${head}\n\nAnexos já enviados para Mídias:\n${lines.join('\n')}` },
          ...ready.filter((f) => f.b64).slice(0, MAX_VISION).map((f) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.b64 } })),
        ];
      }
      await converse(trimHistory([...msgs, { role: 'user', content }]));
    } catch (e) {
      show({ who: 'error', text: e.message || 'O assistente não respondeu agora.' });
    } finally {
      setBusy(false);
    }
  }

  /** Anexos: envia para Mídias na hora (com barra de progresso) e deixa prontos para a próxima mensagem. */
  async function addFiles(list) {
    const all = [...(list || [])];
    if (!all.length) return;
    if (!canAttach) { show({ who: 'error', text: 'Anexar mídias é para editores e administradores.' }); return; }
    const room = MAX_FILES - files.length;
    const pick = all.slice(0, Math.max(0, room));
    if (all.length > pick.length) show({ who: 'error', text: `Até ${MAX_FILES} arquivos por vez.` });
    let budget = company.storageQuotaMB ? company.storageQuotaMB * 1048576 - (company.storageUsedBytes || 0) : null;
    const rows = pick.map((file) => ({ key: `${Date.now()}-${Math.random()}`, file, name: file.name, size: file.size, progress: 0 }));
    setFiles((fs) => [...fs, ...rows.map(({ file, ...r }) => r)]);
    const patch = (key, p) => setFiles((fs) => fs.map((x) => (x.key === key ? { ...x, ...p } : x)));
    for (const r of rows) {
      const problem = mediaProblem(r.file, budget);
      if (problem) { patch(r.key, { error: r.file.type === 'application/pdf' ? 'PDF: envie em Conteúdo › Mídias (vira uma página por imagem).' : problem }); continue; }
      try {
        const media = await uploadMedia({ base, file: r.file, actor, onProgress: (p) => patch(r.key, { progress: p }) });
        if (budget != null) budget -= r.file.size;
        const b64 = await visionThumb(r.file, media.meta);
        const preview = b64 ? `data:image/jpeg;base64,${b64}` : media.thumbUrl || null;
        const { meta, ...m } = media;
        patch(r.key, { media: m, b64, preview, progress: 1 });
      } catch (e) {
        patch(r.key, { error: e.message || 'Não deu para enviar.' });
      }
    }
  }
  const uploading = files.some((f) => !f.media && !f.error);
  const fabDrag = useDraggableFab();

  sendRef.current = send;
  const reset = () => { setMsgs([]); setView([]); setPending(null); setFiles((fs) => fs.filter((f) => f.media)); };
  const next = coachNext(steps);
  const doneCount = steps.filter((x) => x.done).length;
  const pauseCoach = () => { sessionFlag(pauseKey(user.uid, companyId), true); setCoachHidden(true); show({ who: 'tool', text: 'Acompanhamento pausado até a próxima entrada. É só me chamar se precisar.' }); };
  const stopCoach = () => { saveCoach({ dismissed: true }); setCoachHidden(true); show({ who: 'tool', text: 'Combinado: não abro mais sozinha. Continuo aqui no botão "Fale com a Vera".' }); };
  const showCoach = coaching && !coachHidden;

  return (
    <>
      {!open && hello && (
        <div className="vx-va-hello" role="dialog" aria-label={`${AGENT_PERSONA.name} se apresenta`}>
          <button type="button" className="vx-va-icon vx-va-hello-x" onClick={() => setHello(false)} aria-label="Fechar"><Icon name="x" /></button>
          <div className="vx-va-hello-head"><VeraAvatar size={40} /><div><b>{AGENT_PERSONA.greeting(first).split('!')[0]}!</b><span>Perfil {intro.label}</span></div></div>
          <p>{intro.text}</p>
          <div className="vx-va-hello-actions">
            <button type="button" className="vx-btn vx-btn-sm vx-btn-primary" onClick={() => { setHello(false); setOpen(true); }}>Conversar com a {AGENT_PERSONA.name}</button>
            <button type="button" className="vx-btn vx-btn-sm" onClick={() => setHello(false)}>Depois</button>
          </div>
        </div>
      )}
      {!open && !guideOn && (
        <button type="button" className="vx-va-fab" {...fabDrag.props(() => setOpen(true))} title="Arraste para mover" aria-label={`Falar com a ${AGENT_PERSONA.name}, assistente de IA`}>
          <VeraAvatar size={30} /><span>Fale com a {AGENT_PERSONA.name}</span>
        </button>
      )}
      {open && (
        <section className={`vx-va ${drag ? 'is-drag' : ''}`} aria-label={`${AGENT_PERSONA.name}, assistente de IA`}
          onDragOver={(e) => { if (canAttach && e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
          onDrop={(e) => { if (!canAttach) return; e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}>
          {drag && <div className="vx-va-drop"><Icon name="upload" />Solte para enviar à Vera</div>}
          <header className="vx-va-head">
            <VeraAvatar size={38} />
            <div>
              <b>{AGENT_PERSONA.name} <span className="vx-va-badge">IA</span></b>
              <span>{AGENT_PERSONA.tagline}</span>
            </div>
            <div className="vx-va-head-actions">
              {view.length > 0 && <button type="button" className="vx-va-icon" onClick={reset} title="Nova conversa" aria-label="Nova conversa"><Icon name="sync" /></button>}
              <button type="button" className="vx-va-icon" onClick={() => setOpen(false)} title="Fechar" aria-label="Fechar"><Icon name="x" /></button>
            </div>
          </header>
          {showCoach && (
            <CoachCard steps={steps} next={next} done={doneCount} login={coach.logins} small={coachSmall} onToggle={() => setCoachSmall((v) => !v)}
              onDo={(st) => send(st.prompt)} onShow={(st) => startTour(st.id)} onAttach={canAttach ? () => fileRef.current?.click() : null}
              onPause={pauseCoach} onStop={stopCoach} busy={busy} />
          )}
          <div className="vx-va-list" ref={listRef}>
            {!view.length && (
              <div className="vx-va-empty">
                <VeraAvatar size={56} />
                <p>{AGENT_PERSONA.greeting(first)}</p>
                <p className="vx-va-role">{intro.text}</p>
                <div className="vx-va-sugs">
                  {[...new Set([...intro.suggestions, ...AGENT_SUGGESTIONS])].slice(0, 5).map((s) => <button key={s} type="button" onClick={() => send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {view.map((m) => (
              m.who === 'tool'
                ? <div key={m.k} className="vx-va-tool"><Icon name="check" />{m.text}</div>
                : m.who === 'bot'
                  ? <div key={m.k} className="vx-va-row"><VeraAvatar size={24} /><div className="vx-va-msg is-bot">{m.text}</div></div>
                  : (
                    <div key={m.k} className={`vx-va-msg is-${m.who}`}>
                      {m.files?.length > 0 && (
                        <div className="vx-va-files">
                          {m.files.map((f) => (
                            <span key={f.key} className="vx-va-file" title={f.name}>
                              {f.preview ? <img src={f.preview} alt="" /> : <Icon name={f.type === 'video' ? 'video' : 'image'} />}
                            </span>
                          ))}
                        </div>
                      )}
                      {m.text}
                    </div>
                  )
            ))}
            {pending && <ConfirmCard plan={pending.plan} onAnswer={(ok) => pending.resolve(ok)} />}
            {busy && !pending && !live && <div className="vx-va-row"><VeraAvatar size={24} /><div className="vx-va-typing" aria-label={`${AGENT_PERSONA.name} está pensando`}><i /><i /><i /></div></div>}
          </div>
          {files.length > 0 && (
            <div className="vx-va-attach" aria-label="Anexos">
              {files.map((f) => (
                <div key={f.key} className={`vx-va-chip ${f.error ? 'is-error' : f.media ? 'is-ok' : ''}`} title={f.error || f.name}>
                  {f.preview ? <img src={f.preview} alt="" /> : <Icon name={f.error ? 'alert' : 'upload'} />}
                  <span><b>{f.media?.name || f.name}</b><small>{f.error || (f.media ? `${formatBytes(f.size)} · em Mídias` : `Enviando ${Math.round((f.progress || 0) * 100)}%`)}</small></span>
                  {!f.media && !f.error && <i className="vx-va-chip-bar" style={{ width: `${Math.round((f.progress || 0) * 100)}%` }} />}
                  {(f.media || f.error) && <button type="button" className="vx-va-icon" aria-label={`Tirar ${f.name} desta mensagem`} onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))}><Icon name="x" /></button>}
                </div>
              ))}
            </div>
          )}
          <form className="vx-va-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
            {canAttach && (
              <>
                <button type="button" className="vx-va-clip" onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Anexar imagens ou vídeos" title="Anexar imagens ou vídeos (vão para Mídias)"><Icon name="upload" /></button>
                <input ref={fileRef} type="file" multiple accept={MEDIA_ACCEPT} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
              </>
            )}
            <textarea rows={1} value={input} placeholder={files.some((f) => f.media) ? 'Conte para que servem esses arquivos (ou só envie)…' : 'Escreva sua dúvida ou pedido…'} disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => { const fl = [...(e.clipboardData?.files || [])]; if (fl.length && canAttach) { e.preventDefault(); addFiles(fl); } }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <button type="submit" className="vx-va-send" disabled={busy || uploading || (!input.trim() && !files.some((f) => f.media))} aria-label="Enviar"><Icon name="send" /></button>
          </form>
          <footer className="vx-va-foot">
            Você pede como {ROLE_LABEL[role] || role}: a {AGENT_PERSONA.name} só faz o que o seu papel permite.{left != null ? ` ${left} mensagens hoje.` : ''}
          </footer>
        </section>
      )}
    </>
  );
}

/** Conversa longa: guarda as últimas mensagens, começando sempre por um pedido em texto. */
function trimHistory(h, max = 30) {
  if (h.length <= max) return h;
  const from = h.findIndex((m, i) => i >= h.length - max && m.role === 'user' && typeof m.content === 'string');
  return from >= 0 ? h.slice(from) : h.slice(-1);
}

/**
 * As miniaturas das imagens só vão na mensagem em que foram anexadas: nas seguintes viram texto,
 * para a conversa não ficar pesada (o servidor aceita até 400 KB).
 */
function lighten(h) {
  const lastUser = h.map((m) => m.role).lastIndexOf('user');
  return h.map((m, i) => (i !== lastUser && m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'image')
    ? { ...m, content: [...m.content.filter((b) => b.type !== 'image'), { type: 'text', text: '(miniaturas dos anexos enviadas antes)' }] }
    : m));
}

/** Primeiros passos com a Vera: o que já está cadastrado e o próximo passo, com "fazer junto". */
function CoachCard({ steps, next, done, login, small, onToggle, onDo, onShow, onAttach, onPause, onStop, busy }) {
  const [confirmStop, setConfirmStop] = useState(false);
  return (
    <div className={`vx-va-coach ${small ? 'is-small' : ''}`}>
      <button type="button" className="vx-va-coach-head" onClick={onToggle} aria-expanded={!small}>
        <span><b>Primeiros passos</b><small>{done} de {steps.length} · entrada {Math.min(login, VERA_COACH_LOGINS)} de {VERA_COACH_LOGINS}</small></span>
        <i className="vx-va-coach-bar"><i style={{ width: `${(done / steps.length) * 100}%` }} /></i>
        <Icon name={small ? 'maximize' : 'minimize'} />
      </button>
      {!small && (
        <>
          <ol className="vx-va-steps">
            {steps.map((st, i) => (
              <li key={st.id} className={st.done ? 'is-done' : st === next ? 'is-now' : ''}>
                <span className="vx-va-step-n">{st.done ? <Icon name="check" /> : i + 1}</span>
                <div>
                  <b>{st.title}</b>
                  {st === next && (
                    <>
                      <p>{st.text}</p>
                      <div className="vx-va-step-actions">
                        {st.id === 'midias' && onAttach && <button type="button" className="vx-btn vx-btn-sm vx-btn-primary" onClick={onAttach} disabled={busy}><Icon name="upload" />Anexar arquivos</button>}
                        <button type="button" className={`vx-btn vx-btn-sm ${st.id === 'midias' && onAttach ? '' : 'vx-btn-primary'}`} onClick={() => onDo(st)} disabled={busy}><Icon name="sparkles" />Fazer com a Vera</button>
                        <button type="button" className="vx-btn vx-btn-sm" onClick={() => onShow(st)}><Icon name="eye" />Me mostre na tela</button>
                      </div>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div className="vx-va-coach-foot">
            {confirmStop ? (
              <>
                <span>Parar o acompanhamento de vez?</span>
                <button type="button" className="vx-btn vx-btn-sm" onClick={() => setConfirmStop(false)}>Não</button>
                <button type="button" className="vx-btn vx-btn-sm vx-btn-primary" onClick={onStop}>Sim, parar</button>
              </>
            ) : (
              <>
                <button type="button" className="vx-link" onClick={onPause}>Agora não</button>
                <button type="button" className="vx-link" onClick={() => setConfirmStop(true)}>Não preciso de ajuda</button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Cartão de confirmação de uma ação (com a prévia da peça, quando é arte do Estúdio). */
function ConfirmCard({ plan, onAnswer }) {
  const [done, setDone] = useState(false);
  const answer = (ok) => { if (done) return; setDone(true); onAnswer(ok); };
  return (
    <div className={`vx-va-confirm ${plan.danger ? 'is-danger' : ''}`}>
      <span className="vx-overline">{plan.title}</span>
      <b>{plan.summary}</b>
      {plan.details?.length > 0 && <ul>{plan.details.map((d) => <li key={d}>{d}</li>)}</ul>}
      {plan.preview?.kind === 'studio' && (
        <div className="vx-va-preview"><AppView app={{ kind: 'studio', config: plan.preview.config }} preview /></div>
      )}
      <div className="vx-va-confirm-actions">
        <button type="button" className={`vx-btn vx-btn-sm ${plan.danger ? 'vx-btn-alert' : 'vx-btn-primary'}`} disabled={done} onClick={() => answer(true)}><Icon name="check" />Confirmar</button>
        <button type="button" className="vx-btn vx-btn-sm" disabled={done} onClick={() => answer(false)}>Cancelar</button>
      </div>
    </div>
  );
}

/** Avatar da Vera: o chevron dourado do Vértice com o ponto de luz no vértice. */
export function VeraAvatar({ size = 32 }) {
  return (
    <svg className="vx-vera" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="vera-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1B3A78" /><stop offset="1" stopColor="#0A1A44" /></linearGradient>
        <linearGradient id="vera-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F3C566" /><stop offset="1" stopColor="#E8A93A" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="url(#vera-bg)" />
      <path d="M15 20 L32 45 L49 20" fill="none" stroke="url(#vera-v)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M24 20 L32 32 L40 20" fill="none" stroke="#FFFFFF" strokeOpacity=".22" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle className="vx-vera-dot" cx="32" cy="51.5" r="3.4" fill="#FFFFFF" />
      <circle cx="47.5" cy="13.5" r="2.2" fill="#F3C566" />
    </svg>
  );
}

/**
 * Botão flutuante que o usuário arrasta para onde não atrapalha (ele cobria outros botões).
 * A posição fica salva neste navegador. Toque curto abre; arrastar move.
 */
const FAB_KEY = 'vx-vera-fab';
function useDraggableFab() {
  const [pos, setPos] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem(FAB_KEY) || 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null; } catch { return null; }
  });
  const st = useRef(null);
  const clamp = (x, y, el) => {
    const w = el?.offsetWidth || 60, h = el?.offsetHeight || 50;
    return { x: Math.min(Math.max(8, x), window.innerWidth - w - 8), y: Math.min(Math.max(8, y), window.innerHeight - h - 8) };
  };
  useEffect(() => {
    const onResize = () => setPos((p) => (p ? clamp(p.x, p.y) : p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return {
    props(onClick) {
      return {
        style: pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', touchAction: 'none' } : { touchAction: 'none' },
        onPointerDown: (e) => {
          const r = e.currentTarget.getBoundingClientRect();
          st.current = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false, el: e.currentTarget };
          e.currentTarget.setPointerCapture?.(e.pointerId);
        },
        onPointerMove: (e) => {
          const d = st.current;
          if (!d) return;
          const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
          if (!d.moved && Math.hypot(dx, dy) < 6) return;
          d.moved = true;
          setPos(clamp(d.ox + dx, d.oy + dy, d.el));
        },
        onPointerUp: (e) => {
          const d = st.current;
          st.current = null;
          if (!d) return;
          if (d.moved) { setPos((p) => { try { localStorage.setItem(FAB_KEY, JSON.stringify(p)); } catch { /* sem armazenamento */ } return p; }); return; }
          onClick();
        },
        onClick: (e) => e.preventDefault(),
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } },
      };
    },
  };
}
