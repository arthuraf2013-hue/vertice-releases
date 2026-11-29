// Revendas: a aba da Vetta que cuida dos parceiros (master e adm) e o console da própria revenda
// (só os clientes dela, como um adm desses clientes, sem ver o resto da Vetta).
import { useState } from 'react';
import {
  VETTA_ROLES, resellerUsage, findPlan, licenseState, LICENSE_STATUS, LICENSE_LABEL, formatMoney, toMillis,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import {
  PageHeader, Card, Table, Button, Input, Select, Modal, EmptyState, Loading, MetricCard, StatusBadge, useToast,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { PlanPicker, planFormFrom, planFormPatch } from '../ui/PlanPicker.jsx';
import { NewClientModal } from './Console.jsx';
import { InviteModal } from './ConsoleTeam.jsx';

const money = (n) => `R$ ${formatMoney(n || 0)}`;
const dayInput = (t) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '');

/* ---------------- Aba Revendas (master e adm) ---------------- */

export function ConsoleResellers({ d }) {
  const { user, vettaDoc } = useSession();
  const staff = useCol('platformAdmins');
  const invites = useCol('platformInvites');
  const toast = useToast();
  const [inviting, setInviting] = useState(false);
  const [lic, setLic] = useState({});
  const [seeing, setSeeing] = useState(null);
  if (!staff || !invites) return <Loading />;
  const resellers = staff.filter((m) => m.role === 'revenda');
  const pending = invites.filter((i) => i.role === 'revenda');
  const companies = d?.companies || [];
  const saveLic = async (m) => {
    const n = Math.max(0, Math.round(Number(lic[m.id])));
    try { await api.update(`platformAdmins/${m.id}`, { licenses: n }); toast(`${m.name}: ${n} licenças.`); setLic((x) => ({ ...x, [m.id]: undefined })); } catch (e) { toast(e.message, 'offline'); }
  };
  const total = resellers.reduce((a, m) => {
    const u = resellerUsage(companies, m.id, m.licenses);
    return { licenses: a.licenses + u.licenses, used: a.used + u.used, clients: a.clients + u.clients, mrr: a.mrr + u.mrr };
  }, { licenses: 0, used: 0, clients: 0, mrr: 0 });
  return (
    <div className="vx-stack">
      <div className="vx-grid-3">
        <MetricCard icon="building" label="Revendas" value={resellers.length} note={pending.length ? `${pending.length} convite(s) aberto(s)` : 'ativas'} />
        <MetricCard icon="screen" label="Licenças" value={total.used} total={total.licenses || undefined} bar={total.licenses ? total.used / total.licenses : 0} note="telas nos clientes das revendas" />
        <MetricCard icon="users" label="Clientes das revendas" value={total.clients} note={`${money(total.mrr)}/mês cobrados pelas revendas`} />
      </div>
      <Card title="Revendas" icon="building" actions={<Button variant="primary" icon="plus" onClick={() => setInviting(true)}>Nova revenda</Button>}>
        <p className="vx-help" style={{ marginTop: 0 }}>{VETTA_ROLES.revenda.desc} Cada revenda entra com o próprio login e vê só os clientes dela; licença = 1 tela.</p>
        <Table rows={[...resellers, ...pending.map((i) => ({ ...i, email: i.id, invite: true }))]}
          empty={<EmptyState icon="building" title="Nenhuma revenda ainda">Convide um parceiro com o e-mail dele e as licenças contratadas.</EmptyState>}
          columns={[
            { key: 'name', label: 'Revenda', render: (m) => <div className="vx-two"><b>{m.name || m.email}</b><span className="vx-faint">{m.email || ''}</span></div> },
            { key: 'lic', label: 'Licenças', render: (m) => {
              if (m.invite) return <span className="vx-faint">{m.licenses || 0} (convite aberto)</span>;
              const u = resellerUsage(companies, m.id, m.licenses);
              return (
                <div className="vx-row vx-row-tight">
                  <Input aria-label="Licenças" type="number" min={0} style={{ width: 96 }} value={lic[m.id] ?? String(m.licenses || 0)} onChange={(e) => setLic((x) => ({ ...x, [m.id]: e.target.value }))} />
                  {lic[m.id] !== undefined && String(m.licenses || 0) !== lic[m.id] && <Button size="sm" variant="primary" onClick={() => saveLic(m)}>Salvar</Button>}
                  <span className={u.over ? 'vx-text-danger' : 'vx-faint'}>{u.used} em uso{u.over ? ', acima do contratado' : ''}</span>
                </div>
              );
            } },
            { key: 'clients', label: 'Clientes', align: 'right', render: (m) => (m.invite ? '—' : resellerUsage(companies, m.id).clients) },
            { key: 'mrr', label: 'Cobra dos clientes', align: 'right', render: (m) => (m.invite ? '—' : `${money(resellerUsage(companies, m.id).mrr)}/mês`) },
            { key: 'act', label: '', align: 'right', render: (m) => !m.invite && <Button size="sm" variant="ghost" icon="eye" onClick={() => setSeeing(m)}>Clientes</Button> },
          ]} />
      </Card>
      {inviting && <InviteModal by={vettaDoc?.name || user?.email || 'Vetta'} role="revenda" taken={new Set([...staff.map((m) => (m.email || '').toLowerCase()), ...invites.map((i) => i.id)])} onClose={() => setInviting(false)} />}
      {seeing && (
        <Modal open onClose={() => setSeeing(null)} title={`Clientes de ${seeing.name}`} icon="building" width={760}>
          <ClientTable rows={companies.filter((c) => c.resellerId === seeing.id)} settings={null} />
        </Modal>
      )}
    </div>
  );
}

function ClientTable({ rows, settings, onEdit }) {
  const { settings: s } = useSession();
  const now = Date.now();
  return (
    <Table rows={rows} empty={<EmptyState icon="building" title="Nenhum cliente ainda">Crie o primeiro em Novo cliente.</EmptyState>} columns={[
      { key: 'name', label: 'Cliente', sort: (c) => c.name || '', render: (c) => <div className="vx-two"><b>{c.name}</b><span className="vx-faint">{c.city || c.ownerEmail || ''}</span></div> },
      { key: 'plan', label: 'Plano', render: (c) => <div className="vx-two"><span>{findPlan(settings || s, c.plan)?.name}</span><span className="vx-faint">{c.screenCount ?? 0} de {c.screenLimit || '—'} telas</span></div> },
      { key: 'status', label: 'Situação', render: (c) => {
        const l = licenseState({ ...c, trialEndsAt: toMillis(c.trialEndsAt), paidUntil: toMillis(c.paidUntil) }, now);
        return <StatusBadge status={l.blocked ? 'offline' : l.warn ? 'warn' : 'online'} label={LICENSE_LABEL[c.status] || c.status} />;
      } },
      { key: 'price', label: 'Mensalidade', align: 'right', sort: (c) => c.monthlyPrice || 0, render: (c) => (c.monthlyPrice ? money(c.monthlyPrice) : <span className="vx-faint">—</span>) },
      ...(onEdit ? [{ key: 'act', label: '', align: 'right', render: (c) => <Button size="sm" icon="edit" onClick={() => onEdit(c)}>Plano</Button> }] : []),
    ]} />
  );
}

/* ---------------- Console da revenda ---------------- */

export function ResellerConsole() {
  const { user, vettaDoc, settings } = useSession();
  const companies = useCol('companies', { where: [['resellerId', '==', user.uid]] });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  if (!companies) return <div className="vx-page"><Loading /></div>;
  const u = resellerUsage(companies, user.uid, vettaDoc?.licenses);
  return (
    <div className="vx-page">
      <PageHeader overline="REVENDA" title={vettaDoc?.name || 'Minha revenda'} subtitle="Seus clientes do Vértice: crie, defina o plano de cada um e acompanhe. Licença = 1 tela."
        actions={<Button variant="primary" icon="plus" onClick={() => setCreating(true)}>Novo cliente</Button>} />
      <div className="vx-grid-3">
        <MetricCard icon="screen" label="Licenças" value={u.used} total={u.licenses || undefined} bar={u.licenses ? u.used / u.licenses : 0} dot={u.over ? 'offline' : 'online'} note={u.licenses ? `${u.free} livres` : 'fale com a Vetta para contratar'} />
        <MetricCard icon="building" label="Clientes" value={u.clients} note="ativos e em teste" />
        <MetricCard icon="wallet" label="Você cobra" value={money(u.mrr)} note="por mês, somando as mensalidades" />
      </div>
      <Card title="Meus clientes" icon="building">
        <ClientTable rows={companies} onEdit={setEditing} />
      </Card>
      {creating && <NewClientModal settings={settings} reseller={{ name: vettaDoc?.name || 'Revenda', free: u.licenses ? u.free : null }} onClose={() => setCreating(false)} onCreated={() => setCreating(false)} />}
      {editing && <ResellerPlanModal company={editing} free={u.licenses ? u.free + (Number(editing.screenLimit) || 0) : null} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** A revenda define o plano de um cliente dela (dentro das licenças). */
function ResellerPlanModal({ company: c, free, onClose }) {
  const { settings } = useSession();
  const toast = useToast();
  const [pf, setPf] = useState(() => planFormFrom(c, settings));
  const [status, setStatus] = useState(c.status || 'trial');
  const [until, setUntil] = useState(() => dayInput(toMillis(status === 'trial' ? c.trialEndsAt : c.paidUntil)));
  const [busy, setBusy] = useState(false);
  const wanted = planFormPatch(pf).screenLimit;
  const over = free != null && wanted > free;
  const save = async () => {
    setBusy(true);
    try {
      const at = until ? new Date(`${until}T23:59:00`) : null;
      await api.update(`companies/${c.id}`, { ...planFormPatch(pf), status, ...(status === 'trial' ? { trialEndsAt: at } : { paidUntil: at }) });
      toast(`Plano de ${c.name} salvo.`);
      onClose();
    } catch (e) { toast(e.message, 'offline'); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Plano de ${c.name}`} icon="key" width={760}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={over} onClick={save}>Salvar plano</Button></>}>
      <div className="vx-form">
        <PlanPicker value={pf} onChange={setPf} settings={settings} usage={{ screens: c.screenCount, bytes: c.storageUsedBytes }} />
        {free != null && <p className={`vx-help ${over ? 'vx-text-danger' : ''}`}>{over ? `Faltam licenças: ${wanted} telas e ${free} disponíveis para este cliente.` : `${wanted} de ${free} licenças disponíveis para este cliente.`}</p>}
        <div className="vx-form-row">
          <Select label="Situação" value={status} options={LICENSE_STATUS.map((x) => ({ value: x, label: LICENSE_LABEL[x] }))} onChange={(e) => setStatus(e.target.value)} />
          <Input label={status === 'trial' ? 'Teste até' : 'Pago até'} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </div>
        <p className="vx-help"><Icon name="info" /> Você cobra o seu cliente; a Vetta cobra da revenda pelas licenças.</p>
      </div>
    </Modal>
  );
}
