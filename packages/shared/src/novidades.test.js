import { describe, it, expect } from 'vitest';
import {
  createHealthTracker, frameHash, frameStats, isBlackFrame, sameFrame, healthIssue, healthText,
  energyReport, normalizeEnergy, screenWatts,
  normalizeDaypart, daypartLabel, itemIsValid, qrForScreen, qrDestination, whatsappLink, buildManifest, resolveNow,
  ALERT_PRESETS, alertReach,
  agentToolsFor, agentDenied, planAgentAction, execAgentAction, runAgentRead, findByName, toolSpec, AGENT_TOOLS,
  rebuildManifestsWith,
} from './index.js';

/* ---------- Saúde da tela ---------- */

const gray = (fn, n = 32 * 18) => Uint8Array.from({ length: n }, (_, i) => fn(i));
const frame = (g) => ({ ...frameStats(g), hash: frameHash(g) });
const art = gray((i) => (i % 7) * 30);
const other = gray((i) => (i % 5) * 50);
const black = gray(() => 3);

describe('saúde da tela', () => {
  it('reconhece tela preta e imagens iguais', () => {
    expect(isBlackFrame(frameStats(black))).toBe(true);
    expect(isBlackFrame(frameStats(art))).toBe(false);
    expect(sameFrame(frameHash(art), frameHash(art))).toBe(true);
    expect(sameFrame(frameHash(art), frameHash(other))).toBe(false);
  });

  it('tela preta só conta em imagem ou aplicativo', () => {
    const t = createHealthTracker();
    const base = { active: true, visible: true, multi: true };
    expect(t.observe({ ...base, at: 0, item: { key: 'a', type: 'video', since: 0 }, frame: frame(black), video: { time: 1, paused: false } })).toBe(null);
    const r = t.observe({ ...base, at: 60_000, item: { key: 'b', type: 'image', since: 50_000, durationSec: 10 }, frame: frame(black) });
    expect(r.kind).toBe('black');
    expect(t.observe({ ...base, at: 120_000, item: { key: 'c', type: 'image', since: 110_000, durationSec: 10 }, frame: frame(art) })).toBe(null);
  });

  it('imagem parada: a programação trocou e a imagem não', () => {
    const t = createHealthTracker();
    const base = { active: true, visible: true, multi: true };
    expect(t.observe({ ...base, at: 0, item: { key: 'a', type: 'image', since: 0, durationSec: 10 }, frame: frame(art) })).toBe(null);
    const r = t.observe({ ...base, at: 60_000, item: { key: 'b', type: 'image', since: 55_000, durationSec: 10 }, frame: frame(art) });
    expect(r).toMatchObject({ kind: 'frozen', since: 0 });
    // Volta a mudar: some o problema.
    expect(t.observe({ ...base, at: 120_000, item: { key: 'a', type: 'image', since: 115_000, durationSec: 10 }, frame: frame(other) })).toBe(null);
  });

  it('vídeo que não anda e mídia presa além do tempo', () => {
    const t = createHealthTracker();
    const v = { active: true, visible: true, multi: true, item: { key: 'v', type: 'video', since: 0, durationSec: 30 } };
    t.observe({ ...v, at: 10_000, video: { time: 5, paused: false } });
    expect(t.observe({ ...v, at: 70_000, video: { time: 5.1, paused: false } }).kind).toBe('frozen');
    const t2 = createHealthTracker();
    expect(t2.observe({ active: true, visible: true, multi: true, at: 200_000, item: { key: 'x', type: 'app', since: 0, durationSec: 10 } }).kind).toBe('frozen');
    // Sequência de um item só fica parada de propósito.
    const t3 = createHealthTracker();
    expect(t3.observe({ active: true, visible: true, multi: false, at: 200_000, item: { key: 'x', type: 'app', since: 0, durationSec: 10 } })).toBe(null);
  });

  it('outro aplicativo por cima e loja fechada', () => {
    const t = createHealthTracker();
    expect(t.observe({ active: true, visible: false, at: 1000 }).kind).toBe('covered');
    expect(t.observe({ active: false, visible: false, at: 2000 })).toBe(null);
  });

  it('o painel e o serviço só avisam depois do tempo mínimo', () => {
    const now = 1_000_000_000;
    const s = { name: 'TV Caixa', lastSeen: now - 30_000, health: { kind: 'frozen', since: now - 6 * 60_000 } };
    const i = healthIssue(s, {}, now);
    expect(i).toMatchObject({ kind: 'frozen', minutes: 6 });
    expect(healthIssue(s, { frozen: 10 }, now)).toBe(null);
    expect(healthIssue({ ...s, lastSeen: now - 10 * 60_000 }, {}, now)).toBe(null);
    expect(healthText(s, i, 'Loja Centro')).toContain('TV Caixa (Loja Centro): a imagem não muda');
  });
});

