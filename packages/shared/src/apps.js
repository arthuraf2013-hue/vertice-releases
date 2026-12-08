/**
 * APLICATIVOS: conteúdo que se monta sozinho na TV (relógio, clima, avisos, notícias, site,
 * YouTube e tabela de preços). Cada aplicativo é guardado como uma mídia do tipo "app"
 * (`media/{id}` com `app: { kind, config }`), então entra nas playlists como qualquer imagem.
 */
import { APP_PALETTES } from './appstyle.js';

export const APP_KINDS = {
  clock: {
    label: 'Relógio',
    icon: 'clock',
    group: 'Informação',
    desc: 'Hora e data grandes, com uma mensagem opcional.',
    defaultSec: 10,
    defaults: { message: '', showDate: true, showSeconds: false, style: 'digital', dateFormat: 'long', theme: 'night' },
  },
  ticker: {
    label: 'Avisos',
    icon: 'megaphone',
    group: 'Informação',
    desc: 'Um título em destaque e uma faixa de avisos correndo na tela.',
    defaultSec: 20,
    defaults: { title: 'Avisos', lines: ['Bem-vindo!'], speed: 'normal', theme: 'brand' },
  },
  weather: {
    label: 'Clima',
    icon: 'sun',
    group: 'Tempo',
    desc: 'Temperatura agora e previsão dos próximos dias, por cidade.',
    defaultSec: 12,
    defaults: { city: '', lat: null, lon: null, days: 4, theme: 'night' },
  },
  rss: {
    label: 'Notícias',
    icon: 'news',
    group: 'Notícias',
    desc: 'Manchetes com foto de um portal (g1, UOL, prefeitura…), com filtros de assunto e palavras.',
    defaultSec: 20,
    defaults: {
      url: '', source: '', count: 5, theme: 'night', layout: 'lead', showImages: true, showSummary: true, showTime: true, showQr: false, everySec: 10,
      hideTopics: ['crime', 'tragedias'], include: '', exclude: '', maxAgeH: 0, withImage: false,
    },
  },
  rain: {
    label: 'Chuva nas próximas horas',
    icon: 'rain',
    group: 'Tempo',
    desc: 'Chance de chuva hora a hora e o aviso "leve o guarda-chuva".',
    defaultSec: 12,
    defaults: { city: '', lat: null, lon: null, hours: 12, theme: 'night' },
  },
  air: {
    label: 'Qualidade do ar e UV',
    icon: 'wind',
    group: 'Tempo',
    desc: 'Índice de qualidade do ar e radiação UV agora, com a dica do que fazer.',
    defaultSec: 12,
    defaults: { city: '', lat: null, lon: null, theme: 'night' },
  },
  sunmoon: {
    label: 'Sol e lua',
    icon: 'moon',
    group: 'Tempo',
    desc: 'Nascer e pôr do sol, horas de luz e a fase da lua.',
    defaultSec: 10,
    defaults: { city: '', lat: null, lon: null, theme: 'night' },
  },
  matches: {
    label: 'Jogos de futebol',
    icon: 'ball',
    group: 'Esportes',
    desc: 'Últimos resultados e próximos jogos de um campeonato, ou só do seu time.',
    defaultSec: 15,
    defaults: { leagueId: 4351, team: '', results: 3, upcoming: 4, apiKey: '', theme: 'green' },
  },
  standings: {
    label: 'Tabela do campeonato',
    icon: 'trophy',
    group: 'Esportes',
    desc: 'Classificação com pontos, jogos e saldo. Destaca o seu time.',
    defaultSec: 15,
    defaults: { leagueId: 4351, team: '', rows: 10, season: '', apiKey: '', theme: 'green' },
  },
  headlines: {
    label: 'Manchetes em rotação',
    icon: 'news',
    group: 'Notícias',
    desc: 'Uma manchete por vez, com foto e letras grandes, alternando entre até 4 portais, com filtros de assunto.',
    defaultSec: 24,
    defaults: { feeds: [{ label: 'Agência Brasil', url: 'https://agenciabrasil.ebc.com.br/feed/ultimasnoticias/feed.xml' }], everySec: 8, theme: 'night', showImages: true, showSummary: false, hideTopics: ['crime', 'tragedias'], include: '', exclude: '', maxAgeH: 0, withImage: false },
  },
  currency: {
    label: 'Cotações',
    icon: 'coin',
    group: 'Economia',
    desc: 'Dólar, euro, bitcoin e outras moedas em reais, com a variação do dia.',
    defaultSec: 12,
    defaults: { codes: ['USD', 'EUR', 'BTC'], theme: 'night' },
  },
  indicators: {
    label: 'Indicadores econômicos',
    icon: 'chart',
    group: 'Economia',
    desc: 'Selic, IPCA, CDI e dólar PTAX, direto do Banco Central.',
    defaultSec: 12,
    defaults: { items: ['selic', 'ipca12', 'cdi'], theme: 'brand' },
  },
  holidays: {
    label: 'Próximos feriados',
    icon: 'calendar',
    group: 'Calendário',
    desc: 'Feriados nacionais e as datas da sua cidade ou loja, com quantos dias faltam.',
    defaultSec: 12,
    defaults: { extra: '', count: 5, theme: 'brand' },
  },
  countdown: {
    label: 'Contagem regressiva',
    icon: 'hourglass',
    group: 'Calendário',
    desc: 'Dias, horas e minutos até uma data: inauguração, Black Friday, Natal.',
    defaultSec: 10,
    defaults: { title: 'Faltam', target: '', doneText: 'Chegou o dia!', showSeconds: false, theme: 'wine' },
  },
  birthdays: {
    label: 'Aniversariantes',
    icon: 'gift',
    group: 'Calendário',
    desc: 'Os aniversariantes do mês (equipe, clientes, alunos). Hoje fica em destaque.',
    defaultSec: 12,
    defaults: { title: 'Aniversariantes do mês', list: '', scope: 'month', theme: 'wine' },
  },
  onthisday: {
    label: 'Hoje na história',
    icon: 'book',
    group: 'Calendário',
    desc: 'Fatos que aconteceram nesta data, da Wikipédia em português.',
    defaultSec: 15,
    defaults: { count: 3, theme: 'light' },
  },
  agenda: {
    label: 'Agenda de eventos',
    icon: 'calendar',
    group: 'Calendário',
    desc: 'Próximos eventos de um calendário (Google Agenda, Outlook ou .ics da prefeitura).',
    defaultSec: 15,
    defaults: { url: '', title: 'Próximos eventos', count: 5, theme: 'night' },
  },
  worldclock: {
    label: 'Relógio mundial',
    icon: 'globe',
    group: 'Informação',
    desc: 'A hora em várias cidades do mundo, lado a lado.',
    defaultSec: 10,
    defaults: { zones: ['America/Sao_Paulo', 'America/New_York', 'Europe/Lisbon', 'Asia/Tokyo'], theme: 'night' },
  },
  quote: {
    label: 'Frase do dia',
    icon: 'quote',
    group: 'Informação',
    desc: 'Uma frase por dia, das suas ou de ditados populares.',
    defaultSec: 10,
    defaults: { title: 'Frase do dia', list: '', theme: 'light' },
  },
  comments: {
    label: 'Mural de comentários',
    icon: 'message',
    group: 'Interação',
    desc: 'O público comenta pelo QR Code ou pelo link e as mensagens aprovadas aparecem na tela.',
    defaultSec: 20,
    defaults: {
      title: 'Deixe seu recado', question: 'O que você achou do nosso atendimento?', showQr: true, rotateSec: 8, maxShown: 3,
      autoApprove: false, blockedWords: '', boardId: '', link: '', theme: 'brand',
    },
  },
  photowall: {
    label: 'Foto no telão',
    icon: 'camera',
    group: 'Interação',
    desc: 'O público manda foto pelo QR Code; você aprova e ela aparece na tela. Bom para festas e eventos.',
    defaultSec: 30,
    defaults: {
      title: 'Sua foto no telão', question: 'Aponte a câmera, mande sua foto e apareça aqui!', showQr: true, rotateSec: 6,
      autoApprove: false, blockedWords: '', boardId: '', link: '', layout: 'mosaic', theme: 'night',
    },
  },
  songs: {
    label: 'Pedido de música',
    icon: 'music',
    group: 'Interação',
    desc: 'O cliente pede a música pelo QR Code; você aprova e os pedidos aparecem na tela para a casa tocar.',
    defaultSec: 20,
    defaults: {
      title: 'Peça sua música', question: 'Qual música você quer ouvir?', showQr: true, maxShown: 5,
      autoApprove: false, blockedWords: '', boardId: '', link: '', theme: 'night',
    },
  },
  poll: {
    label: 'Enquete',
    icon: 'chart',
    group: 'Interação',
    desc: 'Uma pergunta com até 6 respostas. O público vota pelo QR Code e o resultado aparece ao vivo.',
    defaultSec: 20,
    defaults: { question: 'Qual sabor você quer na semana que vem?', options: ['Chocolate', 'Morango', 'Doce de leite'], showQr: true, showResults: true, link: '', pollId: '', theme: 'brand' },
  },
  queue: {
    label: 'Chamada de senhas',
    icon: 'bell',
    group: 'Atendimento',
    desc: 'Clínicas, recepções e balcões: chame a próxima senha pelo painel ou celular; a TV mostra e avisa com som e voz.',
    defaultSec: 60,
    defaults: {
      title: 'Acompanhe sua senha', types: [{ prefix: 'A', label: 'Normal' }, { prefix: 'P', label: 'Preferencial' }],
      counters: ['Guichê 1', 'Guichê 2'], digits: 3, voice: true, sound: true, queueId: '', virtual: false, virtualLink: '', theme: 'brand',
    },
  },
  timer: {
    label: 'Cronômetro de treino',
    icon: 'hourglass',
    group: 'Academia',
    desc: 'AMRAP, EMOM, Tabata, For time e intervalado, com o WOD do dia ao lado. Comanda pelo celular.',
    defaultSec: 60,
    defaults: { mode: 'amrap', minutes: 12, work: 40, rest: 20, rounds: 8, prep: 10, title: 'WOD do dia', wod: '', week: {}, starts: '', timerId: '', beeps: true, theme: 'night' },
  },
  stream: {
    label: 'TV ao vivo',
    icon: 'broadcast',
    group: 'Web',
    desc: 'Transmissão ao vivo (link .m3u8) de um canal, câmera ou evento. Precisa de internet na TV.',
    defaultSec: 300,
    defaults: { url: '', title: '', muted: false },
  },
  drive: {
    label: 'Pasta do Google Drive',
    icon: 'folder',
    group: 'Web',
    desc: 'As imagens de uma pasta compartilhada passam em sequência. Pôs foto na pasta, entra na TV.',
    defaultSec: 60,
    defaults: { url: '', seconds: 8, fit: 'contain', theme: 'night' },
  },
  web: {
    label: 'Site',
    icon: 'globe',
    group: 'Web',
    desc: 'Uma página da internet na tela. Alguns sites não deixam ser exibidos dentro de outro app.',
    defaultSec: 30,
    defaults: { url: '', reloadMin: 0 },
  },
  youtube: {
    label: 'YouTube',
    icon: 'play',
    group: 'Web',
    desc: 'Um vídeo, uma playlist ou a transmissão ao vivo de um canal do YouTube. Precisa de internet na TV.',
    defaultSec: 60,
    defaults: { source: 'video', url: '', channel: '', muted: true },
  },
  qr: {
    label: 'QR Code',
    icon: 'qr',
    group: 'Vendas',
    desc: 'Link, Wi-Fi ou Pix copia e cola num QR grande, com título. Gerado na própria TV.',
    defaultSec: 15,
    defaults: { mode: 'link', url: '', ssid: '', password: '', security: 'WPA', pixKey: '', pixName: '', pixCity: '', pixAmount: '', pixMessage: '', text: '', title: 'Aponte a câmera do celular', subtitle: '', theme: 'light' },
  },
  sheet: {
    label: 'Google Sheets',
    icon: 'sheet',
    group: 'Informação',
    desc: 'Tabela, gráfico de barras, indicadores com meta ou ranking, de uma planilha do Google.',
    defaultSec: 20,
    defaults: { url: '', title: '', rows: 10, header: true, mode: 'table', theme: 'night' },
  },
  lottery: {
    label: 'Loterias CAIXA',
    icon: 'clover',
    group: 'Entretenimento',
    desc: 'Resultado oficial do último concurso: dezenas, se acumulou e o prêmio estimado do próximo.',
    defaultSec: 15,
    defaults: { games: ['megasena', 'lotofacil', 'quina'], everySec: 8, theme: 'night' },
  },
  horoscope: {
    label: 'Horóscopo do dia',
    icon: 'sparkles',
    group: 'Entretenimento',
    desc: 'A previsão do dia para os doze signos, com texto novo todo dia.',
    defaultSec: 48,
    defaults: { everySec: 4, theme: 'night' },
  },
  livequiz: {
    label: 'Quiz ao vivo',
    icon: 'question',
    group: 'Interação',
    desc: 'O público entra pelo QR e responde no celular; a TV mostra a pergunta, o tempo, quem está jogando e o ranking.',
    defaultSec: 600,
    defaults: { title: 'Quiz ao vivo', list: '', timeSec: 20, autoNext: true, revealSec: 7, shuffle: true, quizId: '', link: '', theme: 'brand' },
  },
  quiz: {
    label: 'Quiz do dia',
    icon: 'question',
    group: 'Entretenimento',
    desc: 'Pergunta, alternativas, contagem regressiva e a resposta acendendo no fim. Perguntas novas todo dia.',
    defaultSec: 75,
    defaults: { title: 'Quiz do dia', perDay: 5, thinkSec: 10, revealSec: 5, useBank: true, list: '', theme: 'brand' },
  },
  cinema: {
    label: 'Cinema',
    icon: 'film',
    group: 'Entretenimento',
    desc: 'Trailers oficiais do YouTube com nome, gênero, classificação e horários, um filme por vez.',
    defaultSec: 150,
    defaults: { title: 'Em cartaz', movies: [], muted: true },
  },
  agro: {
    label: 'Cotações agro',
    icon: 'leaf',
    group: 'Economia',
    desc: 'Boi gordo, soja, milho, café, açúcar e outros, com os indicadores do Cepea/Esalq-USP.',
    defaultSec: 15,
    defaults: { title: 'Cotações do agro', items: [2, 12, 77, 23, 53, 124], theme: 'green' },
  },
  tribute: {
    label: 'Aniversariante do dia',
    icon: 'cake',
    group: 'Calendário',
    desc: 'Homenagem com nome, foto e mensagem num dos cinco modelos. Entra na tela no dia que você programar.',
    defaultSec: 12,
    defaults: { name: '', role: '', message: 'Feliz aniversário! Que seu novo ano seja incrível.', imageMediaId: '', template: 'confete' },
  },
  safety: {
    label: 'Dias sem acidente',
    icon: 'shield',
    group: 'Comunicação interna',
    desc: 'Placar de segurança do trabalho: conta sozinho os dias desde o último acidente e mostra o recorde. Quatro modelos, horizontal ou vertical.',
    defaultSec: 15,
    defaults: { title: 'Segurança do trabalho', since: '', record: 0, message: 'Segurança começa por você.', place: '', template: 'escudo', imageMediaId: '', accent: '' },
  },
  highlight: {
    label: 'Destaque do mês',
    icon: 'trophy',
    group: 'Comunicação interna',
    desc: 'Reconhecimento da pessoa do mês com foto, setor e o motivo. Quatro modelos, horizontal ou vertical.',
    defaultSec: 15,
    defaults: { title: 'Destaque do mês', name: '', role: '', reason: 'Obrigado pela dedicação e pelo exemplo para toda a equipe.', period: '', template: 'holofote', imageMediaId: '' },
  },
  notices: {
    label: 'Mural de Recados',
    icon: 'clipboard',
    group: 'Comunicação interna',
    desc: 'O quadro de avisos da empresa: recados por categoria, fixados e com prazo. O urgente ganha uma tela só dele, em vermelho. Cinco modelos, horizontal ou vertical.',
    defaultSec: 20,
    defaults: { title: 'Mural de Recados', template: 'cortica', everySec: 10, notices: [] },
  },
  classes: {
    label: 'Agenda de aulas',
    icon: 'calendar',
    group: 'Academia',
    desc: 'A grade do dia com o que acontece agora e o que vem a seguir. Academias, escolas, igrejas e eventos.',
    defaultSec: 15,
    defaults: { title: 'Aulas de hoje', list: '', layout: 'list', theme: 'night' },
  },
  fitness: {
    label: 'Fitness',
    icon: 'dumbbell',
    group: 'Academia',
    desc: 'Frase de motivação grande num dos cinco fundos (ou numa foto sua). Texto pronto, troca todo dia.',
    defaultSec: 24,
    defaults: { back: 'iron', count: 3, everySec: 8, list: '', imageMediaId: '' },
  },
  room: {
    label: 'Sala de reunião',
    icon: 'door',
    group: 'Calendário',
    desc: 'Na porta da sala: livre ou ocupada agora, a reunião em andamento e as próximas, pela agenda (.ics).',
    defaultSec: 30,
    defaults: { name: 'Sala de reunião', url: '', theme: 'night' },
  },
  survey: {
    label: 'Pesquisa de satisfação',
    icon: 'clipboard',
    group: 'Interação',
    desc: 'Várias perguntas (nota de 0 a 10, estrelas, múltipla escolha e texto) pelo QR Code, com relatório.',
    defaultSec: 20,
    defaults: {
      title: 'Sua opinião importa', subtitle: 'Leva menos de 1 minuto', questions: [
        { type: 'nps', text: 'De 0 a 10, quanto você recomendaria a gente a um amigo?' },
        { type: 'stars', text: 'Como foi o atendimento hoje?' },
        { type: 'text', text: 'Quer deixar uma sugestão?' },
      ], surveyId: '', link: '', theme: 'brand',
    },
  },
  powerbi: {
    label: 'Power BI',
    icon: 'chart',
    group: 'Integração',
    desc: 'Relatório publicado na Web do Power BI, com troca automática de páginas.',
    defaultSec: 60,
    defaults: { url: '', pages: '', everySec: 30, reloadMin: 15 },
  },
  html: {
    label: 'Código HTML',
    icon: 'code',
    group: 'Integração',
    desc: 'Cole o código de um widget ou serviço externo e mostre na tela inteira ou numa área dela.',
    defaultSec: 30,
    defaults: { code: '', bg: '#000000', x: 0, y: 0, w: 100, h: 100 },
  },
  radio: {
    label: 'Rádio online',
    icon: 'radio',
    group: 'Web',
    desc: 'Uma rádio pelo link direto, com nome e logo na tela. Também pode tocar de fundo nas telas.',
    defaultSec: 300,
    defaults: { url: '', name: '', slogan: '', imageMediaId: '', theme: 'night' },
  },
  nowplaying: {
    label: 'Tocando agora',
    icon: 'volume',
    group: 'Interação',
    desc: 'A música que está tocando no ambiente (Soundtrack, música licenciada), com capa, nome e artista.',
    defaultSec: 15,
    defaults: { zoneId: '', zoneName: '', server: '', title: 'Tocando agora', requestLink: '', theme: 'night' },
  },
  spotify: {
    label: 'Playlist do Spotify',
    icon: 'music',
    group: 'Interação',
    desc: 'A playlist da casa na tela: capa, nome, faixas e QR. Com a votação, o público sobe e desce as músicas ou escolhe a próxima num duelo.',
    defaultSec: 15,
    defaults: { url: '', title: '', cover: '', headline: 'A trilha sonora da casa', subtitle: 'Aponte a câmera e siga no Spotify', tracks: '', showQr: true, imageMediaId: '', theme: 'night', vote: false, voteMode: 'rank', voteId: '', voteLink: '' },
  },
  studio: {
    label: 'Peça do Estúdio',
    icon: 'palette',
    group: 'Vendas',
    desc: 'Criada no Estúdio a partir de um modelo.',
    defaultSec: 12,
    defaults: { template: 'offer', theme: 'brand', colors: null, imageMediaId: '', fields: {} },
    managed: true, // criada e editada no Estúdio
  },
  wheel: {
    label: 'Roleta da sorte',
    icon: 'gift',
    group: 'Interação',
    desc: 'O cliente lê o QR, gira a roleta na TV pelo celular e ganha um cupom para usar no caixa. Prêmios e chances você escolhe.',
    defaultSec: 30,
    defaults: { title: 'Gire a roleta', prizes: '10% de desconto | 2 | cupom\nCafé grátis | 1 | cupom\nNão foi dessa vez | 3\nBrinde surpresa | 1 | cupom', perDay: 1, validDays: 7, open: true, wheelId: '', link: '', theme: 'night' },
  },
  raffle: {
    label: 'Sorteio ao vivo',
    icon: 'sparkles',
    group: 'Interação',
    desc: 'Sorteia um nome com animação na TV. Os nomes vêm de uma lista ou de quem se inscreve pelo QR.',
    defaultSec: 30,
    defaults: { title: 'Sorteio', prize: '', names: '', allowJoin: true, raffleId: '', link: '', theme: 'carnival' },
  },
  scoreboard: {
    label: 'Placar ao vivo',
    icon: 'ball',
    group: 'Esportes',
    desc: 'Placar de jogo local (pelada, torneio, quadra) com tempo de jogo, comandado pelo celular em Operação › Ao vivo.',
    defaultSec: 60,
    defaults: { title: '', teamA: 'Time A', teamB: 'Time B', colorA: '#2D64A8', colorB: '#E0483E', scoreId: '', theme: 'night' },
  },
  goal: {
    label: 'Termômetro de meta',
    icon: 'chart',
    group: 'Informação',
    desc: 'Barra de progresso de uma meta (vendas, doações, campanha). O valor muda pelo celular ou vem de uma planilha.',
    defaultSec: 15,
    defaults: { title: 'Nossa meta', subtitle: '', target: 10000, unit: 'R$', source: 'manual', sheetUrl: '', cell: 'B2', goalId: '', showPix: false, pixKey: '', pixName: '', pixCity: '', theme: 'brand' },
  },
  bus: {
    label: 'Próximos ônibus',
    icon: 'map',
    group: 'Informação',
    desc: 'As próximas saídas da parada (ônibus, van, barco, transfer) pela tabela de horários, contando os minutos.',
    defaultSec: 20,
    defaults: { title: 'Próximos ônibus', stop: '', list: '', show: 6, theme: 'night' },
  },
  flights: {
    label: 'Painel de voos',
    icon: 'send',
    group: 'Informação',
    desc: 'Partidas ou chegadas de um aeroporto, com horário, destino e situação. Para hotéis e escritórios.',
    defaultSec: 20,
    defaults: { title: '', airport: 'REC', direction: 'departures', show: 8, theme: 'night' },
  },
  church: {
    label: 'Igreja',
    icon: 'heart',
    group: 'Comunicação interna',
    desc: 'Versículo do dia, avisos da semana e o QR do Pix para dízimos e ofertas, alternando na tela.',
    defaultSec: 30,
    defaults: { title: 'Seja bem-vindo', verses: '', notices: '', everySec: 12, pixKey: '', pixName: '', pixCity: '', pixLabel: 'Dízimos e ofertas', theme: 'night' },
  },
  canteen: {
    label: 'Cardápio do refeitório',
    icon: 'coffee',
    group: 'Comunicação interna',
    desc: 'O cardápio do dia (e de amanhã) a partir do cardápio da semana. Para escolas, indústrias e escritórios.',
    defaultSec: 15,
    defaults: { title: 'Cardápio do dia', meal: 'Almoço', list: '', showTomorrow: true, theme: 'brand' },
  },
  parcels: {
    label: 'Encomendas na portaria',
    icon: 'box',
    group: 'Atendimento',
    desc: 'A portaria marca a encomenda no celular e a TV do hall avisa o apartamento. Some quando é retirada.',
    defaultSec: 15,
    defaults: { title: 'Encomendas na portaria', hours: 72, hideNames: true, theme: 'night' },
  },
  visitors: {
    label: 'Boas-vindas a visitantes',
    icon: 'users',
    group: 'Atendimento',
    desc: 'O visitante faz check-in pelo QR da recepção e a TV mostra "Bem-vindo, Fulano". Você vê a lista em Operação › Ao vivo.',
    defaultSec: 20,
    defaults: { title: 'Seja bem-vindo', subtitle: 'Faça seu check-in pelo QR Code', showSec: 120, hosts: '', deskId: '', link: '', theme: 'brand' },
  },
  coupon: {
    label: 'Cupom por QR',
    icon: 'tag',
    group: 'Vendas',
    desc: 'Uma oferta na TV com QR: cada celular ganha um cupom único, resgatado no caixa (Ao vivo › Cupons ou GerenciaAI). Mostra quantas vendas a arte gerou.',
    defaultSec: 15,
    defaults: { title: 'Ganhe um cupom', offer: '10% de desconto na próxima compra', terms: '', validDays: 7, perDevice: 1, maxTotal: 0, open: true, campaignId: '', link: '', imageMediaId: '', theme: 'brand' },
  },
  reviews: {
    label: 'Avaliações do Google',
    icon: 'sparkles',
    group: 'Vendas',
    desc: 'As melhores avaliações reais da sua empresa no Google, com a nota e o total, trocando sozinhas.',
    defaultSec: 20,
    defaults: { title: 'O que dizem da gente', placeId: '', placeName: '', minStars: 4, everySec: 10, server: '', theme: 'light' },
  },
  kiosk: {
    label: 'Totem touch',
    icon: 'grip',
    group: 'Vendas',
    desc: 'Catálogo para tocar na tela: seções, produtos com preço, busca e o mapa da loja. Volta ao início sozinho quando ninguém mexe.',
    defaultSec: 60,
    defaults: { title: 'Toque para ver', welcome: 'Toque na tela para começar', sections: '', imageMediaId: '', idleSec: 60, callText: 'Precisa de ajuda? Fale com um atendente.', theme: 'light' },
  },
  pulse: {
    label: 'Pesquisa relâmpago',
    icon: 'question',
    group: 'Interação',
    desc: 'Uma pergunta só, respondida com 3 carinhas pelo QR. O resultado do dia aparece no painel.',
    defaultSec: 15,
    defaults: { question: 'Como foi sua experiência hoje?', thanks: 'Obrigado pela opinião!', showToday: true, pulseId: '', link: '', theme: 'brand' },
  },
  price: {
    label: 'Tabela de preços',
    icon: 'tag',
    group: 'Vendas',
    desc: 'Criada em Price. Mudou o preço, todas as telas atualizam.',
    defaultSec: 15,
    defaults: { listId: '' },
    managed: true, // criada e editada pela página Price, não pelo catálogo
  },
};

