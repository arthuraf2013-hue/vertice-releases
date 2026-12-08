import { describe, it, expect } from 'vitest';
import {
  parsePrizes, pickPrize, wheelStopAngle, couponCode, wheelPublic, raffleNames, drawWinner, scoreClock, mmss,
  cellRef, parseAmount, goalProgress, formatAmount, parseBusLines, nextDepartures, parseFlights, flightStatus,
  parseVerses, verseOfDay, parseCanteen, parcelsOnScreen, shortName, normalizeParcel, recentVisitors, normalizeVisitor, dayKey,
} from './aovivo.js';

describe('roleta', () => {
  const p = parsePrizes('10% off | 2 | cupom\nNão foi dessa vez | 3\nCafé | 0 | sim\n\n| 4');
  it('lê prêmios, pesos e cupom', () => {
    expect(p).toHaveLength(3);
    expect(p[0]).toMatchObject({ label: '10% off', weight: 2, coupon: true });
    expect(p[1]).toMatchObject({ weight: 3, coupon: false });
    expect(p[2].coupon).toBe(true);
  });
  it('sorteia pelos pesos e nunca o de peso zero', () => {
    expect(pickPrize(p, 0)).toBe(0);
    expect(pickPrize(p, 0.39)).toBe(0);
    expect(pickPrize(p, 0.41)).toBe(1);
    expect(pickPrize(p, 0.9999)).toBe(1);
    expect(pickPrize([{ weight: 0 }])).toBe(-1);
  });
  it('ângulo para o meio da fatia e cupom legível', () => {
    expect(wheelStopAngle(0, 4, 1) % 360).toBe(315);
    expect(couponCode(() => 0)).toBe('VX-AAAA-AA');
    expect(couponCode()).toMatch(/^VX-[A-Z2-9]{4}-[A-Z2-9]{2}$/);
    expect(wheelPublic({ perDay: 99, prizes: 'A' }, 'Loja').perDay).toBe(10);
  });
});

describe('sorteio e placar', () => {
  it('nomes sem repetir e ganhador fora dos que já ganharam', () => {
    const n = raffleNames('Ana\nBruno\n ana ', [{ name: 'Carla' }, { name: 'Bruno' }]);
    expect(n).toEqual(['Ana', 'Bruno', 'Carla']);
    expect(drawWinner(n, ['Ana', 'Bruno'], 0.99)).toBe(2);
    expect(drawWinner(n, n)).toBe(-1);
  });
  it('relógio do jogo', () => {
    expect(scoreClock({ running: true, startedAt: 1000, elapsedMs: 60_000 }, 31_000)).toBe(90_000);
    expect(scoreClock({ running: false, elapsedMs: 5000 }, 99_999)).toBe(5000);
    expect(mmss(90_000)).toBe('01:30');
  });
});

describe('meta', () => {
  it('célula, número e progresso', () => {
    expect(cellRef('B2')).toEqual({ row: 1, col: 1 });
    expect(cellRef('AA10')).toEqual({ row: 9, col: 26 });
    expect(parseAmount('R$ 1.234,56')).toBe(1234.56);
    expect(parseAmount('1234.5')).toBe(1234.5);
    expect(parseAmount('1.234.567')).toBe(1234567);
    expect(parseAmount('—')).toBeNull();
    expect(goalProgress(7500, 10000)).toMatchObject({ pct: 75, left: 2500, done: false });
    expect(goalProgress(12000, 10000)).toMatchObject({ pct: 100, done: true });
    expect(formatAmount(1500, 'kg')).toBe('1.500 kg');
    expect(formatAmount(1500, 'R$')).toMatch(/R\$\s?1\.500/);
  });
});