/* ---------- Energia ---------- */

describe('energia das telas', () => {
  it('soma horas, kWh, custo, CO₂ e o gasto fora do expediente', () => {
    const screens = [{ id: 's1', name: 'TV Caixa', powerW: 100 }, { id: 's2', name: 'TV Entrada' }, { id: 's3', name: 'Sem dados' }];
    const stats = [
      { screenId: 's1', date: '2026-11-27', uptime: { on: 600, closed: 120 } },
      { screenId: 's1', date: '2026-11-28', uptime: { on: 600, closed: 0 } },
      { screenId: 's2', date: '2026-11-28', uptime: { on: 60, closed: 60 } },
      { screenId: 's2', date: '2026-11-26', items: {} },
    ];
    const r = energyReport(stats, screens, { tariff: 1, watts: 200, co2: 0.1 });
    const s1 = r.rows.find((x) => x.screenId === 's1');
    expect(s1).toMatchObject({ hours: 20, kwh: 2, closedKwh: 0.2, cost: 2, co2: 0.2, watts: 100 });
    expect(r.rows.find((x) => x.screenId === 's2')).toMatchObject({ kwh: 0.2, closedKwh: 0.2, watts: 200 });
    expect(r.totals).toMatchObject({ kwh: 2.2, closedKwh: 0.4, cost: 2.2 });
    expect(r.missing.map((s) => s.id)).toEqual(['s3']);
    expect(r.days.map((d) => d.date)).toEqual(['2026-11-27', '2026-11-28']);
  });
  it('valores inválidos voltam ao padrão', () => {
    expect(normalizeEnergy({ tariff: '0,89', watts: 'x' })).toMatchObject({ tariff: 0.89, watts: 110 });
    expect(screenWatts({ powerW: 3 }, {})).toBe(110);
  });
});

/* ---------- Dias e horários da mídia, QR na tela ---------- */

