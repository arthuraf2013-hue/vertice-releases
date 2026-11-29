/**
 * PLANOS E EQUIPE DA VETTA.
 *
 * Planos: o catálogo padrão (PLANS) com o que a Vetta ajustou em platform/settings.plans (nome, telas,
 * armazenamento, preço sugerido, se ainda é vendido) e planos novos criados no console.
 *
 * Equipe: quem tem platformAdmins/{uid} é da Vetta. O campo role diz o que pode:
 *  - master: o usuário master (o Arthur; documento sem role conta como master). Tudo, inclusive
 *    configurações da plataforma, servidores, Vera no WhatsApp e os outros administradores;
 *  - adm: clientes, planos, catálogo, financeiro, loja e revendas; convida comercial e revenda;
 *  - comercial: cria clientes, define o plano de cada um e acompanha os próprios clientes;
 *  - revenda: um painel de revenda só com os clientes dela (cria, define plano, acompanha), como um
 *    adm desses clientes, sem ver o resto da Vetta.
 * Convite por e-mail em platformInvites/{email}; a pessoa entra com aquele e-mail e o acesso é criado.
 */
import { PLANS } from './constants.js';

export const VETTA_ROLES = {
  master: { label: 'Master', desc: 'O dono da plataforma: tudo, inclusive configurações, servidores e os outros administradores.' },
  adm: { label: 'Administrador', desc: 'Clientes, planos, catálogo, financeiro e revendas. Convida comercial e revenda.' },
  comercial: { label: 'Comercial', desc: 'Cria clientes, define o plano de cada um e acompanha os clientes que vendeu.' },
  revenda: { label: 'Revenda', desc: 'Painel próprio com os clientes da revenda: cria, define plano e acompanha, sem ver o resto da Vetta.' },
};
/** Papéis que dá para dar a alguém (master não se dá; existe um só). */
export const VETTA_ROLE_OPTIONS = ['adm', 'comercial', 'revenda'].map((value) => ({ value, label: VETTA_ROLES[value].label }));

/** Papel na Vetta a partir do documento platformAdmins (null = não é da Vetta; sem role = master). */
export function vettaRole(doc) {
  if (!doc) return null;
  return VETTA_ROLES[doc.role] ? doc.role : 'master';
}

/** Papéis que este papel pode dar ou tirar. */
export function assignableVettaRoles(role) {
  if (role === 'master') return ['adm', 'comercial', 'revenda'];
  if (role === 'adm') return ['comercial', 'revenda'];
  return [];
}

const ACTIONS = {
  clients: ['master', 'adm', 'comercial'], // todos os clientes da Vetta
  resellerClients: ['revenda'], // só os clientes da própria revenda
  setPlan: ['master', 'adm', 'comercial', 'revenda'], // definir plano, telas, armazenamento, mensalidade e teste
  sales: ['master', 'adm', 'comercial'], // kit de venda, audiência da rede, licenças
  finance: ['master', 'adm'], // recebimentos, faturas, cobrança, MRR, pagamentos
  catalog: ['master', 'adm'], // catálogo de planos
  staff: ['master', 'adm'], // equipe da Vetta (o adm só cuida de comercial e revenda)
  resellers: ['master', 'adm'], // aba Revendas
  store: ['master', 'adm'], // loja
  settings: ['master'], // configurações da plataforma (e o número da Vera no WhatsApp)
  servers: ['master'], // servidores
};
/** O papel pode fazer a ação? */
export function vettaCan(role, action) {
  return !!role && (ACTIONS[action] || []).includes(role);
}

/** Clientes de uma revenda e o uso das licenças. */
export function resellerUsage(companies = [], uid, licenses = 0) {
  const mine = companies.filter((c) => c.resellerId === uid && c.status !== 'canceled');
  const used = mine.reduce((a, c) => a + (Number(c.screenLimit) || 0), 0);
  const mrr = mine.reduce((a, c) => a + (Number(c.monthlyPrice) || 0), 0);
  return { clients: mine.length, used, licenses: Number(licenses) || 0, free: Math.max(0, (Number(licenses) || 0) - used), over: licenses ? used > licenses : false, mrr };
}

const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

