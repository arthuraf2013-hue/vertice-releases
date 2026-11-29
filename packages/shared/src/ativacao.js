/**
 * Caminho da mídia até a TV e o plano de ativação do cliente.
 *
 * No Vértice a mídia passa numa TV quando está num BLOCO (playlist) que uma GRADE PUBLICADA usa,
 * e a grade vale para a tela (direto pela tela ou por um grupo de telas; o grupo é opcional).
 */
import { schedulesForScreen } from './manifest.js';
import { companyProfile } from './perfil.js';

/** Blocos usados por uma grade (faixas + bloco reserva). */
export const scheduleBlocks = (s) => [...new Set([...(s.slots || []).map((x) => x.playlistId), s.fallbackPlaylistId].filter(Boolean))];

/** Telas escolhidas: as marcadas direto + as dos grupos e unidades marcados (ou todas). */
export function chosenScreens(target = {}, screens = []) {
  if (target.allScreens) return screens;
  const g = new Set(target.groupIds || []);
  const u = new Set(target.unitIds || []);
  const s = new Set(target.screenIds || []);
  return screens.filter((x) => s.has(x.id) || (x.unitId && u.has(x.unitId)) || (x.groupIds || []).some((id) => g.has(id)));
}

/**
 * Para as telas escolhidas: que blocos alcançam cada uma (pelas grades publicadas) e quais telas
 * ainda não têm grade. → { screens, blocks: [{ id, name, reach, grades }], noGrade, otherBlocks }
 */
export function blocksForScreens(target, { screens = [], schedules = [], playlists = [] } = {}) {
  const list = chosenScreens(target, screens);
  const byId = new Map(playlists.map((p) => [p.id, p]));
  const reach = new Map();
  const noGrade = [];
  for (const sc of list) {
    const scheds = schedulesForScreen(sc, schedules);
    if (!scheds.length) { noGrade.push(sc); continue; }
    const seen = new Set();
    for (const g of scheds) {
      for (const pid of scheduleBlocks(g)) {
        if (!byId.has(pid)) continue;
        const r = reach.get(pid) || { screens: new Set(), grades: new Set() };
        if (!seen.has(pid)) { r.screens.add(sc.id); seen.add(pid); }
        r.grades.add(g.name || 'Grade');
        reach.set(pid, r);
      }
    }
  }
  const blocks = [...reach.entries()]
    .map(([id, r]) => ({ id, name: byId.get(id).name, reach: r.screens.size, grades: [...r.grades] }))
    .sort((a, b) => b.reach - a.reach || a.name.localeCompare(b.name));
  const used = new Set(schedules.filter((s) => s.status === 'published').flatMap(scheduleBlocks));
  const otherBlocks = playlists.filter((p) => !reach.has(p.id)).map((p) => ({ id: p.id, name: p.name, inGrade: used.has(p.id) }));
  return { screens: list, blocks, noGrade, otherBlocks };
}

/** Telas onde uma mídia passa hoje (bloco numa grade publicada que vale para a tela). */
export function mediaScreens(mediaId, { screens = [], schedules = [], playlists = [] } = {}) {
  const inBlocks = new Set(playlists.filter((p) => (p.items || []).some((i) => i.mediaId === mediaId)).map((p) => p.id));
  if (!inBlocks.size) return [];
  return screens.filter((sc) => schedulesForScreen(sc, schedules).some((g) => scheduleBlocks(g).some((pid) => inBlocks.has(pid))));
}

/**
 * Muda os blocos das mídias: marcadas entram (no fim), desmarcadas saem. Só devolve os blocos que
 * mudaram: [{ id, items }].
 */
export function applyMediaBlocks(mediaIds, checkedIds, playlists = []) {
  const ids = new Set(mediaIds);
  const on = new Set(checkedIds);
  const out = [];
  for (const p of playlists) {
    const items = p.items || [];
    const has = (mid) => items.some((i) => i.mediaId === mid);
    let next = items;
    if (on.has(p.id)) {
      const add = mediaIds.filter((mid) => !has(mid));
      if (add.length) next = [...items, ...add.map((mediaId) => ({ mediaId, durationSec: null, validFrom: null, validTo: null }))];
    } else if (items.some((i) => ids.has(i.mediaId))) {
      next = items.filter((i) => !ids.has(i.mediaId));
    }
    if (next !== items) out.push({ id: p.id, items: next });
  }
  return out;
}

/* ---------------- Plano de ativação ---------------- */

