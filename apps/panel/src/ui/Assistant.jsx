import { useEffect, useMemo, useRef, useState } from 'react';
import {
  agentToolsFor, toolSpec, isAgentAction, agentTool, runAgentRead, planAgentAction, execAgentAction,
  agentSystemPrompt, normalizeAgentSettings, AGENT_SUGGESTIONS, AGENT_PERSONA, AGENT_ROLE_INTRO, ROLE_LABEL,
} from '@vertice/shared';
import { AppView } from '@vertice/shared/apps';
import { useSession } from '../session.jsx';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { Icon } from './Icon.jsx';
import { useGuide } from './SetupGuide.jsx';

const MAX_STEPS = 8;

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
  const { company, companyId, member, user, role } = useSession();
  const guide = useGuide();
  const settings = normalizeAgentSettings(company?.assistant);
  const [open, setOpen] = useState(false);
  const [hello, setHello] = useState(false); // balão de boas-vindas do perfil (primeira entrada)
  const [msgs, setMsgs] = useState([]); // conversa no formato da API
  const [view, setView] = useState([]); // o que aparece na tela
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // { plan, resolve }
  const [input, setInput] = useState('');
  const [left, setLeft] = useState(null);
  const listRef = useRef(null);
  const tools = useMemo(() => agentToolsFor(role, settings).map(toolSpec), [role, company?.assistant]); // eslint-disable-line react-hooks/exhaustive-deps
  const actor = member?.name || user?.name || user?.email || '';
  const ctx = useMemo(() => ({
    store: api, cid: companyId, role, actor, now: () => Date.now(), NOW: api.NOW, mediaServerUrl: api.mediaServerUrl || '',
    rebuild: (ids) => rebuildManifests(companyId, ids), qrStats: api.qrStats ? () => api.qrStats(companyId) : null,
  }), [companyId, role, actor]);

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
    if (!user?.uid || !companyId || !settings.enabled || guideOn) return;
    try {
      if (localStorage.getItem(helloKey(user.uid, companyId))) return;
      localStorage.setItem(helloKey(user.uid, companyId), String(Date.now()));
    } catch { return; }
    const t = setTimeout(() => setHello(true), 1500);
    return () => clearTimeout(t); // eslint-disable-line consistent-return
  }, [user?.uid, companyId, settings.enabled, guideOn]);

  if (!company || !settings.enabled) return null;
  const intro = AGENT_ROLE_INTRO[role] || AGENT_ROLE_INTRO.viewer;
  const first = actor ? actor.split(' ')[0] : '';

  const show = (item) => setView((v) => [...v, { k: `${Date.now()}-${Math.random()}`, ...item }]);
  const system = agentSystemPrompt({
    companyName: company.name, userName: actor, role, timezone: 'America/Recife', whatsapp: company.phone || '',
    today: new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
  });

  /** Espera a pessoa confirmar ou cancelar o cartão da ação. */
  const askConfirm = (plan) => new Promise((resolve) => setPending({ plan, resolve }));

  async function converse(history) {
    let h = history;
    for (let step = 0; step < MAX_STEPS; step++) {
      const r = await api.aiAgent(companyId, { system, tools, messages: h });
      if (r.left != null) setLeft(r.left);
      const content = r.content || [];
      h = [...h, { role: 'assistant', content }];
      setMsgs(h);
      for (const b of content) if (b.type === 'text' && b.text.trim()) show({ who: 'bot', text: b.text.trim() });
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
    if (!t || busy) return;
    setInput('');
    show({ who: 'me', text: t });
    setBusy(true);
    try {
      await converse(trimHistory([...msgs, { role: 'user', content: t }]));
    } catch (e) {
      show({ who: 'error', text: e.message || 'O assistente não respondeu agora.' });
    } finally {
      setBusy(false);
    }
  }

  sendRef.current = send;
  const reset = () => { setMsgs([]); setView([]); setPending(null); };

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
        <button type="button" className="vx-va-fab" onClick={() => setOpen(true)} aria-label={`Falar com a ${AGENT_PERSONA.name}, assistente de IA`}>
          <VeraAvatar size={30} /><span>Fale com a {AGENT_PERSONA.name}</span>
        </button>
      )}
      {open && (
        <section className="vx-va" aria-label={`${AGENT_PERSONA.name}, assistente de IA`}>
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
                  : <div key={m.k} className={`vx-va-msg is-${m.who}`}>{m.text}</div>
            ))}
            {pending && <ConfirmCard plan={pending.plan} onAnswer={(ok) => pending.resolve(ok)} />}
            {busy && !pending && <div className="vx-va-row"><VeraAvatar size={24} /><div className="vx-va-typing" aria-label={`${AGENT_PERSONA.name} está pensando`}><i /><i /><i /></div></div>}
          </div>
          <form className="vx-va-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea rows={1} value={input} placeholder="Escreva sua dúvida ou pedido…" disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <button type="submit" className="vx-va-send" disabled={busy || !input.trim()} aria-label="Enviar"><Icon name="send" /></button>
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
