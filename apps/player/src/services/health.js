// Vigia da imagem (alerta de tela parada): a cada minuto confere se a TV mostra o que devia.
import { resolveHere } from './gatilhos.js';
//  - Foto da tela reduzida a 32×18 em tons de cinza → tela preta e "impressão digital" da imagem.
//  - Vídeo: confere se o tempo do vídeo anda (no Android a foto não pega o vídeo).
//  - Outro aplicativo por cima: o player sai da frente (visibilidade da página e pausa do app).
// O diagnóstico vai no sinal de vida; quem decide avisar é o serviço de alertas da Vetta.
import { createHealthTracker, frameStats, frameHash } from '@vertice/shared';
import { can, host } from './host.js';

const EVERY_MS = 60_000;
const W = 32;
const H = 18;

/**
 * @param {{ device: object, isActive: () => boolean }} deps
 *   isActive: a TV deve estar tocando a programação agora (pareada, aberta, sem alerta, sem bloqueio).
 */
export function startHealth({ device, isActive }) {
  const tracker = createHealthTracker();
  let item = null; // { key, type, since, durationSec }
  let visible = document.visibilityState !== 'hidden';
  let reportedSince = null;
  let busy = false;

  const onVis = () => {
    visible = document.visibilityState !== 'hidden';
    if (!visible) check();
  };
  const onPause = () => { visible = false; check(); };
  const onResume = () => { visible = document.visibilityState !== 'hidden'; check(); };
  document.addEventListener('visibilitychange', onVis);
  // Capacitor (Android) avisa quando o app vai para segundo plano.
  document.addEventListener('pause', onPause);
  document.addEventListener('resume', onResume);

  async function grabFrame() {
    if (!can.screenshot || item?.type === 'video') return null;
    try {
      const image = await host.screenshot();
      if (!image) return null;
      const gray = await toGray(image);
      return { ...frameStats(gray), hash: frameHash(gray), image };
    } catch {
      return null;
    }
  }

  function videoProbe() {
    if (item?.type !== 'video') return null;
    const v = document.querySelector('.tv-play video');
    if (!v) return null;
    return { time: v.currentTime || 0, paused: !!v.paused, ready: v.readyState };
  }

  async function check() {
    if (busy) return;
    busy = true;
    try {
      const active = isActive();
      const manifest = device.getState().manifest;
      const multi = active && manifest ? resolveHere(manifest).items.length > 1 : false;
      const frame = active && visible ? await grabFrame() : null;
      const issue = tracker.observe({ at: Date.now(), active, visible, item, multi, frame, video: videoProbe() });
      device.setHealth(issue);
      // Prova para o painel: uma foto em Capturas quando o problema já dura 2 minutos (uma vez por problema).
      if (issue && issue.kind !== 'covered' && frame?.image && reportedSince !== issue.since && Date.now() - issue.since >= 2 * 60_000) {
        reportedSince = issue.since;
        device.addCapture?.(frame.image).catch(() => {});
      }
    } finally {
      busy = false;
    }
  }

  const t = setInterval(check, EVERY_MS);
  return {
    /** O player trocou de mídia. */
    setItem(it) {
      item = it ? { key: it.key || it.mediaId, type: it.type, since: Date.now(), durationSec: it.durationSec } : null;
    },
    check,
    stop() {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('pause', onPause);
      document.removeEventListener('resume', onResume);
    },
  };
}

/** data URL JPEG → tons de cinza 32×18. */
function toGray(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, W, H);
        const d = ctx.getImageData(0, 0, W, H).data;
        const out = new Uint8Array(W * H);
        for (let i = 0, j = 0; i < d.length; i += 4, j++) out[j] = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        resolve(out);
      } catch (e) { reject(e); }
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}
