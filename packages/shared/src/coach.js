/**
 * ACOMPANHAMENTO DA VERA nos primeiros acessos.
 *
 * Nas 10 primeiras entradas de cada pessoa numa empresa, a Vera abre sozinha e ensina o cadastro
 * fazendo junto: mídias (anexadas no chat), blocos (playlists) e grades (programação), até as telas
 * passarem a programação. Para quando a pessoa diz que não precisa mais, quando tudo fica pronto ou
 * depois da 10ª entrada. Fica em users/{uid}.vera[empresa] = { logins, dismissed, doneAt, lastAt }.
 */

import { companyProfile, businessProfile } from './perfil.js';

export const VERA_COACH_LOGINS = 10;

/** Estado guardado (tolera documento antigo ou vazio). */
export function normalizeCoach(x) {
  const c = x || {};
  return {
    logins: Math.max(0, Math.round(Number(c.logins) || 0)),
    dismissed: !!c.dismissed,
    doneAt: Number(c.doneAt) || null,
    lastAt: Number(c.lastAt) || null,
  };
}

/** Mais uma entrada (uma por sessão do navegador). */
export const countLogin = (state, now = Date.now()) => {
  const c = normalizeCoach(state);
  return { ...c, logins: c.logins + 1, lastAt: now };
};

const isContent = (m) => m && (m.type !== 'app' || m.app?.kind === 'studio');
const reaches = (sc, s) => (sc.screenIds || []).includes(s.id) || (sc.groupIds || []).some((g) => (s.groupIds || []).includes(g));

/**
 * Os passos do cadastro, lidos dos dados em tempo real. Cada passo ensina o que é, onde fica no
 * painel e o pedido que começa a conversa com a Vera.
 */
export function coachSteps({ media = [], playlists = [], schedules = [], screens = [], company } = {}) {
  const content = media.filter(isContent);
  const filled = playlists.filter((p) => (p.items || []).length);
  const published = schedules.filter((x) => x.status === 'published' && ((x.slots || []).length || x.fallbackPlaylistId));
  const inBlock = new Set(playlists.flatMap((p) => (p.items || []).map((i) => i.mediaId)));
  const loose = content.filter((m) => !inBlock.has(m.id)).length;
  const bare = screens.filter((s) => !published.some((x) => reaches(x, s))).length;
  // Com a empresa informada, o primeiro passo é contar o tipo do negócio (monta o kit do ramo).
  const seg = company === undefined ? undefined : companyProfile(company);
  const perfil = seg === undefined ? [] : [{
    id: 'perfil', icon: 'building', title: 'Contar qual é o seu negócio', done: !!seg, path: '/empresa?aba=perfil', page: 'Empresa › Perfil do negócio',
    text: seg
      ? `Perfil: ${businessProfile(seg).label}.`
      : 'Me diga o tipo do seu negócio (padaria, clínica, academia...) e eu já deixo os blocos com nome, uma grade com os horários típicos e um letreiro sugerido.',
    prompt: 'Quero configurar o perfil do meu negócio.',
  }];
  return [
    ...perfil,
    {
      id: 'midias', icon: 'image', title: 'Cadastrar as mídias', done: content.length > 0, path: '/midias', page: 'Mídias',
      text: 'Mídia é cada imagem ou vídeo que passa na TV. Anexe aqui no chat pelo clipe (ou arraste os arquivos): eu envio, pergunto para que serve, o tempo na tela, a validade e as observações, e cadastro do seu jeito.',
      prompt: 'Quero cadastrar as minhas mídias. Me ensina como funciona?',
    },
    {
      id: 'blocos', icon: 'playlist', title: 'Montar os blocos', done: filled.length > 0, path: '/playlists', page: 'Playlists',
      text: 'Bloco (playlist) é a sequência de mídias que a TV repete, como "Café da manhã", "Almoço" ou "Institucional". Eu pergunto quais blocos você precisa e monto com as suas mídias.',
      prompt: 'Me ajuda a montar os blocos com as minhas mídias?',
    },
    {
      id: 'grades', icon: 'calendar', title: 'Montar a grade', done: published.length > 0, path: '/programacao', page: 'Programação',
      text: 'A grade diz qual bloco passa em cada dia e horário, e em quais telas. Publicada, as TVs passam a seguir sozinhas.',
      prompt: 'Me ajuda a montar a grade das minhas telas?',
    },
    {
      id: 'conferir', icon: 'check', title: 'Conferir o que falta', done: content.length > 0 && filled.length > 0 && published.length > 0 && !loose && (!screens.length || !bare),
      path: '/telas', page: 'Telas',
      text: loose || bare
        ? `Falta pouco: ${[loose ? `${loose} mídia(s) fora de bloco` : '', bare ? `${bare} tela(s) sem grade` : ''].filter(Boolean).join(' e ')}. Eu mostro e resolvo com você.`
        : 'Eu confiro se toda mídia está num bloco e se toda tela tem grade publicada.',
      prompt: 'O que falta no meu cadastro?',
    },
  ];
}

/** A Vera acompanha esta pessoa agora? */
export function coachActive(state, steps) {
  const c = normalizeCoach(state);
  if (c.dismissed || c.doneAt) return false;
  if (c.logins < 1 || c.logins > VERA_COACH_LOGINS) return false;
  return !steps.every((x) => x.done);
}

/** Próximo passo a fazer (o primeiro não feito). */
export const coachNext = (steps) => steps.find((x) => !x.done) || null;

/** Mensagem com que a Vera abre o acompanhamento (sem gastar IA). */
export function coachGreeting({ first = '', login = 1, steps = [] }) {
  const next = coachNext(steps);
  const done = steps.filter((x) => x.done).length;
  const hi = first ? `Oi, ${first}!` : 'Oi!';
  if (login <= 1 && !done) {
    return `${hi} Eu sou a Vera e vou te acompanhar nos primeiros acessos até as suas TVs passarem a programação. São ${steps.length} passos: mídias, blocos, grade e uma conferida no fim. ${next ? `Vamos começar? ${next.text}` : ''}`.trim();
  }
  if (!next) return `${hi} Está tudo cadastrado: as telas têm grade e as mídias estão nos blocos. Se quiser mudar algo, é só pedir.`;
  return `${hi} Continuando de onde paramos: ${done} de ${steps.length} passos prontos. Agora: ${next.title.toLowerCase()}. ${next.text}`;
}
