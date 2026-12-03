import { describe, it, expect } from 'vitest';
import { wallNumbers, wallSectors, isRect, detectComposite, normalizeComposite, piecesForSector, pieceCrop, sectorOrder } from './wall.js';
import { buildManifest } from './manifest.js';

const grid = (rows, cols, ids) => ({ rows, cols, cells: ids });

describe('numeração das TVs do wall', () => {
  it('numera só as posições com TV, na ordem escolhida', () => {
    const w = grid(2, 3, ['a', 'b', 'c', 'd', null, 'f']);
    expect(wallNumbers(w)).toEqual([1, 2, 3, 4, null, 5]);
    expect(wallNumbers({ ...w, numbering: 'snake' })).toEqual([1, 2, 3, 5, null, 4]);
    expect(wallNumbers({ ...w, numbering: 'columns' })).toEqual([1, 3, 4, 2, null, 5]);
  });
  it('do meu jeito: vale o número dado; o que faltar segue a leitura', () => {
    const w = { ...grid(2, 2, ['a', 'b', 'c', 'd']), numbering: 'custom', numbers: [2, 1, null, 9] };
    expect(wallNumbers(w)).toEqual([2, 1, 4, 3]);
  });
});

describe('setores', () => {
  it('reconhece retângulo cheio', () => {
    expect(isRect([1, 2, 4, 5], 3)).toBe(true);
    expect(isRect([0, 2], 3)).toBe(false);
  });
  it('wall inteiro: um setor só com todas as TVs', () => {
    const s = wallSectors({ ...grid(2, 2, ['a', 'b', 'c', 'd']), playlistId: 'p' });
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: 'all', rows: 2, cols: 2, playlistId: 'p', auto: true });
  });
  it('setores: os inválidos e as sobreposições caem; TV de fora vira setor sozinha com a playlist principal', () => {
    const w = {
      ...grid(2, 3, ['a', 'b', 'c', 'd', 'e', 'f']), playlistId: 'main', mode: 'sectors',
      sectors: [
        { id: 'B', name: 'Promo', cells: [1, 2, 4, 5], playlistId: 'promo' },
        { id: 'X', cells: [0, 2] }, // não é retângulo
        { id: 'Y', cells: [5] }, // já está no B
      ],
    };
    const s = wallSectors(w);
    expect(s.map((x) => x.id)).toEqual(['B', 'tv-0', 'tv-3']);
    expect(s[0]).toMatchObject({ r0: 0, c0: 1, rows: 2, cols: 2, playlistId: 'promo', auto: false });
    expect(s[1]).toMatchObject({ playlistId: 'main', rows: 1, cols: 1, auto: true });
  });
});

describe('arte para várias TVs', () => {
  it('reconhece pela proporção', () => {
    expect(detectComposite({ width: 7680, height: 1080 }).suggestion).toEqual({ cols: 4, rows: 1, orientation: 'landscape' });
    expect(detectComposite({ width: 3840, height: 1080 }).suggestion).toMatchObject({ cols: 2, rows: 1 });
    expect(detectComposite({ width: 1080, height: 3840 }).suggestion).toMatchObject({ cols: 1, rows: 2, orientation: 'portrait' });
    expect(detectComposite({ width: 3240, height: 1920 }).suggestion).toMatchObject({ cols: 3, rows: 1, orientation: 'portrait' });
    expect(detectComposite({ width: 1920, height: 1080 }).suggestion).toBe(null);
    expect(detectComposite({ width: 800, height: 600 }).suggestion).toBe(null);
  });
  it('4K deitada pode ser uma tela ou 2×2: não chuta, pergunta', () => {
    const d = detectComposite({ width: 3840, height: 2160 });
    expect(d.suggestion).toBe(null);
    expect(d.ambiguous).toBe(true);
    expect(d.candidates.some((c) => c.cols === 2 && c.rows === 2)).toBe(true);
  });
  it('normaliza a forma e os arquivos', () => {
    expect(normalizeComposite({ cols: 4, rows: 1 })).toEqual({ cols: 4, rows: 1, gaps: false });
    expect(normalizeComposite({ cols: 1, rows: 1 })).toBe(null);
    expect(normalizeComposite({ cols: 2, rows: 1, parts: ['a'] })).toBe(null);
    expect(normalizeComposite({ cols: 2, rows: 1, parts: ['a', 'b'], gaps: 1 })).toEqual({ cols: 2, rows: 1, gaps: true, parts: ['a', 'b'] });
  });
  it('recorte do pedaço, com e sem o espaço da moldura', () => {
    expect(pieceCrop({ cols: 4, rows: 1 }, 2)).toEqual({ width: '400%', height: '100%', left: '-200%', top: '0%' });
    expect(pieceCrop({ cols: 2, rows: 1, gaps: true }, 1, 5)).toEqual({ width: '205%', height: '100%', left: '-105%', top: '0%' });
  });
});

