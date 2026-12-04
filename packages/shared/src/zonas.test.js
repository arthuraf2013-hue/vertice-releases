import { describe, it, expect } from 'vitest';
import { normalizeBoxes, templateBoxes, boxesOverlap, boxPx, normalizeLayout } from './signage.js';
import { buildManifest } from './manifest.js';

describe('zonas livres', () => {
  it('descarta zona fora do quadro, pequena demais, sobreposta e a segunda "programação da tela"', () => {
    const b = normalizeBoxes([
      { id: 'a', x: 0, y: 0, w: 54.1667, h: 100, content: 'main' },
      { id: 'b', x: 54.1667, y: 0, w: 16.6667, h: 25, content: 'main', playlistId: 'p2' },
      { id: 'c', x: 60, y: 10, w: 10, h: 10 }, // por cima da b
      { id: 'd', x: 98.5, y: 0, w: 1, h: 50 }, // fina demais
      { id: 'e', x: 70.8333, y: 0, w: 40, h: 100, rotate: 90 }, // passa do quadro: corta
    ]);
    expect(b.map((x) => x.id)).toEqual(['a', 'b', 'e']);
    expect(b[1].content).toBe('playlist');
    expect(b[2]).toMatchObject({ w: 29.1667, rotate: 90 });
  });
  it('encostar não é sobrepor', () => {
    expect(boxesOverlap({ x: 0, y: 0, w: 50, h: 100 }, { x: 50, y: 0, w: 50, h: 100 })).toBe(false);
    expect(boxesOverlap({ x: 0, y: 0, w: 51, h: 100 }, { x: 50, y: 0, w: 50, h: 100 })).toBe(true);
  });
  it('modelo pronto vira zonas livres com as playlists', () => {
    const b = templateBoxes('lshape', 30, { side: { playlistId: 'ps' }, foot: { playlistId: 'pf' } });
    expect(b.map((x) => [x.id, x.x, x.y, x.w, x.h, x.content, x.playlistId])).toEqual([
      ['main', 0, 0, 70, 82, 'main', ''], ['side', 70, 0, 30, 100, 'playlist', 'ps'], ['foot', 0, 82, 70, 18, 'playlist', 'pf'],
    ]);
    expect(normalizeBoxes(b)).toHaveLength(3);
  });
  it('pixels no Full HD', () => {
    expect(boxPx({ x: 54.1667, y: 0, w: 16.6667, h: 25 })).toEqual({ x: 1040, y: 0, w: 320, h: 270 });
    expect(boxPx({ x: 0, y: 0, w: 50, h: 50 }, 'portrait')).toEqual({ x: 0, y: 0, w: 540, h: 960 });
  });
  it('manifesto leva as zonas e a playlist de cada uma', () => {
    const layouts = [{ id: 'l', template: 'custom', screenIds: ['t'], frame: 'landscape', grid: 24, boxes: [
      { id: 'z1', x: 0, y: 0, w: 54.1667, h: 100, content: 'main' },
      { id: 'z2', x: 54.1667, y: 0, w: 16.6667, h: 25, playlistId: 'p' },
      { id: 'z4', x: 70.8333, y: 0, w: 29.1667, h: 100, playlistId: 'p', rotate: 270 },
    ] }];
    expect(normalizeLayout(layouts[0])).toMatchObject({ template: 'custom', grid: 24, zones: { z2: { playlistId: 'p' }, z4: { playlistId: 'p' } } });
    const m = buildManifest({ screen: { id: 't' }, schedules: [], playlists: [{ id: 'p', items: [{ mediaId: 'm' }] }], media: [{ id: 'm', type: 'image', url: 'u' }], layouts });
    expect(m.layout.boxes).toEqual([
      { id: 'z1', x: 0, y: 0, w: 54.1667, h: 100, main: true, rotate: 0 },
      { id: 'z2', x: 54.1667, y: 0, w: 16.6667, h: 25, main: false, rotate: 0 },
      { id: 'z4', x: 70.8333, y: 0, w: 29.1667, h: 100, main: false, rotate: 270 },
    ]);
    expect(Object.keys(m.layout.zones)).toEqual(['z2', 'z4']);
    expect(m.assets.map((a) => a.mediaId)).toEqual(['m']);
  });
});

describe('layout escolhido na própria tela', () => {
  const layouts = [{ id: 'g', name: 'Do grupo', template: 'side', zones: { side: { playlistId: 'p' } }, groupIds: ['g1'], screenIds: [], active: true }];
  const base = { schedules: [], playlists: [{ id: 'p', items: [{ mediaId: 'm' }] }], media: [{ id: 'm', type: 'image', url: 'u' }], layouts };
  it('a tela do grupo recebe o layout do grupo', () => {
    expect(buildManifest({ ...base, screen: { id: 't', groupIds: ['g1'] } }).layout?.template).toBe('side');
  });
  it('"Tela inteira" na tela ignora o layout do grupo', () => {
    expect(buildManifest({ ...base, screen: { id: 't', groupIds: ['g1'], layoutOff: true } }).layout).toBeNull();
  });
});

describe('zona com um aplicativo', () => {
  it('a zona mostra só o app escolhido e a caixa guarda a mídia', () => {
    const layouts = [{ id: 'l', template: 'custom', screenIds: ['t'], active: true, boxes: [
      { id: 'a', x: 0, y: 0, w: 100, h: 80, content: 'main' },
      { id: 'b', x: 0, y: 80, w: 100, h: 20, content: 'media', mediaId: 'app1' },
    ] }];
    const media = [{ id: 'app1', type: 'app', name: 'Loterias', app: { kind: 'lottery', config: {} } }, { id: 'm', type: 'image', url: 'u' }];
    const m = buildManifest({ screen: { id: 't' }, schedules: [], playlists: [], media, layouts });
    expect(normalizeLayout(layouts[0]).boxes[1]).toMatchObject({ content: 'media', mediaId: 'app1' });
    expect(m.layout.zones.b.map((x) => x.mediaId)).toEqual(['app1']);
    expect(m.layout.zones.b[0].app.kind).toBe('lottery');
  });
  it('modelo pronto também aceita um app na zona', () => {
    const n = normalizeLayout({ template: 'side', zones: { side: { mediaId: 'app1' } } });
    expect(n.zones.side).toEqual({ mediaId: 'app1' });
  });
});
