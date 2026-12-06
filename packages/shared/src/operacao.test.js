import { describe, it, expect } from 'vitest';
import {
  normalizeOverlay, overlaysForScreen, overlayVisible, overlayHtml, targetLabel, overlayMessages, overlayLook, overlayProblem, hexAlpha,
  normalizeTask, taskProblem, taskEvents, handoffNow, tasksForScreen, taskSummary,
  clonePlan, cloneSummary, hoursFor, hoursSource, buildManifest,
  audienceModel, streetFlow, blend, normalizeAudienceSetup, parseAudienceOsm, audienceQuery, normalizeAudienceAi,
  openSchedule, priceRange, describePoi, audiencePrompt,
} from './index.js';

const screen = { id: 's1', code: 'VTX-1', name: 'Caixa', unitId: 'u1', groupIds: ['g1'] };
// Data local fixa: quarta-feira, 10/06/2026.
const at = (h, m = 0, d = 10) => new Date(2026, 5, d, h, m);

describe('sobreposição de tela', () => {
  it('normaliza: faixa só para letreiro e aviso; letreiro também em caixa', () => {
    expect(normalizeOverlay({ kind: 'ticker', position: 'tr' }).position).toBe('tr');
    expect(normalizeOverlay({ kind: 'text', position: 'bottom' }).position).toBe('bottom');
    expect(normalizeOverlay({ kind: 'logo', position: 'bottom' }).position).toBe('br');
    expect(normalizeOverlay({ kind: 'clock', position: 'top' }).position).toBe('tr');
    expect(normalizeOverlay({ opacity: 5 }).opacity).toBe(20);
  });
  it('sobreposições antigas mantêm o desenho (margem e sombra pelo tipo de posição)', () => {
    const faixa = normalizeOverlay({ kind: 'ticker', position: 'bottom', text: 'Oi' });
    expect(faixa).toMatchObject({ margin: 0, shadow: false, width: 0, bgMode: 'solid', bgAlpha: 100 });
    const canto = normalizeOverlay({ kind: 'clock', position: 'br' });
    expect(canto).toMatchObject({ margin: 36, shadow: true });
  });
  it('limites e mensagens', () => {
    const o = normalizeOverlay({ kind: 'text', text: '  Wi-Fi: Loja   \n\n Peça pelo WhatsApp ', width: 500, margin: -3, radius: 999, bgAlpha: 150, rotateSec: 1, cycleOn: 15, cycleOff: 45, font: 'x', anim: 'y', size: 'xl' });
    expect(o.text).toBe('Wi-Fi: Loja\nPeça pelo WhatsApp');
    expect(o).toMatchObject({ width: 100, margin: 0, radius: 80, bgAlpha: 100, rotateSec: 3, cycleOn: 15, cycleOff: 45, font: 'sans', anim: 'fade', size: 'xl' });
    expect(overlayMessages(o.text)).toHaveLength(2);
    expect(overlayLook(o)).toContain('aparece 15 s a cada 1 min');
    expect(overlayProblem(normalizeOverlay({ kind: 'qr' }))).toMatch(/QR/);
    expect(overlayProblem(normalizeOverlay({ kind: 'countdown', until: '2026-12-24T18:00' }))).toBe('');
    expect(normalizeOverlay({ kind: 'countdown', until: 'amanhã' }).until).toBe('');
    expect(hexAlpha('#FF8000', 50)).toBe('rgba(255,128,0,0.5)');
  });
  it('HTML: QR desenhado, contagem, etiqueta, ciclo e fundo transparente no tema escuro', () => {
    const layers = [
      { ...normalizeOverlay({ kind: 'qr', qrText: 'https://vettati.com.br', text: 'Aponte a câmera', position: 'br' }), id: 'q' },
      { ...normalizeOverlay({ kind: 'countdown', until: '2026-12-24T18:00', text: 'Natal em' }), id: 'c' },
      { ...normalizeOverlay({ kind: 'ticker', text: 'A\nB', label: 'Oferta', cycleOn: 10, cycleOff: 20 }), id: 't' },
    ];
    const html = overlayHtml(layers);
    expect(html).toContain('<svg viewBox');
    expect(html).toContain('Aponte a câmera');
    expect(html).toContain('data-until="2026-12-24T18:00"');
    expect(html).toContain('class="lb"');
    expect(html).toContain('"on":10,"off":20');
    expect(html).toContain('color-scheme');
    expect(html).toContain('<i class="sep">•</i>');
  });
  it('não manda para a TV QR sem link nem contagem sem data', () => {
    const list = overlaysForScreen([{ id: 'a', kind: 'qr' }, { id: 'b', kind: 'countdown' }, { id: 'c', kind: 'qr', qrText: 'x' }], screen, new Map());
    expect(list.map((o) => o.id)).toEqual(['c']);
  });
  it('vale por alvo e some sem texto ou sem imagem', () => {
    const media = new Map([['m1', { id: 'm1', type: 'image', url: 'https://x/m1.png', ext: 'png' }]]);
    const list = overlaysForScreen([
      { id: 'a', kind: 'ticker', text: 'Promoção de hoje' },
      { id: 'b', kind: 'ticker', text: '' },
      { id: 'c', kind: 'logo', mediaId: 'm1', allScreens: false, groupIds: ['g1'] },
      { id: 'd', kind: 'clock', allScreens: false, unitIds: ['u9'] },
      { id: 'e', kind: 'clock', active: false },
    ], screen, media);
    expect(list.map((o) => o.id)).toEqual(['a', 'c']);
    expect(list[1].image.url).toBe('https://x/m1.png');
    expect(list[0].screenIds).toBeUndefined();
    expect(targetLabel({ allScreens: false, unitIds: ['a', 'b'], groupIds: ['g'] })).toBe('2 unidades, 1 grupo');
  });
  it('horário com virada da meia-noite e validade', () => {
    const o = normalizeOverlay({ days: [3], start: '22:00', end: '02:00', validTo: '2026-06-30' });
    expect(overlayVisible(o, at(23))).toBe(true);
    expect(overlayVisible(o, at(1, 0, 11))).toBe(true); // madrugada de quinta pertence à quarta
    expect(overlayVisible(o, at(12))).toBe(false);
    expect(overlayVisible({ ...o, validTo: '2026-06-01' }, at(23))).toBe(false);
  });
  it('HTML autossuficiente, com o texto escapado e as regras de horário', () => {
    const html = overlayHtml([{ ...normalizeOverlay({ kind: 'text', text: '<b>Oi</b>' }), id: 'x' }]);
    expect(html).toContain('&lt;b&gt;Oi&lt;/b&gt;');
    expect(html).not.toContain('<b>Oi</b>');
    expect(html).toContain('setInterval(tick');
  });
  it('vai no manifesto, com a logo entre os arquivos da TV', () => {
    const m = buildManifest({
      screen, schedules: [], playlists: [], media: [{ id: 'm1', type: 'image', url: 'https://x/m1.png', ext: 'png', sizeBytes: 10 }],
      company: {}, overlays: [{ id: 'o1', kind: 'logo', mediaId: 'm1' }], tasks: [{ id: 't1', name: 'Noite', kind: 'tv' }],
    });
    expect(m.overlays).toHaveLength(1);
    expect(m.assets.map((a) => a.mediaId)).toContain('m1');
    expect(m.tasks[0].id).toBe('t1');
  });
});

