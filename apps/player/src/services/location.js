import { shouldAddPoint, trackPoint, appendPoint } from '@vertice/shared';
import { local } from './platform.js';

/** Última posição do GPS (os gatilhos "veículo dentro de uma área" usam). */
export let lastPosition = null;

/**
 * Localização em tempo real (tela em veículo). Acompanha o GPS do aparelho e:
 *  - a cada `sec` segundos manda a posição atual (live/position);
 *  - a cada ponto novo do trajeto (andou 40 m ou passou 2 min) guarda no trajeto do dia e manda
 *    o trajeto no máximo a cada 60 s (tracks/{tela}_{data}).
 * Sem permissão, GPS desligado ou sem sinal: manda o motivo, para o painel mostrar.
 * Devolve a função que para.
 */
export function startTracking({ sec = 15, writePosition, writeTrack }) {
  const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
  let alive = true;
  let last = null; // última leitura do GPS
  let lastErr = null;
  let sentAt = 0;
  let trackSentAt = 0;
  let trackDirty = false;
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  let date = today();
  let points = local.get(`track:${date}`) || [];

  if (!geo) {
    writePosition({ error: 'indisponivel' }).catch(() => {});
    return () => {};
  }

  const onPos = (p) => {
    const c = p.coords;
    last = { lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy || 0), speed: c.speed != null && c.speed >= 0 ? Math.round(c.speed * 10) / 10 : null, heading: c.heading != null && !Number.isNaN(c.heading) ? Math.round(c.heading) : null, t: Date.now() };
    lastErr = null;
    lastPosition = { lat: last.lat, lng: last.lng, t: last.t };
    if (today() !== date) { date = today(); points = []; }
    if (shouldAddPoint(points[points.length - 1], last)) {
      points = appendPoint(points, trackPoint(last));
      local.set(`track:${date}`, points);
      trackDirty = true;
    }
  };
  const onErr = (e) => {
    lastErr = e?.code === 1 ? 'permissao' : e?.code === 2 ? 'gps' : 'sinal';
  };
  const watch = geo.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 });

  const tick = async () => {
    if (!alive) return;
    const now = Date.now();
    try {
      if (lastErr && (!last || now - last.t > 60_000)) {
        if (now - sentAt >= sec * 1000) { sentAt = now; await writePosition({ error: lastErr }); }
      } else if (last && now - sentAt >= sec * 1000 - 500) {
        sentAt = now;
        const { lat, lng, acc, speed, heading } = last;
        await writePosition({ lat, lng, acc, speed, heading });
      }
      if (trackDirty && now - trackSentAt >= 60_000) {
        trackSentAt = now;
        trackDirty = false;
        await writeTrack(date, points);
      }
    } catch (e) {
      console.warn('[vx] localização', e?.code || e);
    }
  };
  const timer = setInterval(tick, 2000);
  return () => {
    alive = false;
    clearInterval(timer);
    try { geo.clearWatch(watch); } catch { /* já parou */ }
    if (trackDirty) writeTrack(date, points).catch(() => {});
  };
}

/** Pede a permissão de localização (o Android mostra a pergunta na primeira vez). */
export function askLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(false);
    navigator.geolocation.getCurrentPosition(() => resolve(true), (e) => resolve(e?.code !== 1), { timeout: 20_000, maximumAge: 60_000 });
  });
}
