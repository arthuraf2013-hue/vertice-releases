import { resolveNow, weatherNow, weatherNowUrl, sheetCsvUrl, cellRef } from '@vertice/shared';
import { local } from './platform.js';
import { host } from './host.js';
import { lastPosition } from './location.js';

/**
 * Contexto dos gatilhos da programação: clima no lugar da tela, células de planilha e a posição
 * do veículo. Busca só o que alguma mídia do manifesto usa; guarda o último valor (sem internet,
 * continua valendo o que se sabia por até 3 horas).
 */
const ctx = { weather: null, sheets: {} };
let watching = null;
const WEATHER_MS = 15 * 60_000;
const SHEET_MS = 5 * 60_000;
const MAX_AGE = 3 * 3600_000;

export const triggerCtx = () => ({ ...ctx, pos: lastPosition && Date.now() - lastPosition.t < 10 * 60_000 ? lastPosition : null });

/** resolveNow com os gatilhos desta TV. */
export const resolveHere = (manifest, date = new Date()) => resolveNow(manifest, date, triggerCtx());

function usedTriggers(manifest) {
  const all = [...(manifest?.slots || []).flatMap((s) => s.items || []), ...(manifest?.fallback || [])];
  return all.flatMap((it) => it.when || []);
}

async function refreshWeather(geo) {
  const key = `gatilho:clima:${geo.lat.toFixed(2)},${geo.lng.toFixed(2)}`;
  const c = local.get(key);
  if (c && Date.now() - c.at < WEATHER_MS) { ctx.weather = c.data; return; }
  try {
    const r = await fetch(weatherNowUrl(geo.lat, geo.lng, import.meta.env.VITE_OPEN_METEO_KEY || ''));
    if (!r.ok) throw new Error(String(r.status));
    ctx.weather = weatherNow(await r.json());
    local.set(key, { at: Date.now(), data: ctx.weather });
  } catch {
    ctx.weather = c && Date.now() - c.at < MAX_AGE ? c.data : null;
  }
}

async function refreshSheet(t) {
  const k = `${t.url}|${t.cell}`;
  const key = `gatilho:planilha:${k}`;
  const c = local.get(key);
  if (c && Date.now() - c.at < SHEET_MS) { ctx.sheets[k] = c.data; return; }
  try {
    const url = sheetCsvUrl(t.url);
    const ref = cellRef(t.cell);
    if (!url || !ref) return;
    const rows = (await host.fetchText(url)).split(/\r?\n/).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((x) => x.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')) || []);
    ctx.sheets[k] = rows[ref.row]?.[ref.col] ?? '';
    local.set(key, { at: Date.now(), data: ctx.sheets[k] });
  } catch {
    if (c && Date.now() - c.at < MAX_AGE) ctx.sheets[k] = c.data; else delete ctx.sheets[k];
  }
}

/** Atualiza o contexto agora e a cada minuto, conforme o manifesto atual. */
export function watchTriggers(getManifest) {
  if (watching) clearInterval(watching);
  const run = async () => {
    const m = getManifest();
    const used = usedTriggers(m);
    if (!used.length) return;
    const geo = m?.screen?.geo;
    if (geo && used.some((t) => ['rain', 'dry', 'hot', 'cold'].includes(t.kind))) await refreshWeather(geo);
    const sheets = new Map(used.filter((t) => t.kind === 'sheet').map((t) => [`${t.url}|${t.cell}`, t]));
    for (const t of sheets.values()) await refreshSheet(t);
  };
  run();
  watching = setInterval(run, 60_000);
  return () => { clearInterval(watching); watching = null; };
}
