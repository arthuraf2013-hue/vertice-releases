// Medição da densidade de pessoas com redundância. Ordem:
//  1. o que este navegador já mediu na área (até 7 dias);
//  2. o que alguém da equipe já mediu (Firestore, até 7 dias);
//  3. corrida entre o servidor do Vértice e os servidores públicos do OpenStreetMap — o primeiro
//     que responder vale, os outros são cancelados;
//  4. a área em 4 partes, direto nos servidores públicos (consultas mais leves);
//  5. a última medição guardada, mesmo antiga (avisando a data).
// Só dá erro se a área nunca foi medida e todos os servidores estiverem fora ao mesmo tempo.
import {
  densityQuery, parseDensity, densityKey, packDensity, unpackDensity, splitBbox, mergeDensity,
  overpassFailed, DENSITY_MIRRORS, DENSITY_FRESH_DAYS,
} from '@vertice/shared';
import { api } from '../data/api.js';

const FRESH = DENSITY_FRESH_DAYS * 864e5;
const localKey = (k) => `vx-dens:${k}`;
const toMs = (v) => (typeof v === 'number' ? v : v?.toMillis?.() ?? 0);

function readLocal(k) {
  try { const c = JSON.parse(localStorage.getItem(localKey(k)) || 'null'); return c?.pts != null ? c : null; } catch { return null; }
}
function writeLocal(k, rec) {
  try { localStorage.setItem(localKey(k), JSON.stringify(rec)); } catch { /* cheio ou sem armazenamento */ }
}

async function readShared(cid, k) {
  try { const d = await api.getDoc(`companies/${cid}/densidade/${k}`); return d?.pts != null ? { ...d, at: toMs(d.at) } : null; } catch { return null; }
}
function writeShared(cid, k, rec) {
  api.set(`companies/${cid}/densidade/${k}`, { bbox: rec.bbox, pts: rec.pts, n: rec.n, partial: rec.partial, at: api.NOW }).catch(() => {});
}

async function overpass(url, bbox, signal) {
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: densityQuery(bbox) }), signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (overpassFailed(j)) throw new Error(j?.remark || 'resposta vazia');
  return parseDensity(j);
}

/** Primeira que der certo; as outras são canceladas. Cada uma começa `stagger` ms depois da anterior. */
function corrida(tarefas, { stagger = 2500, timeout = 35_000, timeouts = [] } = {}) {
  const ctrls = [];
  const timers = [];
  const runs = tarefas.map((t, i) => new Promise((resolve, reject) => {
    timers.push(setTimeout(() => {
      const c = new AbortController();
      ctrls.push(c);
      const to = setTimeout(() => c.abort(), timeouts[i] || timeout);
      t(c.signal).then(resolve, reject).finally(() => clearTimeout(to));
    }, i * stagger));
  }));
  return Promise.any(runs).finally(() => { timers.forEach(clearTimeout); ctrls.forEach((c) => c.abort()); });
}