describe('horário do cliente ou da tela', () => {
  const company = { hours: { enabled: true, open: '08:00', close: '18:00', days: [1, 2, 3, 4, 5] } };
  const unit = { name: 'Centro', hours: { enabled: true, open: '09:00', close: '21:00', days: [1, 2, 3, 4, 5, 6] } };
  it('tela segue unidade, empresa ou o próprio horário', () => {
    const client = { ...screen, hoursMode: 'client' };
    expect(hoursFor(company, null, client).open).toBe('08:00');
    expect(hoursFor(company, unit, client).open).toBe('09:00');
    // Padrão: exibe sempre, mesmo com horário na empresa.
    expect(hoursFor(company, unit, screen).enabled).toBe(false);
    expect(hoursFor(company, unit, { ...screen, hoursMode: 'always' }).enabled).toBe(false);
    const own = { ...screen, hoursMode: 'own', hours: { enabled: true, open: '07:00', close: '23:00', days: [0, 1, 2, 3, 4, 5, 6] } };
    expect(hoursFor(company, unit, own).open).toBe('07:00');
    expect(hoursSource(company, unit, own)).toBe('Horário individual da tela');
    expect(hoursSource(company, unit, { ...screen, hoursMode: 'client' })).toBe('Horário da unidade Centro');
    expect(hoursSource(company, unit, screen)).toBe('Exibe sempre');
  });
});

