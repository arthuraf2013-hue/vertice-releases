import { describe, it, expect } from 'vitest';
import { BUSINESS_PROFILES, BUSINESS_PROFILE_OPTIONS, businessProfile, companyProfile, fitDayparts, profilePlan, profileExamples } from './perfil.js';
import { tourSteps, TOUR_IDS } from './tours.js';
import { coachSteps } from './coach.js';
import { VENUE_SEGMENTS } from './audience.js';

describe('perfil do negócio', () => {
  it('todo tipo da audiência tem kit (direto ou parecido) e cada faixa aponta para um bloco do kit', () => {
    for (const k of Object.keys(VENUE_SEGMENTS)) {
      const p = businessProfile(k);
      expect(p.blocks.length).toBeGreaterThanOrEqual(3);
      expect(p.pitch.length).toBe(3);
      expect(p.questions.length).toBeGreaterThanOrEqual(3);
      const keys = new Set(p.blocks.map((b) => b.key));
      expect(keys.has(p.fallback)).toBe(true);
      for (const d of p.dayparts) expect(keys.has(d.block)).toBe(true);
    }
    expect(BUSINESS_PROFILE_OPTIONS.length).toBe(Object.keys(VENUE_SEGMENTS).length);
    expect(businessProfile('supermercado').blocks[0].name).toBe(BUSINESS_PROFILES.mercadinho.blocks[0].name);
    expect(businessProfile('nada').key).toBe('outro');
  });
  it('perfil da empresa só vale com tipo conhecido', () => {
    expect(companyProfile({ profile: { segment: 'padaria' } })).toBe('padaria');
    expect(companyProfile({ profile: { segment: 'xyz' } })).toBe(null);
    expect(companyProfile(null)).toBe(null);
  });
  it('faixas se ajustam ao expediente e somem se ficarem curtas', () => {
    const d = fitDayparts(BUSINESS_PROFILES.padaria.dayparts, { open: '07:00', close: '19:00' });
    expect(d[0]).toMatchObject({ start: '07:00', end: '10:30' });
    expect(d.at(-1)).toMatchObject({ start: '14:30', end: '19:00' });
    expect(fitDayparts(BUSINESS_PROFILES.restaurante.dayparts, { open: '08:00', close: '15:00' })).toHaveLength(1);
    expect(fitDayparts(BUSINESS_PROFILES.padaria.dayparts, null)).toHaveLength(3);
  });
  it('plano: reaproveita bloco com o mesmo nome, grade em rascunho nas telas, letreiro desligado', () => {
    const plan = profilePlan('padaria', { playlists: [{ id: 'p9', name: 'café da manhã' }], screens: [{ id: 's1' }, { id: 's2' }] });
    expect(plan.playlists[0].existingId).toBe('p9');
    expect(plan.playlists[1].existingId).toBe(null);
    expect(plan.schedule).toMatchObject({ status: 'draft', fallback: 'casa', screenIds: ['s1', 's2'] });
    expect(plan.schedule.slots.map((x) => x.block)).toEqual(['cafe', 'almoco', 'tarde']);
    expect(plan.overlay).toMatchObject({ kind: 'ticker', active: false });
    expect(profileExamples('padaria', 'blocos')).toMatch(/Café da manhã/);
  });
});

describe('tutorial da Vera na tela', () => {
  it('cada tutorial tem passos com alvo, título e texto; o primeiro diz a página', () => {
    for (const id of TOUR_IDS) {
      const steps = tourSteps(id, { segment: 'clinica', has: { media: 2, playlists: 1, schedules: 1 } });
      expect(steps.length).toBeGreaterThan(0);
      expect(steps[0].path).toBeTruthy();
      for (const s of steps) { expect(s.target).toBeTruthy(); expect(s.title).toBeTruthy(); expect(['click', 'next']).toContain(s.advance); }
    }
  });
  it('edita o que existe ou cria; exemplos do ramo no texto', () => {
    expect(tourSteps('blocos', { has: { playlists: 0 } })[0].target).toBe('playlist-new');
    expect(tourSteps('blocos', { segment: 'academia', has: { playlists: 3 } })[0]).toMatchObject({ target: 'playlist-edit' });
    expect(tourSteps('blocos', { segment: 'academia', has: { playlists: 3 } })[0].text).toMatch(/Aulas e avisos/);
    expect(tourSteps('midias', { has: { media: 0 } })).toHaveLength(1);
    expect(tourSteps('grades', { has: {} })[0].target).toBe('schedule-new');
  });
  it('acompanhamento: com a empresa, o perfil vira o primeiro passo', () => {
    expect(coachSteps({}).map((s) => s.id)).toEqual(['midias', 'blocos', 'grades', 'conferir']);
    const st = coachSteps({ company: {} });
    expect(st[0]).toMatchObject({ id: 'perfil', done: false });
    expect(coachSteps({ company: { profile: { segment: 'salao' } } })[0]).toMatchObject({ id: 'perfil', done: true });
  });
});

describe('Vera abre o tutorial', () => {
  it('mostrar_na_tela chama o painel e recusa tutorial desconhecido', async () => {
    const { runAgentRead, agentSystemPrompt } = await import('./agent.js');
    const opened = [];
    const ok = await runAgentRead('mostrar_na_tela', { tutorial: 'blocos' }, { showTour: (id) => opened.push(id) });
    expect(ok.ok).toBe(true);
    expect(opened).toEqual(['blocos']);
    expect((await runAgentRead('mostrar_na_tela', { tutorial: 'x' }, { showTour: () => {} })).ok).toBe(false);
    expect(agentSystemPrompt({ business: businessProfile('padaria') })).toMatch(/Padaria ou cafeteria/);
    expect(agentSystemPrompt({})).toMatch(/tipo do negócio ainda não foi informado/);
  });
});

describe('menu essencial', () => {
  it('essencial + módulos do ramo + extras; ramo desconhecido usa o genérico', async () => {
    const { navEssentials } = await import('./perfil.js');
    const pad = navEssentials('padaria');
    expect(pad.has('/midias') && pad.has('/price') && pad.has('/empresa')).toBe(true);
    expect(pad.has('/crm')).toBe(false);
    expect(navEssentials('clinica', ['/crm']).has('/crm')).toBe(true);
    expect(navEssentials('nada').has('/aplicativos')).toBe(true);
  });
});
