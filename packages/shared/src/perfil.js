/**
 * PERFIL DO NEGÓCIO: o tipo de comércio do cliente vira um kit pronto.
 *
 * - Para o cliente: blocos (playlists) já nomeados com o que colocar em cada um, uma grade em
 *   rascunho com os horários típicos do negócio, um letreiro sugerido e os aplicativos que combinam.
 *   A Vera usa o perfil para dar exemplos do ramo no tutorial.
 * - Para a Vetta e a revenda: o roteiro de venda do ramo (argumentos, perguntas para o cliente e o
 *   que mostrar na demonstração).
 *
 * Fica em companies/{id}.profile = { segment, appliedAt }. As chaves são as mesmas da audiência
 * (VENUE_SEGMENTS), para o perfil também alimentar a estimativa de público.
 */
import { VENUE_SEGMENTS } from './audience.js';

const SEG = [1, 2, 3, 4, 5, 6];
const TODOS = [0, 1, 2, 3, 4, 5, 6];
const UTEIS = [1, 2, 3, 4, 5];

/** Os kits. blocks[].key é usado pelas faixas da grade (dayparts[].block) e pelo bloco reserva. */
export const BUSINESS_PROFILES = {
  publicidade: {
    icon: 'megaphone',
    pitch: [
      'Vende espaço de tela para anunciantes e mostra a prova de exibição de cada campanha.',
      'Monta a grade de cada cliente por horário e por tela, sem refazer nada à mão.',
      'Mídia indoor em várias lojas, com o mesmo painel e o relatório pronto para enviar.',
    ],
    questions: ['Quantas telas e pontos de exibição vocês gerenciam?', 'Quais anunciantes e quantos spots por hora?', 'O cliente recebe relatório de exibição?'],
    blocks: [
      { key: 'campanhas', name: 'Campanhas dos anunciantes', notes: 'Spots pagos dos anunciantes, por cota de exibição.' },
      { key: 'conteudo', name: 'Conteúdo do local', notes: 'Notícias, clima e utilidades que seguram a atenção entre os anúncios.' },
      { key: 'casa', name: 'Institucional', notes: 'Anuncie aqui, contato comercial, redes sociais.' },
    ],
    dayparts: [
      { days: TODOS, start: '08:00', end: '12:00', block: 'campanhas' },
      { days: TODOS, start: '12:00', end: '18:00', block: 'conteudo' },
    ],
    fallback: 'casa',
    ticker: 'Anuncie aqui · Fale com o nosso comercial',
    apps: ['clock', 'weather', 'rss', 'highlight'],
    demo: 'Mostre a grade de campanhas com a notícia do dia entre os anúncios.',
  },
  padaria: {
    icon: 'cake',
    pitch: [
      'Vende o que está saindo do forno agora: pão quentinho e bolo do dia na tela da fila.',
      'Combos por horário (café da manhã, lanche da tarde) sem trocar cartaz.',
      'Encomendas de festa e o WhatsApp da loja aparecem enquanto o cliente espera no caixa.',
    ],
    questions: ['Quais produtos mais vendem de manhã e à tarde?', 'Vocês aceitam encomendas (bolos, salgados para festa)?', 'Têm promoção fixa em algum dia da semana?'],
    blocks: [
      { key: 'cafe', name: 'Café da manhã', notes: 'Pão francês, pão de queijo, café coado, combos de café da manhã.' },
      { key: 'almoco', name: 'Almoço e salgados', notes: 'Salgados, quiches, sanduíches, prato do dia, sucos.' },
      { key: 'tarde', name: 'Lanche da tarde', notes: 'Bolos, doces, café especial, combo do lanche.' },
      { key: 'casa', name: 'Encomendas e institucional', notes: 'Bolos de festa, kits, horário de funcionamento, WhatsApp e redes sociais.' },
    ],
    dayparts: [
      { days: TODOS, start: '06:00', end: '10:30', block: 'cafe' },
      { days: TODOS, start: '10:30', end: '14:30', block: 'almoco' },
      { days: TODOS, start: '14:30', end: '21:00', block: 'tarde' },
    ],
    fallback: 'casa',
    ticker: 'Encomende bolos e salgados para a sua festa · Peça pelo WhatsApp',
    apps: ['clock', 'weather', 'price'],
    demo: 'Mostre o bloco do café da manhã com o preço do pão de queijo e o relógio no canto.',
  },
  restaurante: {
    icon: 'bag',
    pitch: [
      'O prato do dia e a sobremesa aparecem na hora em que o cliente decide o pedido.',
      'Almoço e jantar com cardápios diferentes, trocando sozinhos pelo horário.',
      'Jogo ao vivo ou música na TV, com a promoção por cima (sobreposição).',
    ],
    questions: ['Têm prato do dia ou cardápio que muda por dia?', 'Abrem no almoço, no jantar ou nos dois?', 'Passam jogo ou TV no salão?'],
    blocks: [
      { key: 'almoco', name: 'Almoço', notes: 'Prato do dia, executivos, bebidas, sobremesa.' },
      { key: 'jantar', name: 'Jantar e happy hour', notes: 'Porções, drinks, petiscos, promoção do happy hour.' },
      { key: 'casa', name: 'Institucional', notes: 'Reservas, delivery, eventos, redes sociais, Wi-Fi.' },
    ],
    dayparts: [
      { days: TODOS, start: '11:00', end: '15:30', block: 'almoco' },
      { days: TODOS, start: '17:00', end: '23:59', block: 'jantar' },
    ],
    fallback: 'casa',
    ticker: 'Reservas e delivery pelo WhatsApp · Pergunte pela sobremesa do dia',
    apps: ['clock', 'matches', 'qr'],
    demo: 'Mostre o almoço trocando para o jantar no horário e o QR do cardápio.',
  },
  lanchonete: {
    icon: 'bag',
    pitch: [
      'O combo mais lucrativo em destaque enquanto o cliente está na fila.',
      'Painel de senha: o pedido pronto aparece na TV, sem gritar o nome.',
      'Promoção relâmpago no fim do dia sem imprimir nada.',
    ],
    questions: ['Usam senha ou chamam pelo nome?', 'Qual combo dá mais margem?', 'Fazem delivery próprio?'],
    blocks: [
      { key: 'combos', name: 'Combos e lanches', notes: 'Combos, lanches, porções, bebidas, preços.' },
      { key: 'promo', name: 'Promoções do dia', notes: 'Promoção relâmpago, dia do desconto, leve 2 pague 1.' },
      { key: 'casa', name: 'Institucional', notes: 'Delivery, aplicativo, redes sociais, horário.' },
    ],
    dayparts: [
      { days: TODOS, start: '10:00', end: '17:00', block: 'combos' },
      { days: TODOS, start: '17:00', end: '23:59', block: 'promo' },
    ],
    fallback: 'casa',
    ticker: 'Peça pelo delivery · Siga a gente nas redes',
    apps: ['queue', 'clock', 'price'],
    demo: 'Mostre a chamada de senhas ao lado do combo do dia.',
  },
  mercadinho: {
    icon: 'cart',
    pitch: [
      'Ofertas da semana na entrada e no caixa, atualizadas em minutos.',
      'Tabela de preços de hortifrúti e açougue sempre certa, sem etiqueta de papel.',
      'Fornecedores pagam para aparecer na sua tela (verba de trade).',
    ],
    questions: ['Têm encarte ou oferta semanal?', 'Quais setores trocam preço todo dia (açougue, hortifrúti)?', 'Algum fornecedor já pediu exposição?'],
    blocks: [
      { key: 'ofertas', name: 'Ofertas da semana', notes: 'Encarte da semana, leve mais pague menos, ofertas por dia.' },
      { key: 'setores', name: 'Açougue e hortifrúti', notes: 'Preços do dia, cortes, frutas da estação.' },
      { key: 'casa', name: 'Institucional e parceiros', notes: 'Entrega, cartão da loja, fornecedores parceiros, horário.' },
    ],
    dayparts: [
      { days: TODOS, start: '07:00', end: '12:00', block: 'setores' },
      { days: TODOS, start: '12:00', end: '22:00', block: 'ofertas' },
    ],
    fallback: 'casa',
    ticker: 'Ofertas válidas enquanto durarem os estoques · Entregamos em casa',
    apps: ['price', 'clock', 'weather', 'highlight'],
    demo: 'Mostre a tabela de preços do açougue e o encarte da semana.',
  },
  supermercado: { like: 'mercadinho' },
  farmacia: {
    icon: 'shield',
    pitch: [
      'Cuidados e ofertas de higiene e beleza na fila do caixa.',
      'Campanhas de saúde do mês (vacina, glicemia, pressão) com o serviço da farmácia.',
      'Indústria paga para aparecer: espaço de mídia vendido para laboratórios e marcas.',
    ],
    questions: ['Oferecem serviços (aferir pressão, vacina, teste)?', 'Têm programa de fidelidade ou app?', 'Fazem entrega?'],
    blocks: [
      { key: 'ofertas', name: 'Ofertas de higiene e beleza', notes: 'Dermocosméticos, higiene, ofertas do mês.' },
      { key: 'saude', name: 'Saúde e serviços', notes: 'Campanhas do mês, serviços farmacêuticos, dicas de saúde.' },
      { key: 'casa', name: 'Institucional', notes: 'Entrega, fidelidade, WhatsApp, plantão.' },
    ],
    dayparts: [
      { days: TODOS, start: '07:00', end: '14:00', block: 'saude' },
      { days: TODOS, start: '14:00', end: '23:59', block: 'ofertas' },
    ],
    fallback: 'casa',
    ticker: 'Entregamos em casa · Fale com o farmacêutico pelo WhatsApp',
    apps: ['clock', 'weather', 'air'],
    demo: 'Mostre a campanha de saúde do mês e o índice UV do dia.',
  },
  academia: {
    icon: 'dumbbell',
    pitch: [
      'Grade de aulas e avisos sempre atualizados, sem papel no mural.',
      'Venda de planos, avaliação física e suplementos para quem já está treinando.',
      'Cronômetro de treino e aniversariantes do mês: mais engajamento dos alunos.',
    ],
    questions: ['Têm aulas coletivas com horário fixo?', 'Vendem suplementos ou têm parceiros?', 'Fazem desafio ou campanha de indicação?'],
    blocks: [
      { key: 'aulas', name: 'Aulas e avisos', notes: 'Grade de aulas, recados, horários especiais.' },
      { key: 'vendas', name: 'Planos e parceiros', notes: 'Planos, avaliação física, suplementos, indicação.' },
      { key: 'motiva', name: 'Motivação', notes: 'Frases, resultados de alunos, desafios do mês.' },
    ],
    dayparts: [
      { days: SEG, start: '05:00', end: '12:00', block: 'aulas' },
      { days: SEG, start: '12:00', end: '17:00', block: 'vendas' },
      { days: SEG, start: '17:00', end: '23:00', block: 'aulas' },
    ],
    fallback: 'motiva',
    ticker: 'Indique um amigo e ganhe um mês · Avaliação física com a equipe',
    apps: ['classes', 'timer', 'birthdays'],
    demo: 'Mostre a agenda de aulas e o cronômetro de treino.',
  },
  clinica: {
    icon: 'pulse',
    pitch: [
      'Sala de espera informada: menos ansiedade e menos perguntas na recepção.',
      'Divulga exames, especialidades e procedimentos para quem já é paciente.',
      'Chamada de senha na TV e orientações de preparo de exame.',
    ],
    questions: ['Quais especialidades e exames vocês querem divulgar?', 'Chamam o paciente por senha ou pelo nome?', 'Atendem convênios?'],
    blocks: [
      { key: 'servicos', name: 'Especialidades e exames', notes: 'Especialidades, exames, procedimentos, convênios.' },
      { key: 'saude', name: 'Dicas de saúde', notes: 'Prevenção, campanhas do mês (Outubro Rosa, Novembro Azul), preparo de exames.' },
      { key: 'casa', name: 'Institucional', notes: 'Agendamento online, WhatsApp, equipe, horário.' },
    ],
    dayparts: [
      { days: UTEIS, start: '07:00', end: '12:00', block: 'servicos' },
      { days: UTEIS, start: '12:00', end: '19:00', block: 'saude' },
    ],
    fallback: 'casa',
    ticker: 'Agende pelo WhatsApp · Chegue 15 minutos antes da consulta',
    apps: ['queue', 'clock', 'weather'],
    demo: 'Mostre a chamada de senhas com as dicas de saúde ao lado.',
  },
  salao: {
    icon: 'sparkles',
    pitch: [
      'Serviços e pacotes à vista de quem está na cadeira: mais venda por cliente.',
      'Antes e depois e trabalhos da equipe, como uma vitrine viva.',
      'Produtos para levar para casa com preço na tela.',
    ],
    questions: ['Quais serviços querem vender mais?', 'Vendem produtos (cosméticos, pomadas)?', 'Têm pacote ou assinatura?'],
    blocks: [
      { key: 'servicos', name: 'Serviços e pacotes', notes: 'Cortes, tratamentos, pacotes, preços.' },
      { key: 'vitrine', name: 'Trabalhos da equipe', notes: 'Antes e depois, tendências, equipe.' },
      { key: 'produtos', name: 'Produtos', notes: 'Cosméticos e produtos para levar.' },
    ],
    dayparts: [{ days: SEG, start: '08:00', end: '21:00', block: 'servicos' }],
    fallback: 'vitrine',
    ticker: 'Agende o seu horário pelo WhatsApp · Pergunte pelos pacotes',
    apps: ['clock', 'photowall', 'qr'],
    demo: 'Mostre os trabalhos da equipe e o QR para agendar.',
  },
  loja: {
    icon: 'tag',
    pitch: [
      'Vitrine que muda sozinha: lançamentos de dia e promoção à noite.',
      'Ofertas e formas de pagamento em destaque perto do caixa.',
      'Coleção nova no ar no mesmo dia, sem gráfica.',
    ],
    questions: ['Têm lançamentos ou coleção por estação?', 'A loja tem vitrine para a rua?', 'Parcelam ou têm crediário?'],
    blocks: [
      { key: 'novidades', name: 'Novidades', notes: 'Lançamentos, coleção nova, mais vendidos.' },
      { key: 'ofertas', name: 'Ofertas', notes: 'Promoções, queima de estoque, condições de pagamento.' },
      { key: 'casa', name: 'Institucional', notes: 'Redes sociais, WhatsApp, troca fácil, horário.' },
    ],
    dayparts: [
      { days: SEG, start: '08:00', end: '14:00', block: 'novidades' },
      { days: SEG, start: '14:00', end: '22:00', block: 'ofertas' },
    ],
    fallback: 'casa',
    ticker: 'Parcelamos em até 10x · Siga a loja nas redes',
    apps: ['clock', 'qr', 'weather', 'highlight'],
    demo: 'Mostre a vitrine trocando de novidades para ofertas.',
  },
  shopping: { like: 'loja' },
  igreja: {
    icon: 'book',
    pitch: [
      'Avisos, agenda da semana e aniversariantes sem depender do mural.',
      'Culto ao vivo do YouTube na TV do salão ou da recepção.',
      'Campanhas, eventos e contribuição (QR do PIX) para quem chega.',
    ],
    questions: ['Transmitem os cultos no YouTube?', 'Quais eventos e ministérios querem divulgar?', 'Têm contribuição por PIX?'],
    blocks: [
      { key: 'avisos', name: 'Avisos e agenda', notes: 'Agenda da semana, eventos, ministérios.' },
      { key: 'culto', name: 'Antes do culto', notes: 'Boas-vindas, versículo, louvores, aniversariantes.' },
      { key: 'casa', name: 'Institucional', notes: 'Horários dos cultos, contribuição (QR do PIX), redes.' },
    ],
    dayparts: [
      { days: TODOS, start: '07:00', end: '17:00', block: 'avisos' },
      { days: TODOS, start: '17:00', end: '22:00', block: 'culto' },
    ],
    fallback: 'casa',
    ticker: 'Seja bem-vindo! · Contribua pelo PIX no QR da tela',
    apps: ['youtube', 'birthdays', 'agenda'],
    demo: 'Mostre a agenda da semana e o culto ao vivo do YouTube.',
  },
  escola: {
    icon: 'school',
    pitch: [
      'Recados, eventos e cardápio da cantina para alunos e pais.',
      'Aniversariantes e conquistas dos alunos: mais orgulho da escola.',
      'Matrícula e rematrícula divulgadas para quem já está lá dentro.',
    ],
    questions: ['O que mais se comunica hoje no mural?', 'Têm cantina com cardápio?', 'Quando é a campanha de matrícula?'],
    blocks: [
      { key: 'recados', name: 'Recados e eventos', notes: 'Recados, calendário, provas, eventos.' },
      { key: 'alunos', name: 'Alunos em destaque', notes: 'Aniversariantes, conquistas, fotos de eventos.' },
      { key: 'casa', name: 'Matrícula e institucional', notes: 'Matrícula, cursos, contatos.' },
    ],
    dayparts: [
      { days: UTEIS, start: '06:30', end: '12:30', block: 'recados' },
      { days: UTEIS, start: '12:30', end: '19:00', block: 'alunos' },
    ],
    fallback: 'casa',
    ticker: 'Matrículas abertas · Acompanhe os recados no app da escola',
    apps: ['birthdays', 'agenda', 'weather'],
    demo: 'Mostre os aniversariantes do mês e a agenda de eventos.',
  },
  escritorio: {
    icon: 'building',
    pitch: [
      'Comunicação interna que todo mundo vê: metas, avisos e conquistas.',
      'Indicadores e painel do Power BI na TV do time.',
      'Boas-vindas a visitantes e aniversariantes do mês.',
    ],
    questions: ['Quais indicadores o time acompanha?', 'Usam Power BI ou planilhas?', 'Recebem clientes ou visitantes?'],
    blocks: [
      { key: 'avisos', name: 'Avisos internos', notes: 'Comunicados, segurança, benefícios, RH.' },
      { key: 'resultados', name: 'Metas e resultados', notes: 'Indicadores, metas, conquistas do time.' },
      { key: 'pessoas', name: 'Pessoas', notes: 'Aniversariantes, novos colegas, reconhecimento.' },
    ],
    dayparts: [
      { days: UTEIS, start: '07:00', end: '12:00', block: 'avisos' },
      { days: UTEIS, start: '12:00', end: '19:00', block: 'resultados' },
    ],
    fallback: 'pessoas',
    ticker: 'Bem-vindo! · Wi-Fi para visitantes na recepção',
    apps: ['powerbi', 'birthdays', 'room', 'highlight', 'safety'],
    demo: 'Mostre o painel de indicadores e os aniversariantes.',
  },
  posto: {
    icon: 'bolt',
    pitch: [
      'Conveniência vendendo mais: combos de café e lanche para quem abastece.',
      'Serviços (troca de óleo, lavagem) divulgados na pista.',
      'Espaço de mídia vendido para marcas de bebida e lubrificante.',
    ],
    questions: ['Têm conveniência com lanche e café?', 'Oferecem troca de óleo ou lavagem?', 'Alguma marca patrocina o posto?'],
    blocks: [
      { key: 'conveniencia', name: 'Conveniência', notes: 'Café, lanches, bebidas geladas, combos.' },
      { key: 'servicos', name: 'Serviços do posto', notes: 'Troca de óleo, lavagem, calibragem, cartão fidelidade.' },
      { key: 'casa', name: 'Institucional e parceiros', notes: 'Marcas parceiras, horário, pagamento.' },
    ],
    dayparts: [
      { days: TODOS, start: '05:00', end: '11:00', block: 'conveniencia' },
      { days: TODOS, start: '11:00', end: '23:59', block: 'servicos' },
    ],
    fallback: 'casa',
    ticker: 'Troca de óleo com hora marcada · Café fresquinho na conveniência',
    apps: ['clock', 'weather', 'price', 'safety', 'highlight'],
    demo: 'Mostre o combo da conveniência e a tabela de preços.',
  },
  hotel: {
    icon: 'door',
    pitch: [
      'Recepção que informa: café da manhã, passeios, check-out e Wi-Fi.',
      'Vende passeios, restaurante e serviços extras para o hóspede.',
      'Clima e câmbio para turistas, sempre atualizados.',
    ],
    questions: ['Têm restaurante ou serviços extras?', 'Recebem turistas estrangeiros?', 'Fazem parceria com passeios?'],
    blocks: [
      { key: 'hospede', name: 'Informações ao hóspede', notes: 'Café da manhã, check-out, Wi-Fi, regras.' },
      { key: 'vendas', name: 'Passeios e serviços', notes: 'Passeios, restaurante, transfer, spa.' },
      { key: 'casa', name: 'Institucional', notes: 'Fotos do hotel, avaliações, redes sociais.' },
    ],
    dayparts: [
      { days: TODOS, start: '06:00', end: '11:00', block: 'hospede' },
      { days: TODOS, start: '11:00', end: '23:00', block: 'vendas' },
    ],
    fallback: 'casa',
    ticker: 'Wi-Fi: peça a senha na recepção · Café da manhã das 6h às 10h',
    apps: ['weather', 'currency', 'worldclock', 'highlight'],
    demo: 'Mostre o clima, o câmbio e os passeios do dia.',
  },
  outro: {
    icon: 'building',
    pitch: [
      'Sua comunicação no ponto de venda trocando sozinha por horário.',
      'Promoções e avisos no ar em minutos, sem gráfica.',
      'Tudo controlado do celular, para uma ou muitas telas.',
    ],
    questions: ['O que o cliente precisa saber enquanto está na loja?', 'Têm promoções que mudam com frequência?', 'Quantas telas e onde ficam?'],
    blocks: [
      { key: 'destaques', name: 'Destaques', notes: 'Produtos e serviços principais.' },
      { key: 'ofertas', name: 'Ofertas', notes: 'Promoções e condições especiais.' },
      { key: 'casa', name: 'Institucional', notes: 'Contato, redes sociais, horário.' },
    ],
    dayparts: [
      { days: SEG, start: '08:00', end: '13:00', block: 'destaques' },
      { days: SEG, start: '13:00', end: '20:00', block: 'ofertas' },
    ],
    fallback: 'casa',
    ticker: 'Fale com a gente pelo WhatsApp · Siga nas redes',
    apps: ['clock', 'weather', 'qr'],
    demo: 'Mostre um bloco de destaques trocando para ofertas à tarde.',
  },
};

