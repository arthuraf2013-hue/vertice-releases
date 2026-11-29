/**
 * TUTORIAL DA VERA NA TELA: um plano acima do painel, que escurece o resto e destaca onde clicar,
 * com a Vera explicando cada passo. Os alvos são elementos com data-guide="..." no painel.
 *
 * advance: 'click' = o passo avança quando a pessoa clica no destaque (o botão "Já fiz" também vale);
 *          'next'  = só explica, a pessoa segue em "Próximo".
 */
import { businessProfile, profileExamples } from './perfil.js';

export const TOUR_IDS = ['perfil', 'midias', 'blocos', 'grades', 'conferir'];

export const TOUR_TITLES = {
  perfil: 'Contar qual é o seu negócio',
  midias: 'Cadastrar as mídias',
  blocos: 'Montar os blocos',
  grades: 'Montar a grade',
  conferir: 'Conferir antes de ir para a loja',
};

/**
 * Passos de um tutorial. ctx = { segment, has: { media, playlists, schedules } } deixa o texto
 * com exemplos do ramo e escolhe o botão certo (editar o que existe ou criar).
 */
export function tourSteps(id, { segment = null, has = {} } = {}) {
  const ex = (step) => (segment ? ` ${profileExamples(segment, step)}` : '');
  const p = segment ? businessProfile(segment) : null;
  switch (id) {
    case 'perfil':
      return [
        { path: '/empresa?aba=perfil', target: 'profile-pick', title: 'Qual é o seu negócio?', text: 'Escolha o tipo do seu negócio. Com ele eu já deixo os blocos com nome, uma grade com os horários típicos e um letreiro sugerido.', advance: 'next' },
        { path: '/empresa?aba=perfil', target: 'profile-preview', title: 'O que eu vou montar', text: 'Esses são os blocos e os horários do seu ramo. Nada vai para as TVs agora: a grade fica em rascunho até você colocar as mídias e publicar.', advance: 'next' },
        { path: '/empresa?aba=perfil', target: 'profile-apply', title: 'Monte o kit', text: 'Clique em "Montar o kit". Depois eu te mostro onde colocar as fotos e os vídeos.', advance: 'click' },
      ];
    case 'midias':
      return [
        { path: '/midias', target: 'media-upload', title: 'Envie as suas mídias', text: `Clique aqui e escolha fotos, vídeos ou PDF (do computador ou do celular).${ex('midias')} Pode mandar vários de uma vez.`, advance: 'click' },
        ...(has.media ? [{ path: '/midias', target: 'media-grid', title: 'Ajuste cada mídia', text: 'Clique numa mídia para dizer quanto tempo ela fica na tela, até quando vale e as observações. Marque várias para ajustar juntas.', advance: 'next' }] : []),
      ];
    case 'blocos':
      return [
        has.playlists
          ? { path: '/playlists', target: 'playlist-edit', title: 'Abra um bloco', text: `${p ? 'Os blocos do seu negócio já estão aqui. ' : ''}Clique em "Editar" para colocar as mídias neste bloco.${ex('blocos')}`, advance: 'click' }
          : { path: '/playlists', target: 'playlist-new', title: 'Crie um bloco', text: `Bloco é a sequência que a TV repete. Clique em "Nova playlist".${ex('blocos')}`, advance: 'click' },
        { target: 'playlist-add', title: 'Adicione as mídias', text: 'Clique em "Adicionar mídias" para abrir a sua biblioteca.', advance: 'click' },
        { target: 'playlist-pick', title: 'Escolha o que passa', text: 'Clique nas mídias que entram neste bloco. Depois dá para mudar a ordem arrastando.', advance: 'next' },
        { target: 'playlist-save', title: 'Salve o bloco', text: 'Clique em "Salvar playlist". Faça o mesmo com os outros blocos.', advance: 'click' },
      ];
    case 'grades':
      return [
        has.schedules
          ? { path: '/programacao', target: 'schedule-edit', title: 'Abra a grade', text: `${p ? 'A grade sugerida do seu negócio está em rascunho. ' : ''}Clique em "Editar" para conferir os horários.`, advance: 'click' }
          : { path: '/programacao', target: 'schedule-new', title: 'Crie a grade', text: 'A grade diz qual bloco passa em cada horário. Clique em "Nova grade".', advance: 'click' },
        { target: 'schedule-slots', title: 'Faixas de horário', text: `Cada faixa diz qual bloco passa em quais dias e horários.${ex('grades')} Fora das faixas, passa o bloco reserva.`, advance: 'next' },
        { target: 'schedule-targets', title: 'Em quais telas', text: 'Marque as telas (ou os grupos de telas) que seguem esta grade.', advance: 'next' },
        { target: 'schedule-publish', title: 'Publique', text: 'Clique em "Publicar": as TVs passam a seguir a grade sozinhas, em segundos.', advance: 'click' },
      ];
    case 'conferir':
      return [
        { path: '/programacao', target: 'schedule-preview', title: 'Veja como na tela', text: 'Aqui você vê o que cada TV passa agora e em outros horários, sem ir até a loja.', advance: 'next' },
        { path: '/telas', target: 'screens-list', title: 'Suas telas', text: 'Cada tela mostra se está online e o que está passando. Se algo faltar, me pergunte "o que falta no meu cadastro?".', advance: 'next' },
      ];
    default:
      return [];
  }
}

/** Tutorial do passo do acompanhamento (coachSteps) — os ids são os mesmos. */
export const tourForStep = (stepId) => (TOUR_IDS.includes(stepId) ? stepId : null);
