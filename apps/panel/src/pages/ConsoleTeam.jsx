// Console da Vetta: equipe (adm e comercial, convite por e-mail) e catálogo de planos.
import { useState } from 'react';
import {
  VETTA_ROLES, assignableVettaRoles, platformPlans, newPlanId, normalizePlansInput, formatBytes, formatMoney,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { Card, Table, Button, Input, Select, Modal, Toggle, EmptyState, Loading, useToast, useConfirm } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const money = (n) => (n ? `R$ ${formatMoney(n)}` : '—');

/** Quantos clientes e quanto de mensalidade cada pessoa da equipe vendeu. */
function salesBy(companies, uid) {
  const mine = (companies || []).filter((c) => c.soldBy?.uid === uid && c.status !== 'canceled');
  return { n: mine.length, mrr: mine.reduce((a, c) => a + (Number(c.monthlyPrice) || 0), 0) };
}

export function ConsoleTeam({ d }) {
  const { user, vettaDoc, vettaRole: myRole } = useSession();
  const canGive = assignableVettaRoles(myRole);
  const staff = useCol('platformAdmins');
  const invites = useCol('platformInvites');
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [inviting, setInviting] = useState(false);
  if (!staff || !invites) return <Loading />;

  const setRole = async (m, role) => {
    try { await api.update(`platformAdmins/${m.id}`, { role }); toast(`${m.name || m.email}: ${VETTA_ROLES[role].label.toLowerCase()}.`); } catch (e) { toast(e.message, 'offline'); }
  };
  const remove = async (m) => {
    if (!(await confirm({ title: `Tirar o acesso de ${m.name || m.email}?`, message: 'A pessoa deixa de ver o console da Vetta. Os clientes que ela vendeu continuam com o nome dela.', confirmLabel: 'Tirar acesso', danger: true }))) return;
    try { await api.remove(`platformAdmins/${m.id}`); toast('Acesso retirado.'); } catch (e) { toast(e.message, 'offline'); }
  };
  const cancelInvite = async (i) => {
    try { await api.remove(`platformInvites/${i.id}`); toast('Convite cancelado.'); } catch (e) { toast(e.message, 'offline'); }
  };

  // Revendas ficam na aba Revendas.
  const rows = [
    ...staff.map((m) => ({ ...m, kind: 'member', role: m.role || 'master' })),
    ...invites.map((i) => ({ ...i, email: i.id, kind: 'invite' })),
  ].filter((m) => m.role !== 'revenda');
  const manageable = (m) => m.id !== user?.uid && canGive.includes(m.role);
  return (
    <div className="vx-stack">
      <Card title="Equipe da Vetta" icon="users"
        actions={<Button variant="primary" icon="plus" onClick={() => setInviting(true)}>Convidar pessoa</Button>}>
        <p className="vx-help" style={{ marginTop: 0 }}>
          <b>Master</b>: {VETTA_ROLES.master.desc} <b>Administrador</b>: {VETTA_ROLES.adm.desc} <b>Comercial</b>: {VETTA_ROLES.comercial.desc}
        </p>
        <Table rows={rows} empty={<EmptyState icon="users" title="Só você por enquanto">Convide o comercial pelo e-mail.</EmptyState>} columns={[
          { key: 'name', label: 'Pessoa', render: (m) => (
            <div className="vx-two"><b>{m.name || m.email || m.id}{m.id === user?.uid ? ' (você)' : ''}</b><span className="vx-faint">{m.email || ''}</span></div>
          ) },
          { key: 'role', label: 'Papel', render: (m) => (m.kind === 'member' && manageable(m)
            ? <Select aria-label="Papel" value={m.role} options={canGive.filter((r) => r !== 'revenda').map((r) => ({ value: r, label: VETTA_ROLES[r].label }))} onChange={(e) => setRole(m, e.target.value)} />
            : <span className={`vx-staff-role is-${m.role}`}>{VETTA_ROLES[m.role]?.label || m.role}</span>) },
          { key: 'sales', label: 'Clientes vendidos', align: 'right', render: (m) => {
            if (m.kind === 'invite') return <span className="vx-faint">convite enviado</span>;
            const s = salesBy(d?.companies, m.id);
            return s.n ? <div className="vx-two" style={{ alignItems: 'flex-end' }}><b>{s.n}</b><span className="vx-faint">{money(s.mrr)}/mês</span></div> : <span className="vx-faint">0</span>;
          } },
          { key: 'act', label: '', align: 'right', render: (m) => (m.kind === 'invite'
            ? <Button size="sm" variant="ghost" icon="x" onClick={() => cancelInvite(m)}>Cancelar convite</Button>
            : manageable(m) && <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(m)}>Tirar acesso</Button>) },
        ]} />
      </Card>
      {inviting && <InviteModal by={vettaDoc?.name || user?.email || 'Vetta'} roles={canGive.filter((r) => r !== 'revenda')} taken={new Set([...staff.map((r) => (r.email || '').toLowerCase()), ...invites.map((i) => i.id)])} onClose={() => setInviting(false)} />}
      {confirmDialog}
    </div>
  );
}

