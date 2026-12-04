import { describe, it, expect } from 'vitest';
import { zoneShape, stageSize } from './apps/AppView.jsx';
import { compactOf } from './apps/Compact.jsx';
import { APP_SOURCES } from './feeds.js';
import './more.js';

describe('apps que se ajustam à zona', () => {
  it('formato da zona pela proporção', () => {
    expect(zoneShape(1920 / 270)).toBe('strip');
    expect(zoneShape(420 / 1080)).toBe('column');
    expect(zoneShape(1080 / 1920)).toBe('portrait');
    expect(zoneShape(700 / 820)).toBe('landscape');
    expect(zoneShape(16 / 9)).toBe('landscape');
  });
  it('o quadro segue a proporção da zona, sem sobrar faixa', () => {
    const r = (s) => s.W / s.H;
    for (const [w, h] of [[1920, 1080], [700, 820], [1080, 1920], [3840, 1080], [560, 700]]) expect(r(stageSize(w, h))).toBeCloseTo(w / h, 1);
    expect(stageSize(1920, 1080)).toMatchObject({ W: 1920, H: 1080 });
    expect(stageSize(1920, 270, true)).toMatchObject({ shape: 'strip', H: 300 });
    expect(stageSize(420, 1080, true)).toMatchObject({ shape: 'column', W: 500 });
    expect(stageSize(1920, 270, false).H).toBe(1080);
  });
  it('desenho compacto dos apps de dados', () => {
    for (const kind of ['lottery', 'standings', 'matches', 'currency', 'indicators', 'holidays', 'agenda', 'rain', 'air', 'sunmoon', 'headlines', 'onthisday']) {
      const info = compactOf({ kind, config: {} }, { data: APP_SOURCES[kind].sample({}, Date.now()) });
      expect(info, kind).not.toBeNull();
      expect(info.items.length, kind).toBeGreaterThan(0);
    }
    expect(compactOf({ kind: 'clock', config: {} }, { now: new Date(2026, 11, 4, 19, 51).getTime() }).items[0].big).toBe('19:51');
    expect(compactOf({ kind: 'studio', config: {} }, {})).toBeNull();
  });
});
