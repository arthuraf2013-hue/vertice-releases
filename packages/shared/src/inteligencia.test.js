import { describe, it, expect } from 'vitest';
import {
  normalizeTrigger, triggerLabel, triggerMatches, compareValue, weatherNow, inArea, peakHoursOf, boostItems,
  normalizeSpot, dueSpot, langOfMoment, failureRisk, cmpVersion, kenBurns,
} from './inteligencia.js';

describe('gatilhos', () => {
  it('normaliza e descreve', () => {
    expect(normalizeTrigger({ kind: 'x' })).toBeNull();
    expect(normalizeTrigger({ kind: 'hot', temp: 99 }).temp).toBe(50);
    expect(normalizeTrigger({ kind: 'sheet' })).toBeNull();
    expect(normalizeTrigger({ kind: 'area', lat: 'a' })).toBeNull();
    expect(triggerLabel({ kind: 'cold', temp: 18 })).toBe('Frio (abaixo de 18 °C)');
    expect(triggerLabel({ kind: 'area', lat: -8, lng: -34, radiusM: 2000, label: 'Boa Viagem' })).toBe('Veículo em Boa Viagem (raio de 2 km)');
  });
  it('compara valores da planilha', () => {
    expect(compareValue('R$ 1.200,50', '>', '1000')).toBe(true);
    expect(compareValue('3', '<=', '3')).toBe(true);
    expect(compareValue('Sim', '=', 'sim')).toBe(true);
    expect(compareValue('Esgotado', '!=', 'Disponível')).toBe(true);
    expect(compareValue('abc', '>', 'x')).toBe(false);
  });
  it('vale conforme o contexto; sem dado, não vale', () => {
    const ctx = { weather: { rain: true, temp: 31 }, sheets: { 'u|B2': '5' }, pos: { lat: -8.12, lng: -34.90 }, hour: 18, peakHours: [12, 18] };
    expect(triggerMatches({ kind: 'rain' }, ctx)).toBe(true);
    expect(triggerMatches({ kind: 'dry' }, ctx)).toBe(false);
    expect(triggerMatches({ kind: 'hot', temp: 28 }, ctx)).toBe(true);
    expect(triggerMatches({ kind: 'sheet', url: 'u', cell: 'B2', op: '<', value: '10' }, ctx)).toBe(true);
    expect(triggerMatches({ kind: 'area', lat: -8.121, lng: -34.901, radiusM: 500 }, ctx)).toBe(true);
    expect(triggerMatches({ kind: 'area', lat: -8.2, lng: -34.9, radiusM: 500 }, ctx)).toBe(false);
    expect(triggerMatches({ kind: 'peak' }, ctx)).toBe(true);
    expect(triggerMatches({ kind: 'rain' }, {})).toBe(false);
    expect(triggerMatches({ kind: 'area', lat: -8, lng: -34 }, {})).toBe(false);
    expect(triggerMatches(null, {})).toBe(true);
    expect(inArea(null, { lat: 0, lng: 0, radiusM: 1 })).toBe(false);
  });
  it('clima pelo Open-Meteo', () => {
    expect(weatherNow({ current: { temperature_2m: 27, precipitation: 0.4, weather_code: 61 } })).toMatchObject({ temp: 27, rain: true });
    expect(weatherNow({ current: { temperature_2m: 30, precipitation: 0, weather_code: 1 }, hourly: { precipitation_probability: [10, 80] } }).rain).toBe(true);
    expect(weatherNow({ current: { temperature_2m: 30, precipitation: 0, weather_code: 1 }, hourly: { precipitation_probability: [10, 20] } }).rain).toBe(false);
  });
});

