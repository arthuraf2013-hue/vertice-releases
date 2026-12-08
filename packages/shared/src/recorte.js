/**
 * Recorte automático do fundo (grátis, no navegador): para foto de produto em fundo liso (parede,
 * mesa, papel). Descobre a cor do fundo pelas bordas, "pinta" a partir das bordas tudo o que é
 * parecido com ela e deixa transparente, com a borda do produto suavizada.
 * Fundo cheio de detalhes: devolve ok=false (a foto entra como está).
 */
const dist = (d, i, c) => {
  const r = d[i] - c[0]; const g = d[i + 1] - c[1]; const b = d[i + 2] - c[2];
  return Math.sqrt(r * r + g * g + b * b);
};

/** Cor do fundo (mediana das bordas) e o quanto as bordas variam. */
export function borderColor(d, w, h) {
  const px = [];
  const add = (x, y) => { const i = (y * w + x) * 4; px.push([d[i], d[i + 1], d[i + 2]]); };
  const step = Math.max(1, Math.floor(Math.max(w, h) / 200));
  for (let x = 0; x < w; x += step) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y += step) { add(0, y); add(w - 1, y); }
  const med = [0, 1, 2].map((k) => px.map((p) => p[k]).sort((a, b) => a - b)[Math.floor(px.length / 2)]);
  const near = px.filter((p) => Math.hypot(p[0] - med[0], p[1] - med[1], p[2] - med[2]) < 40).length / px.length;
  return { color: med, uniform: near };
}

/**
 * Máscara do recorte. Devolve { ok, alpha (Uint8ClampedArray w*h), bbox: {x, y, w, h}, removed }.
 * `tol` = quanto a cor pode variar do fundo (sombras leves, luz desigual).
 */
export function cutoutMask(d, w, h, { tol = 42 } = {}) {
  const { color, uniform } = borderColor(d, w, h);
  const alpha = new Uint8ClampedArray(w * h).fill(255);
  if (uniform < 0.6) return { ok: false, reason: 'fundo', alpha, bbox: { x: 0, y: 0, w, h }, removed: 0 };
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    const p = y * w + x;
    if (seen[p]) return;
    seen[p] = 1;
    if (dist(d, p * 4, color) < tol) { alpha[p] = 0; stack.push(p); }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const p = stack.pop();
    const x = p % w; const y = (p - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  // Borda suave: pixel do produto encostado no fundo e com cor parecida fica meio transparente.
  let removed = 0;
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!alpha[p]) { removed++; continue; }
      const edge = (x > 0 && !alpha[p - 1]) || (x < w - 1 && !alpha[p + 1]) || (y > 0 && !alpha[p - w]) || (y < h - 1 && !alpha[p + w]);
      if (edge) {
        const k = dist(d, p * 4, color);
        if (k < tol * 1.8) alpha[p] = Math.round(255 * Math.min(1, (k - tol * 0.6) / (tol * 1.2)));
      }
      if (alpha[p] > 30) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  const share = removed / (w * h);
  if (share < 0.05 || x1 < 0) return { ok: false, reason: 'pouco', alpha, bbox: { x: 0, y: 0, w, h }, removed: share };
  if (share > 0.97) return { ok: false, reason: 'tudo', alpha, bbox: { x: 0, y: 0, w, h }, removed: share };
  const m = Math.round(Math.max(w, h) * 0.02);
  const bx = Math.max(0, x0 - m); const by = Math.max(0, y0 - m);
  return { ok: true, alpha, bbox: { x: bx, y: by, w: Math.min(w, x1 + m + 1) - bx, h: Math.min(h, y1 + m + 1) - by }, removed: share };
}