const resolve = (key) => {
  const p = BUSINESS_PROFILES[key] || BUSINESS_PROFILES.outro;
  return p.like ? BUSINESS_PROFILES[p.like] : p;
};

/** Lista para escolher (rótulo da audiência, na ordem dela). */
export const BUSINESS_PROFILE_OPTIONS = Object.keys(VENUE_SEGMENTS)
  .map((k) => ({ value: k, label: VENUE_SEGMENTS[k].label }))
  .concat(VENUE_SEGMENTS.outro ? [] : [{ value: 'outro', label: 'Outro tipo de negócio' }]);

/** O perfil completo de um tipo (com rótulo), ou o genérico. */
export function businessProfile(segment) {
  const key = BUSINESS_PROFILES[segment] ? segment : 'outro';
  return { key, label: VENUE_SEGMENTS[key]?.label || 'Outro tipo de negócio', ...resolve(key) };
}

/** Perfil guardado na empresa (tolera vazio). */
export function companyProfile(company) {
  const s = company?.profile?.segment;
  return s && (BUSINESS_PROFILES[s] || VENUE_SEGMENTS[s]) ? s : null;
}

const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const toHHMM = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/**
 * Faixas do kit ajustadas ao expediente da empresa (hours = { open: 'HH:MM', close: 'HH:MM' }).
 * Corta o que fica fora do horário e descarta a faixa que some; sem expediente, fica como está.
 */
