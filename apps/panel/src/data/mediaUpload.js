// Envio de mídias (imagem ou vídeo) para a biblioteca da empresa: o mesmo caminho na página Mídias e
// nos anexos do chat da Vera. Confere formato, tamanho e espaço do plano, lê dimensões e duração,
// gera a miniatura do vídeo e grava o documento da mídia somando o espaço usado.
import { gifAnimationSeconds } from '@vertice/shared';
import { api } from './api.js';

export const MEDIA_MAX_BYTES = 500 * 1024 * 1024;
export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm';

/** Dimensões, duração (vídeo e GIF) e a miniatura do vídeo. */
export async function inspectMedia(file) {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith('image/')) {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      // GIF animado: guarda a duração de uma volta (0 = parado) para o tempo na tela sair sozinho.
      const animSec = file.type === 'image/gif' ? gifAnimationSeconds(new Uint8Array(await file.arrayBuffer())) || 0 : null;
      return { type: 'image', width: img.naturalWidth, height: img.naturalHeight, animSec };
    }
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; });
    v.currentTime = Math.min(1, (v.duration || 2) / 2);
    await new Promise((res) => { v.onseeked = res; setTimeout(res, 1500); });
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = Math.round((480 * v.videoHeight) / (v.videoWidth || 16)) || 270;
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const thumb = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
    return { type: 'video', width: v.videoWidth, height: v.videoHeight, durationSec: Math.round(v.duration * 10) / 10, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Problema que impede o envio (ou null). `budget` = bytes livres no plano (null = sem limite). */
export function mediaProblem(file, budget = null) {
  if (!MEDIA_ACCEPT.split(',').includes(file.type)) return 'Formato não suportado. Use JPG, PNG, WEBP, GIF, MP4 ou WEBM.';
  if (file.size > MEDIA_MAX_BYTES) return `Arquivo acima de ${MEDIA_MAX_BYTES / 1048576} MB. Comprima o vídeo (MP4 H.264) e envie de novo.`;
  if (budget != null && file.size > budget) return 'Sem espaço no plano. Exclua mídias ou amplie o plano.';
  return null;
}

/**
 * Envia um arquivo e cria a mídia. Devolve { id, name, type, width, height, durationSec, url, thumbUrl, sizeBytes, meta }.
 * @param {{ base: string, file: File, actor?: string, onProgress?: (p:number)=>void, extra?: object }} p
 */
export async function uploadMedia({ base, file, actor = '', onProgress = () => {}, extra = {} }) {
  const meta = await inspectMedia(file);
  const id = api.newId(`${base}/media`);
  const ext = (file.name.split('.').pop() || (meta.type === 'video' ? 'mp4' : 'jpg')).toLowerCase();
  const storagePath = `${base}/media/${id}.${ext}`;
  const { url } = await api.upload(storagePath, file, onProgress);
  let thumbUrl = meta.type === 'image' ? url : null;
  let thumbPath = null;
  if (meta.thumb) {
    thumbPath = `${base}/media/${id}_thumb.jpg`;
    thumbUrl = (await api.upload(thumbPath, new File([meta.thumb], 'thumb.jpg', { type: 'image/jpeg' }))).url;
  }
  const durationSec = Number.isFinite(meta.durationSec) && meta.durationSec > 0 ? meta.durationSec : null;
  await api.batch([
    { op: 'set', path: `${base}/media/${id}`, data: {
      name: file.name, type: meta.type, url, thumbUrl, ext, sizeBytes: file.size, storagePath, thumbPath,
      width: meta.width, height: meta.height, durationSec,
      ...(meta.animSec != null ? { animSec: meta.animSec } : {}),
      createdAt: api.NOW, createdBy: actor, ...extra,
    } },
    { op: 'update', path: base, data: { storageUsedBytes: api.inc(file.size) } },
  ]);
  return { id, name: file.name, type: meta.type, width: meta.width, height: meta.height, durationSec, url, thumbUrl, sizeBytes: file.size, meta };
}

/**
 * Miniatura pequena em JPEG (base64, sem o prefixo) para a Vera "ver" a imagem: até 512 px no lado
 * maior. Imagem: do próprio arquivo; vídeo: do quadro que virou miniatura.
 */
export async function visionThumb(file, meta) {
  const blob = meta?.type === 'video' ? meta.thumb : file;
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 512 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7).split(',')[1] || null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
