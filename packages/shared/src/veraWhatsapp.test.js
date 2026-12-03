import { describe, it, expect } from 'vitest';
import {
  phoneKey, phoneLabel, linkCodeIn, confirmWord, waText, parseInbound, normalizeVeraWhatsapp, newLinkCode, waLink, VERA_WA_TEXT,
  planAgentAction, execAgentAction, agentToolsFor,
} from './index.js';

function memStore(seed) {
  const db = new Map(Object.entries(seed));
  return {
    db,
    async getDoc(p) { return db.has(p) ? { id: p.split('/').pop(), ...db.get(p) } : null; },
    async getCol(p) { return [...db.entries()].filter(([k]) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), ...v })); },
    async update(p, d) { db.set(p, { ...(db.get(p) || {}), ...d }); },
    async set(p, d) { db.set(p, d); },
    async add(c, d) { const id = `n${db.size}`; db.set(`${c}/${id}`, d); return id; },
    async batch() {},
  };
}
const B = 'companies/c';
const seed = () => ({
  [B]: { name: 'Parrilha' },
  [`${B}/media/m1`]: { name: 'Promo Parrilha Domingo', type: 'image' },
  [`${B}/media/m2`]: { name: 'Cardápio', type: 'image' },
  [`${B}/playlists/p1`]: { name: 'Almoço', items: [{ mediaId: 'm2' }] },
  [`${B}/playlists/p2`]: { name: 'Noite', items: [] },
  [`${B}/screens/s1`]: { name: 'PARRILHA GRILL', code: '000006' },
  [`${B}/screens/s2`]: { name: 'Parrilha Grill 2', code: '000007' },
  [`${B}/screens/s3`]: { name: 'Bar', code: '000008' },
  [`${B}/schedules/g1`]: { name: 'Semana', status: 'published', screenIds: ['s1', 's2'], groupIds: [], slots: [{ playlistId: 'p1', days: [1], start: '11:00', end: '15:00' }, { playlistId: 'p2', days: [1], start: '18:00', end: '23:00' }] },
  [`${B}/schedules/g2`]: { name: 'Bar', status: 'published', screenIds: ['s3'], groupIds: [], slots: [{ playlistId: 'p2', days: [1], start: '18:00', end: '23:00' }] },
});
const ctxOf = (store) => ({ store, cid: 'c', role: 'editor', actor: 'Wan', now: () => 1, NOW: 'NOW', rebuild: async () => { ctxOf.rebuilt = true; } });

describe('mídia nas telas (o pedido "adicione essa mídia às telas X e Y")', () => {
  it('com mais de um bloco, devolve a lista numerada; com o número, monta o resumo e executa', async () => {
    const store = memStore(seed());
    const ctx = ctxOf(store);
    const ask = await planAgentAction('midia_nas_telas', { midia: '[id:m1]', telas: ['Parrilha Grill', 'Parrilha Grill 2'] }, ctx);
    expect(ask.ok).toBe(false);
    expect(ask.text).toContain('1. Almoço');
    expect(ask.text).toContain('2. Noite');
    const plan = await planAgentAction('midia_nas_telas', { midia: '[id:m1]', telas: ['000006', '000007'], bloco: '2' }, ctx);
    expect(plan.ok).toBe(true);
    expect(plan.summary).toBe('Colocar "Promo Parrilha Domingo" no bloco "Noite"');
    expect(plan.details[0]).toContain('2 de 2 telas');
    const done = await execAgentAction('midia_nas_telas', plan.plan, ctx);
    expect(done.text).toContain('entrou no bloco "Noite"');
    expect(store.db.get(`${B}/playlists/p2`).items).toEqual([{ mediaId: 'm1', durationSec: null, validFrom: null, validTo: null }]);
  });
  it('um bloco só entra direto; já no bloco e tela sem grade avisam', async () => {
    const store = memStore(seed());
    const ctx = ctxOf(store);
    const one = await planAgentAction('midia_nas_telas', { midia: 'Promo Parrilha', telas: ['Bar'], segundos: 12 }, ctx);
    expect(one.ok).toBe(true);
    expect(one.plan).toMatchObject({ playlistId: 'p2', seconds: 12, reach: 1 });
    const dup = await planAgentAction('midia_nas_telas', { midia: 'Cardápio', telas: ['PARRILHA GRILL'], bloco: 'Almoço' }, ctx);
    expect(dup.text).toContain('já está');
    expect(one.plan.onlyAt).toEqual({ unitIds: [], groupIds: [], screenIds: ['s3'] });
    store.db.delete(`${B}/schedules/g2`);
    const none = await planAgentAction('midia_nas_telas', { midia: 'Cardápio', telas: ['Bar'] }, ctx);
    expect(none.ok).toBe(true);
    expect(none.summary).toContain('o dia todo');
    const done = await execAgentAction('midia_nas_telas', none.plan, ctx);
    expect(done.text).toContain('bloco Principal');
    const grade = [...store.db.entries()].find(([k, v]) => k.includes('/schedules/') && v.name === 'Grade principal');
    expect(grade[1]).toMatchObject({ status: 'published', screenIds: ['s3'] });
    expect(store.db.get(`${B}/media/m2`).onlyAt.screenIds).toEqual(['s1', 's2', 's3']);
    expect((await planAgentAction('midia_nas_telas', { midia: 'Cardápio' }, ctx)).text).toContain('Em quais telas');
  });
  it('é de conteúdo: editor usa, visualizador não', () => {
    expect(agentToolsFor('editor').map((t) => t.name)).toContain('midia_nas_telas');
    expect(agentToolsFor('viewer').map((t) => t.name)).not.toContain('midia_nas_telas');
  });
});

