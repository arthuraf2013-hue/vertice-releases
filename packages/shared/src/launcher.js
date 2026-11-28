/**
 * TAREFAS AGENDADAS DO LAUNCHER (TV Box Android com o Vértice como tela inicial).
 *
 * - Alternar player e TV: no expediente fica no Vértice; fora dele (ou num período fixo) vai para a
 *   tela normal da TV ou para um app escolhido, e volta sozinho para o player.
 * - Abrir app em horário: abre um app (ex.: o jogo das 16h no YouTube) e volta para o player no fim.
 * - Manutenção: reiniciar o player, limpar o cache ou procurar atualização em horário marcado.
 *
 * O "expediente" é o que a tela segue: o horário do cliente (unidade ou empresa, da rede/franquia)
 * ou o horário individual da tela (Telas › tela › Horário). As tarefas valem para a empresa toda,
 * para unidades, grupos ou telas. A TV transforma isso em alarmes do Android (taskEvents) que
 * disparam mesmo com outro app na frente.
 */
import { isOpen, normalizeHours } from './signage.js';

export const TASK_KINDS = {
  tv: 'Alternar player e TV',
  app: 'Abrir app em horário',
  maintenance: 'Manutenção',
};

export const TASK_WHEN = {
  hours: 'Fora do expediente da tela',
  fixed: 'Num período fixo',
};

export const MAINTENANCE_ACTIONS = {
  restart: 'Reiniciar o player',
  clearCache: 'Limpar o cache',
  update: 'Procurar atualização',
};

export const TASK_DEFAULTS = {
  name: '',
  active: true,
  kind: 'tv',
  when: 'hours',
  days: [0, 1, 2, 3, 4, 5, 6],
  start: '18:00',
  end: '08:00',
  at: '04:00',
  action: 'restart',
  pkg: '',
  appLabel: '',
  allScreens: true,
  unitIds: [],
  groupIds: [],
  screenIds: [],
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const PKG = /^[a-zA-Z][\w]*(\.[a-zA-Z_][\w]*)+$/;
const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, 200) : []);

export const validPackage = (p) => PKG.test(String(p || '')) && String(p).length <= 150;

export function normalizeTask(t = {}) {
  const x = { ...TASK_DEFAULTS, ...(t || {}) };
  const kind = TASK_KINDS[x.kind] ? x.kind : 'tv';
  return {
    id: x.id || '',
    name: String(x.name || '').slice(0, 60),
    active: x.active !== false,
    kind,
    // "Abrir app" é sempre num período fixo.
    when: kind === 'tv' && x.when === 'fixed' ? 'fixed' : kind === 'tv' ? 'hours' : 'fixed',
    days: (Array.isArray(x.days) ? x.days : []).map(Number).filter((d) => d >= 0 && d <= 6),
    start: TIME.test(x.start) ? x.start : TASK_DEFAULTS.start,
    end: TIME.test(x.end) ? x.end : TASK_DEFAULTS.end,
    at: TIME.test(x.at) ? x.at : TASK_DEFAULTS.at,
    action: MAINTENANCE_ACTIONS[x.action] ? x.action : 'restart',
    pkg: validPackage(x.pkg) ? x.pkg : '',
    appLabel: String(x.appLabel || '').slice(0, 60),
    allScreens: x.allScreens !== false,
    unitIds: arr(x.unitIds),
    groupIds: arr(x.groupIds),
    screenIds: arr(x.screenIds),
  };
}

/** Problema que impede a tarefa de funcionar (para o painel avisar antes de salvar). */
export function taskProblem(t) {
  const x = normalizeTask(t);
  if (!x.name.trim()) return 'Dê um nome para a tarefa.';
  if (x.kind === 'app' && !x.pkg) return 'Escolha o app que vai abrir.';
  if (x.kind !== 'tv' || x.when === 'fixed') {
    if (!x.days.length) return 'Escolha pelo menos um dia.';
    if (x.kind !== 'maintenance' && x.start === x.end) return 'O início e o fim não podem ser iguais.';
  }
  if (!x.allScreens && !x.unitIds.length && !x.groupIds.length && !x.screenIds.length) return 'Escolha onde a tarefa vale.';
  return null;
}

/** Texto curto do que a tarefa faz. */
export function taskSummary(t, appName = '') {
  const x = normalizeTask(t);
  const dest = x.pkg ? (appName || x.appLabel || x.pkg) : 'a tela normal da TV';
  if (x.kind === 'maintenance') return `${MAINTENANCE_ACTIONS[x.action]} às ${x.at}`;
  if (x.kind === 'app') return `Abre ${dest} das ${x.start} às ${x.end} e volta ao player`;
  if (x.when === 'hours') return `Fora do expediente vai para ${dest}; no expediente, o player`;
  return `Das ${x.start} às ${x.end} vai para ${dest}; depois volta ao player`;
}

const targets = (t, screen) => {
  if (t.allScreens) return true;
  const groups = new Set(screen.groupIds || []);
  return t.screenIds.includes(screen.id) || (!!screen.unitId && t.unitIds.includes(screen.unitId)) || t.groupIds.some((g) => groups.has(g));
};

/** Tarefas que vão no manifesto desta tela (sem o alvo, que a TV não precisa). */
export function tasksForScreen(tasks = [], screen = {}) {
  return tasks
    .map((t) => ({ ...normalizeTask(t), id: t.id }))
    .filter((t) => t.active && targets(t, screen) && !taskProblem({ ...t, name: t.name || 'x' }))
    .slice(0, 20)
    .map(({ allScreens, unitIds, groupIds, screenIds, active, ...rest }) => rest);
}

