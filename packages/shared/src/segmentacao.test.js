import { describe, it, expect } from 'vitest';
import {
  mediaAllowedOn, normalizeOnlyAt, buildManifest, mediaScreens, onlyAtFromTarget, targetFromOnlyAt,
  quickPathOps, QUICK_BLOCK_NAME, QUICK_GRADE_NAME, cloneManyPlan, clonePlan,
} from './index.js';

const base = 'companies/c1';
const screens = [
  { id: 'a', name: 'Caixa', unitId: 'u1', groupIds: ['g1'] },
  { id: 'b', name: 'Vitrine', unitId: 'u1', groupIds: [] },
  { id: 'c', name: 'Centro', unitId: 'u2', groupIds: [] },
];
const media = [
  { id: 'm1', name: 'Todas', type: 'image', url: 'x1' },
  { id: 'm2', name: 'Só u2', type: 'image', url: 'x2', onlyAt: { unitIds: ['u2'] } },
];
const playlists = [{ id: 'p1', name: 'Geral', items: [{ mediaId: 'm1' }, { mediaId: 'm2' }] }];
const schedules = [{ id: 's1', name: 'G', status: 'published', slots: [], fallbackPlaylistId: 'p1', screenIds: ['a', 'b', 'c'] }];

describe('segmentação por mídia', () => {
  it('sem onlyAt passa em todas; com onlyAt, só nas telas do alvo', () => {
    expect(mediaAllowedOn(media[0], screens[0])).toBe(true);
    expect(mediaAllowedOn(media[1], screens[0])).toBe(false);
    expect(mediaAllowedOn(media[1], screens[2])).toBe(true);
    expect(mediaAllowedOn({ onlyAt: { groupIds: ['g1'] } }, screens[0])).toBe(true);
    expect(normalizeOnlyAt({ unitIds: [], screenIds: [] })).toBeNull();
  });

  it('o manifesto de cada tela leva só o que pode passar nela', () => {
    const ids = (sc) => buildManifest({ screen: sc, schedules, playlists, media, company: {} }).fallback.map((i) => i.mediaId);
    expect(ids(screens[0])).toEqual(['m1']);
    expect(ids(screens[2])).toEqual(['m1', 'm2']);
  });

  it('mediaScreens respeita a segmentação quando recebe as mídias', () => {
    expect(mediaScreens('m2', { screens, schedules, playlists, media }).map((s) => s.id)).toEqual(['c']);
    expect(mediaScreens('m2', { screens, schedules, playlists }).map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('alvo ↔ onlyAt', () => {
    expect(onlyAtFromTarget({ allScreens: true, screenIds: ['a'] })).toBeNull();
    expect(onlyAtFromTarget({ allScreens: false, screenIds: ['a'], unitIds: [], groupIds: [] })).toEqual({ unitIds: [], groupIds: [], screenIds: ['a'] });
    expect(targetFromOnlyAt({ unitIds: ['u1'] })).toEqual({ allScreens: false, unitIds: ['u1'], groupIds: [], screenIds: [] });
    expect(targetFromOnlyAt(null)).toBeNull();
  });
});

describe('atalho passar o dia todo', () => {
  let n = 0;
  const newId = () => `new${++n}`;
  it('sem bloco nem grade: cria os dois, grade publicada o dia todo', () => {
    const r = quickPathOps({ mediaIds: ['m1'], screenIds: ['a', 'b'], playlists: [], schedules: [], base, newId, NOW: 'now' });
    expect(r.createdBlock && r.createdGrade).toBe(true);
    const block = r.ops.find((o) => o.path.includes('/playlists/'));
    const grade = r.ops.find((o) => o.path.includes('/schedules/'));
    expect(block.data.name).toBe(QUICK_BLOCK_NAME);
    expect(block.data.items.map((i) => i.mediaId)).toEqual(['m1']);
    expect(grade.data).toMatchObject({ name: QUICK_GRADE_NAME, status: 'published', screenIds: ['a', 'b'], fallbackPlaylistId: r.blockId });
    expect(grade.data.slots[0]).toMatchObject({ start: '00:00', end: '24:00', playlistId: r.blockId });
  });

  it('reaproveita o bloco e a grade, sem duplicar mídia nem tela', () => {
    const pl = [{ id: 'pb', name: 'principal', items: [{ mediaId: 'm1' }] }];
    const sc = [{ id: 'sg', name: 'Grade principal', status: 'published', slots: [{ days: [1], start: '00:00', end: '24:00', playlistId: 'pb' }], fallbackPlaylistId: 'pb', screenIds: ['a'] }];
    const r = quickPathOps({ mediaIds: ['m1', 'm2'], screenIds: ['a', 'c'], playlists: pl, schedules: sc, base, newId, NOW: 'now' });
    expect(r.createdBlock || r.createdGrade).toBe(false);
    expect(r.ops.find((o) => o.path.endsWith('/pb')).data.items.map((i) => i.mediaId)).toEqual(['m1', 'm2']);
    expect(r.ops.find((o) => o.path.endsWith('/sg')).data.screenIds).toEqual(['a', 'c']);
  });
});

describe('copiar configuração para várias telas', () => {
  const lists = { schedules: [{ id: 's1', screenIds: ['a'] }, { id: 's2', screenIds: ['b'] }], layouts: [], overlays: [], deviceTasks: [] };
  const src = { id: 'a', name: 'A', groupIds: ['g1'], display: { rotation: 90 } };
  it('junta todos os destinos numa gravação por grade', () => {
    const r = cloneManyPlan({ source: src, targets: [{ id: 'b' }, { id: 'c' }], lists, base });
    expect(r.screens.map((s) => s.id)).toEqual(['b', 'c']);
    expect(r.screens[0].data.display).toEqual({ rotation: 90 });
    const s1 = r.ops.find((o) => o.path.endsWith('/s1'));
    const s2 = r.ops.find((o) => o.path.endsWith('/s2'));
    expect(s1.data.screenIds).toEqual(['a', 'b', 'c']);
    expect(s2.data.screenIds).toEqual([]);
  });

  it('leva junto as mídias liberadas só para a tela de origem', () => {
    const md = [{ id: 'm9', onlyAt: { screenIds: ['a'] } }];
    const r = clonePlan({ source: src, target: { id: 'c' }, lists: {}, media: md, base });
    expect(r.counts.media).toBe(1);
    expect(r.ops[0].data.onlyAt.screenIds).toEqual(['a', 'c']);
  });

  it('sem destino válido dá erro claro', () => {
    expect(() => cloneManyPlan({ source: src, targets: [src], lists, base })).toThrow(/destino/);
  });
});