/** Paletas dos apps (30): ver appstyle.js. */
export const APP_THEMES = APP_PALETTES;

export const TICKER_SPEEDS = { slow: 70, normal: 110, fast: 160 }; // pixels por segundo

/** App normalizado (tipo conhecido e configuração completa com os padrões). */
export function normalizeApp(app) {
  const def = APP_KINDS[app?.kind];
  if (!def) return null;
  return { kind: app.kind, config: { ...def.defaults, ...(app.config || {}) } };
}

export const appTheme = (key) => APP_THEMES[key] || APP_THEMES.night;

/** Duração padrão de um app na playlist. */
export const appDefaultSeconds = (kind) => APP_KINDS[kind]?.defaultSec || 15;

/* ---------------- YouTube ---------------- */

/** Id do vídeo a partir de qualquer link do YouTube (watch, youtu.be, shorts, embed) ou do próprio id. */
export function youtubeId(input = '') {
  const s = String(input).trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/.exec(s);
  return m ? m[1] : null;
}

export function youtubeEmbedUrl(input, { muted = true } = {}) {
  const id = youtubeId(input);
  if (!id) return null;
  // Sem legendas (cc_load_policy=0 e o player as desliga também pela API, ver YouTubeFrame) e sem anotações.
  const q = new URLSearchParams({ autoplay: '1', mute: muted ? '1' : '0', controls: '0', loop: '1', playlist: id, modestbranding: '1', rel: '0', playsinline: '1', cc_load_policy: '0', iv_load_policy: '3', enablejsapi: '1' });
  return `https://www.youtube-nocookie.com/embed/${id}?${q}`;
}

