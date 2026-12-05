/**
 * CLONAR A CONFIGURAÇÃO DE UMA TELA: a tela de destino continua com o nome, o código, o pareamento
 * e a unidade dela, e passa a ter o mesmo de outra tela: grupos, grades publicadas direto para a
 * tela, layout, sobreposições, tarefas agendadas, posição na TV, ajustes por mídia, som ambiente,
 * painel de pedidos e horário.
 *
 * As grades (e layouts, sobreposições e tarefas) guardam a lista de telas (screenIds). Clonar põe a
 * tela de destino onde a origem está e, como fica igual, tira de onde a origem não está.
 */

/** Campos da tela que vão junto. Nome, código, pareamento, unidade e audiência ficam. */
export const CLONE_FIELDS = ['groupIds', 'display', 'orientation', 'orderBoard', 'ambientMediaId', 'ambientVolume', 'ambientAlways', 'soundtrackZone', 'mediaOverrides', 'hoursMode', 'hours', 'stayFront'];

/** Coleções da empresa que apontam telas pelo id: coleção → rótulo. */
export const CLONE_LISTS = {
  schedules: 'grades',
  layouts: 'layouts',
  overlays: 'sobreposições',
  deviceTasks: 'tarefas agendadas',
};

/**
 * Plano da cópia (não grava nada).
 * @param {{ source: object, target: object, lists: Record<string, object[]>, media?: object[], base: string, withUnit?: boolean }} p
 * @returns {{ screen: object, ops: {op:'update', path:string, data:object}[], counts: Record<string, number> }}
 */
export function clonePlan({ source, target, lists = {}, media: mediaList = null, base, withUnit = false }) {
  if (!source?.id || !target?.id) throw new Error('Escolha a tela de origem.');
  if (source.id === target.id) throw new Error('A tela de origem é a própria tela.');
  const screen = {};
  for (const k of CLONE_FIELDS) screen[k] = source[k] === undefined ? null : structuredCloneSafe(source[k]);
  screen.groupIds = Array.isArray(source.groupIds) ? [...source.groupIds] : [];
  if (withUnit) screen.unitId = source.unitId || null;
  const ops = [];
  const counts = { groups: screen.groupIds.length };
  for (const [col, items] of Object.entries(lists)) {
    let n = 0;
    for (const it of items || []) {
      const ids = Array.isArray(it.screenIds) ? it.screenIds : [];
      const hasSrc = ids.includes(source.id);
      const hasDst = ids.includes(target.id);
      if (hasSrc) n += 1;
      if (hasSrc && !hasDst) ops.push({ op: 'update', path: `${base}/${col}/${it.id}`, data: { screenIds: [...ids, target.id] } });
      else if (!hasSrc && hasDst) ops.push({ op: 'update', path: `${base}/${col}/${it.id}`, data: { screenIds: ids.filter((x) => x !== target.id) } });
    }
    counts[col] = n;
  }
  // Mídias segmentadas por tela: onde a origem está liberada, a cópia também fica.
  if (mediaList) {
    let n = 0;
    for (const m of mediaList) {
      const ids = Array.isArray(m.onlyAt?.screenIds) ? m.onlyAt.screenIds : [];
      const hasSrc = ids.includes(source.id);
      const hasDst = ids.includes(target.id);
      if (hasSrc) n += 1;
      if (hasSrc && !hasDst) ops.push({ op: 'update', path: `${base}/media/${m.id}`, data: { onlyAt: { ...m.onlyAt, screenIds: [...ids, target.id] } } });
      else if (!hasSrc && hasDst) ops.push({ op: 'update', path: `${base}/media/${m.id}`, data: { onlyAt: { ...m.onlyAt, screenIds: ids.filter((x) => x !== target.id) } } });
    }
    counts.media = n;
  }
  return { screen, ops, counts };
}

