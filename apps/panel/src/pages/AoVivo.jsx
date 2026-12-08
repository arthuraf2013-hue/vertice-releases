// Operação › Ao vivo: o que se comanda pelo celular durante o dia — placar, sorteio, meta,
// encomendas da portaria, visitantes da recepção e baixa de cupons (roleta).
import { useEffect, useMemo, useState } from 'react';
import {
  raffleNames, drawWinner, scoreClock, mmss, goalProgress, formatAmount, normalizeParcel, dayKey, qrMatrix, qrPath,
  pulseScore, PULSE_FACES,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useDoc } from '../data/hooks.js';
import { api } from '../data/api.js';
import { PageHeader, Button, Card, Loading, EmptyState, Select, Input, Tabs, useToast, useConfirm, Table, StatusBadge } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const KINDS = { placar: 'scoreboard', sorteio: 'raffle', meta: 'goal', visitantes: 'visitors', cupons: 'wheel' };
const ms = (v) => (v == null ? null : typeof v === 'number' ? v : v?.toMillis?.() ?? (Date.parse(v) || null));
const hhmm = (v) => { const d = new Date(ms(v) || 0); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function useTick(every = 500) {
  const [, t] = useState(0);
  useEffect(() => { const i = setInterval(() => t((x) => x + 1), every); return () => clearInterval(i); }, [every]);
}

/** Escolha do app quando há mais de um do mesmo tipo. */
function Pick({ apps, value, onChange, label }) {
  if (!apps || apps.length < 2) return null;
  return <Select label={label} value={value} onChange={(e) => onChange(e.target.value)} options={apps.map((a) => ({ value: a.id, label: a.name }))} />;
}

function Empty({ icon, title, text, can }) {
  return (
    <EmptyState icon={icon} title={title} action={can && <Button variant="primary" icon="plus" onClick={() => { location.hash = '#/aplicativos'; }}>Criar em Aplicativos</Button>}>{text}</EmptyState>
  );
}

/* ---------------- Placar ---------------- */

function Placar({ base, apps, can }) {
  const [id, setId] = useState('');
  const app = apps.find((a) => a.id === id) || apps[0];
  const s = useDoc(app ? `${base}/scoreboards/${app.id}` : null);
  useTick(500);
  if (!app) return <Empty icon="ball" title="Nenhum placar" text='Crie o app "Placar ao vivo" e coloque na playlist da TV.' can={can} />;
  if (s === undefined) return <Loading />;
  const st = s || {};
  const c = app.app?.config || {};
  const path = `${base}/scoreboards/${app.id}`;
  const up = (patch) => api.update(path, { ...patch, updatedAt: api.NOW });
  const elapsed = scoreClock({ ...st, startedAt: ms(st.startedAt) }, Date.now());
  const team = (k, name, color) => (
    <div className="vx-av-team" style={{ '--tc': color }}>
      <span>{name}</span>
      <b>{Number(st[k]) || 0}</b>
      <div className="vx-av-btns">
        <Button variant="primary" onClick={() => up({ [k]: (Number(st[k]) || 0) + 1 })}>+1</Button>
        <Button onClick={() => up({ [k]: Math.max(0, (Number(st[k]) || 0) - 1) })}>−1</Button>
      </div>
    </div>
  );
  return (
    <div className="vx-av">
      <Pick apps={apps} value={app.id} onChange={setId} label="Placar" />
      <div className="vx-av-score">
        {team('scoreA', c.teamA || 'Time A', c.colorA)}
        <div className="vx-av-mid">
          <div className="vx-av-clock">{mmss(elapsed)}</div>
          <div className="vx-av-btns">
            {st.running
              ? <Button icon="clock" onClick={() => up({ running: false, elapsedMs: elapsed, startedAt: null })}>Pausar</Button>
              : <Button variant="primary" icon="play" onClick={() => up({ running: true, startedAt: api.NOW, elapsedMs: elapsed })}>{elapsed ? 'Continuar' : 'Começar'}</Button>}
          </div>
          <Select label="Período" value={String(st.period || 1)} onChange={(e) => up({ period: Number(e.target.value) })} options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n}º tempo` }))} />
          <Button variant="ghost" icon="sync" onClick={() => up({ scoreA: 0, scoreB: 0, period: 1, running: false, startedAt: null, elapsedMs: 0 })}>Zerar tudo</Button>
        </div>
        {team('scoreB', c.teamB || 'Time B', c.colorB)}
      </div>
      <p className="vx-help">As TVs com o app mostram o mesmo placar e o mesmo tempo, na hora.</p>
    </div>
  );
}

/* ---------------- Sorteio ---------------- */

function Sorteio({ base, apps, can }) {
  const toast = useToast();
  const [confirm, dialog] = useConfirm();
  const [id, setId] = useState('');
  const app = apps.find((a) => a.id === id) || apps[0];
  const r = useDoc(app ? `${base}/raffles/${app.id}` : null);
  const entries = useCol(app ? `${base}/raffles/${app.id}/entries` : null);
  if (!app) return <Empty icon="sparkles" title="Nenhum sorteio" text='Crie o app "Sorteio ao vivo" e coloque na playlist da TV.' can={can} />;
  if (r === undefined || entries === undefined) return <Loading />;
  const c = app.app?.config || {};
  const names = raffleNames(c.names, entries || []);
  const st = r?.state || {};
  const winners = st.winners || [];
  const path = `${base}/raffles/${app.id}`;
  const sortear = async () => {
    const i = drawWinner(names, winners);
    if (i < 0) return toast(names.length ? 'Todos já foram sorteados. Comece uma nova rodada.' : 'Ninguém para sortear ainda.');
    await api.update(path, { state: { phase: 'drawing', at: Date.now(), winner: names[i], winners: [...winners, names[i]] }, updatedAt: api.NOW });
  };
  const nova = async () => api.update(path, { state: { phase: 'idle', winners: [] }, updatedAt: api.NOW });
  const limpar = async () => {
    if (!(await confirm({ title: 'Apagar os inscritos pelo QR?', message: `${entries.length} inscrições saem. Os nomes digitados no app continuam.`, confirmLabel: 'Apagar', danger: true }))) return;
    await api.batch(entries.map((e) => ({ op: 'delete', path: `${path}/entries/${e.id}` })));
    toast('Inscrições apagadas.');
  };
  return (
    <div className="vx-av">
      {dialog}
      <Pick apps={apps} value={app.id} onChange={setId} label="Sorteio" />
      <div className="vx-av-raffle">
        <div className="vx-av-big"><b>{names.length}</b><span>{names.length === 1 ? 'participante' : 'participantes'}{c.prize ? ` · ${c.prize}` : ''}</span></div>
        <Button variant="primary" icon="sparkles" onClick={sortear} disabled={!names.length}>Sortear agora</Button>
        {st.winner && <div className="vx-av-winner">Último sorteado: <b>{st.winner}</b></div>}
        {winners.length > 0 && <p className="vx-help">Já sorteados nesta rodada: {winners.join(', ')}. Quem já ganhou não sai de novo.</p>}
        <div className="vx-av-btns">
          <Button icon="sync" onClick={nova}>Nova rodada</Button>
          {can && entries.length > 0 && <Button variant="ghost" icon="trash" onClick={limpar}>Apagar inscritos ({entries.length})</Button>}
        </div>
      </div>
      {entries.length > 0 && <Card title="Inscritos pelo QR"><div className="vx-av-chips">{entries.map((e) => <span key={e.id}>{e.name}</span>)}</div></Card>}
    </div>
  );
}

/* ---------------- Meta ---------------- */

function Meta({ base, apps, can }) {
  const toast = useToast();
  const manual = apps.filter((a) => a.app?.config?.source !== 'sheet');
  const [id, setId] = useState('');
  const app = manual.find((a) => a.id === id) || manual[0];
  const g = useDoc(app ? `${base}/goals/${app.id}` : null);
  const [add, setAdd] = useState('');
  if (!app) return <Empty icon="chart" title="Nenhuma meta para atualizar" text={apps.length ? 'As metas que existem vêm de planilha: o valor muda sozinho.' : 'Crie o app "Termômetro de meta" e coloque na playlist da TV.'} can={can} />;
  if (g === undefined) return <Loading />;
  const c = app.app?.config || {};
  const p = goalProgress(g?.current, c.target);
  const setVal = async (v) => { await api.update(`${base}/goals/${app.id}`, { current: Math.max(0, Math.round(v * 100) / 100), updatedAt: api.NOW }); };
  const step = c.unit === 'R$' ? [10, 50, 100, 500] : [1, 5, 10, 50];
  return (
    <div className="vx-av">
      <Pick apps={manual} value={app.id} onChange={setId} label="Meta" />
      <div className="vx-av-goal">
        <div className="vx-av-big"><b>{formatAmount(p.current, c.unit)}</b><span>de {formatAmount(p.target, c.unit)} · {Math.floor(p.pct)}%</span></div>
        <div className="vx-av-bar"><i style={{ width: `${p.pct}%` }} /></div>
        <div className="vx-av-btns">{step.map((n) => <Button key={n} onClick={() => setVal(p.current + n)}>+{n}</Button>)}</div>
        <form className="vx-av-row" onSubmit={async (e) => { e.preventDefault(); const n = Number(String(add).replace(',', '.')); if (!Number.isFinite(n) || !n) return; await setVal(p.current + n); setAdd(''); toast('Meta atualizada nas telas.'); }}>
          <Input label="Somar (ou subtrair com −)" type="text" inputMode="decimal" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Ex.: 250" />
          <Button type="submit" variant="primary">Somar</Button>
          <Button type="button" variant="ghost" onClick={async () => { const n = Number(String(add).replace(',', '.')); if (Number.isFinite(n)) { await setVal(n); setAdd(''); } }}>Definir como total</Button>
        </form>
      </div>
    </div>
  );
}

/* ---------------- Encomendas ---------------- */

function Encomendas({ base, member }) {
  const toast = useToast();
  const list = useCol(`${base}/parcels`, { orderBy: ['at', 'desc'], limit: 200 });
  const [f, setF] = useState({ unit: '', name: '', carrier: '', note: '' });
  const [filter, setFilter] = useState('waiting');
  if (list === undefined) return <Loading />;
  const add = async (e) => {
    e.preventDefault();
    const p = normalizeParcel(f);
    if (!p.unit) return toast('Escreva o apartamento ou a sala.');
    await api.add(`${base}/parcels`, { ...p, status: 'waiting', at: api.NOW, by: member?.name || '' });
    setF({ unit: '', name: '', carrier: f.carrier, note: '' });
    toast(`Encomenda do ${p.unit} registrada. Já aparece na TV.`);
  };
  const shown = list.filter((p) => filter === 'all' || p.status === filter);
  return (
    <div className="vx-av">
      <Card title="Chegou encomenda" icon="box">
        <form className="vx-av-form" onSubmit={add}>
          <Input label="Apto ou sala" value={f.unit} maxLength={20} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="302B" autoFocus />
          <Input label="Nome (opcional)" value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input label="Transportadora (opcional)" value={f.carrier} maxLength={30} list="vx-carriers" onChange={(e) => setF({ ...f, carrier: e.target.value })} />
          <datalist id="vx-carriers">{['Correios', 'Mercado Livre', 'Amazon', 'Shopee', 'Magalu', 'iFood', 'Jadlog', 'Loggi'].map((x) => <option key={x} value={x} />)}</datalist>
          <Button type="submit" variant="primary" icon="plus">Registrar</Button>
        </form>
      </Card>
      <Card title="Encomendas" actions={<Select value={filter} onChange={(e) => setFilter(e.target.value)} options={[{ value: 'waiting', label: 'Esperando retirada' }, { value: 'picked', label: 'Retiradas' }, { value: 'all', label: 'Todas' }]} />}>
        {shown.length ? (
          <Table
            rowKey={(r) => r.id}
            columns={[
              { key: 'unit', label: 'Apto', render: (r) => <b>{r.unit}</b> },
              { key: 'name', label: 'Nome', render: (r) => r.name || '—' },
              { key: 'carrier', label: 'Transportadora', render: (r) => r.carrier || '—' },
              { key: 'at', label: 'Chegou', render: (r) => `${new Date(ms(r.at) || 0).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hhmm(r.at)}` },
              { key: 'st', label: '', render: (r) => (r.status === 'waiting'
                ? <Button size="sm" icon="check" onClick={() => api.update(`${base}/parcels/${r.id}`, { status: 'picked', pickedAt: api.NOW })}>Retirada</Button>
                : <StatusBadge status="online">{`Retirada ${hhmm(r.pickedAt)}`}</StatusBadge>) },
            ]}
            rows={shown}
          />
        ) : <p className="vx-help">Nada aqui.</p>}
      </Card>
    </div>
  );
}

/* ---------------- Visitantes ---------------- */

function SmallQr({ text }) {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length + 8;
  return <svg viewBox={`-4 -4 ${n} ${n}`} width="150" height="150" shapeRendering="crispEdges"><rect x="-4" y="-4" width={n} height={n} fill="#fff" /><path d={qrPath(m)} fill="#000" /></svg>;
}

function Visitantes({ base, apps, can }) {
  const day = dayKey();
  const list = useCol(`${base}/visitors`, { where: [['day', '==', day]] });
  if (list === undefined) return <Loading />;
  const sorted = [...list].sort((a, b) => (ms(b.at) || 0) - (ms(a.at) || 0));
  return (
    <div className="vx-av">
      {!apps.length && <Card><Empty icon="users" title="Nenhum ponto de check-in" text='Crie o app "Boas-vindas a visitantes" e coloque na playlist da TV da recepção.' can={can} /></Card>}
      {apps.map((a) => (
        <Card key={a.id} title={`QR de check-in · ${a.name}`} icon="qr">
          <div className="vx-av-qr">
            <SmallQr text={a.app?.config?.link || ''} />
            <div><p className="vx-help">Imprima e deixe no balcão, ou deixe o app na TV: ela mostra o QR enquanto ninguém chega.</p><code>{a.app?.config?.link}</code><br /><Button size="sm" icon="download" onClick={() => window.print()}>Imprimir esta página</Button></div>
          </div>
        </Card>
      ))}
      <Card title={`Visitantes de hoje (${sorted.length})`} icon="users">
        {sorted.length ? (
          <Table rowKey={(r) => r.id} columns={[
            { key: 'at', label: 'Hora', render: (r) => hhmm(r.at) },
            { key: 'name', label: 'Nome', render: (r) => <b>{r.name}</b> },
            { key: 'company', label: 'Empresa', render: (r) => r.company || '—' },
            { key: 'host', label: 'Veio falar com', render: (r) => r.host || '—' },
          ]} rows={sorted} />
        ) : <p className="vx-help">Ninguém fez check-in hoje.</p>}
      </Card>
    </div>
  );
}

/* ---------------- Cupons ---------------- */

function Cupons({ base, member }) {
  const toast = useToast();
  const list = useCol(`${base}/coupons`, { orderBy: ['createdAt', 'desc'], limit: 300 });
  const [q, setQ] = useState('');
  const term = q.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const rows = useMemo(() => (list || []).filter((c) => !term || c.code.includes(term) || String(c.name || '').toUpperCase().includes(term)), [list, term]);
  if (list === undefined) return <Loading />;
  const now = Date.now();
  const state = (c) => (c.status === 'redeemed' ? 'usado' : ms(c.validUntil) && ms(c.validUntil) < now ? 'vencido' : 'valido');
  const redeem = async (c) => {
    if (state(c) !== 'valido') return toast(state(c) === 'usado' ? 'Este cupom já foi usado.' : 'Este cupom venceu.');
    await api.update(`${base}/coupons/${c.code}`, { status: 'redeemed', redeemedAt: api.NOW, redeemedBy: member?.name || '' });
    toast(`Cupom ${c.code} usado: ${c.label}.`);
    setQ('');
  };
  const used = list.filter((c) => c.status === 'redeemed').length;
  const bySource = new Map();
  for (const c of list) {
    const k = c.sourceId || c.source || '—';
    const x = bySource.get(k) || { k, label: c.source === 'roleta' ? 'Roleta' : c.label, source: c.source, issued: 0, used: 0 };
    x.issued++; if (c.status === 'redeemed') x.used++;
    bySource.set(k, x);
  }
  return (
    <div className="vx-av">
      {bySource.size > 0 && (
        <Card title="Conversão por campanha" icon="chart">
          <Table rowKey={(r) => r.k} columns={[
            { key: 'label', label: 'Campanha', render: (r) => <b>{r.source === 'roleta' ? `Roleta da sorte` : r.label}</b> },
            { key: 'issued', label: 'Cupons', align: 'right' },
            { key: 'used', label: 'Usados no caixa', align: 'right' },
            { key: 'conv', label: 'Conversão', align: 'right', render: (r) => <b>{Math.round((r.used / r.issued) * 100)}%</b> },
          ]} rows={[...bySource.values()].sort((a, b) => b.issued - a.issued)} />
        </Card>
      )}
      <Card title="Dar baixa no caixa" icon="receipt">
        <div className="vx-av-row">
          <Input label="Código do cupom ou nome" value={q} onChange={(e) => setQ(e.target.value)} placeholder="VX-7KQ2-M9" autoFocus />
          {rows.length === 1 && term.length >= 6 && <Button variant="primary" icon="check" onClick={() => redeem(rows[0])}>Usar {rows[0].code}</Button>}
        </div>
        <p className="vx-help">{list.length} cupons gerados · {used} usados ({list.length ? Math.round((used / list.length) * 100) : 0}% de conversão).</p>
      </Card>
      <Card title="Cupons">
        {rows.length ? (
          <Table rowKey={(r) => r.code} columns={[
            { key: 'code', label: 'Código', render: (r) => <code>{r.code}</code> },
            { key: 'label', label: 'Prêmio', render: (r) => r.label },
            { key: 'name', label: 'Nome', render: (r) => r.name || '—' },
            { key: 'when', label: 'Gerado', render: (r) => new Date(ms(r.createdAt) || 0).toLocaleDateString('pt-BR') },
            { key: 'st', label: 'Situação', render: (r) => { const s = state(r); return s === 'valido' ? <Button size="sm" icon="check" onClick={() => redeem(r)}>Usar</Button> : <StatusBadge status={s === 'usado' ? 'online' : 'offline'}>{s === 'usado' ? `Usado ${new Date(ms(r.redeemedAt) || 0).toLocaleDateString('pt-BR')}` : 'Vencido'}</StatusBadge>; } },
          ]} rows={rows.slice(0, 100)} />
        ) : <p className="vx-help">{list.length ? 'Nenhum cupom com esse código.' : 'Os cupons da roleta aparecem aqui.'}</p>}
      </Card>
    </div>
  );
}

/* ---------------- Pesquisa relâmpago ---------------- */

function Opiniao({ base, apps, can }) {
  const [id, setId] = useState('');
  const app = apps.find((a) => a.id === id) || apps[0];
  const days = useMemo(() => Array.from({ length: 30 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return dayKey(d); }), []);
  const tallies = useCol(app ? `${base}/pulseTallies` : null, app ? { where: [['pulseId', '==', app.id], ['day', '>=', days[days.length - 1]]] } : undefined);
  if (!app) return <Empty icon="question" title="Nenhuma pesquisa relâmpago" text='Crie o app "Pesquisa relâmpago" e coloque na playlist da TV.' can={can} />;
  if (tallies === undefined) return <Loading />;
  const byDay = new Map(tallies.map((t) => [t.day, t]));
  const total = tallies.reduce((a, t) => ({ o0: a.o0 + (t.o0 || 0), o1: a.o1 + (t.o1 || 0), o2: a.o2 + (t.o2 || 0) }), { o0: 0, o1: 0, o2: 0 });
  const all = pulseScore(total);
  const today = pulseScore(byDay.get(days[0]) || {});
  const rows = days.filter((d) => byDay.has(d)).map((d) => ({ day: d, ...pulseScore(byDay.get(d)) }));
  return (
    <div className="vx-av">
      <Pick apps={apps} value={app.id} onChange={setId} label="Pesquisa" />
      <div className="vx-av-pulse">
        <Card title="Hoje">
          <div className="vx-av-big"><b>{today.score == null ? '—' : today.score}</b><span>nota de hoje · {today.total} {today.total === 1 ? 'resposta' : 'respostas'}</span></div>
          <div className="vx-av-faces">{PULSE_FACES.map((f, i) => <span key={f.key}><i>{f.emoji}</i>{today.pct[i]}%</span>)}</div>
        </Card>
        <Card title="Últimos 30 dias">
          <div className="vx-av-big"><b>{all.score == null ? '—' : all.score}</b><span>nota · {all.total} respostas</span></div>
          <div className="vx-av-faces">{PULSE_FACES.map((f, i) => <span key={f.key}><i>{f.emoji}</i>{all.pct[i]}%</span>)}</div>
        </Card>
      </div>
      <p className="vx-help">Nota = % de “Ótima” menos % de “Ruim” (de −100 a 100), como um NPS simples.</p>
      {rows.length > 0 && (
        <Card title="Por dia">
          <Table rowKey={(r) => r.day} columns={[
            { key: 'day', label: 'Dia', render: (r) => r.day.split('-').reverse().slice(0, 2).join('/') },
            { key: 'total', label: 'Respostas', align: 'right' },
            ...PULSE_FACES.map((f, i) => ({ key: f.key, label: `${f.emoji} ${f.label}`, align: 'right', render: (r) => `${r.pct[i]}%` })),
            { key: 'score', label: 'Nota', align: 'right', render: (r) => <b>{r.score}</b> },
          ]} rows={rows} />
        </Card>
      )}
    </div>
  );
}

/* ---------------- Página ---------------- */

export function AoVivo() {
  const { base, can, member } = useSession();
  const apps = useCol(`${base}/media`, { where: [['app.kind', 'in', ['scoreboard', 'raffle', 'goal', 'visitors', 'wheel', 'parcels', 'coupon', 'pulse']]] });
  const [tab, setTab] = useState(() => new URLSearchParams(location.hash.split('?')[1] || '').get('aba') || 'placar');
  if (!apps) return <Loading />;
  const of = (k) => apps.filter((a) => a.app?.kind === k);
  const TABS = [
    { id: 'placar', label: 'Placar' }, { id: 'sorteio', label: 'Sorteio' }, { id: 'meta', label: 'Meta' },
    { id: 'encomendas', label: 'Encomendas' }, { id: 'visitantes', label: 'Visitantes' }, { id: 'cupons', label: 'Cupons' }, { id: 'opiniao', label: 'Opinião' },
  ];
  const editor = can('editor');
  return (
    <div className="vx-page">
      <PageHeader overline="OPERAÇÃO" title="Ao vivo" subtitle="Placar, sorteio, meta, encomendas, visitantes, cupons e opinião dos clientes, pelo celular. As TVs mudam na hora." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'placar' && <Placar base={base} apps={of(KINDS.placar)} can={editor} />}
      {tab === 'sorteio' && <Sorteio base={base} apps={of(KINDS.sorteio)} can={editor} />}
      {tab === 'meta' && <Meta base={base} apps={of(KINDS.meta)} can={editor} />}
      {tab === 'encomendas' && <Encomendas base={base} member={member} />}
      {tab === 'visitantes' && <Visitantes base={base} apps={of(KINDS.visitantes)} can={editor} />}
      {tab === 'cupons' && <Cupons base={base} member={member} />}
      {tab === 'opiniao' && <Opiniao base={base} apps={of('pulse')} can={editor} />}
    </div>
  );
}