describe('qual pedaço vai em cada TV', () => {
  const wall = grid(2, 2, ['a', 'b', 'c', 'd']);
  const sector = wallSectors(wall)[0];
  it('mesma forma: cada pedaço na sua posição, mesmo com outra numeração', () => {
    const numbers = wallNumbers({ ...wall, numbering: 'snake' });
    expect(piecesForSector({ sector, wall, numbers, composite: { cols: 2, rows: 2 } })).toEqual({ a: 0, b: 1, c: 2, d: 3 });
  });
  it('forma diferente (4×1 num 2×2): quebra a linha pela ordem dos números', () => {
    expect(piecesForSector({ sector, wall, numbers: wallNumbers(wall), composite: { cols: 4, rows: 1 } })).toEqual({ a: 0, b: 1, c: 2, d: 3 });
    const snake = wallNumbers({ ...wall, numbering: 'snake' });
    expect(piecesForSector({ sector, wall, numbers: snake, composite: { cols: 4, rows: 1 } })).toEqual({ a: 0, b: 1, d: 2, c: 3 });
  });
  it('arrastado no painel vale mais; sobra de TV fica sem pedaço', () => {
    const numbers = wallNumbers(wall);
    expect(piecesForSector({ sector, wall, numbers, composite: { cols: 4, rows: 1 }, map: { b: 2, c: 1, d: -1 } })).toEqual({ a: 0, b: 2, c: 1, d: -1 });
    expect(piecesForSector({ sector, wall, numbers, composite: { cols: 3, rows: 1 } })).toEqual({ a: 0, b: 1, c: 2, d: -1 });
  });
  it('ordem do setor segue os números', () => {
    expect(sectorOrder(sector, [4, 3, 2, 1])).toEqual([3, 2, 1, 0]);
  });
});

describe('manifesto da TV no wall com setores e arte composta', () => {
  const media = [
    { id: 'pano', type: 'image', url: 'u-pano', width: 7680, height: 1080, composite: { cols: 4, rows: 1 } },
    { id: 'menu', type: 'image', url: 'u-menu' },
    { id: 'p1', type: 'image', url: 'u1' }, { id: 'p2', type: 'image', url: 'u2' },
    { id: 'set', type: 'image', url: 'u1', composite: { cols: 2, rows: 1, parts: ['p1', 'p2'] } },
  ];
  const playlists = [{ id: 'main', items: [{ mediaId: 'menu' }] }, { id: 'promo', items: [{ mediaId: 'pano' }, { mediaId: 'set' }] }];
  const walls = [{
    id: 'w', name: 'Loja', rows: 2, cols: 3, cells: ['t1', 't2', 't3', 't4', 't5', 't6'], playlistId: 'main', mode: 'sectors',
    sectors: [{ id: 'B', name: 'Promo', cells: [1, 2, 4, 5], playlistId: 'promo' }],
    pieceMaps: { pano: { t6: 0, t2: 3 } }, identifyUntil: 123,
  }];
  it('TV do setor: posição no setor, playlist do setor e o pedaço dela', () => {
    const m = buildManifest({ screen: { id: 't6' }, schedules: [], playlists, media, walls });
    expect(m.wall).toMatchObject({ number: 6, audio: false, identifyUntil: 123, sector: { id: 'B', name: 'Promo', rows: 2, cols: 2, row: 1, col: 1, slot: 3, size: 4 } });
    expect(m.fallback.map((i) => [i.mediaId, i.piece])).toEqual([['pano', 0], ['set', -1]]);
    expect(m.fallback[1].composite.parts.map((p) => p.url)).toEqual(['u1', 'u2']);
    expect(m.assets.map((a) => a.mediaId).sort()).toEqual(['p1', 'p2', 'pano', 'set']);
  });
  it('TV fora de setor: playlist principal sozinha, sem recorte; som na TV 1', () => {
    const m = buildManifest({ screen: { id: 't1' }, schedules: [], playlists, media, walls });
    expect(m.wall).toMatchObject({ number: 1, audio: true, sector: { id: 'tv-0', rows: 1, cols: 1, row: 0, col: 0 } });
    expect(m.fallback.map((i) => i.mediaId)).toEqual(['menu']);
  });
  it('fora do wall a arte composta não baixa os arquivos dos pedaços', () => {
    const m = buildManifest({ screen: { id: 'zz' }, schedules: [{ id: 's', status: 'published', screenIds: ['zz'], fallbackPlaylistId: 'promo', slots: [] }], playlists, media, walls });
    expect(m.wall).toBe(null);
    expect(m.assets.map((a) => a.mediaId).sort()).toEqual(['pano', 'set']);
  });
});