const DAY = 24 * 60 * 60 * 1000;
const ms = (t) => (t?.toMillis ? t.toMillis() : typeof t === 'number' ? t : t ? Date.parse(t) : 0);

/**
 * O que falta para a conta ficar 100%, por frente. Cada passo: { id, title, detail, done, path, tour }.
 * tour = tutorial da Vera na tela, quando existe.
 */
export function activationPlan({ company = {}, screens = [], media = [], playlists = [], schedules = [], overlays = [], now = Date.now() } = {}) {
  const published = schedules.filter((s) => s.status === 'published');
  const withGrade = screens.filter((s) => schedulesForScreen(s, schedules).length);
  const online = screens.filter((s) => now - ms(s.lastSeen) < DAY);
  const blocksWithMedia = playlists.filter((p) => (p.items || []).length);
  const content = media.filter((m) => !m.trashed);
  const orphan = content.filter((m) => !mediaScreens(m.id, { screens, schedules, playlists }).length);
  const alerts = company.alerts || {};
  const hasAlert = alerts.enabled !== false && !!((alerts.emails || []).length || (alerts.whatsapps || []).length);
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const modules = [
    {
      id: 'telas', title: 'Telas',
      steps: [
        { id: 'parear', title: 'Parear a primeira tela', done: screens.length > 0, detail: screens.length ? n(screens.length, 'tela pareada', 'telas pareadas') : 'Instale o player na TV e digite o código em Telas › Parear tela.', path: screens.length ? '/telas' : '/downloads' },
        { id: 'no-ar', title: 'Ter uma tela no ar nas últimas 24 horas', done: online.length > 0, detail: screens.length ? `${online.length} de ${screens.length} em contato nas últimas 24 h` : 'Depois de parear.', path: '/telas' },
        { id: 'horario', title: 'Informar o horário de funcionamento', done: !!company.hours?.enabled, detail: company.hours?.enabled ? `${company.hours.open}–${company.hours.close}` : 'Para escurecer fora do expediente e não avisar queda de madrugada.', path: '/empresa?aba=horario' },
      ],
    },
    {
      id: 'conteudo', title: 'Conteúdo',
      steps: [
        { id: 'perfil', title: 'Contar qual é o seu negócio', done: !!companyProfile(company), detail: 'Monta blocos e grade do seu ramo.', path: '/empresa?aba=perfil', tour: 'perfil' },
        { id: 'midias', title: 'Enviar as mídias', done: content.length > 0, detail: content.length ? n(content.length, 'mídia na biblioteca', 'mídias na biblioteca') : 'Fotos, vídeos e PDFs.', path: '/midias', tour: 'midias' },
        { id: 'blocos', title: 'Colocar as mídias nos blocos', done: blocksWithMedia.length > 0, detail: playlists.length ? `${blocksWithMedia.length} de ${playlists.length} blocos com mídia` : 'Bloco é a sequência que a TV repete.', path: '/playlists', tour: 'blocos' },
        { id: 'grade', title: 'Ligar uma grade às telas', done: screens.length > 0 && withGrade.length === screens.length, detail: screens.length ? `${withGrade.length} de ${screens.length} telas com grade publicada` : 'Depois de parear.', path: '/programacao', tour: 'grades' },
        { id: 'chegar', title: 'Fazer toda mídia chegar a uma tela', done: content.length > 0 && orphan.length === 0, detail: orphan.length ? `${n(orphan.length, 'mídia não passa', 'mídias não passam')} em nenhuma tela` : 'Toda mídia está num bloco que passa em alguma tela.', path: '/midias?sem-tela', tour: null },
      ],
    },
    {
      id: 'operacao', title: 'Avisos e destaque',
      steps: [
        { id: 'alertas', title: 'Receber aviso quando uma TV parar', done: hasAlert, detail: hasAlert ? 'Avisos ligados.' : 'Cadastre e-mail ou WhatsApp em Empresa › Alertas.', path: '/empresa?aba=alertas' },
        { id: 'letreiro', title: 'Ligar um letreiro ou a logo por cima', done: overlays.some((o) => o.active !== false), detail: 'Promoção do dia, Wi-Fi ou a sua logo em todas as telas.', path: '/sobreposicao' },
      ],
    },
  ];
  for (const m of modules) {
    m.done = m.steps.filter((s) => s.done).length;
    m.total = m.steps.length;
  }
  const all = modules.flatMap((m) => m.steps.map((s) => ({ ...s, module: m.title })));
  const done = all.filter((s) => s.done).length;
  return { modules, done, total: all.length, next: all.find((s) => !s.done) || null, complete: done === all.length, published: published.length };
}
