import { useEffect, useMemo, useRef, useState } from 'react';
import simbolo from '@vertice/shared/brand/vertice-simbolo.svg';
import { mockBridge } from './mock.js';

const api = window.vxi || mockBridge;
const uid = () => Math.random().toString(36).slice(2, 10);
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const ago = (ms) => {
  if (!ms) return 'nunca';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 48 * 60) return `há ${Math.round(m / 60)} h`;
  return `há ${Math.round(m / 1440)} dias`;
};
const cmpV = (a = '0', b = '0') => {
  const pa = String(a).split('.').map(Number); const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  return 0;
};

/** Domínio sugerido para um servidor novo: vertice.<domínio da Cloudflare> (vertice2… se já existir). */
function suggestDomain(d, servers = []) {
  if (!d.cfZone) return '';
  const taken = new Set(servers.map((s) => s.domain));
  const base = d.cfSub || 'vertice';
  for (let i = 1; i < 50; i++) { const dom = `${i === 1 ? base : `${base}${i}`}.${d.cfZone}`; if (!taken.has(dom)) return dom; }
  return '';
}

const MODES = [
  { value: 'instalar', label: 'Instalar ou atualizar', help: 'Instala tudo na primeira vez; depois atualiza o código e aplica a configuração. Pode repetir sem medo: mídias e ajustes ficam.' },
  { value: 'config', label: 'Só transmitir a configuração', help: 'Manda as chaves e ajustes desta tela para os servidores e reinicia os serviços, sem mexer no código.' },
  { value: 'atualizar', label: 'Atualizar com volta automática', help: 'Atualiza o código; se o servidor de mídias não subir, volta sozinho para a versão anterior.' },
];

