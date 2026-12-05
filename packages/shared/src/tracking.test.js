import { describe, it, expect } from 'vitest';
import { normalizeTracking, distanceM, shouldAddPoint, trackPoint, appendPoint, trackKm, positionState, TRACK_MAX_POINTS } from './tracking.js';

describe('localização em tempo real', () => {
  it('configuração', () => {
    expect(normalizeTracking()).toEqual({ on: false, sec: 15 });
    expect(normalizeTracking({ on: true, sec: 30 })).toEqual({ on: true, sec: 30 });
    expect(normalizeTracking({ on: true, sec: 7 }).sec).toBe(15);
  });
  it('distância e trajeto', () => {
    const marco = { lat: -8.0631, lng: -34.8711 };
    const boaViagem = { lat: -8.1189, lng: -34.9006 };
    expect(Math.round(distanceM(marco, boaViagem) / 100) / 10).toBeCloseTo(6.9, 0);
    const p = trackPoint({ ...marco, speed: 10 }, 1000);
    expect(p).toEqual({ t: 1000, a: -8.0631, o: -34.8711, v: 36 });
    expect(shouldAddPoint(p, { lat: -8.06311, lng: -34.87111 }, 5000)).toBe(false);
    expect(shouldAddPoint(p, { lat: -8.0640, lng: -34.8711 }, 5000)).toBe(true);
    expect(shouldAddPoint(p, marco, 1000 + 130_000)).toBe(true);
    expect(trackKm([trackPoint(marco, 1), trackPoint(boaViagem, 2)])).toBe(0); // salto de GPS não conta
    const passos = Array.from({ length: 11 }, (_, i) => trackPoint({ lat: marco.lat + (boaViagem.lat - marco.lat) * i / 10, lng: marco.lng + (boaViagem.lng - marco.lng) * i / 10 }, i));
    expect(trackKm(passos)).toBeCloseTo(7, 0);
    let big = [];
    for (let i = 0; i < TRACK_MAX_POINTS + 5; i++) big = appendPoint(big, { t: i });
    expect(big.length).toBe(TRACK_MAX_POINTS);
    expect(big[0].t).toBe(5);
  });
  it('situação da posição', () => {
    const now = 1_000_000;
    expect(positionState(null).key).toBe('none');
    expect(positionState({ error: 'gps' }).label).toMatch(/GPS desligado/);
    expect(positionState({ at: now - 10_000, speed: 12 }, now).key).toBe('moving');
    expect(positionState({ at: now - 10_000, speed: 12 }, now).label).toBe('Em rota · 43 km/h');
    expect(positionState({ at: now - 10_000, speed: 0.5 }, now).key).toBe('stopped');
    expect(positionState({ at: now - 600_000 }, now).key).toBe('stale');
  });
});
