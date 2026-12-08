import { describe, it, expect } from 'vitest';
import {
  normalizePhone, ticketStatus, ticketNotices, normalizeCampaign, canIssue, couponState, abTest, normalCdf,
  parseReviews, reviewerName, coverRect, parseKiosk, kioskSearch, pulseScore,
} from './publico.js';

describe('fila virtual', () => {
  it('telefone', () => {
    expect(normalizePhone('(81) 99999-0000')).toBe('5581999990000');
    expect(normalizePhone('5581999990000')).toBe('5581999990000');
    expect(normalizePhone('123')).toBe('');
  });
  it('situação e avisos', () => {
    const t = { prefix: 'A', n: 10 };
    expect(ticketStatus({ seq: { A: 3 } }, t)).toEqual({ state: 'waiting', ahead: 6 });
    expect(ticketStatus({ seq: { A: 8 } }, t)).toEqual({ state: 'soon', ahead: 1 });
    expect(ticketStatus({ seq: { A: 10 }, current: { prefix: 'A', n: 10, counter: 'Guichê 2' } }, t)).toEqual({ state: 'called', ahead: 0, counter: 'Guichê 2' });
    expect(ticketStatus({ seq: { A: 14 } }, t).state).toBe('missed');
    expect(ticketNotices({ seq: { A: 8 } }, t).notices[0].text).toMatch(/A010 está chegando: faltam 1/);
    expect(ticketNotices({ seq: { A: 8 } }, { ...t, sentSoon: true }).notices).toEqual([]);
    expect(ticketNotices({ seq: { A: 10 }, current: { prefix: 'A', n: 10, counter: 'Guichê 2' } }, t).notices[0].text).toBe('Sua senha A010 foi chamada no Guichê 2.');
  });
});

describe('cupons e A/B', () => {
  it('campanha e emissão', () => {
    expect(normalizeCampaign({ validDays: 999 }).validDays).toBe(365);
    expect(canIssue(null)).toMatch(/não existe/);
    expect(canIssue({ open: false })).toMatch(/encerrada/);
    expect(canIssue({ maxTotal: 10 }, { issued: 10 })).toMatch(/acabaram/);
    expect(canIssue({ perDevice: 1 }, { mine: 1 })).toMatch(/já pegou/);
    expect(canIssue({}, {})).toBe('');
    expect(couponState({ code: 'X', status: 'redeemed' })).toBe('usado');
    expect(couponState({ code: 'X', validUntil: 5 }, 10)).toBe('vencido');
    expect(couponState({ code: 'X', validUntil: 50 }, 10)).toBe('valido');
  });
  it('A/B com confiança', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 3);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 2);
    const r = abTest({ plays: 2000, scans: 60 }, { plays: 2000, scans: 20 });
    expect(r.winner).toBe('a');
    expect(r.a.per1000).toBe(30);
    expect(r.confidence).toBeGreaterThan(0.99);
    expect(r.enough).toBe(true);
    expect(r.lift).toBeCloseTo(2, 5);
    const pouco = abTest({ plays: 50, scans: 2 }, { plays: 50, scans: 1 });
    expect(pouco.enough).toBe(false);
    expect(abTest({ plays: 0, scans: 0 }, { plays: 0, scans: 0 }).winner).toBeNull();
  });
});

describe('avaliações, moldura, totem e opinião', () => {
  it('avaliações do Places API', () => {
    const r = parseReviews({ displayName: { text: 'Padaria' }, rating: 4.7, userRatingCount: 312, reviews: [
      { rating: 5, originalText: { text: 'Pão ótimo' }, authorAttribution: { displayName: 'Ana Souza' } },
      { rating: 2, originalText: { text: 'Demorou' } },
      { rating: 4, text: { text: '' } },
    ] }, 4);
    expect(r).toMatchObject({ name: 'Padaria', rating: 4.7, total: 312 });
    expect(r.reviews).toHaveLength(1);
    expect(reviewerName('Ana Souza')).toBe('Ana S.');
  });
  it('foto cobre a moldura', () => {
    expect(coverRect(4000, 3000, 1080, 1080)).toEqual({ x: -180, y: 0, w: 1440, h: 1080 });
  });
  it('catálogo do totem e busca', () => {
    const s = parseKiosk('Pão francês | R$ 14,90/kg\n# Bolos\nBolo de rolo | R$ 45 | Goiaba\nBolo de macaxeira | R$ 38\n# Vazia');
    expect(s.map((x) => x.title)).toEqual(['Produtos', 'Bolos']);
    expect(s[1].items[0]).toEqual({ name: 'Bolo de rolo', price: 'R$ 45', desc: 'Goiaba' });
    expect(kioskSearch(s, 'macaxéira').map((i) => i.name)).toEqual(['Bolo de macaxeira']);
    expect(kioskSearch(s, 'goiaba')[0].section).toBe('Bolos');
    expect(kioskSearch(s, '')).toEqual([]);
  });
  it('nota da pesquisa relâmpago', () => {
    expect(pulseScore({ o0: 1, o1: 1, o2: 8 })).toEqual({ total: 10, counts: [1, 1, 8], pct: [10, 10, 80], score: 70 });
    expect(pulseScore({}).score).toBeNull();
  });
});