export function App() {
  const [cfg, setCfg] = useState(null);
  const [tab, setTab] = useState('servidores');
  const [payload, setPayload] = useState(null);
  const [info, setInfo] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    api.loadConfig().then(setCfg);
    api.payload().then(setPayload);
    api.appInfo().then(setInfo);
  }, []);
  useEffect(() => { if (cfg) api.warnings(cfg).then(setWarnings); }, [cfg]);
  if (!cfg) return <div className="boot"><img src={simbolo} alt="" width={72} /></div>;

  const update = (next) => { setCfg(next); setSaved(false); };
  const save = async (next = cfg) => { await api.saveConfig(next); setCfg(next); setSaved(true); };

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <img src={simbolo} alt="" width={44} height={24} />
          <div><b>Vértice <i>Servidor</i></b><span>onde o olhar converge</span></div>
        </div>
        <nav>
          {[['servidores', 'Servidores', 'Instalar e transmitir'], ['config', 'Configuração', 'Chaves e ajustes de todos'], ['instalacoes', 'Instalações', 'O que cada agente reporta']].map(([id, t, s]) => (
            <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              <b>{t}</b><span>{s}</span>
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <span className="chip gold">Pacote do servidor {payload?.version || '—'}</span>
          <span>Instalador {info?.version || ''}{api.demo ? ' · demonstração' : ''}</span>
        </div>
      </aside>
      <main>
        {tab === 'servidores' && <Servers cfg={cfg} update={update} save={save} warnings={warnings} payload={payload} goConfig={() => setTab('config')} />}
        {tab === 'config' && <Config cfg={cfg} update={update} save={save} saved={saved} warnings={warnings} />}
        {tab === 'instalacoes' && <Fleet payload={payload} />}
      </main>
    </div>
  );
}

/* ---------------- Servidores ---------------- */

function Servers({ cfg, update, save, warnings, payload, goConfig }) {
  const [edit, setEdit] = useState(null);
  const [sel, setSel] = useState(() => new Set(cfg.servers.map((s) => s.id)));
  const [mode, setMode] = useState('instalar');
  const [run, setRun] = useState(null); // { ids, status: {id: st}, logs: {id: [...]}, current }
  const [view, setView] = useState(null);
  const [test, setTest] = useState({});
  useEffect(() => {
    const offL = api.onLog(({ id, line }) => setRun((r) => (r ? { ...r, logs: { ...r.logs, [id]: [...(r.logs[id] || []), line].slice(-2000) } } : r)));
    const offS = api.onStatus(({ id, status, result, error }) => {
      setRun((r) => (r ? { ...r, status: { ...r.status, [id]: { status, result, error } }, current: status === 'rodando' ? id : r.current } : r));
      if (status === 'rodando') setView(id);
    });
    return () => { offL(); offS(); };
  }, []);
  const running = run && !run.done;
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const ids = cfg.servers.filter((s) => sel.has(s.id)).map((s) => s.id);

  const start = async () => {
    await save();
    setRun({ ids, status: {}, logs: {}, current: ids[0], done: false, mode });
    setView(ids[0]);
    const r = await api.install(ids, mode);
    setRun((x) => ({ ...x, done: true, error: r.error }));
    api.loadConfig().then((c) => update({ ...c }));
  };
  const doTest = async (s) => {
    setTest((t) => ({ ...t, [s.id]: { busy: true } }));
    const r = await api.testSsh(s);
    setTest((t) => ({ ...t, [s.id]: r }));
  };
  const remove = (s) => { if (confirm(`Tirar "${s.name}" da lista? Nada é apagado no servidor.`)) { const next = { ...cfg, servers: cfg.servers.filter((x) => x.id !== s.id) }; update(next); save(next); } };
  const saveServer = (s) => {
    const exists = cfg.servers.some((x) => x.id === s.id);
    const next = { ...cfg, servers: exists ? cfg.servers.map((x) => (x.id === s.id ? s : x)) : [...cfg.servers, s] };
    update(next); save(next); setEdit(null); setSel((x) => new Set([...x, s.id]));
  };
  const outdated = (s) => s.lastResult?.version && payload?.version && cmpV(payload.version, s.lastResult.version) > 0;
  const [clone, setClone] = useState(null); // 'export' | 'import'
  const d = cfg.defaults;
  const newLocal = () => ({ id: uid(), name: 'Servidor central de mídias', kind: 'local', access: d.cloudflareToken ? 'tunel' : 'direto', domain: suggestDomain(d, cfg.servers), extra: '' });
  const duplicate = (s) => setEdit({ ...s, id: uid(), name: `${s.name} (cópia)`, domain: s.kind === 'local' ? suggestDomain(d, cfg.servers) : '', lastResult: undefined, fingerprint: '', tunnelToken: '' });
  // O mais automático: Cloudflare conectada e conta do Firebase prontas = um clique instala aqui.
  const ready = !!(d.cloudflareToken && d.cfZone && d.serviceAccount);
  const quickLocal = async () => {
    const s = newLocal();
    const next = { ...cfg, servers: [...cfg.servers, s] };
    update(next); await save(next);
    setSel(new Set([s.id]));
    setRun({ ids: [s.id], status: {}, logs: {}, current: s.id, done: false, mode: 'instalar' });
    setView(s.id);
    const r = await api.install([s.id], 'instalar');
    setRun((x) => ({ ...x, done: true, error: r.error }));
    api.loadConfig().then((c) => update({ ...c }));
  };

  return (
    <div className="page">
      <header className="head">
        <div>
          <h1>Servidores</h1>
          <p>Instale o servidor do Vértice (mídias, alertas, Vera e o agente de atualização) numa VPS Linux por SSH ou neste Windows, e transmita a mesma configuração para todos de uma vez.</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={() => setEdit({ id: uid(), name: '', kind: 'ssh', host: '', port: 22, user: 'root', auth: 'password', domain: '', extra: '' })}>+ VPS Linux (SSH)</button>
          <button type="button" className="btn" onClick={() => setEdit(newLocal())}>+ Este Windows</button>
          <button type="button" className="btn ghost" onClick={() => setClone('import')}>Importar configuração</button>
          <button type="button" className="btn ghost" disabled={!cfg.servers.length && !d.serviceAccount} onClick={() => setClone('export')}>Clonar para outro servidor</button>
        </div>
      </header>
      {warnings.length > 0 && (
        <div className="note warn"><b>Antes de transmitir</b>{warnings.map((w) => <span key={w}>{w}</span>)}<button type="button" className="link" onClick={goConfig}>Abrir Configuração</button></div>
      )}
      <div className="cards">
        {!cfg.servers.length && (
          <div className="empty quick">
            {ready ? (
              <>
                <b>Tudo pronto para instalar aqui</b>
                <span>Este Windows vira o servidor em <b>https://{suggestDomain(d, [])}</b>, pelo túnel da Cloudflare: o instalador cria o túnel, o DNS e o HTTPS sozinho.</span>
                <button type="button" className="btn primary big" disabled={running} onClick={quickLocal}>Instalar neste Windows agora</button>
              </>
            ) : (
              <>
                <b>Nenhum servidor ainda</b>
                <span>Para instalar com um clique: conecte a Cloudflare e escolha a conta de serviço do Firebase em Configuração. Ou importe a configuração de outro servidor.</span>
                <div className="row"><button type="button" className="btn primary" onClick={goConfig}>Abrir Configuração</button><button type="button" className="btn" onClick={() => setClone('import')}>Importar configuração</button></div>
              </>
            )}
          </div>
        )}
        {cfg.servers.map((s) => {
          const st = run?.status[s.id];
          const t = test[s.id];
          return (
            <article key={s.id} className={`srv ${sel.has(s.id) ? 'sel' : ''} ${view === s.id ? 'viewing' : ''}`}>
              <label className="srv-check"><input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} disabled={running} /><span /></label>
              <div className="srv-body" onClick={() => run && setView(s.id)} role="presentation">
                <div className="srv-top">
                  <b>{s.name || 'Sem nome'}</b>
                  <span className={`chip ${s.kind === 'local' ? 'blue' : ''}`}>{s.kind === 'local' ? 'Este Windows' : 'Linux · SSH'}</span>
                  {s.access === 'tunel' && <span className="chip gold">Túnel Cloudflare</span>}
                  {st && <span className={`chip st-${st.status}`}>{{ rodando: 'Instalando…', pronto: 'Pronto', falhou: 'Falhou', voltou: 'Voltou para a anterior' }[st.status]}</span>}
                </div>
                <div className="srv-meta">
                  <span>https://{s.domain || '…'}</span>
                  {s.kind !== 'local' && <span>{s.user}@{s.host}{Number(s.port) !== 22 ? `:${s.port}` : ''}</span>}
                </div>
                <div className="srv-meta faint">
                  {s.lastResult ? <span>{s.lastResult.ok ? '✓' : '✕'} {s.lastResult.version ? `versão ${s.lastResult.version}` : 'sem versão'} · {fmtDate(s.lastResult.at)}{s.lastResult.https === false ? ' · HTTPS ainda não respondeu' : ''}</span> : <span>Ainda não instalado por aqui</span>}
                  {outdated(s) && <span className="chip gold">Atualização {payload.version}</span>}
                  {s.extra?.trim() && <span>{s.extra.trim().split('\n').length} ajuste(s) só deste</span>}
                </div>
                {t && !t.busy && (
                  <div className={`srv-test ${t.ok ? 'ok' : 'bad'}`}>
                    {t.ok ? <>Conectou: {t.os}{t.root ? ' · root' : ' · com sudo'} · {t.version ? `Vértice ${t.version}` : 'Vértice não instalado'}{t.services && Object.values(t.services).some((x) => x === 'active') ? ` · ${Object.entries(t.services).filter(([, v]) => v === 'active').map(([k]) => k.replace('vertice-', '')).join(', ')} rodando` : ''}</> : t.error}
                  </div>
                )}
              </div>
              <div className="srv-actions">
                {s.kind !== 'local' && <button type="button" className="btn sm ghost" disabled={running || t?.busy} onClick={() => doTest(s)}>{t?.busy ? 'Testando…' : 'Testar conexão'}</button>}
                <button type="button" className="btn sm ghost" disabled={running} onClick={() => setEdit({ ...s })}>Editar</button>
                <button type="button" className="btn sm ghost" disabled={running} onClick={() => duplicate(s)}>Duplicar</button>
                <button type="button" className="btn sm ghost danger" disabled={running} onClick={() => remove(s)}>Remover</button>
              </div>
            </article>
          );
        })}
      </div>

      <section className="runbar">
        <div className="modes">
          {MODES.map((m) => (
            <label key={m.value} className={`mode ${mode === m.value ? 'on' : ''}`}>
              <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} disabled={running} />
              <b>{m.label}</b><span>{m.help}</span>
            </label>
          ))}
        </div>
        <div className="runbar-go">
          <span>{ids.length} de {cfg.servers.length} servidores · pacote {payload?.version || '—'}</span>
          <button type="button" className="btn primary big" disabled={!ids.length || running} onClick={start}>
            {running ? 'Transmitindo…' : ids.length > 1 ? `Transmitir para ${ids.length} servidores` : ids.length ? 'Instalar neste servidor' : 'Escolha os servidores'}
          </button>
        </div>
      </section>

      {run && <RunLog run={run} view={view} setView={setView} servers={cfg.servers} />}
      {edit && <ServerForm value={edit} onCancel={() => setEdit(null)} onSave={saveServer} defaults={cfg.defaults} />}
      {clone && <CloneModal mode={clone} onClose={() => setClone(null)} onImported={(c) => { update(c); setSel(new Set(c.servers.map((s) => s.id))); }} />}
    </div>
  );
}