export function fitDayparts(dayparts, hours) {
  if (!hours?.open || !hours?.close || toMin(hours.close) <= toMin(hours.open)) return dayparts.map((d) => ({ ...d }));
  const o = toMin(hours.open);
  const c = toMin(hours.close);
  return dayparts
    .map((d) => ({ ...d, start: toHHMM(Math.max(o, toMin(d.start))), end: toHHMM(Math.min(c, toMin(d.end))) }))
    .filter((d) => toMin(d.end) - toMin(d.start) >= 30);
}

/**
 * O que o kit cria, sem duplicar o que já existe (blocos com o mesmo nome são reaproveitados).
 * Volta { profile, playlists: [{ key, name, notes, existingId? }], schedule, overlay, apps }.
 * A grade sai em RASCUNHO: só vai para as TVs quando os blocos tiverem mídia e a pessoa publicar.
 */
export function profilePlan(segment, { hours, playlists = [], screens = [] } = {}) {
  const p = businessProfile(segment);
  const byName = new Map(playlists.map((x) => [String(x.name || '').trim().toLowerCase(), x.id]));
  const blocks = p.blocks.map((b) => ({ ...b, existingId: byName.get(b.name.toLowerCase()) || null }));
  const slots = fitDayparts(p.dayparts, hours).map(({ days, start, end, block }) => ({ days, start, end, block }));
  return {
    profile: p,
    playlists: blocks,
    schedule: {
      name: `Grade ${p.label.split(' ')[0].replace(/[^\p{L}]/gu, '').toLowerCase()} (sugerida)`,
      status: 'draft',
      priority: 0,
      slots,
      fallback: p.fallback,
      screenIds: screens.map((s) => s.id),
      groupIds: [],
    },
    overlay: { kind: 'ticker', name: 'Letreiro sugerido', text: p.ticker, active: false },
    apps: p.apps,
  };
}