describe('tarefas agendadas do launcher', () => {
  const hours = { enabled: true, open: '08:00', close: '18:00', days: [1, 2, 3, 4, 5] };
  it('valida antes de salvar', () => {
    expect(taskProblem({ name: 'Jogo', kind: 'app' })).toMatch(/app/);
    expect(taskProblem({ name: 'Jogo', kind: 'app', pkg: 'com.google.android.youtube.tv', start: '16:00', end: '18:00' })).toBeNull();
    expect(normalizeTask({ pkg: 'rm -rf /' }).pkg).toBe('');
    expect(taskSummary({ kind: 'maintenance', action: 'restart', at: '04:00' })).toBe('Reiniciar o player às 04:00');
  });
  it('alternar pelo expediente: abre no player, fecha na TV', () => {
    const ev = taskEvents([{ id: 't', kind: 'tv', when: 'hours' }], hours, at(7), 24);
    expect(ev.map((e) => [new Date(e.at).getHours(), e.action])).toEqual([[8, 'player'], [18, 'tv']]);
  });
  it('abrir app em período que vira a meia-noite e manutenção', () => {
    const ev = taskEvents([
      { id: 'a', kind: 'app', pkg: 'com.netflix.ninja', start: '23:00', end: '01:00', days: [3] },
      { id: 'm', kind: 'maintenance', action: 'clearCache', at: '04:00', days: [4] },
    ], null, at(12), 24);
    expect(ev.map((e) => e.action)).toEqual(['app', 'player', 'clearCache']);
    expect(ev[0].pkg).toBe('com.netflix.ninja');
    expect(new Date(ev[1].at).getDate()).toBe(11);
  });
  it('ao ligar fora do expediente, já vai para a TV', () => {
    const tasks = [{ id: 't', kind: 'tv', when: 'hours', pkg: '' }];
    expect(handoffNow(tasks, hours, at(20))).toEqual({ action: 'tv', pkg: '', taskId: 't' });
    expect(handoffNow(tasks, hours, at(10))).toBeNull();
    expect(handoffNow(tasks, { enabled: false }, at(20))).toBeNull();
  });
  it('só as tarefas desta tela vão no manifesto', () => {
    const list = tasksForScreen([
      { id: 'a', name: 'A', kind: 'tv' },
      { id: 'b', name: 'B', kind: 'tv', allScreens: false, screenIds: ['s9'] },
      { id: 'c', name: 'C', kind: 'app' }, // sem app: fica de fora
    ], screen);
    expect(list.map((t) => t.id)).toEqual(['a']);
  });
});

describe('clonar configuração de tela', () => {
  const src = { id: 'a', name: 'Caixa 1', code: 'VTX-1', unitId: 'u1', groupIds: ['g1', 'g2'], display: { rotation: 90 }, ambientVolume: 60 };
  const dst = { id: 'b', name: 'Caixa 2', code: 'VTX-2', unitId: 'u2', groupIds: [] };
  it('mantém nome e unidade, puxa grupos e grades', () => {
    const plan = clonePlan({
      source: src, target: dst, base: 'companies/c',
      lists: { schedules: [{ id: 's1', screenIds: ['a'] }, { id: 's2', screenIds: ['b'] }, { id: 's3', screenIds: ['a', 'b'] }], overlays: [] },
    });
    expect(plan.screen.name).toBeUndefined();
    expect(plan.screen.unitId).toBeUndefined();
    expect(plan.screen.groupIds).toEqual(['g1', 'g2']);
    expect(plan.screen.display).toEqual({ rotation: 90 });
    expect(plan.ops).toEqual([
      { op: 'update', path: 'companies/c/schedules/s1', data: { screenIds: ['a', 'b'] } },
      { op: 'update', path: 'companies/c/schedules/s2', data: { screenIds: [] } },
    ]);
    expect(cloneSummary(plan.counts)).toBe('2 grupos, 2 grades diretas');
    expect(clonePlan({ source: src, target: dst, base: 'x', withUnit: true }).screen.unitId).toBe('u1');
    expect(() => clonePlan({ source: src, target: src, base: 'x' })).toThrow();
  });
});

