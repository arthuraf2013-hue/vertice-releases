import { cutoutMask } from '@vertice/shared';

/**
 * Tira o fundo da foto no próprio navegador (grátis). Foto de produto em fundo liso dá certo;
 * fundo com detalhes devolve ok=false e a foto original.
 */
export async function recortarFoto(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k); const h = Math.round(img.naturalHeight * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const r = cutoutMask(data.data, w, h);
    if (!r.ok) return { ok: false, reason: r.reason, file };
    for (let p = 0; p < w * h; p++) data.data[p * 4 + 3] = r.alpha[p];
    ctx.putImageData(data, 0, 0);
    const out = document.createElement('canvas'); out.width = r.bbox.w; out.height = r.bbox.h;
    out.getContext('2d').drawImage(c, r.bbox.x, r.bbox.y, r.bbox.w, r.bbox.h, 0, 0, r.bbox.w, r.bbox.h);
    const blob = await new Promise((ok) => out.toBlob(ok, 'image/png'));
    return { ok: true, file: new File([blob], `${(file.name || 'produto').replace(/\.[^.]+$/, '')}-recortado.png`, { type: 'image/png' }) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
