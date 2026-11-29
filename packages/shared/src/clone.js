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
export const CLONE_FIELDS = ['groupIds', 'display', 'orientation', 'orderBoard', 'ambientMediaId', 'ambientVolume', 'mediaOverrides', 'hoursMode', 'hours', 'stayFront'];

/** Coleções da empresa que apontam telas pelo id: coleção → rótulo. */
export const CLONE_LISTS = {
  schedules: 'grades',
  layouts: 'layouts',
  overlays: 'sobreposições',
  deviceTasks: 'tarefas agendadas',
};

/**
 * Plano da cópia (não grava nada).
 * @param {{ source: object, target: object, lists: Record<string, object[]>, base: string, withUnit?: boolean }} p
 * @returns {{ screen: object, ops: {op:'update', path:string, data:object}[], counts: Record<string, number> }}
 */
export function clonePlan({ source, target, lists = {}, base, withUnit = false }) {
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
  return { screen, ops, counts };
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
  som: { label: 'Som ambiente', short: 'som ambiente', fields: ['ambientMediaId', 'ambientVolume'] },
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