export function InviteModal({ by, taken, onClose, role = null, roles = ['comercial'] }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', email: '', role: role || roles.find((r) => r === 'comercial') || roles[0], licenses: '100' });
  const reseller = f.role === 'revenda';
  const [busy, setBusy] = useState(false);
  const email = f.email.trim().toLowerCase();
  const dup = taken.has(email);
  const ok = f.name.trim().length > 1 && EMAIL.test(email) && !dup;
  const save = async () => {
    setBusy(true);
    try {
      await api.set(`platformInvites/${email}`, { role: f.role, name: f.name.trim(), invitedBy: by, invitedAt: api.NOW, ...(reseller ? { licenses: Math.max(0, Math.round(Number(f.licenses) || 0)) } : {}) });
      toast(`Convite criado. ${f.name.trim()} entra no painel com ${email} (criando a conta, se ainda não tiver) e o console aparece na hora.`);
      onClose();
    } catch (e) { toast(e.message, 'offline'); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={reseller ? 'Nova revenda' : 'Convidar para a equipe da Vetta'} icon={reseller ? 'building' : 'users'} width={560}
      subtitle={reseller ? 'A revenda entra com este e-mail e vê só os clientes dela, como um administrador desses clientes. Não vê o resto da Vetta.' : 'A conta fica ligada à Vetta: a pessoa vê o console com o que o papel dela permite.'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!ok} onClick={save}>Convidar</Button></>}>
      <div className="vx-form">
        <div className="vx-form-row">
          <Input label={reseller ? 'Nome da revenda' : 'Nome'} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={reseller ? 'Revenda Norte Digital' : 'Ana Souza'} />
          <Input label="E-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={dup ? 'Esse e-mail já está na equipe.' : ''} />
        </div>
        {reseller && <Input label="Licenças contratadas (telas)" type="number" min={0} value={f.licenses} onChange={(e) => setF({ ...f, licenses: e.target.value })} help="Dá para mudar depois na aba Revendas." />}
        {!role && roles.length > 1 && <div className="vx-role-pick">
          {roles.map((r) => ({ value: r, label: VETTA_ROLES[r].label })).map((o) => (
            <button key={o.value} type="button" className={`vx-planpick-card ${f.role === o.value ? 'is-on' : ''}`} onClick={() => setF({ ...f, role: o.value })}>
              <span className="vx-planpick-top"><b>{o.label}</b>{f.role === o.value && <Icon name="check" />}</span>
              <span>{VETTA_ROLES[o.value].desc}</span>
            </button>
          ))}
        </div>}
      </div>
    </Modal>
  );
}

/** Catálogo de planos: nome, telas, armazenamento, preço sugerido e se ainda é vendido. */
export function ConsolePlans({ d }) {
  const { settings } = useSession();
  const toast = useToast();
  const [rows, setRows] = useState(() => platformPlans(settings).map((p) => ({ ...p, storageGB: String(p.storageMB / 1024).replace('.', ','), price: p.price ? String(p.price).replace('.', ',') : '' })));
  const [busy, setBusy] = useState(false);
  const set = (id, patch) => setRows((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const { errors, plans } = normalizePlansInput(rows);
  const using = (id) => (d?.companies || []).filter((c) => c.plan === id && c.status !== 'canceled').length;
  const add = () => {
    const id = newPlanId(`Plano ${rows.length + 1}`, { plans: Object.fromEntries(rows.map((r) => [r.id, r])) });
    setRows((xs) => [...xs, { id, name: `Plano ${xs.length + 1}`, screens: 5, storageGB: '2', price: '', active: true, custom: true }]);
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.set('platform/settings', { plans }, true);
      toast('Planos salvos. Valem para clientes novos e para quem mudar de plano; quem já tem plano mantém telas e mensalidade.');
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  return (
    <Card title="Catálogo de planos" icon="key"
      actions={<div className="vx-row vx-row-tight"><Button icon="plus" onClick={add}>Novo plano</Button><Button variant="primary" loading={busy} disabled={errors.length > 0} onClick={save}>Salvar</Button></div>}>
      <p className="vx-help" style={{ marginTop: 0 }}>O comercial escolhe destes planos ao cadastrar ou mudar um cliente, e pode personalizar telas, armazenamento e mensalidade só para aquele cliente.</p>
      <div className="vx-plan-edit">
        {rows.map((p) => (
          <div key={p.id} className={`vx-plan-edit-row ${p.active ? '' : 'is-off'}`}>
            <Input label="Nome" value={p.name} onChange={(e) => set(p.id, { name: e.target.value })} />
            <Input label="Telas" type="number" min={1} value={p.screens} onChange={(e) => set(p.id, { screens: e.target.value })} />
            <Input label="Mídias (GB)" inputMode="decimal" value={p.storageGB} onChange={(e) => set(p.id, { storageGB: e.target.value })} help={formatBytes((Number(String(p.storageGB).replace(',', '.')) || 0) * 1024 ** 3)} />
            <Input label="Preço sugerido (R$/mês)" inputMode="decimal" value={p.price} onChange={(e) => set(p.id, { price: e.target.value })} placeholder="a combinar" />
            <div className="vx-plan-edit-side">
              <Toggle label="À venda" checked={p.active} onChange={(v) => set(p.id, { active: v })} />
              <span className="vx-faint">{using(p.id)} cliente(s)</span>
            </div>
          </div>
        ))}
      </div>
      {errors.length > 0 && <div className="vx-callout is-warn"><Icon name="alert" /><div>{errors.map((e) => <p key={e}>{e}</p>)}</div></div>}
    </Card>
  );
}