/**
 * Copia uma tela para várias de uma vez. As listas são atualizadas entre um destino e outro, para
 * cada grade (ou mídia) receber todos os destinos numa gravação só.
 * @returns {{ screens: {id:string, data:object}[], ops: object[], counts: Record<string, number> }}
 */
export function cloneManyPlan({ source, targets = [], lists = {}, media = null, base, withUnit = false }) {
  const work = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, (v || []).map((x) => ({ ...x }))]));
  const workMedia = media ? media.map((x) => ({ ...x })) : null;
  const byPath = new Map();
  const screens = [];
  let counts = {};
  const dests = targets.filter((t) => t?.id && t.id !== source?.id);
  if (!dests.length) throw new Error('Escolha pelo menos uma tela de destino.');
  for (const target of dests) {
    const plan = clonePlan({ source, target, lists: work, media: workMedia, base, withUnit });
    screens.push({ id: target.id, data: plan.screen });
    counts = plan.counts;
    for (const op of plan.ops) {
      byPath.set(op.path, op);
      const [col, id] = op.path.slice(base.length + 1).split('/');
      const arr = col === 'media' ? workMedia : work[col];
      const it = arr?.find((x) => x.id === id);
      if (it) Object.assign(it, op.data);
    }
  }
  return { screens, ops: [...byPath.values()], counts };
}

/** Resumo do que vem junto ("3 grupos, 2 grades, 1 layout"). */
export function cloneSummary(counts = {}) {
  const parts = [];
  const add = (n, s, p) => { if (n) parts.push(`${n} ${n === 1 ? s : p}`); };
  add(counts.groups, 'grupo', 'grupos');
  add(counts.schedules, 'grade direta', 'grades diretas');
  add(counts.layouts, 'layout', 'layouts');
  add(counts.overlays, 'sobreposição', 'sobreposições');
  add(counts.deviceTasks, 'tarefa', 'tarefas');
  add(counts.media, 'mídia só desta tela', 'mídias só desta tela');
  return parts.length ? parts.join(', ') : 'só os ajustes da tela';
}

function structuredCloneSafe(v) {
  return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
}

/* ---------------- Configuração do grupo (opcional) ---------------- */

/**
 * O que o grupo pode replicar da tela modelo para todas as telas dele. Grades, layouts,
 * sobreposições e tarefas publicadas para o grupo já valem para todas as telas, sem cópia.
 */
export const GROUP_ASPECTS = {
  posicao: { label: 'Posição na TV (girar, zoom, encaixe)', short: 'posição na TV', fields: ['display', 'orientation'] },
  horario: { label: 'Horário da tela', short: 'horário', fields: ['hoursMode', 'hours'] },
  frente: { label: 'Manter o player na frente', short: 'player na frente', fields: ['stayFront'] },
  som: { label: 'Som ambiente', short: 'som ambiente', fields: ['ambientMediaId', 'ambientVolume', 'ambientAlways', 'soundtrackZone'] },
  pedidos: { label: 'Painel de pedidos', short: 'painel de pedidos', fields: ['orderBoard'] },
  midias: { label: 'Ajustes por mídia', short: 'ajustes por mídia', fields: ['mediaOverrides'] },
};

/** Normaliza { screenId, aspects } do grupo (sem modelo = o grupo não replica nada). */
export function normalizeGroupTemplate(t) {
  const aspects = Array.isArray(t?.aspects) ? t.aspects.filter((a) => GROUP_ASPECTS[a]) : [];
  return t?.screenId && aspects.length ? { screenId: t.screenId, aspects } : null;
}

/** Campos que a tela recebe do modelo do grupo (null quando o modelo não tem o campo). */
export function groupTemplatePatch(template, screens = []) {
  const t = normalizeGroupTemplate(template);
  const model = t && screens.find((s) => s.id === t.screenId);
  if (!model) return null;
  const patch = {};
  for (const a of t.aspects) for (const f of GROUP_ASPECTS[a].fields) patch[f] = model[f] === undefined ? null : structuredCloneSafe(model[f]);
  return patch;
}