/* ---------------- Spotify ---------------- */

export const SPOTIFY_TYPES = { playlist: 'Playlist', album: 'Álbum', artist: 'Artista', show: 'Podcast', episode: 'Episódio', track: 'Música' };

/**
 * Lê um link do Spotify (open.spotify.com/…, com ou sem /intl-pt, spotify:playlist:… ou spotify.link/…).
 * @returns {{ type: string, id: string|null, url: string, short?: boolean }|null}
 */
export function spotifyLink(input = '') {
  const s = String(input || '').trim();
  if (!s) return null;
  const uri = s.match(/^spotify:(playlist|album|artist|show|episode|track):([A-Za-z0-9]{10,40})$/);
  if (uri) return { type: uri[1], id: uri[2], url: `https://open.spotify.com/${uri[1]}/${uri[2]}` };
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'spotify.link' && u.pathname.length > 1) return { type: 'playlist', id: null, url: `https://spotify.link${u.pathname}`, short: true };
  if (host !== 'open.spotify.com') return null;
  const m = u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|artist|show|episode|track)\/([A-Za-z0-9]{10,40})/);
  return m ? { type: m[1], id: m[2], url: `https://open.spotify.com/${m[1]}/${m[2]}` } : null;
}

/** oEmbed público do Spotify (sem chave, com CORS): título e capa do link. */
export const spotifyOembedUrl = (url) => `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;

/** Faixas em destaque: uma por linha, até 5. */
export const spotifyTracks = (text = '') => String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 5);

/** Link começando com http(s), ou null. */
export function safeHttpUrl(input = '') {
  try {
    const u = new URL(String(input).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/* ---------------- Notícias (RSS/Atom) ---------------- */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : all;
      }
      return ENTITIES[e.toLowerCase()] ?? all;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Manchetes de um feed RSS 2.0 ou Atom. Não depende do navegador (roda no teste e na TV).
 * @returns {{ source: string, items: { title: string, date: string|null }[] }}
 */
export function parseFeed(xml = '', max = 10) {
  const text = String(xml);
  const blocks = text.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  const head = text.split(/<(?:item|entry)[\s>]/i)[0];
  const raw = (src, name) => {
    const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(src);
    return m ? m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1') : '';
  };
  const tag = (src, name) => decode(raw(src, name));
  const items = [];
  for (const b of blocks) {
    const title = tag(b, 'title');
    if (!title) continue;
    const html = raw(b, 'content:encoded') || raw(b, 'description') || raw(b, 'summary') || raw(b, 'content');
    items.push({
      title,
      date: feedDate(tag(b, 'pubDate') || tag(b, 'updated') || tag(b, 'published') || tag(b, 'dc:date')),
      summary: feedSummary(html),
      image: feedImage(b, html),
      link: feedLink(b),
      categories: (b.match(/<category[^>]*>([\s\S]*?)<\/category>/gi) || []).map((x) => decode(x.replace(/<\/?category[^>]*>/gi, ''))).filter(Boolean).slice(0, 6),
    });
    if (items.length >= 200) break;
  }
  // Mais novas primeiro (há feed em ordem antiga → nova, e feed com item fixo velho no topo).
  const ordem = items.map((it, i) => ({ it, i, t: Date.parse(it.date || '') }))
    .sort((a, b) => (Number.isFinite(b.t) ? b.t : -Infinity) - (Number.isFinite(a.t) ? a.t : -Infinity) || a.i - b.i);
  return { source: tag(head, 'title'), items: ordem.slice(0, max).map((x) => x.it) };
}

/** Foto da notícia: media:content/thumbnail, enclosure de imagem ou a primeira <img> do texto. */
function feedImage(block, html) {
  const attr = (re) => { const m = re.exec(block); return m ? m[1] : null; };
  const url = attr(/<media:content[^>]*url="([^"]+)"[^>]*(?:medium="image"|type="image)/i)
    || attr(/<media:content[^>]*(?:medium="image"|type="image[^"]*")[^>]*url="([^"]+)"/i)
    || attr(/<media:thumbnail[^>]*url="([^"]+)"/i)
    || attr(/<enclosure[^>]*type="image[^"]*"[^>]*url="([^"]+)"/i)
    || attr(/<enclosure[^>]*url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i)
    || attr(/<media:content[^>]*url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i)
    || (/<img[^>]+src=["']([^"']+)["']/i.exec(String(html || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")) || [])[1]
    || null;
  const u = url ? decode(url).replace(/&amp;/g, '&') : null;
  return u && /^https:\/\//i.test(u) ? u : null;
}
function feedLink(block) {
  const m = /<link[^>]*href="([^"]+)"/i.exec(block) || /<link>([\s\S]*?)<\/link>/i.exec(block);
  const u = m ? decode(m[1]).trim() : '';
  return /^https?:\/\//i.test(u) ? u : null;
}
function feedSummary(html) {
  const t = decode(String(html || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > 220 ? `${t.slice(0, 217).replace(/\s+\S*$/, '')}…` : t;
}

/**
 * Assuntos que a loja pode esconder da TV. Por padrão, crime/violência e tragédias ficam de fora:
 * ninguém quer uma manchete de assassinato ao lado da promoção do pão.
 */
export const NEWS_TOPICS = {
  crime: { label: 'Crime e violência', words: ['preso', 'presa', 'prisão', 'polícia', 'policial', 'pm ', 'assassin', 'homicíd', 'morto', 'morta', 'mata ', 'matou', 'morre', 'tiro', 'baleado', 'atira', 'atirar', 'esfaque', 'facada', 'assalt', 'roubo', 'furto', 'estupro', 'abuso', 'tráfico', 'traficante', 'facção', 'crime', 'criminos', 'sequestr', 'feminicíd', 'agress', 'violência', 'corpo encontrado', 'suspeito'] },
  tragedias: { label: 'Acidentes e tragédias', words: ['acidente', 'tragédia', 'incêndio', 'explosão', 'desab', 'naufrág', 'queda de avião', 'vítima', 'ferido', 'mortes', 'atropel', 'capot', 'colisão', 'enchente', 'soterr', 'afog'] },
  politica: { label: 'Política', words: ['lula', 'bolsonaro', 'eleição', 'eleições', 'deputad', 'senador', 'senado', 'câmara', 'stf', 'ministro', 'ministra', 'governador', 'prefeit', 'vereador', 'partido', 'pt ', 'pl ', 'congresso', 'impeachment', 'candidat'] },
  saude: { label: 'Doenças e mortes', words: ['câncer', 'doença', 'surto', 'epidemia', 'pandemia', 'internad', 'uti', 'óbito', 'morreu', 'falece', 'velório', 'luto'] },
  esporte: { label: 'Esportes', words: ['futebol', 'gol', 'campeonato', 'brasileirão', 'copa', 'técnico', 'jogador', 'partida'] },
};
export const NEWS_LAYOUTS = {
  lead: 'Manchete com foto e lista',
  carousel: 'Uma por vez, foto grande',
  cards: 'Cartões com foto',
  list: 'Só os títulos',
};

const newsNorm = (s) => ` ${String(s || '').toLowerCase()} `;
const newsWords = (text) => String(text || '').split(/[,;\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean);

/**
 * Notícias que vão para a tela: tira assuntos escondidos e palavras proibidas, deixa só as que têm
 * as palavras pedidas (se houver), as recentes (maxAgeH) e as com foto (withImage).
 */
const MESES_PT = { jan: 'Jan', fev: 'Feb', mar: 'Mar', abr: 'Apr', mai: 'May', jun: 'Jun', jul: 'Jul', ago: 'Aug', set: 'Sep', out: 'Oct', nov: 'Nov', dez: 'Dec' };

/** Data do feed em ISO. Aceita RFC 822, ISO e o formato em português do UOL ("Sáb, 05 Dez 2026 08:20:54 -0300"). */
export function feedDate(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  let d = Date.parse(t);
  if (!Number.isFinite(d)) {
    const en = t.replace(/^[^,\d]*,\s*/, '').replace(/\b([A-Za-zçÇ]{3})[a-zç]*\b/g, (m, a) => MESES_PT[a.toLowerCase()] || m);
    d = Date.parse(en);
  }
  return Number.isFinite(d) ? new Date(d).toISOString() : null;
}

/**
 * Endereços de feed que pararam de atualizar e o substituto: o g1 trocou os feeds dos estados
 * (".../rss/g1/pernambuco/" ficou parado em 2018) pela sigla (".../rss/g1/pe/").
 */
const G1_UF = {
  acre: 'ac', alagoas: 'al', amapa: 'ap', amazonas: 'am', bahia: 'ba', ceara: 'ce', 'distrito-federal': 'df', 'espirito-santo': 'es',
  goias: 'go', maranhao: 'ma', 'mato-grosso': 'mt', 'mato-grosso-do-sul': 'ms', 'minas-gerais': 'mg', para: 'pa', paraiba: 'pb',
  parana: 'pr', pernambuco: 'pe', piaui: 'pi', 'rio-de-janeiro': 'rj', 'rio-grande-do-norte': 'rn', 'rio-grande-do-sul': 'rs',
  rondonia: 'ro', roraima: 'rr', 'santa-catarina': 'sc', 'sao-paulo': 'sp', sergipe: 'se', tocantins: 'to',
};
const FEED_FIXES = {
  'g1.globo.com/rss/g1/ciencia-e-saude': 'https://g1.globo.com/rss/g1/saude/',
  'g1.globo.com/dynamo/pernambuco/rss2.xml': 'https://g1.globo.com/rss/g1/pe/',
  'ge.globo.com/rss/ge/futebol': 'https://ge.globo.com/rss/ge/futebol/brasileirao-serie-a/',
};
export function fixFeedUrl(url = '') {
  const u = String(url || '').trim();
  const chave = u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
  if (FEED_FIXES[chave]) return FEED_FIXES[chave];
  const m = /^g1\.globo\.com\/rss\/g1\/([a-z-]+)$/.exec(chave);
  if (m && G1_UF[m[1]]) return `https://g1.globo.com/rss/g1/${G1_UF[m[1]]}/`;
  return u;
}