const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const at = (day, hhmm) => { const d = new Date(day); d.setHours(0, 0, 0, 0); d.setMinutes(toMin(hhmm)); return d.getTime(); };
const target = (t) => (t.pkg ? { action: 'app', pkg: t.pkg } : { action: 'tv', pkg: '' });

/**
 * Alarmes da tela nas próximas horas, em ordem: { at (ms), action, pkg, taskId }.
 * action: player (volta ao Vértice) | tv (tela normal da TV) | app (pkg) | restart | clearCache | update.
 */
export function taskEvents(tasks = [], hours = null, from = new Date(), horizonHours = 48) {
  const h = normalizeHours(hours);
  const start = from.getTime();
  const stop = start + horizonHours * 3600_000;
  const out = [];
  const push = (ms, ev, t) => { if (ms > start && ms <= stop) out.push({ at: ms, ...ev, taskId: t.id || '' }); };
  for (let i = -1; i <= Math.ceil(horizonHours / 24) + 1; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const dow = day.getDay();
    for (const raw of tasks) {
      const t = normalizeTask(raw);
      t.id = raw.id || '';
      if (!t.active) continue;
      if (t.kind === 'maintenance') {
        if (t.days.includes(dow)) push(at(day, t.at), { action: t.action, pkg: '' }, t);
        continue;
      }
      if (t.kind === 'tv' && t.when === 'hours') {
        // Segue o expediente: sem horário ligado não há quando trocar.
        if (!h.enabled || !h.days.includes(dow) || h.open === h.close) continue;
        const open = at(day, h.open);
        let close = at(day, h.close);
        if (close <= open) close += 86400_000;
        push(open, { action: 'player', pkg: '' }, t);
        push(close, target(t), t);
        continue;
      }
      if (!t.days.includes(dow)) continue;
      const s = at(day, t.start);
      let e = at(day, t.end);
      if (e <= s) e += 86400_000;
      push(s, target(t), t);
      push(e, { action: 'player', pkg: '' }, t);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Onde a TV deveria estar agora (ao ligar ou ao receber a programação): null = no player.
 * Ex.: a TV Box religou às 23h e a tarefa manda ficar na TV fora do expediente.
 */
export function handoffNow(tasks = [], hours = null, date = new Date()) {
  for (const raw of tasks) {
    const t = normalizeTask(raw);
    if (!t.active || t.kind === 'maintenance') continue;
    let inside = false;
    if (t.kind === 'tv' && t.when === 'hours') {
      const h = normalizeHours(hours);
      inside = h.enabled && !isOpen(h, date);
    } else {
      const dow = date.getDay();
      const min = date.getHours() * 60 + date.getMinutes();
      const a = toMin(t.start);
      const b = toMin(t.end);
      inside = a < b
        ? t.days.includes(dow) && min >= a && min < b
        : (t.days.includes(dow) && min >= a) || (t.days.includes((dow + 6) % 7) && min < b);
    }
    if (inside) return { ...target(t), taskId: raw.id || '' };
  }
  return null;
}

/**
 * Períodos em que a TV fica fora do player DE PROPÓSITO (na TV ou num app), nas próximas horas:
 * [{ f, u }] em ms. Vão no sinal de vida para o serviço de alertas não avisar "tela fora do ar" nem
 * "outro app por cima" nesse tempo.
 */
export function awayWindows(tasks = [], hours = null, from = new Date(), horizonHours = 48) {
  const ev = taskEvents(tasks, hours, from, horizonHours);
  const out = [];
  let open = handoffNow(tasks, hours, from) ? from.getTime() : null;
  for (const e of ev) {
    if (e.action === 'tv' || e.action === 'app') { if (open == null) open = e.at; }
    else if (e.action === 'player' && open != null) { out.push({ f: open, u: e.at }); open = null; }
  }
  if (open != null) out.push({ f: open, u: from.getTime() + horizonHours * 3600_000 });
  return out.slice(0, 8);
}

/** A TV está fora do player de propósito agora? (lido pelo serviço de alertas) */
export const isAway = (screen, now = Date.now()) => (Array.isArray(screen?.away) ? screen.away : []).some((w) => w && w.f <= now && now < w.u);

/* ---------------- Manter o player na frente ---------------- */

/** Em quanto tempo o player volta para a frente depois que alguém sai dele (segundos). */
export const STAY_FRONT_DELAYS = [10, 30, 60, 120, 300];
/** Quem abre as configurações do aparelho pelo menu do operador (ou instala uma atualização) tem este tempo livre (minutos). */
export const STAY_FRONT_PAUSE_MIN = 15;

/**
 * Configuração da tela: { on, sec }. Ligado, o player (Android e Windows) volta sozinho para a frente
 * quando alguém aperta "início", abre outro app ou minimiza. Tarefas agendadas que tiram a TV do
 * player de propósito (TV, app em horário) continuam valendo.
 */
export function normalizeStayFront(v) {
  const on = v === true || v?.on === true;
  const n = Number(v?.sec);
  const sec = STAY_FRONT_DELAYS.includes(n) ? n : 30;
  return { on, sec };
}

/** Texto curto para listas e para o painel. */
export function stayFrontSummary(v) {
  const s = normalizeStayFront(v);
  if (!s.on) return 'Desligado: quem sair do player fica fora até abrir de novo.';
  const t = s.sec < 60 ? `${s.sec} segundos` : s.sec === 60 ? '1 minuto' : `${s.sec / 60} minutos`;
  return `Ligado: se alguém sair do player, ele volta sozinho em ${t}.`;
}