function RunLog({ run, view, setView, servers }) {
  const box = useRef(null);
  const lines = run.logs[view] || [];
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lines.length, view]);
  const done = run.ids.filter((id) => ['pronto', 'falhou', 'voltou'].includes(run.status[id]?.status)).length;
  const ok = run.ids.filter((id) => run.status[id]?.status === 'pronto').length;
  return (
    <section className="log">
      <header>
        <b>{run.done ? `Terminado: ${ok} de ${run.ids.length} servidores prontos` : `Transmitindo: ${done} de ${run.ids.length}`}</b>
        <div className="bar"><i style={{ width: `${(done / run.ids.length) * 100}%` }} /></div>
        <div className="log-tabs">
          {run.ids.map((id) => {
            const s = servers.find((x) => x.id === id);
            const st = run.status[id]?.status || 'aguardando';
            return <button key={id} type="button" className={`${view === id ? 'on' : ''} st-${st}`} onClick={() => setView(id)}>{s?.name || id}</button>;
          })}
        </div>
      </header>
      {run.error && <div className="note bad">{run.error}</div>}
      {run.status[view]?.error && <div className="note bad">{run.status[view].error}</div>}
      <pre ref={box}>{lines.length ? lines.map((l, i) => <span key={i} className={/^== /.test(l) ? 'step' : /VERTICE_OK|funcionando|rodando$|Pronto\./.test(l) ? 'ok' : /ERRO|NÃO|não respondeu|falh|Voltando/i.test(l) ? 'bad' : ''}>{l}{'\n'}</span>) : 'Aguardando a vez deste servidor…'}</pre>
    </section>
  );
}

/** Clonar: exporta a configuração inteira num arquivo com senha, ou importa num computador novo. */
function CloneModal({ mode, onClose, onImported }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const exp = mode === 'export';
  const go = async () => {
    setBusy(true); setMsg(null);
    const r = exp ? await api.exportConfig(pw) : await api.importConfig(pw);
    setBusy(false);
    if (r.canceled) return;
    if (r.error) { setMsg({ bad: true, text: r.error }); return; }
    if (exp) setMsg({ text: `Salvo em ${r.file}. Leve este arquivo para o outro computador (pendrive, e-mail ou Drive), abra o Vértice Servidor lá e use "Importar configuração" com a mesma senha.` });
    else { onImported(r.cfg); setMsg({ text: `Configuração importada: chaves, Cloudflare, Firebase e ${r.servers} servidor(es). Confira em Configuração e, se for este o servidor, clique em "Instalar neste Windows agora".` }); }
  };
  const ok = exp ? pw.length >= 8 && pw === pw2 : pw.length >= 8;
  return (
    <div className="modal-back" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) go(); }}>
        <h2>{exp ? 'Clonar a configuração para outro servidor' : 'Importar configuração'}</h2>
        <p className="faint">{exp
          ? 'Gera um arquivo .vertice com todas as chaves (Firebase, Gemini, Cloudflare, e-mail, WhatsApp, Asaas) e a lista de servidores, cifrado com a senha que você escolher. No outro computador, é só importar e instalar.'
          : 'Escolha o arquivo .vertice gerado em "Clonar para outro servidor" e digite a senha dele. O que já está aqui não é apagado.'}</p>
        <div className="grid2">
          <Field label="Senha do arquivo" hint="Pelo menos 8 caracteres."><input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          {exp && <Field label="Repita a senha" hint={pw2 && pw !== pw2 ? 'As senhas não batem.' : ''}><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>}
        </div>
        {msg && <div className={`note ${msg.bad ? 'bad' : 'ok'}`}>{msg.text}</div>}
        <footer><button type="button" className="btn" onClick={onClose}>{msg && !msg.bad ? 'Fechar' : 'Cancelar'}</button><button type="submit" className="btn primary" disabled={!ok || busy}>{busy ? 'Aguarde…' : exp ? 'Salvar arquivo' : 'Escolher arquivo e importar'}</button></footer>
      </form>
    </div>
  );
}