describe('audiência e preço', () => {
  const poi = { shops: 40, food: 12, busStops: 3, stations: 0, schools: 1, offices: 10, road: 'secondary' };
  it('passantes pelo entorno e pelo tamanho da cidade', () => {
    expect(streetFlow({ road: 'residential' })).toBe(500);
    expect(streetFlow(poi, 1_500_000)).toBeGreaterThan(streetFlow(poi, 15_000));
  });
  it('mistura com a IA pela confiança', () => {
    expect(blend(1000, 3000, 'alta')).toBe(2400);
    expect(blend(1000, null)).toBe(1000);
  });
  it('fila do caixa vê clientes; fachada vê a rua', () => {
    const hours = { enabled: true, open: '08:00', close: '20:00', days: [1, 2, 3, 4, 5, 6] };
    const caixa = audienceModel({ setup: { placement: 'caixa', segment: 'farmacia', visitorsDay: 300 }, poi, hours });
    expect(caixa.viewersDay).toBe(210);
    expect(caixa.sources.visitors).toBe('informado');
    expect(caixa.daysPerMonth).toBe(26);
    expect(caixa.adSlots).toBe(4);
    expect(caixa.pricePerSlot).toBeGreaterThan(0);
    const fachada = audienceModel({ setup: { placement: 'fachada', segment: 'farmacia', visitorsDay: 300 }, poi, hours });
    expect(fachada.viewersDay).toBe(Math.round(fachada.passersbyDay * 0.3));
  });
  it('público A/B vale mais por mil', () => {
    const setup = { placement: 'espera', segment: 'clinica', visitorsDay: 100 };
    const rico = audienceModel({ setup, ai: { perfil: { ab: 80, c: 20, de: 0 } } });
    const popular = audienceModel({ setup, ai: { perfil: { ab: 5, c: 35, de: 60 } } });
    expect(rico.cpm).toBeGreaterThan(popular.cpm);
    expect(rico.sources.profile).toBe('ia');
  });
  it('leituras do QR por mil espectadores', () => {
    const m = audienceModel({ setup: { placement: 'caixa', segment: 'outro', visitorsDay: 100 }, qrReads: 91 });
    expect(m.qrPerThousand).toBeCloseTo((91 / m.viewersMonth) * 1000, 1);
  });
  it('configuração da tela e da unidade', () => {
    expect(normalizeAudienceSetup({ audienceSetup: { placement: 'xx' } }, { audience: { segment: 'academia', visitorsDay: '350' } }))
      .toEqual({ placement: 'interna', segment: 'academia', visitorsDay: 350 });
    expect(openSchedule({ enabled: true, open: '18:00', close: '02:00', days: [5, 6] })).toEqual({ hoursPerDay: 8, daysPerWeek: 2 });
    expect(priceRange(103)).toEqual({ min: 80, max: 125 });
  });
  it('lê a resposta do OpenStreetMap', () => {
    const q = audienceQuery(-8.0631, -34.8711);
    expect(q).toContain('around:200,-8.063100,-34.871100');
    const poi2 = parseAudienceOsm({ elements: [
      { type: 'count', tags: { total: '42' } }, { type: 'count', tags: { total: '9' } }, { type: 'count', tags: { total: '2' } },
      { type: 'count', tags: { total: '0' } }, { type: 'count', tags: { total: '1' } }, { type: 'count', tags: { total: '15' } },
      { type: 'count', tags: { total: '4' } }, { type: 'count', tags: { total: '3' } },
      { type: 'way', tags: { highway: 'residential', name: 'Rua A' } }, { type: 'way', tags: { highway: 'primary', name: 'Av. Conde da Boa Vista' } },
    ] });
    expect(poi2).toMatchObject({ shops: 42, food: 9, busStops: 2, schools: 1, offices: 15, road: 'primary', roadName: 'Av. Conde da Boa Vista' });
    expect(describePoi(poi2)).toContain('avenida principal (Av. Conde da Boa Vista)');
  });
  it('não confia cegamente na IA', () => {
    const a = normalizeAudienceAi({ passantesDia: 9e9, visitantesDia: -5, perfil: { ab: 30, c: 30, de: 30 }, confianca: 'total' });
    expect(a.passantesDia).toBe(80000);
    expect(a.visitantesDia).toBeNull();
    expect(a.perfil.ab + a.perfil.c + a.perfil.de).toBe(100);
    expect(a.confianca).toBe('baixa');
    expect(audiencePrompt({ name: 'Caixa', setup: { segment: 'farmacia', placement: 'caixa', visitorsDay: null }, poi: {}, population: 1488920 }))
      .toContain('1.488.920 habitantes');
  });
});