import { wallStep, ringIndex, travelPosition, normalizeTravel, normalizeLive } from './wall.js';

describe('movimento do wall', () => {
  it('rodízio: o passo sai da hora do servidor e cada TV pega o que estava na anterior', () => {
    expect(wallStep(25_000, 10)).toBe(2);
    expect(wallStep(25_000, 0)).toBe(0);
    // 4 TVs, passo 1: a TV 2 (slot 1) mostra o que era da TV 1 (slot 0); a TV 1 recebe o da TV 4.
    expect([0, 1, 2, 3].map((slot) => ringIndex(slot, 1, 4))).toEqual([3, 0, 1, 2]);
    // Mais mídias que TVs: a esteira traz as de fora.
    expect([0, 1, 2].map((slot) => ringIndex(slot, 2, 5))).toEqual([3, 4, 0]);
  });
  it('passeio: só durante a passagem; pelo meio ou linha por linha', () => {
    const t = normalizeTravel({ enabled: true, mediaId: 'logo', everySec: 60, sec: 8, path: 'snake', size: 60 });
    expect(travelPosition(t, 60_000 * 5 + 9_000, 2)).toBe(null);
    expect(travelPosition({ ...t, path: 'line' }, 60_000 * 5 + 4_000, 2)).toEqual({ x: 0.5, y: 0.5, p: 0.5, dir: 1 });
    expect(travelPosition(t, 60_000 * 5 + 2_000, 2)).toMatchObject({ x: 0.5, y: 0.25, dir: 1 });
    expect(travelPosition(t, 60_000 * 5 + 6_000, 2)).toMatchObject({ x: 0.5, y: 0.75, dir: -1 });
    expect(normalizeTravel({ enabled: false, mediaId: 'x' })).toBe(null);
    expect(normalizeTravel({ enabled: true, mediaId: 'x', everySec: 7, size: 3 })).toMatchObject({ everySec: 60, size: 60, path: 'line' });
  });
  it('ao vivo vale até a hora marcada', () => {
    expect(normalizeLive({ until: 2000, all: 'm' }, 1000)).toEqual({ until: 2000, all: 'm', tvs: {} });
    expect(normalizeLive({ until: 500, all: 'm' }, 1000)).toBe(null);
    expect(normalizeLive({ until: 2000, tvs: {} }, 1000)).toBe(null);
  });
  it('manifesto: rodízio, cascata, passeio e ao vivo', () => {
    const media = [
      { id: 'a', type: 'image', url: 'ua' }, { id: 'b', type: 'image', url: 'ub' }, { id: 'logo', type: 'image', url: 'ulogo' },
      { id: 'pano', type: 'image', url: 'up', composite: { cols: 4, rows: 1 } },
    ];
    const playlists = [{ id: 'p', items: [{ mediaId: 'a' }, { mediaId: 'b' }, { mediaId: 'pano' }] }];
    const walls = [{
      id: 'w', rows: 2, cols: 2, cells: ['t1', 't2', 't3', 't4'], playlistId: 'p', tiles: true, rotateSec: 10, cascadeMs: 300,
      travel: { enabled: true, mediaId: 'logo', everySec: 60, sec: 8 },
      live: { until: Date.now() + 60_000, all: 'pano', tvs: { t2: 'a' } },
    }];
    const m = buildManifest({ screen: { id: 't2' }, schedules: [], playlists, media, walls });
    expect(m.wall).toMatchObject({ slot: 1, size: 4, tiles: true, rotateSec: 10, cascadeMs: 300 });
    expect(m.wall.travel).toMatchObject({ mediaId: 'logo', sec: 8, item: { url: 'ulogo' } });
    expect(m.wall.live.all).toMatchObject({ mediaId: 'pano', piece: 1, pieces: [0, 1, 2, 3] });
    expect(m.wall.live.tv).toMatchObject({ mediaId: 'a' });
    expect(m.fallback.find((i) => i.mediaId === 'pano').pieces).toEqual([0, 1, 2, 3]);
    expect(m.assets.map((x) => x.mediaId).sort()).toEqual(['a', 'b', 'logo', 'pano']);
    const t1 = buildManifest({ screen: { id: 't1' }, schedules: [], playlists, media, walls });
    expect(t1.wall.live.tv).toBeUndefined();
  });
});
