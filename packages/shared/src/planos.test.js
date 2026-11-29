import { describe, it, expect } from 'vitest';
import { platformPlans, findPlan, newPlanId, normalizePlansInput, planPatch, planCustomizations, vettaRole, vettaCan, assignableVettaRoles, resellerUsage, VETTA_ROLE_OPTIONS } from './planos.js';

describe('planos', () => {
  it('catálogo padrão sem ajustes', () => {
    const l = platformPlans({});
    expect(l.map((p) => p.id)).toEqual(['start', 'pro', 'rede']);
    expect(l[0]).toMatchObject({ name: 'Start', screens: 3, storageMB: 1024, active: true, custom: false });
  });
  it('ajustes e planos novos do console entram no catálogo, ordenados por telas', () => {
    const l = platformPlans({ plans: { pro: { name: 'Pro+', screens: 20, price: 299 }, mini: { name: 'Mini', screens: 1, storageMB: 512, price: 49 }, rede: { active: false } } });
    expect(l.map((p) => p.id)).toEqual(['mini', 'start', 'pro', 'rede']);
    expect(findPlan({ plans: { pro: { screens: 20 } } }, 'pro').screens).toBe(20);
    expect(l.find((p) => p.id === 'mini').custom).toBe(true);
    expect(l.find((p) => p.id === 'rede').active).toBe(false);
    expect(findPlan({}, 'sumiu').id).toBe('start');
  });
  it('id de plano novo sem repetir', () => {
    expect(newPlanId('Pró Máximo', {})).toBe('pro-maximo');
    expect(newPlanId('Pro', {})).toBe('pro-2');
  });
  it('valida o catálogo', () => {
    const ok = normalizePlansInput([{ id: 'start', name: 'Start', screens: '3', storageGB: '1', price: '89,90' }]);
    expect(ok.errors).toEqual([]);
    expect(ok.plans.start).toEqual({ name: 'Start', screens: 3, storageMB: 1024, price: 89.9, active: true });
    expect(normalizePlansInput([{ id: 'x', name: '', screens: 0, storageGB: 0, active: false }]).errors.length).toBe(4);
  });
  it('define o plano do cliente com valores do plano ou personalizados', () => {
    const pro = { id: 'pro', screens: 15, storageMB: 10240, price: 299 };
    expect(planPatch(pro)).toEqual({ plan: 'pro', screenLimit: 15, storageQuotaMB: 10240, monthlyPrice: 299 });
    expect(planPatch(pro, { screens: '18', storageGB: '12,5', price: '1.250,50' })).toEqual({ plan: 'pro', screenLimit: 18, storageQuotaMB: 12800, monthlyPrice: 1250.5 });
    expect(planCustomizations({ screenLimit: 18, storageQuotaMB: 10240, monthlyPrice: 250 }, pro)).toEqual(['18 telas', 'mensalidade especial']);
  });
  it('papéis da Vetta: master é único (documento sem papel), adm não é master, revenda só os clientes dela', () => {
    expect(vettaRole(null)).toBe(null);
    expect(vettaRole({})).toBe('master');
    expect(vettaRole({ role: 'adm' })).toBe('adm');
    expect(vettaCan('adm', 'settings')).toBe(false);
    expect(vettaCan('adm', 'servers')).toBe(false);
    expect(vettaCan('master', 'settings')).toBe(true);
    expect(vettaCan('revenda', 'clients')).toBe(false);
    expect(vettaCan('revenda', 'resellerClients')).toBe(true);
    expect(vettaCan('revenda', 'setPlan')).toBe(true);
    expect(assignableVettaRoles('master')).toEqual(['adm', 'comercial', 'revenda']);
    expect(assignableVettaRoles('adm')).toEqual(['comercial', 'revenda']);
    expect(assignableVettaRoles('comercial')).toEqual([]);
    expect(VETTA_ROLE_OPTIONS.map((o) => o.value)).not.toContain('master');
    expect(resellerUsage([{ resellerId: 'r', screenLimit: 30, monthlyPrice: 100 }, { resellerId: 'r', screenLimit: 80 }, { resellerId: 'x', screenLimit: 5 }], 'r', 100))
      .toEqual({ clients: 2, used: 110, licenses: 100, free: 0, over: true, mrr: 100 });
    expect(vettaRole({ role: 'comercial' })).toBe('comercial');
    expect(vettaCan('comercial', 'setPlan')).toBe(true);
    expect(vettaCan('comercial', 'staff')).toBe(false);
    expect(vettaCan('adm', 'catalog')).toBe(true);
    expect(vettaCan('master', 'catalog')).toBe(true);
    expect(vettaCan(null, 'clients')).toBe(false);
  });
});
