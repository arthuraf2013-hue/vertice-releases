// Academia: séries de vídeos tutoriais por módulo do Vértice. A Vetta cadastra os vídeos (YouTube) no console;
// o cliente assiste no painel. Tudo em `platform/academy`. Contas sem rede, testadas em academy.test.js.
import { youtubeId } from './apps.js';

export const ACADEMY_LIMITS = { series: 20, lessons: 40, title: 80 };

/** Séries que já vêm no painel (sem vídeo ainda: a Vetta cola os links em Console › Academia). */
export const DEFAULT_SERIES = [
  { id: 'telas', icon: 'screen', title: 'Telas e dispositivos', lessons: ['Adicionar e parear uma TV', 'Status e alertas de tela fora do ar', 'Girar, horário de funcionamento e ver como na tela', 'Zonas e barra inferior'] },
  { id: 'conteudo', icon: 'playlist', title: 'Conteúdo e programação', lessons: ['Enviar mídias', 'Montar playlists', 'Programação e grades', 'Biblioteca de campanhas do mês'] },
  { id: 'aplicativos', icon: 'apps', title: 'Aplicativos', lessons: ['Escolher e configurar um aplicativo', 'Mural de Recados', 'Chamada de senhas', 'Pesquisa de satisfação com QR Code'] },
  { id: 'comercial', icon: 'megaphone', title: 'Comercial e anunciantes', lessons: ['Funil de anunciantes (CRM)', 'Calculadora de exibições', 'Relatório de exibições do mês'] },
  { id: 'gestao', icon: 'key', title: 'Gestão da conta', lessons: ['Plano, telas e armazenamento', 'Loja e renovação', 'Indique e ganhe'] },
].map((s) => ({ ...s, lessons: s.lessons.map((title, i) => ({ id: `${s.id}-${i + 1}`, title, url: '', published: false })) }));

const slug = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'serie';
let seq = 0;
export const newAcademyId = (base = 'x') => `${slug(base)}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export function normalizeLesson(l = {}, i = 0) {
  return {
    id: String(l.id || newAcademyId(`aula-${i + 1}`)),
    title: String(l.title || '').trim().slice(0, ACADEMY_LIMITS.title),
    url: String(l.url || '').trim().slice(0, 300),
    published: !!l.published,
  };
}

export function normalizeSeries(s = {}, i = 0) {
  return {
    id: String(s.id || newAcademyId(s.title || `serie-${i + 1}`)),
    icon: String(s.icon || 'school'),
    title: String(s.title || '').trim().slice(0, ACADEMY_LIMITS.title),
    lessons: (Array.isArray(s.lessons) ? s.lessons : []).slice(0, ACADEMY_LIMITS.lessons).map(normalizeLesson),
  };
}

/** O que a Vetta cadastrou; sem nada gravado ainda, as séries padrão (sem vídeos). */
export function academySeries(doc) {
  const list = Array.isArray(doc?.series) ? doc.series : null;
  return (list || DEFAULT_SERIES).slice(0, ACADEMY_LIMITS.series).map(normalizeSeries);
}

/** Aula que o cliente pode assistir: publicada e com link de vídeo do YouTube válido. */
export const playable = (l) => !!(l?.published && youtubeId(l.url));

/** Séries do cliente: só as aulas que dá para assistir; série sem nenhuma some. */
export function clientSeries(doc) {
  return academySeries(doc).map((s) => ({ ...s, lessons: s.lessons.filter(playable) })).filter((s) => s.lessons.length);
}

/** Resumo de cada série para a Vetta: quantas aulas, quantas publicadas, quantas têm vídeo. */
export function seriesStats(s) {
  const lessons = s?.lessons || [];
  return { total: lessons.length, published: lessons.filter((l) => l.published).length, withVideo: lessons.filter((l) => youtubeId(l.url)).length, playable: lessons.filter(playable).length };
}

/** Problemas que impedem salvar (lista vazia: pode salvar). */
export function academyProblems(series) {
  const out = [];
  (series || []).forEach((s, i) => {
    if (!String(s.title || '').trim()) out.push(`A série ${i + 1} está sem nome.`);
    (s.lessons || []).forEach((l, j) => {
      const at = `${s.title || `Série ${i + 1}`}, aula ${j + 1}`;
      if (!String(l.title || '').trim()) out.push(`${at}: escreva o título.`);
      if (l.url && !youtubeId(l.url)) out.push(`${at}: o link não é de um vídeo do YouTube.`);
      if (l.published && !youtubeId(l.url)) out.push(`${at}: para publicar, cole o link do vídeo.`);
    });
  });
  return out;
}