describe('ônibus', () => {
  const lines = parseBusLines('seg a sex | 060 Cid. Universitária | Derby | 05:30 06:10 a cada 20 min até 07:10\nsab | 033 Boa Viagem | Centro | 08:00 09:00\nlinha sem horário | x');
  it('lê dias, destino e gera a sequência', () => {
    expect(lines).toHaveLength(2);
    expect(lines[0].days).toEqual([1, 2, 3, 4, 5]);
    expect(lines[0].times.map((t) => `${Math.floor(t / 60)}:${t % 60}`)).toEqual(['5:30', '6:10', '6:30', '6:50', '7:10']);
  });
  it('próximas a partir de agora, com o dia seguinte de madrugada', () => {
    const seg = new Date(2026, 11, 7, 6, 15); // segunda
    const n = nextDepartures(lines, seg, 3);
    expect(n.map((d) => d.time)).toEqual(['06:30', '06:50', '07:10']);
    expect(n[0].inMin).toBe(15);
    const sexNoite = new Date(2026, 11, 11, 23, 0); // sexta 23h → sábado 08:00 está a 9h, fora da janela
    expect(nextDepartures(lines, sexNoite)).toEqual([]);
    const sexMadrugada = new Date(2026, 11, 12, 4, 0); // sábado 4h
    expect(nextDepartures(lines, sexMadrugada)[0]).toMatchObject({ time: '08:00', inMin: 240 });
  });
});

describe('voos', () => {
  it('converte o AeroDataBox', () => {
    const j = { departures: [
      { number: 'G3 1234', airline: { name: 'GOL' }, status: 'Boarding', departure: { scheduledTime: { local: '2026-12-08 14:30-03:00' }, gate: '5' }, arrival: { airport: { iata: 'GRU', municipalityName: 'São Paulo' } } },
      { number: 'AD 4000', airline: { name: 'Azul' }, status: 'Expected', departure: { scheduledTime: { local: '2026-12-08 13:10-03:00' }, revisedTime: { local: '2026-12-08 13:40-03:00' } }, arrival: { airport: { iata: 'VCP', name: 'Viracopos' } } },
    ] };
    const f = parseFlights(j, 'departures');
    expect(f[0]).toMatchObject({ number: 'AD 4000', time: '13:40', sched: '13:10', city: 'Viracopos', status: 'Previsto' });
    expect(f[1]).toMatchObject({ city: 'São Paulo', code: 'GRU', gate: '5', status: 'Embarcando' });
    expect(flightStatus('Canceled')).toBe('Cancelado');
  });
});

describe('igreja, refeitório, encomendas e visitantes', () => {
  it('versículos com referência e o do dia', () => {
    const v = parseVerses('O Senhor é o meu pastor — Salmos 23:1 (ARC)\nSem referência');
    expect(v[0]).toEqual({ text: 'O Senhor é o meu pastor', ref: 'Salmos 23:1 (ARC)' });
    expect(v[1].ref).toBe('');
    expect(verseOfDay(v, new Date(2026, 0, 1))).not.toEqual(verseOfDay(v, new Date(2026, 0, 2)));
    expect(verseOfDay([])).toBeNull();
  });
  it('cardápio da semana com grupos', () => {
    const w = parseCanteen('seg: Arroz, feijão, frango grelhado; Sobremesa: fruta\nTerça - Macarrão, carne moída\nxyz: nada');
    expect(w[1]).toEqual([{ label: '', items: ['Arroz', 'feijão', 'frango grelhado'] }, { label: 'Sobremesa', items: ['fruta'] }]);
    expect(w[2][0].items).toEqual(['Macarrão', 'carne moída']);
    expect(Object.keys(w)).toEqual(['1', '2']);
  });
  it('encomendas na tela e visitantes recentes', () => {
    const now = 100 * 3_600_000;
    const list = [
      { unit: '302', name: 'Ana Souza', status: 'waiting', at: now - 3_600_000 },
      { unit: '101', name: 'Bruno', status: 'picked', at: now },
      { unit: '204', name: 'Carla Lima', status: 'waiting', at: now - 80 * 3_600_000 },
    ];
    expect(parcelsOnScreen(list, { hours: 72 }, now)).toEqual([{ ...list[0], name: 'Ana S.' }]);
    expect(shortName('Maria')).toBe('Maria');
    expect(normalizeParcel({ unit: ' 302b ', carrier: 'Correios' })).toMatchObject({ unit: '302B', carrier: 'Correios' });
    expect(recentVisitors([{ name: 'A', at: now - 10_000 }, { name: 'B', at: now - 500_000 }], 120, now).map((v) => v.name)).toEqual(['A']);
    expect(normalizeVisitor({ name: '  João   Silva ' }).name).toBe('João Silva');
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