/** Notícia velha não é notícia: sem limite escolhido, nada com mais de 7 dias. */
export const NEWS_MAX_AGE_DEFAULT_H = 24 * 7;

/** O feed parou? Devolve a data da notícia mais nova quando até ela passou do limite (senão null). */
export function staleFeed(items = [], now = Date.now()) {
  const ts = items.map((it) => Date.parse(it.date || '')).filter(Number.isFinite);
  if (!ts.length) return null;
  const novo = Math.max(...ts);
  return now - novo > NEWS_MAX_AGE_DEFAULT_H * 3600_000 ? new Date(novo).toISOString() : null;
}

export function filterNews(items = [], c = {}, now = Date.now()) {
  // Apps antigos (sem a opção salva) também escondem crime e tragédias, como os novos.
  const hide = (Array.isArray(c.hideTopics) ? c.hideTopics : ['crime', 'tragedias']).flatMap((k) => NEWS_TOPICS[k]?.words || []);
  const exclude = [...hide, ...newsWords(c.exclude)];
  const include = newsWords(c.include);
  const maxAge = Number(c.maxAgeH) || NEWS_MAX_AGE_DEFAULT_H;
  return items.filter((it) => {
    const t = newsNorm(`${it.title} ${it.summary || ''} ${(it.categories || []).join(' ')}`);
    if (exclude.some((w) => t.includes(w))) return false;
    if (include.length && !include.some((w) => t.includes(w))) return false;
    if (c.withImage && !it.image) return false;
    if (maxAge && it.date) {
      const d = Date.parse(it.date);
      if (Number.isFinite(d) && now - d > maxAge * 3600_000) return false;
    }
    return true;
  });
}