/**
 * Operações para salvar o grupo: quem entra e quem sai do grupo, e a configuração do modelo
 * copiada para as telas do grupo (menos o próprio modelo).
 */
export function groupSaveOps({ groupId, memberIds = [], template, screens = [], base }) {
  const members = new Set(memberIds);
  const patch = groupTemplatePatch(template, screens);
  const ops = [];
  for (const s of screens) {
    const had = (s.groupIds || []).includes(groupId);
    const want = members.has(s.id);
    const data = {};
    if (want && !had) data.groupIds = [...(s.groupIds || []), groupId];
    if (!want && had) data.groupIds = (s.groupIds || []).filter((g) => g !== groupId);
    if (want && patch && s.id !== template.screenId) Object.assign(data, patch);
    if (Object.keys(data).length) ops.push({ op: 'update', path: `${base}/screens/${s.id}`, data });
  }
  return ops;
}

/* ---------------- Telas vinculadas ---------------- */

/**
 * Tela vinculada (`linkedTo` = id da tela modelo) segue a modelo para sempre: a cada recompilação dos
 * manifestos, recebe de novo a configuração dela (grupos, grades diretas, layout, sobreposições,
 * tarefas, posição, horário, som, pedidos, ajustes por mídia e mídias liberadas só para a modelo).
 * Configura uma vez, na modelo, e as vinculadas acompanham. Nome, código, pareamento e unidade ficam.
 */

/** Modelo de uma tela vinculada (a raiz, se a modelo também estiver vinculada). null = não vinculada. */
export function linkModelOf(screen, screens = []) {
  let cur = screen;
  const seen = new Set();
  while (cur?.linkedTo && !seen.has(cur.id)) {
    seen.add(cur.id);
    const next = screens.find((s) => s.id === cur.linkedTo);
    if (!next) return null;
    cur = next;
  }
  return cur && cur.id !== screen.id ? cur : null;
}

/** Telas vinculadas a uma modelo (direta ou indiretamente). */
export function linkedFollowers(modelId, screens = []) {
  return screens.filter((s) => s.id !== modelId && linkModelOf(s, screens)?.id === modelId);
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * O que gravar para as vinculadas ficarem iguais às modelos (só o que mudou).
 * `lists` = { schedules, layouts, overlays, deviceTasks } com TODOS os itens (rascunhos também).
 * @returns {{ ops: object[], changed: string[] }}
 */
export function linkSyncPlan({ screens = [], lists = {}, media = null, base }) {
  const byModel = new Map();
  for (const s of screens) {
    const m = s.linkedTo ? linkModelOf(s, screens) : null;
    if (m) byModel.set(m.id, [...(byModel.get(m.id) || []), s]);
  }
  const ops = [];
  const changed = new Set();
  const work = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, (v || []).map((x) => ({ ...x }))]));
  const workMedia = media ? media.map((x) => ({ ...x })) : null;
  for (const [modelId, followers] of byModel) {
    const model = screens.find((s) => s.id === modelId);
    const plan = cloneManyPlan({ source: model, targets: followers, lists: work, media: workMedia, base });
    for (const t of plan.screens) {
      const cur = screens.find((s) => s.id === t.id);
      const diff = Object.fromEntries(Object.entries(t.data).filter(([k, v]) => !same(cur[k], v)));
      if (Object.keys(diff).length) { ops.push({ op: 'update', path: `${base}/screens/${t.id}`, data: diff }); changed.add(t.id); }
    }
    for (const op of plan.ops) {
      ops.push(op);
      const [col, id] = op.path.slice(base.length + 1).split('/');
      const arr = col === 'media' ? workMedia : work[col];
      const it = arr?.find((x) => x.id === id);
      if (it) Object.assign(it, op.data);
      followers.forEach((f) => changed.add(f.id));
    }
  }
  return { ops, changed: [...changed] };
}