describe('dias e horários da mídia', () => {
  it('normaliza e descreve', () => {
    expect(normalizeDaypart({ days: [5, 1, 2, 3, 4], start: '08:00', end: '18:00' })).toEqual({ days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' });
    expect(normalizeDaypart({ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00' })).toBe(null);
    expect(daypartLabel({ days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' })).toBe('seg a sex, 08:00–18:00');
  });
  it('a TV pula a mídia fora do horário', () => {
    const media = [
      { id: 'm1', name: 'Odonto', type: 'image', url: 'https://x/m1.jpg', daypart: { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' } },
      { id: 'm2', name: 'Outra', type: 'image', url: 'https://x/m2.jpg' },
    ];
    const man = buildManifest({ screen: { id: 's1' }, schedules: [{ id: 'g', status: 'published', screenIds: ['s1'], fallbackPlaylistId: 'p' }], playlists: [{ id: 'p', items: [{ mediaId: 'm1' }, { mediaId: 'm2' }] }], media });
    const seg10h = new Date(2026, 10, 30, 10, 0); // segunda
    const sab10h = new Date(2026, 10, 28, 10, 0); // sábado
    expect(resolveNow(man, seg10h).items.map((i) => i.mediaId)).toEqual(['m1', 'm2']);
    expect(resolveNow(man, sab10h).items.map((i) => i.mediaId)).toEqual(['m2']);
    expect(itemIsValid(man.fallback[0], new Date(2026, 10, 30, 19, 0))).toBe(false);
  });
});

describe('QR na tela', () => {
  it('monta o destino e o link de contagem por tela', () => {
    expect(whatsappLink('(81) 99999-0000')).toBe('https://wa.me/5581999990000');
    expect(qrDestination({ kind: 'link', target: 'loja.com.br/promo' })).toBe('https://loja.com.br/promo');
    expect(qrDestination({ kind: 'link', target: 'javascript:alert(1)' })).toBe('');
    const qr = { enabled: true, kind: 'whatsapp', target: '81999990000', link: 'https://midias.x/q/c1/m1', position: 'tl', size: 'l' };
    expect(qrForScreen(qr, 's9')).toEqual({ url: 'https://midias.x/q/c1/m1?t=s9', label: 'Aponte a câmera', position: 'tl', size: 'l' });
    expect(qrForScreen({ ...qr, enabled: false }, 's9')).toBe(null);
    expect(qrForScreen({ ...qr, link: '' }, 's9').url).toBe('https://wa.me/5581999990000');
  });
  it('vai no manifesto de cada tela', () => {
    const media = [{ id: 'm1', name: 'Odonto', type: 'image', url: 'https://x/m1.jpg', qr: { enabled: true, kind: 'link', target: 'https://a.com', link: 'https://m/q/c/m1' } }];
    const man = buildManifest({ screen: { id: 'tv7' }, schedules: [{ id: 'g', status: 'published', screenIds: ['tv7'], fallbackPlaylistId: 'p' }], playlists: [{ id: 'p', items: [{ mediaId: 'm1' }] }], media });
    expect(man.fallback[0].qr.url).toBe('https://m/q/c/m1?t=tv7');
  });
});

/* ---------- Emergência ---------- */

describe('alerta de emergência', () => {
  it('tem os modelos de emergência e conta as telas que mostram', () => {
    expect(ALERT_PRESETS.slice(0, 4).map((p) => p.key)).toEqual(['evacuation', 'fire', 'child', 'important']);
    for (const p of ALERT_PRESETS) expect(p.title.length).toBeLessThanOrEqual(40);
    const screens = [{ id: 'a', appVersion: '0.3.9' }, { id: 'b', appVersion: '0.3.8' }, { id: 'c' }];
    expect(alertReach(screens)).toMatchObject({ total: 3, shows: 1 });
    expect(alertReach(screens, ['a', 'b']).old.map((s) => s.id)).toEqual(['b']);
  });
});

/* ---------- Assistente ---------- */

function memStore(seed) {
  const db = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  let n = 0;
  const parent = (p) => p.split('/').slice(0, -1).join('/');
  const writes = [];
  const store = {
    writes,
    db,
    async getDoc(p) { return db.has(p) ? { id: p.split('/').pop(), ...structuredClone(db.get(p)) } : null; },
    async getCol(p, q = {}) {
      const out = [];
      for (const [k, v] of db) {
        if (parent(k) !== p) continue;
        if ((q.where || []).every(([f, , val]) => v[f] === val)) out.push({ id: k.split('/').pop(), ...structuredClone(v) });
      }
      return out;
    },
    async set(p, d, merge) { writes.push(['set', p, d]); db.set(p, merge ? { ...(db.get(p) || {}), ...d } : d); },
    async update(p, d) { writes.push(['update', p, d]); db.set(p, { ...(db.get(p) || {}), ...d }); },
    async add(c, d) { const id = `n${n++}`; writes.push(['add', `${c}/${id}`, d]); db.set(`${c}/${id}`, d); return id; },
    async batch(ops) { for (const o of ops) await store[o.op === 'set' ? 'set' : o.op](o.path, o.data); },
  };
  return store;
}

const NOW = 1_800_000_000_000;
function seed() {
  const b = 'companies/c1';
  return {
    [b]: { name: 'Academia Forte', phone: '81999990000' },
    [`${b}/units/u1`]: { name: 'Loja Centro' },
    [`${b}/units/u2`]: { name: 'Shopping' },
    [`${b}/screens/s1`]: { name: 'TV Caixa', code: 'VTX-0001', unitId: 'u1', lastSeen: NOW - 30_000, appVersion: '0.3.9' },
    [`${b}/screens/s2`]: { name: 'TV Entrada', code: 'VTX-0002', unitId: 'u1', lastSeen: NOW - 3 * 3600_000, appVersion: '0.3.8' },
    [`${b}/screens/s3`]: { name: 'TV Academia', code: 'VTX-0003', unitId: 'u2', lastSeen: NOW - 20_000, appVersion: '0.3.9', health: { kind: 'frozen', since: NOW - 7 * 60_000 } },
    [`${b}/media/m1`]: { name: 'Odontologia', type: 'image', url: 'https://x/m1.jpg' },
    [`${b}/media/m2`]: { name: 'Promoção de verão', type: 'video', url: 'https://x/m2.mp4' },
    [`${b}/priceLists/p1`]: { name: 'Padaria', items: [{ name: 'Pão francês', price: 13.9, unit: 'kg' }, { name: 'Pão de queijo', price: 39.9 }] },
  };
}
const ctxFor = (store, role = 'admin', rebuilt = []) => ({
  store, cid: 'c1', role, actor: 'Arthur', now: () => NOW, NOW: 'SERVER_TIME', mediaServerUrl: 'https://midias.vetta', rebuild: async (ids) => rebuilt.push(ids),
});

describe('assistente: permissões', () => {
  it('cada papel vê só o que pode', () => {
    const names = (r, s) => agentToolsFor(r, s).map((t) => t.name);
    expect(names('viewer')).toEqual(['listar_telas', 'ver_tela', 'listar_midias', 'listar_unidades', 'leituras_qr', 'situacao_cadastro', 'mostrar_na_tela', 'listar_blocos', 'listar_grades']);
    expect(names('editor')).not.toContain('reiniciar_tela');
    expect(names('editor')).toContain('alerta_urgente');
    expect(names('admin')).toContain('reiniciar_tela');
    expect(names('admin', { groups: { alerta: false } })).not.toContain('alerta_urgente');
    expect(agentDenied('reiniciar_tela', 'editor')).toMatch(/administradores/);
    expect(agentDenied('listar_telas', 'viewer', { enabled: false })).toMatch(/desligado/);
    for (const t of AGENT_TOOLS) expect(toolSpec(t).input_schema.type).toBe('object');
  });
  it('procura por nome sem acento e por partes', () => {
    const list = [{ name: 'TV Caixa' }, { name: 'TV Caixa 2' }, { name: 'Recepção' }];
    expect(findByName(list, 'recepcao').map((x) => x.name)).toEqual(['Recepção']);
    expect(findByName(list, 'tv caixa').map((x) => x.name)).toEqual(['TV Caixa']);
  });
});

describe('assistente: consultas', () => {
  it('quais telas estão fora do ar', async () => {
    const r = await runAgentRead('listar_telas', { filtro: 'com_problema' }, ctxFor(memStore(seed())));
    expect(r.ok).toBe(true);
    expect(r.text).toContain('TV Entrada (VTX-0002)');
    expect(r.text).toContain('Imagem parada há 7 min');
    expect(r.text).not.toContain('TV Caixa');
  });
  it('nome que não existe vira pergunta', async () => {
    const r = await runAgentRead('ver_tela', { tela: 'TV da cozinha' }, ctxFor(memStore(seed())));
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Não achei a tela/);
  });
});

describe('assistente: ações com confirmação', () => {
  it('reinicia a TV do caixa', async () => {
    const store = memStore(seed());
    const ctx = ctxFor(store);
    const plan = await planAgentAction('reiniciar_tela', { telas: ['caixa'] }, ctx);
    expect(plan).toMatchObject({ ok: true, summary: 'Reiniciar o player em TV Caixa (VTX-0001)' });
    expect(store.writes).toHaveLength(0); // planejar não grava nada
    const r = await execAgentAction('reiniciar_tela', plan.plan, ctx);
    expect(r.ok).toBe(true);
    expect(store.writes[0]).toEqual(['set', 'companies/c1/screens/s1/live/command', { id: expect.any(String), type: 'restart', at: 'SERVER_TIME', by: 'Arthur' }]);
  });
  it('editor não reinicia (só administrador)', async () => {
    const r = await planAgentAction('reiniciar_tela', { telas: ['caixa'] }, ctxFor(memStore(seed()), 'editor'));
    expect(r.ok).toBe(false);
  });
  it('mídia só de segunda a sexta, das 8h às 18h', async () => {
    const store = memStore(seed());
    const rebuilt = [];
    const ctx = ctxFor(store, 'editor', rebuilt);
    const plan = await planAgentAction('horario_da_midia', { midia: 'odonto', dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '18:00' }, ctx);
    expect(plan.summary).toBe('"Odontologia" só passa seg a sex, 08:00–18:00');
    await execAgentAction('horario_da_midia', plan.plan, ctx);
    expect(store.db.get('companies/c1/media/m1').daypart).toEqual({ days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' });
    expect(rebuilt).toEqual([null]);
  });
  it('QR da mídia levando para o WhatsApp da empresa', async () => {
    const store = memStore(seed());
    const ctx = ctxFor(store, 'editor');
    const plan = await planAgentAction('qr_na_midia', { midia: 'Odontologia', ligar: true, tipo: 'whatsapp' }, ctx);
    expect(plan.ok).toBe(true);
    expect(plan.summary).toContain('WhatsApp 81999990000');
    await execAgentAction('qr_na_midia', plan.plan, ctx);
    expect(store.db.get('companies/c1/media/m1').qr).toMatchObject({ enabled: true, kind: 'whatsapp', link: 'https://midias.vetta/q/c1/m1' });
    expect(store.db.get('qrLinks/c1_m1')).toMatchObject({ active: true, destination: 'https://wa.me/5581999990000', companyId: 'c1' });
  });
  it('programa a promoção nas telas da unidade Centro das 11h às 14h', async () => {
    const store = memStore(seed());
    const rebuilt = [];
    const ctx = ctxFor(store, 'editor', rebuilt);
    const plan = await planAgentAction('programar_midia', { midia: 'promoção', unidade: 'centro', inicio: '11:00', fim: '14:00' }, ctx);
    expect(plan.summary).toBe('Passar "Promoção de verão" nas telas da unidade Loja Centro, todos os dias, das 11:00 às 14:00');
    await execAgentAction('programar_midia', plan.plan, ctx);
    const sch = [...store.db.entries()].find(([k]) => k.includes('/schedules/'))[1];
    expect(sch).toMatchObject({ status: 'published', screenIds: ['s1', 's2'], slots: [{ start: '11:00', end: '14:00' }] });
    expect(rebuilt).toEqual([['s1', 's2']]);
  });
  it('alerta de evacuação numa unidade avisa quem não mostra', async () => {
    const store = memStore(seed());
    const ctx = ctxFor(store, 'editor');
    const plan = await planAgentAction('alerta_urgente', { acao: 'enviar', modelo: 'evacuation', unidade: 'Loja Centro' }, ctx);
    expect(plan.summary).toBe('Mostrar o alerta "EMERGÊNCIA: EVACUAÇÃO" em as telas da unidade Loja Centro');
    expect(plan.details.join(' ')).toContain('1 de 2 telas mostram');
    await execAgentAction('alerta_urgente', plan.plan, ctx);
    expect(store.db.get('companies/c1').alert).toMatchObject({ active: true, screenIds: ['s1', 's2'], until: 0 });
    const end = await planAgentAction('alerta_urgente', { acao: 'encerrar' }, ctx);
    await execAgentAction('alerta_urgente', end.plan, ctx);
    expect(store.db.get('companies/c1').alert.active).toBe(false);
  });
  it('cria a arte sem inventar preço', async () => {
    const store = memStore(seed());
    const ctx = ctxFor(store, 'editor');
    const plan = await planAgentAction('criar_arte', { modelo: 'offer', campos: { badge: 'BLACK FRIDAY', product: '20% OFF em tudo' }, cores: { bg: '#0B0B0B', accent: '#D4AF37' } }, ctx);
    expect(plan.plan.config.fields.price).toBe('');
    expect(plan.plan.config.colors).toEqual({ bg: '#0B0B0B', fg: '#FFFFFF', accent: '#D4AF37' });
    const r = await execAgentAction('criar_arte', plan.plan, ctx);
    expect(store.db.get(`companies/c1/media/${r.mediaId}`)).toMatchObject({ type: 'app', app: { kind: 'studio' } });
  });
  it('muda o preço do pão francês', async () => {
    const store = memStore(seed());
    const ctx = ctxFor(store, 'editor');
    const plan = await planAgentAction('atualizar_preco', { produto: 'pao frances', preco: '14,90' }, ctx);
    expect(plan.summary).toBe('Pão francês (Padaria): preço R$ 13,90 → R$ 14,90');
    await execAgentAction('atualizar_preco', plan.plan, ctx);
    expect(store.db.get('companies/c1/priceLists/p1').items[0].price).toBe(14.9);
  });
});

describe('recompilar manifestos com qualquer acesso a dados', () => {
  it('grava um manifesto por tela', async () => {
    const store = memStore(seed());
    const n = await rebuildManifestsWith(store, 'c1', { now: 'T' });
    expect(n).toBe(3);
    expect(store.db.get('companies/c1/manifests/s1')).toMatchObject({ generatedAt: 'T', screen: { id: 's1' } });
  });
});