import { awayWindows, isAway } from './index.js';
describe('fora do player de propósito', () => {
  it('janelas da TV a partir das tarefas', () => {
    const hours = { enabled: true, open: '08:00', close: '18:00', days: [1, 2, 3, 4, 5] };
    const w = awayWindows([{ id: 't', kind: 'tv', when: 'hours' }], hours, new Date(2026, 5, 10, 20), 24);
    expect(w[0].f).toBe(new Date(2026, 5, 10, 20).getTime()); // já está na TV
    expect(w[0].u).toBe(new Date(2026, 5, 11, 8).getTime());
    expect(isAway({ away: w }, new Date(2026, 5, 11, 3).getTime())).toBe(true);
    expect(isAway({ away: w }, new Date(2026, 5, 11, 9).getTime())).toBe(false);
  });
});

import { qrReadsByScreen } from './index.js';
describe('leituras do QR por tela', () => {
  it('soma os últimos dias e usa o total quando não há contagem por dia', () => {
    const now = new Date(2026, 10, 28, 12).getTime();
    const qr = { media: {
      a: { screens: { s1: { n: 99, days: { '2026-11-28': 3, '2026-11-20': 2, '2026-09-01': 50 } }, s2: { n: 7 } } },
      b: { screens: { s1: { n: 1, days: { '2026-11-27': 1 } } } },
    } };
    expect(qrReadsByScreen(qr, 30, now)).toEqual({ s1: 6, s2: 7 });
  });
});

describe('manter o player na frente', () => {
  it('normaliza: desligado por padrão, tempo só da lista', async () => {
    const { normalizeStayFront, stayFrontSummary } = await import('./launcher.js');
    expect(normalizeStayFront(undefined)).toEqual({ on: false, sec: 30 });
    expect(normalizeStayFront(true)).toEqual({ on: true, sec: 30 });
    expect(normalizeStayFront({ on: true, sec: 60 })).toEqual({ on: true, sec: 60 });
    expect(normalizeStayFront({ on: true, sec: 7 })).toEqual({ on: true, sec: 30 });
    expect(stayFrontSummary({ on: true, sec: 120 })).toMatch(/2 minutos/);
    expect(stayFrontSummary(null)).toMatch(/Desligado/);
  });
  it('vai no manifesto e é copiado com a configuração da tela', async () => {
    const { buildManifest } = await import('./manifest.js');
    const { CLONE_FIELDS } = await import('./clone.js');
    const m = buildManifest({ screen: { id: 's1', code: 'A', stayFront: { on: true, sec: 10 } }, schedules: [], playlists: [], media: [], company: {} });
    expect(m.stayFront).toEqual({ on: true, sec: 10 });
    expect(buildManifest({ screen: { id: 's2', code: 'B' }, schedules: [], playlists: [], media: [], company: {} }).stayFront.on).toBe(false);
    expect(CLONE_FIELDS).toContain('stayFront');
  });
});

describe('grupo opcional que replica a configuração', () => {
  it('copia do modelo só o escolhido, entra e sai do grupo', async () => {
    const { groupSaveOps, groupTemplatePatch, normalizeGroupTemplate } = await import('./clone.js');
    const screens = [
      { id: 'm', groupIds: ['g'], stayFront: { on: true, sec: 10 }, hoursMode: 'own', hours: { enabled: true, open: '08:00', close: '18:00' }, display: { rotation: 90 } },
      { id: 'a', groupIds: [] },
      { id: 'b', groupIds: ['g', 'x'] },
    ];
    expect(normalizeGroupTemplate({ screenId: 'm', aspects: [] })).toBe(null);
    expect(groupTemplatePatch({ screenId: 'm', aspects: ['frente'] }, screens)).toEqual({ stayFront: { on: true, sec: 10 } });
    const ops = groupSaveOps({ groupId: 'g', memberIds: ['m', 'a'], template: { screenId: 'm', aspects: ['frente', 'horario'] }, screens, base: 'companies/c' });
    const a = ops.find((o) => o.path.endsWith('/a')).data;
    expect(a).toMatchObject({ groupIds: ['g'], stayFront: { on: true, sec: 10 }, hoursMode: 'own' });
    expect(a.display).toBeUndefined();
    expect(ops.find((o) => o.path.endsWith('/b')).data).toEqual({ groupIds: ['x'] });
    expect(ops.find((o) => o.path.endsWith('/m'))).toBeUndefined();
    expect(groupSaveOps({ groupId: 'g', memberIds: ['a'], template: null, screens, base: 'c' }).find((o) => o.path.endsWith('/a')).data).toEqual({ groupIds: ['g'] });
  });
});