describe('Vera no WhatsApp', () => {
  it('números', () => {
    expect(phoneKey('(81) 99999-0000')).toBe('5581999990000');
    expect(phoneKey('5581999990000@s.whatsapp.net')).toBe('5581999990000');
    expect(phoneKey('5581999990000:12@s.whatsapp.net')).toBe('5581999990000');
    expect(phoneKey('123')).toBe('');
    expect(phoneLabel('5581999990000')).toBe('(81) 99999-0000');
    expect(waLink('81 99999-0000', 'VERA 123456')).toBe('https://wa.me/5581999990000?text=VERA%20123456');
  });
  it('código de ligação e respostas de confirmação', () => {
    expect(newLinkCode(() => 0)).toBe('100000');
    expect(linkCodeIn('VERA 123456')).toBe('123456');
    expect(linkCodeIn(' vera-654321 ')).toBe('654321');
    expect(linkCodeIn('vera 12345')).toBe(null);
    for (const y of ['1', 'Sim', 'pode!', 'ok', 'Confirmo', '👍']) expect(confirmWord(y), y).toBe(y === '👍' ? null : 'yes');
    for (const n of ['2', 'não', 'Cancela', 'nao']) expect(confirmWord(n), n).toBe('no');
    expect(confirmWord('coloca no bloco noite')).toBe(null);
  });
  it('formata para o WhatsApp', () => {
    expect(waText('## Oi\n**Pronto**: ok\n\n\n\nfim')).toBe('Oi\n*Pronto*: ok\n\nfim');
    expect(VERA_WA_TEXT.confirm('Colocar X', ['a'])).toContain('Responda *1*');
  });
  it('configuração da empresa: desligado até o administrador ligar', () => {
    expect(normalizeVeraWhatsapp({})).toEqual({ enabled: false, media: true });
    expect(normalizeVeraWhatsapp({ whatsapp: { enabled: true, media: false } })).toEqual({ enabled: true, media: false });
  });
  it('lê Evolution, Z-API, uazapi e o formato próprio', () => {
    const evo = parseInbound({ event: 'messages.upsert', data: { key: { id: 'A1', remoteJid: '5581999990000@s.whatsapp.net', fromMe: false }, pushName: 'Wan', message: { imageMessage: { mimetype: 'image/jpeg', caption: 'Adicione aos dispositivos' }, base64: 'QUJD' } } });
    expect(evo).toMatchObject({ id: 'A1', phone: '5581999990000', name: 'Wan', text: 'Adicione aos dispositivos', media: { kind: 'image', mime: 'image/jpeg', base64: 'QUJD' } });
    const evoTxt = parseInbound({ event: 'MESSAGES_UPSERT', data: { key: { id: 'A2', remoteJid: '5581999990000@s.whatsapp.net' }, message: { conversation: '1' } } });
    expect(evoTxt).toMatchObject({ text: '1', media: null });
    const z = parseInbound({ type: 'ReceivedCallback', phone: '5581999990000', fromMe: false, messageId: 'Z1', video: { videoUrl: 'https://x/v.mp4', mimeType: 'video/mp4', caption: 'oi' } });
    expect(z).toMatchObject({ phone: '5581999990000', text: 'oi', media: { kind: 'video', url: 'https://x/v.mp4' } });
    const ua = parseInbound({ EventType: 'messages', message: { messageid: 'U1', sender: '5581999990000@s.whatsapp.net', messageType: 'ImageMessage', content: { mimetype: 'image/png', URL: 'https://x/i.png' } } });
    expect(ua).toMatchObject({ id: 'U1', media: { kind: 'image', url: 'https://x/i.png' } });
    expect(parseInbound({ from: '81999990000', text: 'oi' })).toMatchObject({ phone: '5581999990000', text: 'oi' });
    expect(parseInbound({ event: 'messages.upsert', data: { key: { remoteJid: '123@g.us' }, message: { conversation: 'x' } } }).group).toBe(true);
    expect(parseInbound({ foo: 1 })).toBe(null);
  });
});
