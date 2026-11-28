/**
 * ENERGIA DAS TELAS: quanto as TVs ficaram ligadas e quanto isso custou.
 *
 * A TV conta os minutos em que o player esteve rodando, separando os minutos dentro e fora do
 * horário de funcionamento, e manda junto com as exibições do dia (playStats.uptime).
 * O consumo é uma estimativa: horas ligadas × potência da TV. A potência vem de cada tela
 * (Energia › tabela) ou do padrão da empresa.
 */

export const ENERGY_DEFAULTS = {
  tariff: 0.95, // R$ por kWh (conta de luz com impostos)
  watts: 110, // TV de 43" a 50" + TV box
  co2: 0.04, // kg de CO₂ por kWh (fator médio aproximado da rede elétrica brasileira; ajuste se quiser)
};

export function normalizeEnergy(e) {
  const x = { ...ENERGY_DEFAULTS, ...(e || {}) };
  const num = (v, d, a, b) => {
    const n = Number(String(v ?? '').replace(',', '.'));
    return Number.isFinite(n) && n >= a && n <= b ? n : d;
  };
  return {
    tariff: num(x.tariff, ENERGY_DEFAULTS.tariff, 0.01, 10),
    watts: Math.round(num(x.watts, ENERGY_DEFAULTS.watts, 5, 2000)),
    co2: num(x.co2, ENERGY_DEFAULTS.co2, 0, 2),
  };
}

/** Potência da tela (W): a dela ou o padrão da empresa. */
export const screenWatts = (screen, energy) => {
  const w = Number(screen?.powerW);
  return Number.isFinite(w) && w >= 5 && w <= 2000 ? Math.round(w) : normalizeEnergy(energy).watts;
};

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Relatório de energia a partir dos documentos playStats do período.
 * @returns {{ rows, days, totals, missing }} rows por tela; days por dia; missing = telas sem dados
 */
export function energyReport(stats = [], screens = [], energyCfg = {}) {
  const e = normalizeEnergy(energyCfg);
  const byScreen = new Map(screens.map((s) => [s.id, s]));
  const acc = new Map();
  const days = new Map();
  for (const d of stats) {
    const up = d.uptime;
    if (!up) continue;
    const scr = byScreen.get(d.screenId);
    const watts = screenWatts(scr, e);
    const on = Math.max(0, Math.min(1440, Number(up.on) || 0));
    const closed = Math.max(0, Math.min(on, Number(up.closed) || 0));
    const r = acc.get(d.screenId) || { screenId: d.screenId, name: scr?.name || d.screenId, code: scr?.code || '', unitId: scr?.unitId || '', watts, minutes: 0, closedMinutes: 0 };
    r.minutes += on;
    r.closedMinutes += closed;
    acc.set(d.screenId, r);
    const day = days.get(d.date) || { date: d.date, kwh: 0, closedKwh: 0 };
    day.kwh += (on / 60) * (watts / 1000);
    day.closedKwh += (closed / 60) * (watts / 1000);
    days.set(d.date, day);
  }
  const rows = [...acc.values()].map((r) => {
    const kwh = (r.minutes / 60) * (r.watts / 1000);
    const closedKwh = (r.closedMinutes / 60) * (r.watts / 1000);
    return {
      ...r,
      hours: round(r.minutes / 60, 1),
      closedHours: round(r.closedMinutes / 60, 1),
      kwh: round(kwh, 2),
      closedKwh: round(closedKwh, 2),
      co2: round(kwh * e.co2, 3),
      cost: round(kwh * e.tariff, 2),
      closedCost: round(closedKwh * e.tariff, 2),
    };
  }).sort((a, b) => b.kwh - a.kwh);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const totals = {
    hours: round(sum('hours'), 1),
    closedHours: round(sum('closedHours'), 1),
    kwh: round(sum('kwh'), 2),
    closedKwh: round(sum('closedKwh'), 2),
    co2: round(sum('co2'), 2),
    cost: round(sum('cost'), 2),
    closedCost: round(sum('closedCost'), 2),
  };
  const withData = new Set(rows.map((r) => r.screenId));
  return {
    rows,
    days: [...days.values()].map((d) => ({ ...d, kwh: round(d.kwh, 2), closedKwh: round(d.closedKwh, 2) })).sort((a, b) => a.date.localeCompare(b.date)),
    totals,
    missing: screens.filter((s) => !withData.has(s.id)),
    config: e,
  };
}