/**
 * Catálogo de planos: [{ id, name, screens, storageMB, price, active, custom }] na ordem de telas.
 * @param {object} settings platform/settings (usa settings.plans)
 */
export function platformPlans(settings = {}) {
  const over = settings?.plans && typeof settings.plans === 'object' ? settings.plans : {};
  const ids = [...new Set([...Object.keys(PLANS), ...Object.keys(over)])];
  return ids.map((id) => {
    const base = PLANS[id] || {};
    const o = over[id] || {};
    const screens = Math.max(1, Math.round(Number(o.screens ?? base.screens) || 1));
    const storageMB = Math.max(256, Math.round(Number(o.storageMB ?? base.storageMB) || 1024));
    return {
      id, name: String(o.name || base.name || id).slice(0, 30), screens, storageMB,
      price: Math.max(0, Number(o.price ?? base.price ?? 0) || 0), active: o.active !== false, custom: !PLANS[id],
    };
  }).sort((a, b) => a.screens - b.screens || a.name.localeCompare(b.name));
}

/** Um plano do catálogo (ou o Start, se o id não existir mais). */
export function findPlan(settings, id) {
  const list = platformPlans(settings);
  return list.find((p) => p.id === id) || list.find((p) => p.id === 'start') || list[0];
}

/** Id para um plano novo, sem repetir os que existem. */
export function newPlanId(name, settings) {
  const taken = new Set(platformPlans(settings).map((p) => p.id));
  let id = slug(name) || 'plano';
  for (let i = 2; taken.has(id); i += 1) id = `${slug(name) || 'plano'}-${i}`;
  return id;
}

/** Valida e normaliza o catálogo antes de gravar em platform/settings.plans. */
export function normalizePlansInput(list) {
  const out = {};
  const errors = [];
  for (const p of list || []) {
    const name = String(p.name || '').trim();
    const screens = Math.round(Number(p.screens));
    const gb = Number(String(p.storageGB ?? (p.storageMB / 1024)).replace(',', '.'));
    const price = Number(String(p.price ?? 0).replace(/\./g, '').replace(',', '.')) || 0;
    if (!name) errors.push('Todo plano precisa de nome.');
    if (!(screens >= 1 && screens <= 10000)) errors.push(`${name || 'Plano'}: telas entre 1 e 10.000.`);
    if (!(gb >= 0.25 && gb <= 2048)) errors.push(`${name || 'Plano'}: armazenamento entre 0,25 e 2.048 GB.`);
    out[p.id] = { name: name.slice(0, 30), screens, storageMB: Math.round(gb * 1024), price: Math.round(price * 100) / 100, active: p.active !== false };
  }
  if (!Object.values(out).some((p) => p.active)) errors.push('Deixe pelo menos um plano à venda.');
  return { plans: out, errors };
}

/**
 * Campos da empresa ao definir o plano. Telas, armazenamento e mensalidade podem ser do plano ou
 * personalizados para aquele cliente.
 */
export function planPatch(plan, { screens, storageGB, price } = {}) {
  const n = Number(screens);
  const gb = Number(String(storageGB ?? '').replace(',', '.'));
  const money = price === undefined || price === '' ? plan.price : Number(String(price).replace(/\./g, '').replace(',', '.'));
  return {
    plan: plan.id,
    screenLimit: n >= 1 ? Math.round(n) : plan.screens,
    storageQuotaMB: gb > 0 ? Math.round(gb * 1024) : plan.storageMB,
    monthlyPrice: Number.isFinite(money) ? Math.max(0, Math.round(money * 100) / 100) : 0,
  };
}

/** O que no cliente foge do plano (para mostrar "personalizado"). */
export function planCustomizations(company, plan) {
  const out = [];
  if (!company || !plan) return out;
  if (company.screenLimit && company.screenLimit !== plan.screens) out.push(`${company.screenLimit} telas`);
  if (company.storageQuotaMB && company.storageQuotaMB !== plan.storageMB) out.push(`${Math.round((company.storageQuotaMB / 1024) * 10) / 10} GB`);
  if (plan.price && company.monthlyPrice && company.monthlyPrice !== plan.price) out.push('mensalidade especial');
  return out;
}
