import { describe, it, expect } from 'vitest';
import { hourShare, poiKind, parseDensity, densityGrid, peopleAt, densityLevel, trackExposure, densityQuery, packDensity, unpackDensity, densityKey, splitBbox, mergeDensity, overpassFailed, bboxSideKm, normalizeDensityConfig, cellDaily, areaMetrics, bestWindows, pointExposure, calibrationFactor } from './density.js';

describe('densidade de pessoas por local e horário', () => {
  it('curva do dia soma 1 e muda no fim de semana', () => {
    const soma = (dow) => Array.from({ length: 24 }, (_, h) => hourShare(h, dow)).reduce((a, b) => a + b, 0);
    expect(soma(2)).toBeCloseTo(1, 6);
    expect(soma(0)).toBeCloseTo(1, 6);
    expect(hourShare(18, 2)).toBeGreaterThan(hourShare(3, 2) * 10);
    expect(hourShare(8, 0)).toBeLessThan(hourShare(8, 2));
  });
  it('lê o OpenStreetMap e agrupa em quadrados', () => {
    expect(poiKind({ shop: 'bakery' })).toBe('shop');
    expect(poiKind({ highway: 'bus_stop' })).toBe('bus');
    expect(poiKind({ amenity: 'bench' })).toBe(null);
    expect(densityQuery([-8.1, -34.95, -8.05, -34.85])).toMatch(/out center/);
    const pts = parseDensity({ elements: [
      { type: 'node', lat: -8.06, lon: -34.88, tags: { shop: 'bakery' } },
      { type: 'way', center: { lat: -8.0601, lon: -34.8801 }, tags: { amenity: 'restaurant' } },
      { type: 'node', lat: -8.0602, lon: -34.8802, tags: { highway: 'bus_stop' } },
      { type: 'node', lat: -8.09, lon: -34.9, tags: { amenity: 'bench' } },
    ] });
    expect(pts.length).toBe(3);
    const cells = densityGrid(pts, [-8.1, -34.95, -8.05, -34.85], 400);
    expect(cells.length).toBe(1);
    expect(cells[0].daily).toBe(35 + 25 + 140);
    expect(peopleAt({ daily: 10000 }, 18, 3)).toBeGreaterThan(peopleAt({ daily: 10000 }, 3, 3));
    expect(densityLevel(700).key).toBe('muito-alta');
    expect(densityLevel(10).key).toBe('baixa');
  });
  it('pessoas cruzadas no trajeto', () => {
    const cell = { s: -8.1, n: -8.0, w: -35, e: -34.8, daily: 24000 };
    const t0 = new Date(2026, 11, 2, 12, 0).getTime(); // quarta, meio-dia
    const pts = [{ t: t0, a: -8.05, o: -34.9 }, { t: t0 + 30 * 60_000, a: -8.05, o: -34.9 }, { t: t0 + 32 * 60_000, a: -8.05, o: -34.9 }];
    const e = trackExposure(pts, [cell]);
    // 10 min (limite) + 2 min no mesmo quadrado, ao meio-dia.
    expect(e).toBe(Math.round(peopleAt(cell, 12, 3) * (12 / 60)));
  });
});

describe('redundância da medição', () => {
  const pts = [{ lat: -8.06321, lng: -34.87112, kind: 'shop' }, { lat: -8.05, lng: -34.9, kind: 'bus' }];
  it('empacota e desempacota os pontos', () => {
    const s = packDensity(pts);
    expect(s).toBe('-8.06321,-34.87112,6;-8.05000,-34.90000,1');
    expect(unpackDensity(s)).toEqual(pts);
    expect(unpackDensity('')).toEqual([]);
    expect(unpackDensity('x;1,2,99')).toEqual([]);
  });
  it('chave estável por área', () => {
    expect(densityKey([-8.061, -34.912, -8.02, -34.871])).toBe('m8p06_m34p91_m8p02_m34p87');
    expect(densityKey([-8.0612, -34.9118, -8.0199, -34.8712])).toBe(densityKey([-8.061, -34.912, -8.02, -34.871]));
  });
  it('divide em 4 e junta sem repetir', () => {
    const q = splitBbox([0, 0, 2, 2]);
    expect(q).toHaveLength(4);
    expect(q[3]).toEqual([1, 1, 2, 2]);
    expect(mergeDensity([pts, [pts[0]]])).toHaveLength(2);
  });
  it('reconhece resposta que estourou o tempo', () => {
    expect(overpassFailed({ elements: [], remark: 'runtime error: Query timed out' })).toBe(true);
    expect(overpassFailed({ elements: [] })).toBe(false);
    expect(overpassFailed(null)).toBe(true);
  });
  it('lado da área em km', () => {
    expect(Math.round(bboxSideKm([-8.1, -34.95, -8.0, -34.85]))).toBe(11);
  });
});