/** Mede a área. Devolve { points, at, origem, parcial, antiga }. */
export async function medirDensidade(cid, bbox) {
  const k = densityKey(bbox);
  const local = readLocal(k);
  const fresca = (r) => r && Date.now() - toMs(r.at) < FRESH && !r.partial;
  const de = (r, origem, extra = {}) => ({ points: unpackDensity(r.pts), at: toMs(r.at), origem, parcial: r.partial || 0, antiga: false, ...extra });

  if (fresca(local)) return de(local, 'este navegador');
  const shared = cid ? await readShared(cid, k) : null;
  if (fresca(shared)) { writeLocal(k, shared); return de(shared, 'equipe'); }

  const salvar = (points, partial, origem) => {
    const rec = { bbox, pts: packDensity(points), n: points.length, partial, at: Date.now() };
    // Medição parcial não troca uma completa com mais pontos.
    const melhor = [local, shared].find((r) => r && !r.partial && r.n > points.length);
    if (!(partial && melhor)) { writeLocal(k, rec); if (cid) writeShared(cid, k, rec); }
    return { points, at: rec.at, origem, parcial: partial, antiga: false };
  };

  // 3. Corrida: servidor do Vértice primeiro, depois os públicos, um a cada 2,5 s.
  const tarefas = [];
  let server = null; // última medição que o servidor tinha guardada, se ele também não conseguiu
  if (cid && api.densityMeasure) {
    tarefas.push(async (signal) => {
      const r = await api.densityMeasure(cid, bbox, { signal });
      if (r.stale) { server = r; throw new Error('só a antiga'); }
      return { points: unpackDensity(r.pts), partial: r.partial || 0, origem: 'servidor do Vértice' };
    });
  }
  for (const url of DENSITY_MIRRORS) tarefas.push(async (signal) => ({ points: await overpass(url, bbox, signal), partial: 0, origem: new URL(url).host }));
  try {
    // O servidor tenta todos os públicos e as 4 partes sozinho (até ~60 s); por isso o tempo maior.
    const r = await corrida(tarefas, { timeouts: server === null && cid && api.densityMeasure ? [70_000] : [] });
    return salvar(r.points, r.partial, r.origem);
  } catch { /* todos recusaram a área inteira */ }

  // 4. Em 4 partes, cada parte disputando os servidores públicos.
  const partes = await Promise.allSettled(splitBbox(bbox).map((b) => corrida(DENSITY_MIRRORS.map((url) => (signal) => overpass(url, b, signal)), { stagger: 1500, timeout: 30_000 })));
  const ok = partes.filter((p) => p.status === 'fulfilled').map((p) => p.value);
  if (ok.length) return salvar(mergeDensity(ok), partes.length - ok.length, 'OpenStreetMap em partes');

  // 5. A última medição guardada, de qualquer data (do servidor, da equipe ou deste navegador).
  const guardada = [local, shared, server].filter(Boolean).sort((a, b) => toMs(b.at) - toMs(a.at))[0];
  if (guardada) return de(guardada, 'medição guardada', { antiga: Date.now() - toMs(guardada.at) >= FRESH || !!guardada.partial || !!guardada.stale });

  throw new Error(typeof navigator !== 'undefined' && navigator.onLine === false
    ? 'Sem internet agora. Conecte e tente de novo.'
    : 'Esta área ainda não foi medida e o OpenStreetMap está fora do ar em todos os servidores agora. Tente de novo em alguns minutos.');
}

/** O que este navegador já tem da área (qualquer data), para mostrar na hora enquanto mede. */
export function densidadeGuardada(bbox) {
  const r = readLocal(densityKey(bbox));
  return r ? { points: unpackDensity(r.pts), at: toMs(r.at), origem: 'medição guardada', parcial: r.partial || 0, antiga: true } : null;
}

/**
 * Mede vários blocos (em volta das telas, no trajeto dos veículos), 2 de cada vez para não
 * sobrecarregar o OpenStreetMap. Cada bloco passa pelas mesmas reservas de medirDensidade.
 * Devolve { points, ok, antigas, falhas, oldest }.
 */
export async function medirBlocos(cid, tiles, onProgress) {
  const res = new Array(tiles.length);
  let next = 0; let done = 0;
  const worker = async () => {
    while (next < tiles.length) {
      const i = next++;
      try { res[i] = await medirDensidade(cid, tiles[i]); } catch (e) { res[i] = { error: e.message }; }
      done++;
      onProgress?.(done, tiles.length);
    }
  };
  await Promise.all([worker(), worker()]);
  const ok = res.filter((r) => r && !r.error);
  return {
    points: mergeDensity(ok.map((r) => r.points)),
    ok: ok.length,
    antigas: ok.filter((r) => r.antiga || r.parcial).length,
    falhas: res.length - ok.length,
    oldest: ok.length ? Math.min(...ok.map((r) => r.at || Date.now())) : null,
  };
}
