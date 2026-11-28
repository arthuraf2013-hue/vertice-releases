import { describe, it, expect } from 'vitest';
import {
  coachSteps, coachActive, countLogin, normalizeCoach, coachGreeting, VERA_COACH_LOGINS,
  runAgentRead, planAgentAction, execAgentAction, agentSystemPrompt, agentToolsFor,
} from './index.js';

/** Firestore de mentira para as ferramentas da Vera. */
function memStore(seed) {
  const db = new Map(Object.entries(seed));
  let n = 0;
  return {
    db,
    async getDoc(p) { return db.has(p) ? { id: p.split('/').pop(), ...db.get(p) } : null; },
    async getCol(p) { return [...db.entries()].filter(([k]) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), ...v })); },
    async update(p, d) { db.set(p, { ...(db.get(p) || {}), ...d }); },
    async set(p, d) { db.set(p, d); },
    async add(c, d) { const id = `n${++n}`; db.set(`${c}/${id}`, d); return id; },
    async batch(ops) { for (const o of ops) db.set(o.path, { ...(o.op === 'update' ? db.get(o.path) : {}), ...o.data }); },
  };
}
const B = 'companies/c';
const seed = () => ({
  [B]: { name: 'Loja' },
  [`${B}/media/m1`]: { name: 'IMG_2031.jpg', type: 'image' },
  [`${B}/media/m2`]: { name: 'video-pao.mp4', type: 'video', durationSec: 15 },
  [`${B}/media/m3`]: { name: 'Relógio', type: 'app', app: { kind: 'clock' } },
  [`${B}/playlists/p1`]: { name: 'Institucional', items: [{ mediaId: 'm2' }] },
  [`${B}/screens/s1`]: { name: 'Caixa', code: 'VTX-1', groupIds: ['g1'], unitId: 'u1' },
  [`${B}/screens/s2`]: { name: 'Vitrine', code: 'VTX-2', groupIds: [], unitId: 'u1' },
  [`${B}/units/u1`]: { name: 'Centro' },
  [`${B}/groups/g1`]: { name: 'Caixas' },
  [`${B}/advertisers/a1`]: { name: 'Farmácia Boa Saúde' },
});
const ctxOf = (store) => ({ store, cid: 'c', role: 'editor', actor: 'Ana', now: () => Date.UTC(2026, 10, 28, 15), NOW: 'NOW', rebuild: async () => {} });

describe('acompanhamento da Vera nos primeiros acessos', () => {
  it('passos seguem os dados', () => {
    let s = coachSteps({});
    expect(s.map((x) => x.done)).toEqual([false, false, false, false]);
    s = coachSteps({
      media: [{ id: 'm1', type: 'image' }], playlists: [{ id: 'p1', items: [{ mediaId: 'm1' }] }],
      schedules: [{ status: 'published', slots: [{ playlistId: 'p1' }], groupIds: ['g1'] }], screens: [{ id: 's1', groupIds: ['g1'] }],
    });
    expect(s.every((x) => x.done)).toBe(true);
    const half = coachSteps({ media: [{ id: 'm1', type: 'image' }, { id: 'm2', type: 'video' }], playlists: [{ id: 'p1', items: [{ mediaId: 'm1' }] }], schedules: [{ status: 'draft', slots: [{}] }] });
    expect(half.find((x) => x.id === 'grades').done).toBe(false);
    expect(half.find((x) => x.id === 'conferir').text).toContain('1 mídia(s) fora de bloco');
  });
  it('vale da 1ª à 10ª entrada, até dispensar ou terminar', () => {
    const steps = coachSteps({});
    let st = countLogin(undefined, 1);
    expect(coachActive(st, steps)).toBe(true);
    for (let i = 0; i < VERA_COACH_LOGINS; i++) st = countLogin(st);
    expect(st.logins).toBe(11);
    expect(coachActive(st, steps)).toBe(false);
    expect(coachActive({ logins: 3, dismissed: true }, steps)).toBe(false);
    expect(coachActive({ logins: 3 }, steps.map((x) => ({ ...x, done: true })))).toBe(false);
    expect(normalizeCoach(null)).toEqual({ logins: 0, dismissed: false, doneAt: null, lastAt: null });
    expect(coachGreeting({ first: 'Ana', login: 1, steps })).toMatch(/^Oi, Ana! Eu sou a Vera/);
    expect(coachGreeting({ first: 'Ana', login: 4, steps: coachSteps({ media: [{ id: 'm', type: 'image' }] }) })).toContain('1 de 4 passos');
  });
  it('as instruções entram no modo acompanhamento só quando ativo', () => {
    expect(agentSystemPrompt({})).not.toContain('MODO ACOMPANHAMENTO');
    expect(agentSystemPrompt({ coaching: { login: 2, max: 10, steps: coachSteps({}) } })).toContain('entrada 2 de 10');
    expect(agentToolsFor('viewer', {}).map((t) => t.name)).toContain('situacao_cadastro');
    expect(agentToolsFor('viewer', {}).map((t) => t.name)).not.toContain('montar_bloco');
  });
});

