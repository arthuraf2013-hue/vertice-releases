/**
 * MODELOS DO ESTÚDIO POR RAMO: peças prontas com o texto, os preços de exemplo e as cores do ramo,
 * em cima dos modelos do Estúdio (oferta, aviso, cardápio, boas-vindas, evento). O cliente troca o
 * texto e o preço e a peça vai para a TV; a TV desenha ao vivo.
 *
 * Cada peça: { key, label, template, fields, block? } — block é a chave do bloco do kit do ramo
 * (perfil.js) onde a peça combina.
 */
import { BUSINESS_PROFILES } from './perfil.js';
import { studioFields } from './studio.js';

const offer = (key, label, badge, product, detail, price, opts = {}) => ({ key, label, template: 'offer', fields: { badge, product, detail, oldPrice: opts.old || '', price, unit: opts.unit || '', footnote: opts.foot || '' }, block: opts.block });
const notice = (key, label, icon, overline, title, text, block) => ({ key, label, template: 'notice', fields: { icon, overline, title, text }, block });
const list = (key, label, overline, title, lines, footnote, block) => ({ key, label, template: 'menu', fields: { overline, title, lines, footnote }, block });
const event = (key, label, overline, title, date, time, place, block) => ({ key, label, template: 'event', fields: { overline, title, date, time, place }, block });

/** Cor de cada ramo no Estúdio (um dos temas dos aplicativos). */
export const STUDIO_THEME_BY_PROFILE = {
  publicidade: 'night', padaria: 'wine', restaurante: 'wine', lanchonete: 'night', mercadinho: 'green', farmacia: 'green', academia: 'night',
  clinica: 'light', salao: 'wine', loja: 'night', igreja: 'brand', escola: 'brand', escritorio: 'brand', posto: 'night', hotel: 'green', outro: 'brand',
};