/** "há 25 min", "há 3 h", "ontem". */
export function newsAge(date, now = Date.now()) {
  const d = Date.parse(date || '');
  if (!Number.isFinite(d)) return '';
  const min = Math.max(0, Math.round((now - d) / 60000));
  if (min < 60) return `há ${Math.max(1, min)} min`;
  if (min < 24 * 60) return `há ${Math.round(min / 60)} h`;
  if (min < 48 * 60) return 'ontem';
  if (min < 7 * 1440) return `há ${Math.round(min / 1440)} dias`;
  const x = new Date(d);
  return `em ${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`;
}

/* ---------------- Clima (Open-Meteo, sem chave) ---------------- */

export function weatherUrl(lat, lon, days = 4, apikey = '') {
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,weather_code,is_day,relative_humidity_2m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: String(Math.min(7, Math.max(1, days + 1))),
  });
  // Uso comercial do Open-Meteo: com chave, servidor "customer-".
  if (apikey) q.set('apikey', apikey);
  return `https://${apikey ? 'customer-' : ''}api.open-meteo.com/v1/forecast?${q}`;
}

export function geocodeUrl(name) {
  const q = new URLSearchParams({ name, count: '6', language: 'pt', format: 'json' });
  return `https://geocoding-api.open-meteo.com/v1/search?${q}`;
}