describe('Vera cadastra mídias, blocos e grades', () => {
  it('situação do cadastro diz o que falta', async () => {
    const r = await runAgentRead('situacao_cadastro', {}, ctxOf(memStore(seed())));
    expect(r.text).toContain('2 mídias, 1 blocos, 0 grades');
    expect(r.text).toContain('IMG_2031.jpg');
    expect(r.text).toContain('Nenhuma grade ainda');
    expect(r.text).toContain('Caixa (VTX-1)');
  });
  it('cadastra a mídia anexada pelo id, com observações e anunciante', async () => {
    const store = memStore(seed());
    const ctx = ctxOf(store);
    const plan = await planAgentAction('cadastrar_midia', { midia: '[id:m1]', nome: 'Promoção pão francês', duracao: 12, validade_fim: '2026-12-31', anunciante: 'boa saude', observacoes: 'Só no caixa, pedido da gerente.' }, ctx, {});
    expect(plan.ok).toBe(true);
    expect(plan.details.join(' ')).toContain('31/12/2026');
    await execAgentAction('cadastrar_midia', plan.plan, ctx, {});
    expect(store.db.get(`${B}/media/m1`)).toMatchObject({ name: 'Promoção pão francês', defaultDurationSec: 12, validTo: '2026-12-31', advertiserId: 'a1', notes: 'Só no caixa, pedido da gerente.' });
    const bad = await planAgentAction('cadastrar_midia', { midia: '[id:m1]', validade_inicio: '2027-01-02', validade_fim: '2027-01-01' }, ctx, {});
    expect(bad.ok).toBe(false);
  });
  it('cria um bloco novo e acrescenta num que existe', async () => {
    const store = memStore(seed());
    const ctx = ctxOf(store);
    const novo = await planAgentAction('montar_bloco', { bloco: 'Café da manhã', midias: ['IMG_2031'], duracao: 8, observacoes: 'Das 6h às 10h' }, ctx, {});
    expect(novo.summary).toBe('Criar o bloco "Café da manhã"');
    const r = await execAgentAction('montar_bloco', novo.plan, ctx, {});
    expect(store.db.get(`${B}/playlists/${r.playlistId}`)).toMatchObject({ name: 'Café da manhã', items: [{ mediaId: 'm1', durationSec: 8 }], notes: 'Das 6h às 10h' });
    const mais = await planAgentAction('montar_bloco', { bloco: 'institucional', midias: ['[id:m1]'] }, ctx, {});
    expect(mais.summary).toBe('Atualizar o bloco "Institucional"');
    expect(mais.plan.items).toHaveLength(2);
    const vazio = await planAgentAction('montar_bloco', { bloco: 'Almoço' }, ctx, {});
    expect(vazio.ok).toBe(false);
    expect(vazio.text).toContain('Quais mídias');
  });
  it('monta e publica a grade nas telas da unidade, avisando faixas que se cruzam', async () => {
    const store = memStore(seed());
    const ctx = ctxOf(store);
    const plan = await planAgentAction('montar_grade', {
      grade: 'Grade da loja', unidade: 'centro', bloco_padrao: 'Institucional',
      faixas: [{ bloco: 'Institucional', dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '12:00' }, { bloco: 'Institucional', dias: [5], inicio: '11:00', fim: '14:00' }],
    }, ctx, {});
    expect(plan.ok).toBe(true);
    expect(plan.details.join(' ')).toContain('se cruzam');
    expect(plan.details.join(' ')).toContain('as telas da unidade Centro (2)');
    const r = await execAgentAction('montar_grade', plan.plan, ctx, {});
    const sc = store.db.get(`${B}/schedules/${r.scheduleId}`);
    expect(sc).toMatchObject({ name: 'Grade da loja', status: 'published', screenIds: ['s1', 's2'], fallbackPlaylistId: 'p1' });
    expect(sc.slots).toHaveLength(2);
    const semTela = await planAgentAction('montar_grade', { grade: 'Outra', faixas: [{ bloco: 'Institucional', inicio: '08:00', fim: '09:00' }] }, ctx, {});
    expect(semTela.text).toContain('Em quais telas');
    const grades = await runAgentRead('listar_grades', {}, ctx);
    expect(grades.text).toContain('Grade da loja (publicada) · 2 tela(s)');
  });
  it('viewer não monta bloco', async () => {
    const ctx = { ...ctxOf(memStore(seed())), role: 'viewer' };
    const r = await planAgentAction('montar_bloco', { bloco: 'X', midias: ['IMG_2031'] }, ctx, {});
    expect(r.ok).toBe(false);
  });
});
