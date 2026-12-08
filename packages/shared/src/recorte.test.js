import { describe, it, expect } from 'vitest';
import { cutoutMask, borderColor } from './recorte.js';

const img = (w, h, fn) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y); const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; }
  return d;
};

describe('recorte automático', () => {
  it('tira o fundo liso e enquadra o produto', () => {
    const d = img(100, 80, (x, y) => (x >= 30 && x < 70 && y >= 20 && y < 60 ? [200, 30, 30] : [245, 245, 240 - (x % 3)]));
    const r = cutoutMask(d, 100, 80);
    expect(r.ok).toBe(true);
    expect(r.alpha[0]).toBe(0);
    expect(r.alpha[40 * 100 + 50]).toBe(255);
    expect(r.bbox.x).toBeLessThanOrEqual(30);
    expect(r.bbox.x + r.bbox.w).toBeGreaterThanOrEqual(70);
    expect(r.removed).toBeGreaterThan(0.7);
  });
  it('desiste com fundo cheio de detalhes', () => {
    const d = img(60, 60, (x, y) => [(x * 37) % 255, (y * 91) % 255, ((x + y) * 53) % 255]);
    expect(cutoutMask(d, 60, 60).ok).toBe(false);
    expect(borderColor(d, 60, 60).uniform).toBeLessThan(0.6);
  });
  it('não come o produto da mesma cor do fundo por dentro', () => {
    // anel vermelho com o miolo branco: o miolo não encosta na borda, fica.
    const d = img(80, 80, (x, y) => { const r = Math.hypot(x - 40, y - 40); return r < 25 && r > 12 ? [220, 0, 0] : [250, 250, 250]; });
    const r = cutoutMask(d, 80, 80);
    expect(r.ok).toBe(true);
    expect(r.alpha[40 * 80 + 40]).toBe(255);
  });
});