/** Código do tempo (WMO) → descrição e ícone. */
export function weatherLabel(code) {
  const c = Number(code);
  if (c === 0) return { text: 'Céu limpo', icon: 'sun' };
  if (c <= 2) return { text: 'Poucas nuvens', icon: 'cloudSun' };
  if (c === 3) return { text: 'Nublado', icon: 'cloud' };
  if (c === 45 || c === 48) return { text: 'Neblina', icon: 'cloud' };
  if (c >= 51 && c <= 57) return { text: 'Garoa', icon: 'rain' };
  if (c >= 61 && c <= 67) return { text: 'Chuva', icon: 'rain' };
  if (c >= 71 && c <= 77) return { text: 'Neve', icon: 'cloud' };
  if (c >= 80 && c <= 82) return { text: 'Pancadas de chuva', icon: 'rain' };
  if (c >= 95) return { text: 'Trovoadas', icon: 'storm' };
  return { text: '—', icon: 'cloud' };
}

/** Resposta do Open-Meteo → o que a tela mostra. */
export function summarizeWeather(json, days = 4) {
  if (!json?.current) return null;
  const d = json.daily || {};
  const list = (d.time || []).slice(1, 1 + days).map((date, i) => ({
    date,
    code: d.weather_code?.[i + 1],
    max: Math.round(d.temperature_2m_max?.[i + 1]),
    min: Math.round(d.temperature_2m_min?.[i + 1]),
  }));
  return {
    temp: Math.round(json.current.temperature_2m),
    code: json.current.weather_code,
    humidity: json.current.relative_humidity_2m ?? null,
    max: Math.round(d.temperature_2m_max?.[0]),
    min: Math.round(d.temperature_2m_min?.[0]),
    days: list,
  };
}