function ServerForm({ value, onCancel, onSave, defaults }) {
  const [s, setS] = useState(value);
  const set = (p) => setS((x) => ({ ...x, ...p }));
  const local = s.kind === 'local';
  const domainOk = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(s.domain || '');
  return (
    <div className="modal-back" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form className="modal" onSubmit={(e) => { e.preventDefault(); onSave({ ...s, domain: (s.domain || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase() }); }}>
        <h2>{local ? 'Instalar neste Windows' : 'VPS Linux por SSH'}</h2>
        <p className="faint">{local ? 'Windows 10 (1809 ou mais novo) ou 11, Pro ou Home, ou Windows Server 2019 ou mais novo, 64 bits e sempre ligado. Instala Node, Caddy (HTTPS) e os serviços em C:\\Vertice.' : 'Ubuntu 22.04/24.04 ou Debian 12. O instalador entra por SSH, envia o pacote e a configuração e roda tudo lá.'}</p>
        <div className="grid2">
          <Field label="Nome desta instalação" hint="Aparece em Instalações e no console da Vetta."><input value={s.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
          <Field label="Domínio do servidor" hint={domainOk || !s.domain ? (s.access === 'tunel' ? 'O domínio precisa estar na Cloudflare; o DNS é criado pelo instalador.' : 'Aponte o DNS (registro A) para o IP antes de instalar.') : 'Só o domínio, sem https://.'}><input value={s.domain} placeholder="midias.suaempresa.com.br" onChange={(e) => set({ domain: e.target.value })} required /></Field>
        </div>
        {!local && (
          <>
            <div className="grid3">
              <Field label="IP ou endereço"><input value={s.host} placeholder="191.252.10.40" onChange={(e) => set({ host: e.target.value })} required /></Field>
              <Field label="Porta SSH"><input value={s.port} inputMode="numeric" onChange={(e) => set({ port: e.target.value })} /></Field>
              <Field label="Usuário" hint={s.user && s.user !== 'root' ? 'Precisa poder usar sudo.' : ''}><input value={s.user} onChange={(e) => set({ user: e.target.value })} required /></Field>
            </div>
            <div className="seg">
              {[['password', 'Senha'], ['key', 'Chave SSH']].map(([v, l]) => <button key={v} type="button" className={s.auth === v ? 'on' : ''} onClick={() => set({ auth: v })}>{l}</button>)}
            </div>
            {s.auth === 'key' ? (
              <div className="grid2">
                <Field label="Arquivo da chave"><div className="row"><input value={s.keyPath || ''} readOnly placeholder="Escolha o arquivo" /><button type="button" className="btn sm" onClick={async () => { const f = await api.pickFile('key'); if (f) set({ keyPath: f.path }); }}>Escolher</button></div></Field>
                <Field label="Senha da chave (se tiver)"><input type="password" value={s.passphrase || ''} onChange={(e) => set({ passphrase: e.target.value })} /></Field>
              </div>
            ) : (
              <Field label="Senha SSH"><input type="password" value={s.password || ''} onChange={(e) => set({ password: e.target.value })} required /></Field>
            )}
            {s.user && s.user !== 'root' && s.auth === 'key' && <Field label="Senha do sudo" hint="Vazio se o usuário usa sudo sem senha."><input type="password" value={s.sudoPassword || ''} onChange={(e) => set({ sudoPassword: e.target.value })} /></Field>}
            {s.fingerprint && <p className="faint small">Identidade salva: {s.fingerprint} <button type="button" className="link" onClick={() => set({ fingerprint: '' })}>Limpar (servidor reinstalado)</button></p>}
          </>
        )}
        <div className="access">
          <span className="access-label">Como as TVs e o painel chegam neste servidor</span>
          <div className="access-opts">
            {[['direto', 'IP fixo', 'Data center ou link com IP fixo: o domínio aponta para o IP e as portas 80 e 443 ficam abertas. HTTPS pelo Caddy.'],
              ['tunel', 'Túnel da Cloudflare', 'Máquina no escritório ou em casa, sem IP fixo: nada de abrir portas no roteador. O HTTPS é da Cloudflare.']].map(([v, t, h]) => (
              <button key={v} type="button" className={`mode ${(s.access || 'direto') === v ? 'on' : ''}`} onClick={() => set({ access: v })}><b>{t}</b><span>{h}</span></button>
            ))}
          </div>
          {s.access === 'tunel' && (
            <>
              <p className="faint small">{defaults.cloudflareToken ? 'Automático: o instalador cria o túnel na sua conta da Cloudflare e aponta o domínio para ele.' : 'Para ser automático, informe o token de API da Cloudflare em Configuração. Ou cole abaixo o token de um túnel criado à mão.'} Pelo túnel grátis, cada envio de mídia vai até 100 MB.</p>
              <Field label="Token do túnel (deixe vazio: é automático)" hint="Só se você criou o túnel à mão na Cloudflare Zero Trust (começa com eyJ…). NÃO cole aqui o token de API (cfut_…): esse vai em Configuração."><input type="password" value={s.tunnelToken || ''} onChange={(e) => set({ tunnelToken: e.target.value.trim() })} /></Field>
            </>
          )}
        </div>
        <Field label={`Projeto Firebase (vazio = ${defaults.projectId})`}><input value={s.projectId || ''} onChange={(e) => set({ projectId: e.target.value.trim() })} /></Field>
        <Field label="Ajustes só deste servidor" hint="Uma CHAVE=valor por linha; vale por cima da configuração padrão. Ex.: SMTP_HOST=smtp.revenda.com.br, AI_DAILY_LIMIT=30.">
          <textarea rows={3} value={s.extra || ''} onChange={(e) => set({ extra: e.target.value })} spellCheck={false} />
        </Field>
        <footer><button type="button" className="btn" onClick={onCancel}>Cancelar</button><button type="submit" className="btn primary">Salvar servidor</button></footer>
      </form>
    </div>
  );
}

/* ---------------- Configuração ---------------- */

function Config({ cfg, update, save, saved, warnings }) {
  const d = cfg.defaults;
  const set = (p) => update({ ...cfg, defaults: { ...d, ...p } });
  const sub = (k, p) => set({ [k]: { ...d[k], ...p } });
  let sa = null;
  try { sa = d.serviceAccount ? JSON.parse(d.serviceAccount) : null; } catch { sa = null; }
  const w = d.whatsapp;
  return (
    <div className="page">
      <header className="head">
        <div>
          <h1>Configuração de todas as instalações</h1>
          <p>O que você preencher aqui vai para cada servidor quando transmitir. Campo vazio não apaga o que já está no servidor. Fica guardado neste computador, cifrado pelo Windows.</p>
        </div>
        <div className="head-actions"><button type="button" className="btn primary" disabled={saved} onClick={() => save()}>{saved ? 'Salvo' : 'Salvar'}</button></div>
      </header>
      {warnings.length > 0 && <div className="note warn">{warnings.map((x) => <span key={x}>{x}</span>)}</div>}

      <FirebaseSetup cfg={cfg} update={update} save={save} sa={sa} />

      <Section title="IA (Vera e textos do Estúdio)" desc="Com a chave do Gemini a Vera usa a camada gratuita do Google. Se as duas chaves estiverem preenchidas, vale o Gemini.">
        <div className="grid3">
          <Field label="Chave do Gemini (grátis)" hint={<GeminiHint keyValue={d.geminiKey} />}><input type="password" value={d.geminiKey} placeholder="AIza…" onChange={(e) => set({ geminiKey: e.target.value.trim() })} /></Field>
          <Field label="Modelo do Gemini"><input value={d.geminiModel} onChange={(e) => set({ geminiModel: e.target.value.trim() })} /></Field>
          <Field label="Chave da Anthropic (opcional, paga)" hint="Só se quiser usar o Claude no lugar do Gemini."><input type="password" value={d.anthropicKey} placeholder="sk-ant-…" onChange={(e) => set({ anthropicKey: e.target.value.trim() })} /></Field>
          <Field label="Mensagens da Vera por empresa/dia"><input inputMode="numeric" value={d.agentDailyLimit} onChange={(e) => set({ agentDailyLimit: e.target.value })} /></Field>
          <Field label="Textos com IA por empresa/dia"><input inputMode="numeric" value={d.aiDailyLimit} onChange={(e) => set({ aiDailyLimit: e.target.value })} /></Field>
          <Field label="Tamanho máximo de mídia (MB)"><input inputMode="numeric" value={d.maxUploadMb} onChange={(e) => set({ maxUploadMb: e.target.value })} /></Field>
        </div>
      </Section>

      <Section title="Backup das mídias" desc="Todo dia o servidor copia as mídias dos clientes para outro lugar. Só copia o que mudou e nunca apaga: mídia removida por engano continua no backup. Para proteger de o disco falhar, aponte para outro disco, um HD externo ou uma pasta do OneDrive/Google Drive.">
        <div className="grid3">
          <Field label="Pasta do backup" hint="Vazio = C:\Vertice\backup\midias. «desligado» para parar."><input value={d.backupDestino} placeholder="D:\Backup\Vertice" onChange={(e) => set({ backupDestino: e.target.value.trim() })} /></Field>
          <Field label="Hora do backup"><input value={d.backupHora} placeholder="03:30" onChange={(e) => set({ backupHora: e.target.value.trim() })} /></Field>
        </div>
      </Section>

      <Section title="Alertas por e-mail" desc="Tela fora do ar, tela parada e avisos de cobrança.">
        <div className="grid3">
          <Field label="Servidor SMTP"><input value={d.smtp.host} placeholder="smtp-relay.brevo.com" onChange={(e) => sub('smtp', { host: e.target.value.trim() })} /></Field>
          <Field label="Porta"><input value={d.smtp.port} onChange={(e) => sub('smtp', { port: e.target.value.trim() })} /></Field>
          <Field label="Usuário"><input value={d.smtp.user} onChange={(e) => sub('smtp', { user: e.target.value.trim() })} /></Field>
          <Field label="Senha"><input type="password" value={d.smtp.pass} onChange={(e) => sub('smtp', { pass: e.target.value })} /></Field>
          <Field label="Remetente"><input value={d.smtp.from} onChange={(e) => sub('smtp', { from: e.target.value })} /></Field>
          <Field label="Resumo diário para a Vetta"><input value={d.vettaEmail} placeholder="voce@vettati.com.br" onChange={(e) => set({ vettaEmail: e.target.value.trim() })} /></Field>
        </div>
      </Section>

      <Section title="Alertas por WhatsApp">
        <div className="seg">
          {[['', 'Desligado'], ['evolution', 'Evolution API'], ['zapi', 'Z-API'], ['webhook', 'Webhook próprio']].map(([v, l]) => <button key={v} type="button" className={w.provider === v ? 'on' : ''} onClick={() => sub('whatsapp', { provider: v })}>{l}</button>)}
        </div>
        {w.provider === 'evolution' && <div className="grid3"><Field label="Endereço"><input value={w.evolutionUrl} onChange={(e) => sub('whatsapp', { evolutionUrl: e.target.value.trim() })} /></Field><Field label="Instância"><input value={w.evolutionInstance} onChange={(e) => sub('whatsapp', { evolutionInstance: e.target.value.trim() })} /></Field><Field label="API key"><input type="password" value={w.evolutionApiKey} onChange={(e) => sub('whatsapp', { evolutionApiKey: e.target.value.trim() })} /></Field></div>}
        {w.provider === 'zapi' && <div className="grid3"><Field label="Instância"><input value={w.zapiInstance} onChange={(e) => sub('whatsapp', { zapiInstance: e.target.value.trim() })} /></Field><Field label="Token"><input type="password" value={w.zapiToken} onChange={(e) => sub('whatsapp', { zapiToken: e.target.value.trim() })} /></Field><Field label="Client-Token"><input type="password" value={w.zapiClientToken} onChange={(e) => sub('whatsapp', { zapiClientToken: e.target.value.trim() })} /></Field></div>}
        {w.provider === 'webhook' && <div className="grid2"><Field label="Endereço do webhook"><input value={w.webhookUrl} onChange={(e) => sub('whatsapp', { webhookUrl: e.target.value.trim() })} /></Field><Field label="Token"><input type="password" value={w.webhookToken} onChange={(e) => sub('whatsapp', { webhookToken: e.target.value.trim() })} /></Field></div>}
      </Section>

      <Section title="Loja (Asaas)">
        <div className="grid3">
          <Field label="Ambiente"><select value={d.asaas.env} onChange={(e) => sub('asaas', { env: e.target.value })}><option value="sandbox">Sandbox (testes)</option><option value="production">Produção</option></select></Field>
          <Field label="Chave de API"><input type="password" value={d.asaas.apiKey} onChange={(e) => sub('asaas', { apiKey: e.target.value.trim() })} /></Field>
          <Field label="Token do webhook"><input type="password" value={d.asaas.webhookToken} onChange={(e) => sub('asaas', { webhookToken: e.target.value.trim() })} /></Field>
        </div>
      </Section>

      <CloudflareSetup d={d} set={set} />

      <Section title="Geral e atualização automática">
        <div className="grid3">
          <Field label="Fuso das lojas"><input value={d.tz} onChange={(e) => set({ tz: e.target.value.trim() })} /></Field>
          <Field label="Endereço do painel"><input value={d.panelUrl} onChange={(e) => set({ panelUrl: e.target.value.trim() })} /></Field>
          <Field label="Repositório das atualizações" hint="Vazio = arthuraf2013-hue/vertice-releases"><input value={d.updateRepo} onChange={(e) => set({ updateRepo: e.target.value.trim() })} /></Field>
        </div>
        <label className="toggle"><input type="checkbox" checked={d.agent !== false} onChange={(e) => set({ agent: e.target.checked })} /><span /><div><b>Instalar o agente de atualização</b><small>Cada servidor confere de hora em hora se há versão nova, atualiza na janela da madrugada (ajustável em Instalações) e volta sozinho se a nova não subir.</small></div></label>
      </Section>
    </div>
  );
}

/**
 * Firebase em 2 passos: abrir a página da conta de serviço já no projeto e clicar em "Gerar nova
 * chave privada". O instalador fica olhando Downloads e carrega (e salva) o arquivo sozinho. Também
 * dá para arrastar o .json para cá ou escolher à mão.
 */
function FirebaseSetup({ cfg, update, save, sa }) {
  const d = cfg.defaults;
  const latest = useRef(cfg);
  latest.current = cfg;
  const [watch, setWatch] = useState(null); // { since }
  const [msg, setMsg] = useState(null);
  const [over, setOver] = useState(false);
  const use = (r, origem) => {
    const c = latest.current;
    const next = { ...c, defaults: { ...c.defaults, serviceAccount: r.text, projectId: r.project || c.defaults.projectId } };
    update(next); save(next);
    setWatch(null);
    setMsg({ ok: true, text: `Conta de serviço carregada ${origem} e salva: ${r.email}.` });
  };
  // Ao abrir sem conta de serviço: procura uma que já esteja em Downloads.
  useEffect(() => {
    if (d.serviceAccount) return;
    api.findServiceAccount?.({ projectId: d.projectId }).then((r) => { if (r) use(r, 'de Downloads'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!watch) return undefined;
    const t = setInterval(async () => {
      const r = await api.findServiceAccount({ projectId: latest.current.defaults.projectId, since: watch.since });
      if (r) use(r, 'de Downloads');
      else if (Date.now() - watch.since > 15 * 60_000) setWatch(null);
    }, 2000);
    return () => clearInterval(t);
  }, [watch]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = () => {
    const pid = d.projectId || 'vertice-7ffa0';
    api.openUrl(`https://console.firebase.google.com/project/${pid}/settings/serviceaccounts/adminsdk`);
    setMsg(null); setWatch({ since: Date.now() - 1000 });
  };
  const fromFile = async (file) => {
    const r = await api.readServiceAccount(api.pathForFile ? api.pathForFile(file) : file.path);
    if (r.error) setMsg({ bad: true, text: r.error });
    else if (d.projectId && r.project && r.project !== d.projectId) setMsg({ bad: true, text: `Essa chave é do projeto ${r.project}, não do ${d.projectId}.` });
    else use(r, 'do arquivo');
  };
  return (
    <Section title="Firebase" desc="A conta de serviço liga os alertas, a Vera no WhatsApp e o agente que atualiza sozinho.">
      <div
        className={`sa-drop${over ? ' over' : ''}${sa ? ' done' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) fromFile(f); }}
      >
        {sa ? (
          <div className="sa-ok">
            <b>Conta de serviço pronta</b>
            <span>{sa.client_email} · projeto {sa.project_id}</span>
            <button type="button" className="link" onClick={open}>Gerar outra chave</button>
          </div>
        ) : (
          <ol className="steps">
            <li>
              <b>Abra a conta de serviço no Firebase</b>
              <span>Abre o console já em <b>Contas de serviço</b> do projeto {d.projectId || 'vertice-7ffa0'}. Clique em <b>Gerar nova chave privada</b> e em <b>Gerar chave</b>.</span>
              <button type="button" className="btn sm primary" onClick={open}>Abrir o Firebase</button>
            </li>
            <li>
              <b>Pronto: o instalador pega o arquivo sozinho</b>
              <span>{watch ? 'Esperando o arquivo chegar em Downloads…' : 'O arquivo .json que cair em Downloads é carregado e salvo aqui. Se preferir, arraste o arquivo para este quadro.'}</span>
              {watch && <span className="sa-wait"><i /> Procurando em Downloads e na Área de Trabalho</span>}
            </li>
          </ol>
        )}
      </div>
      {msg && <div className={`note ${msg.bad ? 'bad' : 'ok'}`}>{msg.text}</div>}
      <details className="sa-more">
        <summary>Outro projeto ou escolher o arquivo à mão</summary>
        <div className="grid2">
          <Field label="Id do projeto"><input value={d.projectId} onChange={(e) => update({ ...cfg, defaults: { ...d, projectId: e.target.value.trim() } })} /></Field>
          <Field label="Conta de serviço (JSON)">
            <div className="row"><input readOnly value={sa ? sa.client_email || 'JSON carregado' : d.serviceAccount ? 'JSON inválido' : ''} placeholder="Nenhum arquivo" /><button type="button" className="btn sm" onClick={async () => { const f = await api.pickFile('json'); if (f) update({ ...cfg, defaults: { ...d, serviceAccount: f.text } }); }}>Escolher</button></div>
          </Field>
        </div>
      </details>
    </Section>
  );
}

/** Gemini: criar a chave no Google e testar aqui. */
function GeminiHint({ keyValue }) {
  const [t, setT] = useState(null);
  return (
    <span className="hint-actions">
      <button type="button" className="link" onClick={() => api.openUrl('https://aistudio.google.com/apikey')}>Criar a chave grátis no Google</button>
      {keyValue && !keyValue.includes('•') && <button type="button" className="link" onClick={async () => { setT({ busy: true }); setT(await api.aiTest(keyValue)); }}>{t?.busy ? 'Testando…' : 'Testar'}</button>}
      {t && !t.busy && <span className={t.ok ? 'ok' : 'bad'}>{t.ok ? 'Chave funcionando.' : t.error}</span>}
    </span>
  );
}

/**
 * Cloudflare em 3 passos, como no GerenciaAI: abrir a criação do token já com as permissões, colar,
 * conectar e escolher o domínio. Depois disso "+ Este Windows" e "Instalar neste Windows agora" já
 * vêm com o endereço pronto e o túnel é criado sozinho.
 */
function CloudflareSetup({ d, set }) {
  const [zones, setZones] = useState(null);
  const [st, setSt] = useState(null);
  const connect = async () => {
    setSt({ busy: true });
    const r = await api.cfZones(d.cloudflareToken);
    if (r.error) { setSt({ error: r.error }); return; }
    setZones(r.zones); setSt({ ok: true });
    if (!d.cfZone || !r.zones.some((z) => z.name === d.cfZone)) set({ cfZone: r.zones[0].name });
  };
  const host = d.cfZone ? `${d.cfSub || 'vertice'}.${d.cfZone}` : '';
  return (
    <Section title="Cloudflare (servidor sem IP fixo, automático)" desc="O instalador cria o túnel, o DNS e o HTTPS sozinho: nada de abrir portas no roteador nem IP fixo.">
      <ol className="steps">
        <li>
          <b>Crie o token na Cloudflare</b>
          <span>Abre a página da Cloudflare já com as permissões certas (Cloudflare Tunnel, DNS e Zona). Confira e clique em <b>Criar token</b>; copie o token.</span>
          <button type="button" className="btn sm" onClick={() => api.cfTemplate()}>Abrir a Cloudflare</button>
        </li>
        <li>
          <b>Cole o token e conecte</b>
          <div className="row">
            <input type="password" value={d.cloudflareToken || ''} placeholder="Token de API" onChange={(e) => { set({ cloudflareToken: e.target.value.trim() }); setZones(null); setSt(null); }} />
            <button type="button" className="btn sm primary" disabled={!d.cloudflareToken || st?.busy} onClick={connect}>{st?.busy ? 'Conectando…' : 'Conectar'}</button>
          </div>
          {st?.error && <span className="bad">{st.error}</span>}
          {st?.ok && <span className="ok">Conectado: {zones.length} {zones.length === 1 ? 'domínio' : 'domínios'} na conta.</span>}
        </li>
        <li>
          <b>Escolha o endereço do servidor</b>
          <div className="row">
            <input className="sub" value={d.cfSub || ''} placeholder="vertice" onChange={(e) => set({ cfSub: e.target.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
            <span>.</span>
            {zones ? (
              <select value={d.cfZone} onChange={(e) => set({ cfZone: e.target.value })}>{zones.map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}</select>
            ) : (
              <input value={d.cfZone || ''} placeholder="seudominio.com.br (conecte para escolher)" onChange={(e) => set({ cfZone: e.target.value.trim().toLowerCase() })} />
            )}
          </div>
          {host && <span className="faint">As TVs e o painel vão usar <b>https://{host}</b>. Use o mesmo endereço no painel (servidor de mídias).</span>}
        </li>
      </ol>
    </Section>
  );
}

/* ---------------- Instalações (agentes) ---------------- */

function Fleet({ payload }) {
  const [data, setData] = useState(null);
  const [central, setCentral] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => api.fleet().then((r) => { setData(r); if (r.central) setCentral({ autoUpdate: r.central.autoUpdate !== false, pauseUpdates: !!r.central.pauseUpdates, window: r.central.window?.start ? r.central.window : null, pin: r.central.pin || '', env: r.central.env || { midias: {}, alertas: {} } }); });
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);
  const latest = useMemo(() => payload?.version || data?.servers?.map((s) => s.available).filter(Boolean).sort((a, b) => cmpV(b, a))[0], [payload, data]);
  if (!data) return <div className="page"><h1>Instalações</h1><p className="faint">Carregando…</p></div>;
  if (data.error) return <div className="page"><h1>Instalações</h1><div className="note warn">{data.error}</div></div>;
  const cmd = async (id, type, label) => { const r = await api.command(id, type); setMsg(r.error || `${label}: pedido enviado. O agente responde em até um minuto.`); };
  const saveCentral = async () => { const r = await api.saveCentral(central); setMsg(r.error || 'Regras de atualização transmitidas para todos os agentes.'); };
  const online = data.servers.filter((s) => Date.now() - (s.lastSeen || 0) < 15 * 60_000).length;
  const behind = data.servers.filter((s) => latest && cmpV(latest, s.version) > 0).length;
  return (
    <div className="page">
      <header className="head">
        <div><h1>Instalações</h1><p>Cada servidor com o agente se apresenta aqui a cada 5 minutos (projeto {data.projectId}). Os pedidos chegam na hora.</p></div>
        <div className="head-actions"><button type="button" className="btn" onClick={load}>Recarregar</button></div>
      </header>
      <div className="kpis">
        <div><span>Instalações</span><b>{data.servers.length}</b></div>
        <div><span>Respondendo</span><b>{online}</b></div>
        <div><span>Versão publicada</span><b>{latest || '—'}</b></div>
        <div className={behind ? 'warn' : ''}><span>Para atualizar</span><b>{behind}</b></div>
      </div>
      {msg && <div className="note ok">{msg}</div>}
      <div className="table">
        <div className="tr th"><span>Servidor</span><span>Versão</span><span>Situação</span><span>Saúde</span><span>Último contato</span><span /></div>
        {data.servers.map((s) => {
          const late = Date.now() - (s.lastSeen || 0) > 15 * 60_000;
          return (
            <div key={s.id} className="tr">
              <span><b>{s.name}</b><small>{s.domain} · {s.platform === 'windows' ? 'Windows' : 'Linux'} · {s.freeDiskGB != null ? `${s.freeDiskGB} GB livres` : ''}</small></span>
              <span><b>{s.version}</b>{latest && cmpV(latest, s.version) > 0 && <small className="gold">→ {latest}</small>}</span>
              <span><span className={`chip st-${s.status === 'falhou' ? 'falhou' : s.status === 'atualizando' ? 'rodando' : 'pronto'}`}>{{ ok: 'Em dia', falhou: 'Última atualização falhou', atualizando: 'Atualizando…' }[s.status] || s.status}</span><small>{s.reason}</small></span>
              <span><small>Mídias {s.health?.midias ? '✓' : '✕'} · HTTPS {s.health?.https ? '✓' : '✕'}</small></span>
              <span className={late ? 'bad' : ''}>{ago(s.lastSeen)}</span>
              <span className="tr-actions">
                <button type="button" className="btn sm" onClick={() => cmd(s.id, 'update', s.name)}>Atualizar agora</button>
                <button type="button" className="btn sm ghost" onClick={() => cmd(s.id, 'restart', s.name)}>Reiniciar</button>
              </span>
            </div>
          );
        })}
        {!data.servers.length && <div className="empty">Nenhum agente reportou ainda. Instale um servidor com o agente ligado.</div>}
      </div>
      {central && (
        <Section title="Regras de atualização (vale para todos)" desc="O agente de cada servidor ouve estas regras em tempo real.">
          <label className="toggle"><input type="checkbox" checked={central.autoUpdate && !central.pauseUpdates} onChange={(e) => setCentral({ ...central, autoUpdate: e.target.checked, pauseUpdates: !e.target.checked })} /><span /><div><b>Atualizar sozinho quando sair versão nova</b><small>Desligado: só atualiza com "Atualizar agora" ou pelo instalador.</small></div></label>
          <div className="grid3">
            <Field label="Quando">
              <select value={central.window ? 'janela' : 'sempre'} onChange={(e) => setCentral({ ...central, window: e.target.value === 'janela' ? { start: '02:00', end: '05:00' } : null })}>
                <option value="sempre">Assim que sair (até 10 min)</option>
                <option value="janela">Só num horário</option>
              </select>
            </Field>
            {central.window && <Field label="Das / até as"><div className="row"><input type="time" value={central.window.start} onChange={(e) => setCentral({ ...central, window: { ...central.window, start: e.target.value } })} /><input type="time" value={central.window.end} onChange={(e) => setCentral({ ...central, window: { ...central.window, end: e.target.value } })} /></div></Field>}
            <Field label="Segurar todos na versão" hint="Vazio = sempre a mais nova."><input value={central.pin} placeholder={latest || '0.3.9'} onChange={(e) => setCentral({ ...central, pin: e.target.value.trim() })} /></Field>
          </div>
          <button type="button" className="btn primary" onClick={saveCentral}>Transmitir regras</button>
        </Section>
      )}
    </div>
  );
}

function Section({ title, desc, children }) {
  return <section className="card"><header><h2>{title}</h2>{desc && <p>{desc}</p>}</header>{children}</section>;
}
function Field({ label, hint, children }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