/** Exemplos do ramo para a Vera citar no tutorial (curto). */
export function profileExamples(segment, step) {
  const p = businessProfile(segment);
  if (step === 'midias') return `Para ${p.label.toLowerCase()}: ${p.blocks.slice(0, 2).map((b) => b.notes.split(',')[0].toLowerCase()).join(', ')}.`;
  if (step === 'blocos') return `Sugestão para o seu ramo: ${p.blocks.map((b) => `"${b.name}"`).join(', ')}.`;
  if (step === 'grades') {
    const d = p.dayparts.map((x) => `${x.start}–${x.end} ${p.blocks.find((b) => b.key === x.block)?.name}`).join('; ');
    return `Horários típicos: ${d}.`;
  }
  return '';
}

/* ---------------- Menu essencial ---------------- */

/** O que todo cliente usa no dia a dia (o resto fica em "Mostrar todos os módulos"). */
export const NAV_ESSENTIAL = ['/', '/telas', '/midias', '/playlists', '/programacao', '/sobreposicao', '/alerta', '/empresa', '/academia'];

/** Módulos que fazem sentido para cada ramo, além do essencial. */
export const NAV_BY_PROFILE = {
  padaria: ['/price', '/aplicativos', '/leituras-qr'],
  restaurante: ['/aplicativos', '/leituras-qr', '/comentarios'],
  lanchonete: ['/senhas', '/price', '/aplicativos'],
  mercadinho: ['/price', '/anunciantes', '/audiencia'],
  supermercado: ['/price', '/anunciantes', '/audiencia', '/mapa'],
  farmacia: ['/anunciantes', '/audiencia', '/price'],
  academia: ['/cronometro', '/aplicativos', '/comentarios'],
  clinica: ['/senhas', '/aplicativos'],
  salao: ['/aplicativos', '/leituras-qr', '/comentarios'],
  publicidade: ['/anunciantes', '/midia-indoor', '/audiencia', '/biblioteca'],
  loja: ['/estudio', '/leituras-qr', '/aplicativos'],
  shopping: ['/anunciantes', '/audiencia', '/midia-indoor', '/mapa'],
  posto: ['/price', '/anunciantes', '/audiencia'],
  escola: ['/aplicativos', '/comentarios', '/tarefas'],
  escritorio: ['/aplicativos', '/layouts', '/tarefas'],
  igreja: ['/aplicativos', '/comentarios'],
  hotel: ['/aplicativos', '/layouts'],
  outro: ['/aplicativos', '/leituras-qr'],
};

/** Caminhos do menu essencial para o ramo (com telas de operação que a empresa já usa). */
export function navEssentials(segment, extra = []) {
  return new Set([...NAV_ESSENTIAL, ...(NAV_BY_PROFILE[segment] || NAV_BY_PROFILE.outro), ...extra]);
}