describe('configuração e métricas da área', () => {
  const bbox = [-8.08, -34.92, -8.04, -34.88];
  const pts = [
    { lat: -8.061, lng: -34.901, kind: 'office' }, { lat: -8.0611, lng: -34.9011, kind: 'office' },
    { lat: -8.0612, lng: -34.9012, kind: 'shop' }, { lat: -8.05, lng: -34.89, kind: 'bus' },
  ];
  it('normaliza a configuração e respeita os limites', () => {
    const c = normalizeDensityConfig({ cellM: 333, factor: 50, weights: { shop: -3 }, off: ['shop', 'xx'], levels: { media: 300, alta: 100 }, from: 20, to: 5 });
    expect(c.cellM).toBe(400);
    expect(c.factor).toBe(10);
    expect(c.weights.shop).toBe(0);
    expect(c.weights.bus).toBe(140);
    expect(c.off).toEqual(['shop']);
    expect(c.levels.alta).toBeGreaterThan(c.levels.media);
    expect(c.levels.muitoAlta).toBeGreaterThan(c.levels.alta);
    expect(c.to).toBeGreaterThan(c.from);
  });
  it('a grade usa pesos, tipos desligados e o fator', () => {
    const base = densityGrid(pts, bbox, 400);
    const dobro = densityGrid(pts, bbox, 400, normalizeDensityConfig({ factor: 2 }));
    const tot = (cs) => cs.reduce((a, c) => a + c.daily, 0);
    expect(tot(dobro)).toBe(tot(base) * 2);
    const semOnibus = densityGrid(pts, bbox, 400, normalizeDensityConfig({ off: ['bus'] }));
    expect(semOnibus.length).toBe(base.length - 1);
  });
  it('escritório esvazia no domingo; comércio enche no sábado', () => {
    const [c] = densityGrid([{ lat: -8.06, lng: -34.9, kind: 'office' }], bbox, 400);
    expect(cellDaily(c, 0)).toBeLessThan(cellDaily(c, 1) * 0.1);
    const [l] = densityGrid([{ lat: -8.06, lng: -34.9, kind: 'shop' }], bbox, 400);
    expect(cellDaily(l, 6)).toBeGreaterThan(cellDaily(l, 1));
  });
  it('métricas: dia, pico, composição, quadrados e janelas', () => {
    const cells = densityGrid(pts, bbox, 400);
    const m = areaMetrics(cells, {}, bbox, 1);
    expect(m.perDay.util).toBe(12 + 12 + 35 + 140);
    expect(m.perDay.dom).toBeLessThan(m.perDay.util);
    expect(m.hourly).toHaveLength(24);
    expect(m.hourly[m.peakHour]).toBe(Math.max(...m.hourly));
    expect(m.byKind[0].key).toBe('bus');
    expect(m.byKind.find((k) => k.key === 'office').count).toBe(2);
    expect(m.top[0].main).toBe('bus');
    expect(m.windows).toHaveLength(3);
    for (const w of m.windows) { expect(w.from).toBeGreaterThanOrEqual(7); expect(w.to).toBeLessThanOrEqual(22); }
    expect(m.areaKm2).toBeGreaterThan(19);
    expect(m.cells).toBe(2);
  });
  it('melhores janelas não se sobrepõem', () => {
    const h = new Array(24).fill(0); h[10] = 5; h[11] = 9; h[12] = 8; h[18] = 7;
    const w = bestWindows(h, 0, 24, 2, 3);
    expect(w[0]).toMatchObject({ from: 11, to: 13, people: 17 });
    expect(w.every((a, i) => w.every((b, j) => i === j || a.to <= b.from || a.from >= b.to))).toBe(true);
  });
  it('movimento em volta de um ponto e calibração', () => {
    const cells = densityGrid(pts, bbox, 400);
    const e = pointExposure(cells, -8.0611, -34.9011, 300, 1, 12);
    expect(e.perDay).toBe(59);
    expect(pointExposure(cells, -8.079, -34.919, 50)).toBeNull();
    expect(calibrationFactor(100, 250, 1)).toBe(2.5);
    expect(calibrationFactor(100, 250, 2)).toBe(5);
    expect(calibrationFactor(0, 10, 1.3)).toBe(1.3);
    expect(calibrationFactor(1, 1000, 1)).toBe(10);
  });
  it('faixas ajustáveis', () => {
    expect(densityLevel(100).key).toBe('media');
    expect(densityLevel(100, { media: 200, alta: 300, muitoAlta: 400 }).key).toBe('baixa');
  });
});