export const STUDIO_BY_PROFILE = {
  padaria: [
    offer('combo-cafe', 'Combo do café da manhã', 'COMBO DA MANHÃ', 'Café + pão de queijo', 'Café coado na hora', '9,90', { block: 'cafe' }),
    notice('forno', 'Saindo do forno', 'clock', 'SAINDO DO FORNO', 'Pão francês quentinho', 'Fornadas às 6h, 11h e 17h.', 'cafe'),
    list('bolos', 'Bolos do dia', 'HOJE', 'Bolos do dia', 'Bolo de rolo | 38,00\nBolo de macaxeira | 29,90\nBolo de chocolate | 34,90', 'Preço por kg', 'tarde'),
    notice('encomendas', 'Encomendas de festa', 'gift', 'ENCOMENDAS ABERTAS', 'Bolos e salgados para a sua festa', 'Peça com 48 h de antecedência pelo WhatsApp.', 'casa'),
  ],
  restaurante: [
    list('prato-dia', 'Prato do dia', 'HOJE', 'Prato do dia', 'Galinha à cabidela | 32,90\nPeixe ao molho de coco | 36,90\nFeijoada (só sábado) | 39,90', 'Acompanha arroz, feijão e salada', 'almoco'),
    offer('executivo', 'Executivo', 'EXECUTIVO', 'Prato + suco + sobremesa', 'De segunda a sexta, no almoço', '29,90', { block: 'almoco' }),
    offer('happy', 'Happy hour', 'HAPPY HOUR', 'Chope em dobro', 'Das 17h às 20h', '12,90', { block: 'jantar' }),
    notice('reservas', 'Reservas e delivery', 'info', 'RESERVAS', 'Reserve a sua mesa', 'Pelo WhatsApp ou no balcão. Também entregamos.', 'casa'),
  ],
  lanchonete: [
    offer('combo', 'Combo da casa', 'COMBO', 'X-tudo + fritas + refri', 'O mais pedido da casa', '27,90', { old: '32,90', block: 'combos' }),
    list('cardapio', 'Cardápio de lanches', 'LANCHES', 'Os mais pedidos', 'X-burguer | 16,90\nX-salada | 18,90\nX-tudo | 22,90\nCachorro-quente | 12,90', 'Peça no caixa', 'combos'),
    offer('promo-noite', 'Promoção da noite', 'SÓ HOJE', 'Leve 2 lanches, pague 1,5', 'A partir das 19h', '', { block: 'promo' }),
    notice('delivery', 'Delivery', 'info', 'DELIVERY', 'Peça sem sair de casa', 'Pelo WhatsApp ou pelo aplicativo.', 'casa'),
  ],
  mercadinho: [
    offer('oferta-semana', 'Oferta da semana', 'OFERTA DA SEMANA', 'Arroz tipo 1 · 5 kg', 'Limite de 3 por cliente', '24,90', { old: '29,90', block: 'ofertas' }),
    list('acougue', 'Tabela do açougue', 'AÇOUGUE', 'Preços de hoje', 'Picanha | 69,90\nAlcatra | 44,90\nFrango inteiro | 12,90\nLinguiça toscana | 21,90', 'Preço por kg', 'setores'),
    list('hortifruti', 'Hortifrúti', 'HORTIFRÚTI', 'Fresquinho hoje', 'Banana prata | 5,99\nTomate | 7,49\nBatata | 4,99\nMamão formosa | 4,49', 'Preço por kg', 'setores'),
    notice('entrega', 'Entrega em casa', 'info', 'ENTREGAMOS', 'Compras acima de R$ 100', 'Entrega grátis no bairro. Peça pelo WhatsApp.', 'casa'),
  ],
  farmacia: [
    offer('dermo', 'Oferta de dermocosmético', 'OFERTA DO MÊS', 'Protetor solar FPS 50', '200 ml', '59,90', { old: '74,90', block: 'ofertas' }),
    notice('campanha', 'Campanha de saúde', 'heart', 'NOVEMBRO AZUL', 'Cuide da sua saúde', 'Converse com o farmacêutico sobre prevenção.', 'saude'),
    list('servicos', 'Serviços farmacêuticos', 'SERVIÇOS', 'Faça aqui', 'Aferição de pressão | grátis\nTeste de glicemia | 10,00\nAplicação de injetáveis | 15,00', 'Fale no balcão', 'saude'),
    notice('entrega', 'Entrega e plantão', 'clock', 'ENTREGAMOS', 'Peça pelo WhatsApp', 'Entrega em até 1 hora no bairro.', 'casa'),
  ],
  academia: [
    list('aulas', 'Grade de aulas', 'AULAS DE HOJE', 'Grade de aulas', 'Spinning | 07h\nFuncional | 08h\nPilates | 18h\nZumba | 19h', 'Chegue 5 min antes', 'aulas'),
    offer('plano', 'Plano anual', 'PLANO ANUAL', 'Treine o ano todo', 'Sem taxa de matrícula', '89,90', { unit: 'mês', old: '119,90', block: 'vendas' }),
    event('desafio', 'Desafio do mês', 'DESAFIO', 'Desafio 30 dias', 'Começa dia 1º', 'Todos os horários', 'Inscreva-se na recepção', 'motiva'),
    notice('avaliacao', 'Avaliação física', 'star', 'AVALIAÇÃO', 'Avaliação física grátis', 'Agende com a equipe na recepção.', 'vendas'),
  ],
  clinica: [
    list('especialidades', 'Especialidades', 'ATENDEMOS', 'Especialidades', 'Clínica geral | \nCardiologia | \nDermatologia | \nPediatria | ', 'Agende pelo WhatsApp', 'servicos'),
    notice('campanha', 'Campanha do mês', 'heart', 'NOVEMBRO AZUL', 'Prevenção salva vidas', 'Homens acima de 50: converse com o seu médico.', 'saude'),
    notice('preparo', 'Preparo de exame', 'info', 'PREPARO DE EXAME', 'Exame de sangue em jejum', 'Jejum de 8 a 12 horas. Água pode.', 'saude'),
    notice('chegada', 'Chegue antes', 'clock', 'LEMBRETE', 'Chegue 15 minutos antes', 'Traga documento com foto e a carteirinha do convênio.', 'casa'),
  ],
  salao: [
    list('servicos', 'Serviços e preços', 'SERVIÇOS', 'Nossos serviços', 'Corte feminino | 70,00\nEscova | 45,00\nManicure | 30,00\nBarba | 35,00', 'Agende o seu horário', 'servicos'),
    offer('pacote', 'Pacote do mês', 'PACOTE', 'Corte + escova + hidratação', 'Só neste mês', '119,90', { old: '150,00', block: 'servicos' }),
    offer('produto', 'Produto para levar', 'PARA CASA', 'Máscara de hidratação', '250 g', '49,90', { block: 'produtos' }),
    notice('agenda', 'Agende pelo WhatsApp', 'clock', 'AGENDE', 'Garanta o seu horário', 'Pelo WhatsApp ou na recepção.', 'vitrine'),
  ],
  loja: [
    offer('lancamento', 'Lançamento', 'NOVIDADE', 'Coleção verão', 'Chegou na loja', '', { block: 'novidades' }),
    offer('liquida', 'Liquidação', 'LIQUIDAÇÃO', 'Peças selecionadas', 'Enquanto durar o estoque', '', { block: 'ofertas' }),
    notice('pagamento', 'Formas de pagamento', 'info', 'PAGAMENTO', 'Parcelamos em até 10x', 'Sem juros no cartão. Pix com 5% de desconto.', 'ofertas'),
    notice('troca', 'Troca fácil', 'star', 'TROCA FÁCIL', 'Trocou de ideia?', 'Troca em até 30 dias com a etiqueta.', 'casa'),
  ],
  igreja: [
    list('agenda', 'Agenda da semana', 'ESTA SEMANA', 'Agenda', 'Domingo · Culto | 18h\nQuarta · Oração | 19h30\nSábado · Jovens | 19h', 'Todos são bem-vindos', 'avisos'),
    event('evento', 'Evento especial', 'EVENTO', 'Conferência de família', '6 e 7 de dezembro', '19h', 'No templo', 'avisos'),
    notice('versiculo', 'Versículo do dia', 'star', 'VERSÍCULO', 'Tudo posso naquele que me fortalece', 'Filipenses 4:13', 'culto'),
    notice('contribua', 'Contribuição', 'heart', 'CONTRIBUA', 'Dízimos e ofertas', 'Pelo Pix no QR da tela ou na secretaria.', 'casa'),
  ],
  escola: [
    notice('recado', 'Recado do dia', 'info', 'RECADO', 'Reunião de pais', 'Sexta, às 18h, no auditório.', 'recados'),
    list('calendario', 'Calendário', 'PRÓXIMAS DATAS', 'Calendário', 'Provas bimestrais | 02/12\nFeira de ciências | 09/12\nFérias | 19/12', 'Fique atento', 'recados'),
    notice('cantina', 'Cardápio da cantina', 'clock', 'CANTINA', 'Hoje tem suco natural', 'Lanche saudável a partir das 9h.', 'alunos'),
    offer('matricula', 'Matrícula aberta', 'MATRÍCULAS', 'Rematrícula 2027', 'Garanta a vaga com desconto', '', { block: 'casa' }),
  ],
  publicidade: [
    offer('anuncie', 'Anuncie aqui', 'ANUNCIE', 'Sua marca nesta tela', 'Fale com o nosso comercial', '', { block: 'casa' }),
    notice('cota', 'Cota de exibição', 'star', 'MÍDIA INDOOR', 'Alcance quem passa por aqui todos os dias', 'Pacotes por tela, por horário e por região.', 'campanhas'),
    list('planos', 'Pacotes de mídia', 'PACOTES', 'Escolha o seu pacote', 'Básico | 1 tela\nLoja | 5 telas\nRede | 20 telas', 'Peça a tabela completa', 'casa'),
  ],
  escritorio: [
    notice('comunicado', 'Comunicado', 'info', 'COMUNICADO', 'Nova política de home office', 'Detalhes no e-mail do RH.', 'avisos'),
    list('metas', 'Metas do mês', 'METAS', 'Resultado do mês', 'Vendas | 92%\nSatisfação | 4,8\nChamados no prazo | 97%', 'Atualizado toda segunda', 'resultados'),
    notice('seguranca', 'Segurança', 'alert', 'SEGURANÇA', 'Use o crachá', 'Visitantes sempre acompanhados.', 'avisos'),
    event('confra', 'Confraternização', 'CONFRATERNIZAÇÃO', 'Festa de fim de ano', '18 de dezembro', '19h', 'Salão de eventos', 'pessoas'),
  ],
  posto: [
    offer('combo', 'Combo da conveniência', 'COMBO', 'Café + pão de queijo', 'Para a estrada', '8,90', { block: 'conveniencia' }),
    list('servicos', 'Serviços do posto', 'SERVIÇOS', 'Cuide do seu carro', 'Troca de óleo | a partir de 99,00\nLavagem simples | 35,00\nCalibragem | grátis', 'Fale com o frentista', 'servicos'),
    offer('oleo', 'Troca de óleo', 'PROMOÇÃO', 'Troca de óleo + filtro', 'Com hora marcada', '149,90', { old: '179,90', block: 'servicos' }),
    notice('fidelidade', 'Cartão fidelidade', 'star', 'FIDELIDADE', 'Abasteça e ganhe', 'A cada 10 abastecimentos, uma lavagem grátis.', 'casa'),
  ],
  hotel: [
    notice('cafe', 'Café da manhã', 'clock', 'CAFÉ DA MANHÃ', 'Das 6h às 10h', 'No restaurante, térreo.', 'hospede'),
    list('passeios', 'Passeios', 'PASSEIOS', 'Conheça a cidade', 'Praia de Porto de Galinhas | 120,00\nCity tour Recife e Olinda | 90,00\nCatamarã | 150,00', 'Reserve na recepção', 'vendas'),
    notice('wifi', 'Wi-Fi', 'info', 'WI-FI', 'Rede: Hotel-Hospedes', 'Peça a senha na recepção.', 'hospede'),
    notice('checkout', 'Check-out', 'clock', 'CHECK-OUT', 'Até as 12h', 'Precisa de mais tempo? Fale com a recepção.', 'hospede'),
  ],
  outro: [
    offer('destaque', 'Produto em destaque', 'DESTAQUE', 'Seu produto aqui', 'Uma frase que vende', '99,90', { block: 'destaques' }),
    offer('oferta', 'Oferta', 'OFERTA', 'Promoção da semana', 'Válida até domingo', '49,90', { old: '69,90', block: 'ofertas' }),
    notice('aviso', 'Aviso', 'info', 'AVISO', 'Novo horário', 'Segunda a sábado, das 8h às 18h.', 'casa'),
    notice('contato', 'Contato', 'heart', 'FALE COM A GENTE', 'WhatsApp e redes sociais', 'Siga e acompanhe as novidades.', 'casa'),
  ],
};

const resolveKey = (segment) => {
  const p = BUSINESS_PROFILES[segment];
  if (!p) return 'outro';
  return p.like || segment;
};

/**
 * Peças prontas do ramo (com boas-vindas no nome da empresa no fim), já com os campos completos do
 * modelo e o tema do ramo.
 */
export function studioPresets(segment, { companyName = '' } = {}) {
  const k = STUDIO_BY_PROFILE[resolveKey(segment)] ? resolveKey(segment) : 'outro';
  const theme = STUDIO_THEME_BY_PROFILE[k] || 'brand';
  const welcome = { key: 'boas-vindas', label: 'Boas-vindas', template: 'welcome', fields: { overline: 'SEJA BEM-VINDO', title: companyName || 'Sua empresa', text: BUSINESS_PROFILES[k]?.ticker?.split(' · ')[0] || '' }, block: BUSINESS_PROFILES[k]?.fallback };
  return [...STUDIO_BY_PROFILE[k], welcome].map((p) => ({ ...p, theme, fields: studioFields(p.template, p.fields) }));
}