/* ---------------- Google Sheets ---------------- */

/**
 * Link de planilha do Google → endereço do CSV.
 * Aceita o link de compartilhar (".../d/{id}/edit#gid=0", precisa estar como "qualquer pessoa com o link")
 * e o link de "Publicar na Web" (".../d/e/{id}/pubhtml" ou "pub?output=csv").
 */
export function sheetCsvUrl(input = '') {
  const s = String(input).trim();
  if (!/^https:\/\/docs\.google\.com\/spreadsheets\//.test(s)) return null;
  const gid = (/[#&?]gid=(\d+)/.exec(s) || [])[1];
  const pub = /\/d\/e\/([\w-]+)/.exec(s);
  if (pub) return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=csv${gid ? `&gid=${gid}` : ''}`;
  const id = /\/d\/([\w-]{20,})/.exec(s);
  if (!id) return null;
  return `https://docs.google.com/spreadsheets/d/${id[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

/** CSV → linhas (aceita aspas, ";" ou ",", e quebra de linha dentro de célula). */
export function parseCsv(text = '') {
  const src = String(text).replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c));
}

/** Tabela pronta para a TV: cabeçalho opcional, até N linhas e 6 colunas. */
export function sheetTable(csv, { header = true, rows = 10 } = {}) {
  const all = parseCsv(csv).map((r) => r.slice(0, 6).map((c) => c.slice(0, 80)));
  const cols = Math.max(0, ...all.map((r) => r.length));
  const pad = (r) => [...r, ...Array(cols - r.length).fill('')];
  const head = header && all.length ? pad(all[0]) : null;
  const body = all.slice(header ? 1 : 0, (header ? 1 : 0) + Math.max(1, Math.min(30, Number(rows) || 10))).map(pad);
  return { head, rows: body };
}

/* ---------------- Price ---------------- */

export const PRICE_LAYOUTS = { list: 'Lista', cards: 'Cartões' };

/** "12,90" | "12.90" | "R$ 1.234,50" | 12.9 → 12.9 (ou null). */
export function parsePrice(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  let s = String(v ?? '').replace(/[^\d,.-]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** 12.9 → "12,90". */
export function formatMoney(n) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const HEADER_WORDS = {
  name: ['produto', 'nome', 'item', 'descricao', 'descrição'],
  unit: ['unidade', 'unid', 'un', 'medida'],
  price: ['preco', 'preço', 'valor', 'price'],
  promo: ['oferta', 'promocao', 'promoção', 'promo', 'preco oferta', 'preço oferta', 'por'],
  group: ['categoria', 'grupo', 'secao', 'seção'],
};
const norm = (s) => String(s || '').trim().toLowerCase();

function splitCsvLine(line, sep) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/**
 * Planilha (CSV do Excel/Google Sheets, separada por ";" ou ",") → linhas da tabela de preços.
 * Reconhece o cabeçalho (Produto; Unidade; Preço; Oferta; Categoria) em qualquer ordem.
 * Sem cabeçalho, assume: produto, preço, unidade.
 * @returns {{ rows: object[], skipped: number }}
 */
export function parsePriceCsv(text = '') {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { rows: [], skipped: 0 };
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
  let cols = { name: 0, price: 1, unit: 2, promo: -1, group: -1 };
  const first = splitCsvLine(lines[0], sep).map(norm);
  const found = {};
  for (const [key, words] of Object.entries(HEADER_WORDS)) {
    const i = first.findIndex((h) => words.includes(h));
    if (i >= 0) found[key] = i;
  }
  let start = 0;
  if (found.name != null && found.price != null) {
    cols = { name: found.name, price: found.price, unit: found.unit ?? -1, promo: found.promo ?? -1, group: found.group ?? -1 };
    start = 1;
  }
  const rows = [];
  let skipped = 0;
  for (const line of lines.slice(start)) {
    const c = splitCsvLine(line, sep);
    const name = (c[cols.name] || '').slice(0, 60);
    const price = parsePrice(c[cols.price]);
    if (!name || price == null) { skipped++; continue; }
    const promoPrice = cols.promo >= 0 ? parsePrice(c[cols.promo]) : null;
    rows.push({
      name,
      unit: cols.unit >= 0 ? (c[cols.unit] || '').slice(0, 12) : '',
      price,
      promoPrice: promoPrice != null && promoPrice < price ? promoPrice : null,
      group: cols.group >= 0 ? (c[cols.group] || '').slice(0, 30) : '',
      highlight: false,
      hidden: false,
    });
  }
  return { rows, skipped };
}

/** O que vai para a TV: só os itens visíveis, já com o preço que vale. */
export function priceListForTv(list) {
  if (!list) return null;
  const items = (list.items || [])
    .filter((it) => !it.hidden && it.name && parsePrice(it.price) != null)
    .slice(0, 60)
    .map((it) => {
      const price = parsePrice(it.price);
      const promo = parsePrice(it.promoPrice);
      const onSale = promo != null && promo < price;
      return {
        name: String(it.name).slice(0, 60),
        unit: String(it.unit || '').slice(0, 12),
        group: String(it.group || '').slice(0, 30),
        price: onSale ? promo : price,
        oldPrice: onSale ? price : null,
        highlight: !!it.highlight || onSale,
      };
    });
  return {
    title: list.title || list.name || 'Preços',
    subtitle: list.subtitle || '',
    footer: list.footer || '',
    theme: list.theme || 'night',
    layout: PRICE_LAYOUTS[list.layout] ? list.layout : 'list',
    currency: list.currency || 'R$',
    items,
  };
}

/** Id da mídia que representa uma tabela de preços nas playlists. */
export const priceMediaId = (listId) => `price_${listId}`;

/* ---------------- Relatórios ---------------- */

/** "YYYY-MM-DD" de N dias atrás (fuso local). */
export function daysAgoISO(n, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() - n);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Anunciante de uma exibição: o que a TV gravou ou, para registros antigos, o da mídia hoje. */
export const playAdvertiser = (mediaId, v, advertiserOf) => v?.adv || advertiserOf?.(mediaId) || '';

/**
 * Soma os registros diários das telas (`playStats/{tela}_{dia}`).
 * @param {object[]} docs  [{ screenId, date, items: { [mediaId]: { plays, seconds, name, adv? } } }]
 * @param {'media'|'screen'|'day'|'advertiser'} by
 * @param {{ advertiserOf?: (mediaId:string) => string|null, advertiser?: string }} opts
 *   advertiserOf: anunciante atual da mídia; advertiser: soma só as exibições desse anunciante.
 */
export function aggregatePlays(docs = [], by = 'media', { advertiserOf, advertiser } = {}) {
  const map = new Map();
  for (const d of docs) {
    for (const [mediaId, v] of Object.entries(d.items || {})) {
      const adv = playAdvertiser(mediaId, v, advertiserOf);
      if (advertiser != null && adv !== advertiser) continue;
      const key = by === 'screen' ? d.screenId : by === 'day' ? d.date : by === 'advertiser' ? adv : mediaId;
      const row = map.get(key) || { key, plays: 0, seconds: 0, name: '', screens: new Set(), media: new Set(), days: new Set() };
      row.plays += Number(v.plays) || 0;
      row.seconds += Number(v.seconds) || 0;
      if (by === 'media' && v.name) row.name = v.name;
      row.screens.add(d.screenId);
      row.media.add(mediaId);
      row.days.add(d.date);
      map.set(key, row);
    }
  }
  return [...map.values()]
    .map((r) => ({ key: r.key, name: r.name, plays: r.plays, seconds: Math.round(r.seconds), screens: r.screens.size, media: r.media.size, days: r.days.size }))
    .sort((a, b) => (by === 'day' ? a.key.localeCompare(b.key) : b.plays - a.plays));
}

/** Linhas → CSV para Excel (separador ";", com BOM para acentos). */
export function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c.label)).join(';');
  const body = rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(';'));
  return `﻿${[head, ...body].join('\r\n')}`;
}