describe('pico e spots', () => {
  it('horas de pico e reforço espaçado', () => {
    const h = new Array(24).fill(0); h[12] = 90; h[18] = 100; h[8] = 50; h[19] = 70;
    expect(peakHoursOf(h, 2)).toEqual([12, 18]);
    const items = ['a', 'b', 'c', 'd'].map((k) => ({ key: k, boost: k === 'a' }));
    expect(boostItems(items, false)).toBe(items);
    expect(boostItems(items, true).map((i) => i.key)).toEqual(['a', 'b', 'a#pico', 'c', 'd']);
  });
  it('spot da vez', () => {
    const s = [normalizeSpot({ text: 'Oi', everyMin: 30 }), normalizeSpot({ text: 'Tchau', everyMin: 10 })].map((x, i) => ({ ...x, id: `s${i}` }));
    const now = new Date(2026, 11, 8, 10, 0).getTime();
    expect(dueSpot(s, { s0: now - 31 * 60_000, s1: now - 5 * 60_000 }, now).id).toBe('s0');
    expect(dueSpot(s, { s0: now, s1: now }, now)).toBeNull();
    expect(dueSpot([{ ...s[0], start: '11:00' }], {}, now)).toBeNull();
    expect(normalizeSpot({ everyMin: 1 }).everyMin).toBe(5);
    expect(normalizeSpot({ speed: 'x' }).speed).toBe('normal');
    expect(dueSpot([{ ...s[0], text: '' }], {}, now)).toBeNull();
  });
  it('idioma da vez', () => {
    expect(langOfMoment(['en', 'es'], 0, 20)).toBe('pt');
    expect(langOfMoment(['en', 'es'], 20_000, 20)).toBe('en');
    expect(langOfMoment(['en', 'es'], 40_000, 20)).toBe('es');
    expect(langOfMoment([], 99_000, 20)).toBe('pt');
  });
});

describe('risco de falha e vídeo', () => {
  it('soma os motivos', () => {
    const now = Date.now();
    const r = failureRisk({ lastCrash: { at: now - 60_000, lastHour: 4 }, storage: { freeBytes: 100 * 1024 ** 2, totalBytes: 8e9 }, tempC: 78, appVersion: '0.3.40' }, { latestVersion: '0.3.54', now });
    expect(r.level).toBe('alto');
    expect(r.score).toBe(98);
    expect(r.reasons[0]).toMatch(/caiu 4 vezes/);
    expect(failureRisk({ appVersion: '0.3.54', online: true }, { latestVersion: '0.3.54' })).toMatchObject({ score: 0, level: 'baixo' });
    expect(failureRisk({}).level).toBe('sem-dados');
    expect(cmpVersion('0.3.9', '0.3.10')).toBe(-1);
  });
  it('movimento das fotos', () => {
    expect(kenBurns(0, 0)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(kenBurns(0, 1).scale).toBeCloseTo(1.12, 5);
    expect(kenBurns(1, 0.5).scale).toBeCloseTo(1.06, 5);
  });
});

import { resolveNow } from './manifest.js';
describe('manifesto com gatilhos', () => {
  it('filtra pelo contexto e reforça no pico', () => {
    const d = new Date(2026, 11, 8, 18, 0);
    const items = [
      { key: 'a', mediaId: 'a' },
      { key: 'b', mediaId: 'b', when: [{ kind: 'rain' }] },
      { key: 'c', mediaId: 'c', boost: true },
      { key: 'd', mediaId: 'd' },
    ];
    const m = { slots: [], fallback: items, screen: { peakHours: [18] } };
    expect(resolveNow(m, d, {}).items.map((i) => i.key)).toEqual(['a', 'c', 'd', 'c#pico']);
    expect(resolveNow(m, d, { weather: { rain: true } }).items.map((i) => i.key)).toContain('b');
    expect(resolveNow({ ...m, screen: {} }, d).items.map((i) => i.key)).toEqual(['a', 'c', 'd']);
  });
});

import { screenRisk } from './inteligencia.js';
describe('risco pela tela', () => {
  it('usa os sinais vitais', () => {
    const now = Date.now();
    const r = screenRisk({ appVersion: '0.3.54', lastSeen: now - 60_000, vitals: { freeMB: 200, totalMB: 8000, memAvailMB: 100, memTotalMB: 2000, memLow: false, tempC: 70, errors: 0 } }, { latestVersion: '0.3.54', now });
    expect(r.score).toBe(52);
    expect(r.level).toBe('alto');
    expect(screenRisk({}).level).toBe('sem-dados');
    expect(screenRisk({ lastSeen: now - 3600_000, vitals: {} }, { now }).reasons).toContain('Sem internet');
  });
});
