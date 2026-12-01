/**
 * AUDIÊNCIA E PREÇO POR TELA.
 *
 * A partir da localização da unidade (geo), o servidor de mídias junta dados abertos:
 * - OpenStreetMap ao redor: comércios, restaurantes, pontos de ônibus, estações, escolas, escritórios
 *   e o tipo da rua mais próxima;
 * - IBGE: população do município (quando a API responde);
 * - IA: lê esse retrato e estima passantes, visitantes e o perfil do público.
 * Este módulo é o modelo base (funciona sem IA e sem rede) e a conta do preço: espectadores por dia,
 * exibições de um anúncio por mês e o valor da inserção pelo CPM do perfil do público.
 *
 * Tudo é ESTIMATIVA: o painel mostra de onde veio cada número. O cliente pode informar o fluxo real
 * (contador de porta, cupons do caixa) e as leituras do QR servem de termômetro do engajamento.
 */
// Sem importações: o servidor de mídias usa este arquivo sozinho (@vertice/shared/audience).

/** Tipo de estabelecimento da unidade: fluxo típico de clientes por dia, permanência e público. */
export const VENUE_SEGMENTS = {
  publicidade: { label: 'Publicitária ou agência de mídia', visitors: 80, stayMin: 20, profile: { ab: 40, c: 45, de: 15 }, cpm: 1.0 },
  farmacia: { label: 'Farmácia', visitors: 250, stayMin: 6, profile: { ab: 25, c: 50, de: 25 }, cpm: 1.1 },
  supermercado: { label: 'Supermercado', visitors: 900, stayMin: 25, profile: { ab: 20, c: 50, de: 30 }, cpm: 1.0 },
  mercadinho: { label: 'Mercadinho ou mercearia', visitors: 300, stayMin: 10, profile: { ab: 10, c: 50, de: 40 }, cpm: 0.9 },
  padaria: { label: 'Padaria ou cafeteria', visitors: 450, stayMin: 10, profile: { ab: 25, c: 50, de: 25 }, cpm: 1.0 },
  restaurante: { label: 'Restaurante ou bar', visitors: 200, stayMin: 50, profile: { ab: 30, c: 50, de: 20 }, cpm: 1.15 },
  lanchonete: { label: 'Lanchonete ou fast food', visitors: 280, stayMin: 18, profile: { ab: 20, c: 55, de: 25 }, cpm: 1.0 },
  academia: { label: 'Academia', visitors: 300, stayMin: 60, profile: { ab: 40, c: 45, de: 15 }, cpm: 1.2 },
  clinica: { label: 'Clínica, consultório ou laboratório', visitors: 90, stayMin: 35, profile: { ab: 40, c: 45, de: 15 }, cpm: 1.3 },
  salao: { label: 'Salão de beleza ou barbearia', visitors: 45, stayMin: 50, profile: { ab: 30, c: 50, de: 20 }, cpm: 1.1 },
  loja: { label: 'Loja de rua', visitors: 150, stayMin: 15, profile: { ab: 25, c: 50, de: 25 }, cpm: 1.0 },
  shopping: { label: 'Loja ou praça em shopping', visitors: 1200, stayMin: 25, profile: { ab: 45, c: 45, de: 10 }, cpm: 1.3 },
  posto: { label: 'Posto de combustível ou conveniência', visitors: 400, stayMin: 6, profile: { ab: 30, c: 50, de: 20 }, cpm: 1.0 },
  escola: { label: 'Escola ou faculdade', visitors: 600, stayMin: 240, profile: { ab: 30, c: 50, de: 20 }, cpm: 1.0 },
  escritorio: { label: 'Empresa (comunicação interna)', visitors: 120, stayMin: 480, profile: { ab: 35, c: 50, de: 15 }, cpm: 0.8 },
  igreja: { label: 'Igreja', visitors: 250, stayMin: 90, profile: { ab: 15, c: 50, de: 35 }, cpm: 0.8 },
  hotel: { label: 'Hotel ou pousada', visitors: 150, stayMin: 20, profile: { ab: 50, c: 40, de: 10 }, cpm: 1.25 },
  outro: { label: 'Outro', visitors: 150, stayMin: 15, profile: { ab: 25, c: 50, de: 25 }, cpm: 1.0 },
};

/**
 * Onde a TV está: quem vê (clientes, quem passa na rua ou os dois), quantos realmente olham
 * (attention) e por quanto tempo a tela fica à vista (dwellSec).
 */
export const AUDIENCE_PLACEMENTS = {
  caixa: { label: 'Caixa ou balcão (fila)', sees: 'visitors', attention: 0.7, dwellSec: 120, cpm: 1.1 },
  espera: { label: 'Sala de espera ou recepção', sees: 'visitors', attention: 0.8, dwellSec: 600, cpm: 1.2 },
  interna: { label: 'Salão ou corredor', sees: 'visitors', attention: 0.4, dwellSec: 40, cpm: 1.0 },
  entrada: { label: 'Entrada', sees: 'visitors', attention: 0.45, dwellSec: 12, cpm: 1.0 },
  vitrine: { label: 'Vitrine virada para a rua', sees: 'both', attention: 0.2, dwellSec: 6, cpm: 0.9 },
  fachada: { label: 'Fachada ou área externa', sees: 'street', attention: 0.3, dwellSec: 8, cpm: 0.85 },
};

/** Ruas: pessoas (a pé e nos veículos) que passam por dia, como ponto de partida. */
const ROAD_FLOW = {
  pedestrian: 5000, // calçadão
  primary: 6000,
  trunk: 7000,
  secondary: 3500,
  tertiary: 1800,
  unclassified: 800,
  residential: 500,
  living_street: 400,
  service: 300,
  footway: 900,
};

export const AD_PRICING_DEFAULTS = {
  cpm: 12, // R$ por mil exibições vistas (conservador para comércio de bairro; ajuste ao seu mercado)
  slotSec: 15, // duração de uma inserção
  cycleSec: 120, // duração da volta da programação
  adShare: 50, // % da volta que pode ser vendida a anunciantes
};

export function normalizeAdPricing(p = {}) {
  const n = (v, d, a, b) => {
    if (v === undefined || v === null || v === '') return d;
    const x = Number(String(v).replace(',', '.'));
    return Number.isFinite(x) && x >= a && x <= b ? x : d;
  };
  return {
    cpm: n(p.cpm, AD_PRICING_DEFAULTS.cpm, 1, 500),
    slotSec: Math.round(n(p.slotSec, AD_PRICING_DEFAULTS.slotSec, 5, 120)),
    cycleSec: Math.round(n(p.cycleSec, AD_PRICING_DEFAULTS.cycleSec, 20, 3600)),
    adShare: Math.round(n(p.adShare, AD_PRICING_DEFAULTS.adShare, 0, 100)),
  };
}

/** Configuração de audiência da tela (posição) e da unidade (tipo e fluxo informado). */
export function normalizeAudienceSetup(screen = {}, unit = {}) {
  const s = screen.audienceSetup || {};
  // Na unidade: tipo de comércio e o fluxo informado (Empresa › Unidades › "Pessoas por dia").
  const segment = unit?.catalog?.segment || unit?.audience?.segment;
  const informed = Math.round(Number(unit?.catalog?.audience || unit?.audience?.visitorsDay) || 0);
  return {
    placement: AUDIENCE_PLACEMENTS[s.placement] ? s.placement : 'interna',
    segment: VENUE_SEGMENTS[segment] ? segment : 'outro',
    visitorsDay: informed > 0 && informed <= 200000 ? informed : null,
  };
}

/** Horas abertas por dia e dias por semana (do expediente; sem expediente, 12 h e 6 dias). */
export function openSchedule(hours) {
  if (!hours?.enabled) return { hoursPerDay: 12, daysPerWeek: 6 };
  const t = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(String(v || '')) ? v : d);
  const [a, b] = [t(hours.open, '08:00'), t(hours.close, '18:00')].map((x) => { const [h, m] = x.split(':').map(Number); return h * 60 + m; });
  const mins = a === b ? 1440 : b > a ? b - a : 1440 - a + b;
  const days = (Array.isArray(hours.days) ? hours.days : [1, 2, 3, 4, 5, 6]).map(Number).filter((d) => d >= 0 && d <= 6);
  return { hoursPerDay: Math.round((mins / 60) * 10) / 10, daysPerWeek: days.length || 6 };
}

const cityFactor = (pop) => (!pop ? 1 : pop >= 2_000_000 ? 1.4 : pop >= 500_000 ? 1.2 : pop >= 100_000 ? 1 : pop >= 20_000 ? 0.8 : 0.6);
const clampN = (n, a, b) => Math.max(a, Math.min(b, n));

/**
 * Passantes por dia na frente da unidade (modelo base, sem IA), a partir do OpenStreetMap.
 * @param {object} poi  contagens: shops, food, busStops, stations, schools, offices (raios em audienceQuery) e road
 */
export function streetFlow(poi = {}, population = null) {
  const road = ROAD_FLOW[poi.road] ?? 600;
  const flow = road
    + 35 * Math.min(poi.shops || 0, 120)
    + 25 * Math.min(poi.food || 0, 80)
    + 140 * Math.min(poi.busStops || 0, 12)
    + 1500 * Math.min(poi.stations || 0, 3)
    + 250 * Math.min(poi.schools || 0, 6)
    + 12 * Math.min(poi.offices || 0, 100);
  return Math.round(clampN(flow * cityFactor(population), 150, 60000));
}

/** Clientes por dia (modelo base): o típico do tipo de comércio, mais movimento num entorno comercial. */
export function visitorsFlow(segment, poi = {}, population = null) {
  const seg = VENUE_SEGMENTS[segment] || VENUE_SEGMENTS.outro;
  const around = 1 + Math.min(0.8, ((poi.shops || 0) + (poi.food || 0)) / 150);
  return Math.round(seg.visitors * around * Math.sqrt(cityFactor(population)));
}

/** Junta o modelo base com a estimativa da IA, pesando pela confiança que a IA declarou. */
export function blend(base, ai, confidence = 'media') {
  if (!Number.isFinite(Number(ai)) || Number(ai) <= 0) return base;
  const w = confidence === 'alta' ? 0.7 : confidence === 'baixa' ? 0.3 : 0.5;
  return Math.round(base * (1 - w) + Number(ai) * w);
}

const normProfile = (p, fallback) => {
  const ab = Number(p?.ab); const c = Number(p?.c); const de = Number(p?.de);
  const sum = ab + c + de;
  if (!Number.isFinite(sum) || sum <= 0) return { ...fallback };
  const r = (x) => Math.round((x / sum) * 100);
  const out = { ab: r(ab), c: r(c), de: 0 };
  out.de = 100 - out.ab - out.c;
  return out;
};

/** Fator do CPM pelo perfil: classe A/B vale mais para o anunciante. */
export const profileFactor = (p) => Math.round((0.7 + (p.ab / 100) * 1.0 + (p.c / 100) * 0.3) * 100) / 100;

/**
 * Audiência e preço de uma tela.
 * @param {object} p
 * @param {object} p.setup     normalizeAudienceSetup
 * @param {object} [p.poi]     contagens do OpenStreetMap
 * @param {number} [p.population] população do município
 * @param {object} [p.hours]   expediente que a tela segue
 * @param {object} [p.ai]      { passantesDia, visitantesDia, perfil: {ab,c,de}, confianca }
 * @param {object} [p.pricing] normalizeAdPricing
 * @param {number} [p.qrReads] leituras do QR nos últimos 30 dias
 */
export function audienceModel({ setup, poi = {}, population = null, hours = null, ai = null, pricing = {}, qrReads = 0 }) {
  const seg = VENUE_SEGMENTS[setup.segment] || VENUE_SEGMENTS.outro;
  const place = AUDIENCE_PLACEMENTS[setup.placement] || AUDIENCE_PLACEMENTS.interna;
  const pr = normalizeAdPricing(pricing);
  const { hoursPerDay, daysPerWeek } = openSchedule(hours);
  const conf = ai?.confianca || 'media';

  const streetBase = streetFlow(poi, population);
  // A rua tem movimento o dia todo; a TV só pega o que passa enquanto está ligada.
  const streetOpen = Math.round(streetBase * clampN(hoursPerDay / 12, 0.3, 1.4));
  const visitorsBase = visitorsFlow(setup.segment, poi, population);
  const passersbyDay = blend(streetOpen, ai?.passantesDia, conf);
  const visitorsDay = setup.visitorsDay ?? blend(visitorsBase, ai?.visitantesDia, conf);

  const fromVisitors = visitorsDay * (place.sees === 'street' ? 0 : place.sees === 'both' ? 0.3 : place.attention);
  const fromStreet = passersbyDay * (place.sees === 'visitors' ? 0 : place.attention);
  const viewersDay = Math.round(fromVisitors + fromStreet);
  const daysPerMonth = Math.round(daysPerWeek * 4.33);
  const viewersMonth = viewersDay * daysPerMonth;

  // Quantas vezes cada pessoa vê UM anúncio: chance de a inserção passar enquanto ela olha a tela.
  const stay = place.sees === 'visitors' ? Math.min(place.dwellSec, seg.stayMin * 60) : place.dwellSec;
  const perViewer = clampN((stay + pr.slotSec) / pr.cycleSec, 0.03, 4);
  const adImpressionsMonth = Math.round(viewersMonth * perViewer);

  const profile = normProfile(ai?.perfil, seg.profile);
  const cpm = Math.round(pr.cpm * profileFactor(profile) * seg.cpm * place.cpm * 100) / 100;
  const pricePerSlot = Math.round((adImpressionsMonth / 1000) * cpm * 100) / 100;
  const adSlots = Math.floor((pr.cycleSec / pr.slotSec) * (pr.adShare / 100));
  const qrPerThousand = viewersMonth ? Math.round((qrReads / viewersMonth) * 1000 * 100) / 100 : 0;

  return {
    passersbyDay,
    visitorsDay,
    viewersDay,
    viewersMonth,
    daysPerMonth,
    hoursPerDay,
    perViewer: Math.round(perViewer * 100) / 100,
    adImpressionsMonth,
    profile,
    cpm,
    pricePerSlot,
    adSlots,
    screenValueMonth: Math.round(pricePerSlot * adSlots * 100) / 100,
    qrReads,
    qrPerThousand,
    sources: {
      visitors: setup.visitorsDay ? 'informado' : ai?.visitantesDia ? 'ia' : 'base',
      passersby: ai?.passantesDia ? 'ia' : 'base',
      profile: ai?.perfil ? 'ia' : 'base',
    },
    base: { street: streetOpen, visitors: visitorsBase },
  };
}

/** Faixa de preço para a conversa com o anunciante (±20%, arredondado a R$ 5). */
export function priceRange(value) {
  const r5 = (n) => Math.max(5, Math.round(n / 5) * 5);
  return { min: r5(value * 0.8), max: r5(value * 1.2) };
}

/**
 * Consulta do OpenStreetMap (Overpass) que conta o entorno de um ponto. Uma linha "out count" por grupo,
 * na ordem de AUDIENCE_OSM_KEYS; a última traz as ruas a 40 m para achar o tipo da rua.
 */
export const AUDIENCE_OSM_KEYS = ['shops', 'food', 'busStops', 'stations', 'schools', 'offices', 'health', 'banks'];

export function audienceQuery(lat, lon) {
  const a = (r) => `(around:${r},${Number(lat).toFixed(6)},${Number(lon).toFixed(6)})`;
  return `[out:json][timeout:25];
(nwr["shop"]${a(200)};);out count;
(nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub|food_court|ice_cream)$"]${a(200)};);out count;
(nwr["highway"="bus_stop"]${a(250)};nwr["public_transport"="platform"]${a(250)};);out count;
(nwr["railway"~"^(station|halt)$"]${a(500)};nwr["station"="subway"]${a(500)};);out count;
(nwr["amenity"~"^(school|university|college)$"]${a(400)};);out count;
(nwr["office"]${a(300)};);out count;
(nwr["amenity"~"^(hospital|clinic|doctors|dentist|pharmacy)$"]${a(300)};);out count;
(nwr["amenity"~"^(bank|atm)$"]${a(300)};);out count;
way["highway"]${a(40)};out tags;`;
}

const ROAD_RANK = ['trunk', 'primary', 'pedestrian', 'secondary', 'tertiary', 'unclassified', 'living_street', 'residential', 'footway', 'service'];

/** Lê a resposta do Overpass (elementos "count" na ordem da consulta e as ruas). */
export function parseAudienceOsm(json) {
  const els = Array.isArray(json?.elements) ? json.elements : [];
  const counts = els.filter((e) => e.type === 'count');
  const poi = {};
  AUDIENCE_OSM_KEYS.forEach((k, i) => { poi[k] = Number(counts[i]?.tags?.total) || 0; });
  const roads = els.filter((e) => e.type === 'way' && e.tags?.highway).map((e) => e.tags.highway);
  poi.road = ROAD_RANK.find((r) => roads.includes(r)) || (roads[0] || null);
  poi.roadName = els.find((e) => e.type === 'way' && e.tags?.highway === poi.road)?.tags?.name || '';
  return poi;
}

/** Texto do entorno para a IA e para o painel. */
export function describePoi(poi = {}) {
  const p = [];
  const add = (n, s, pl) => { if (n) p.push(`${n} ${n === 1 ? s : pl}`); };
  add(poi.shops, 'comércio', 'comércios');
  add(poi.food, 'lugar de comida', 'lugares de comida');
  add(poi.busStops, 'ponto de ônibus', 'pontos de ônibus');
  add(poi.stations, 'estação', 'estações');
  add(poi.schools, 'escola ou faculdade', 'escolas ou faculdades');
  add(poi.offices, 'escritório', 'escritórios');
  add(poi.health, 'serviço de saúde', 'serviços de saúde');
  add(poi.banks, 'banco ou caixa eletrônico', 'bancos ou caixas eletrônicos');
  const road = poi.road ? `rua do tipo ${ROAD_LABEL[poi.road] || poi.road}${poi.roadName ? ` (${poi.roadName})` : ''}` : 'tipo da rua não encontrado';
  return `${p.length ? p.join(', ') : 'quase nada mapeado'} ao redor; ${road}`;
}

export const ROAD_LABEL = {
  trunk: 'via expressa', primary: 'avenida principal', secondary: 'avenida', tertiary: 'rua de bairro movimentada',
  unclassified: 'rua comum', residential: 'rua residencial', living_street: 'rua de pedestres e carros', pedestrian: 'calçadão',
  footway: 'passagem de pedestres', service: 'acesso interno',
};

/** Ferramenta que a IA preenche (saída estruturada). */
export const AUDIENCE_AI_TOOL = {
  name: 'estimar_audiencia',
  description: 'Registra a estimativa de movimento de pessoas e o perfil do público de uma tela de mídia indoor no Brasil.',
  input_schema: {
    type: 'object',
    properties: {
      passantesDia: { type: 'integer', description: 'Pessoas que passam em frente ao estabelecimento por dia, no horário em que ele abre (a pé e em veículos que conseguem ver a fachada).' },
      visitantesDia: { type: 'integer', description: 'Clientes que entram no estabelecimento por dia.' },
      perfil: {
        type: 'object',
        description: 'Classe social do público, em porcentagem (soma 100).',
        properties: { ab: { type: 'integer' }, c: { type: 'integer' }, de: { type: 'integer' } },
        required: ['ab', 'c', 'de'],
      },
      faixaEtaria: { type: 'string', description: 'Faixa de idade predominante, ex.: "25 a 44 anos".' },
      generoPredominante: { type: 'string', enum: ['equilibrado', 'feminino', 'masculino'] },
      publico: { type: 'string', description: 'Quem é o público em uma frase, ex.: "trabalhadores do centro na hora do almoço e moradores do bairro".' },
      anunciantes: { type: 'array', items: { type: 'string' }, description: 'Até 5 tipos de anunciante que combinam com esse público.' },
      confianca: { type: 'string', enum: ['baixa', 'media', 'alta'] },
      justificativa: { type: 'string', description: 'Em até 3 frases, por que esses números.' },
    },
    required: ['passantesDia', 'visitantesDia', 'perfil', 'confianca', 'justificativa'],
  },
};

/** Normaliza o que a IA devolveu (nunca confia cegamente nos números). */
export function normalizeAudienceAi(x = {}) {
  const int = (v, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : null; };
  const perfil = normProfile(x.perfil, null);
  return {
    passantesDia: int(x.passantesDia, 80000),
    visitantesDia: int(x.visitantesDia, 30000),
    perfil: perfil && Number.isFinite(perfil.ab) ? perfil : null,
    faixaEtaria: String(x.faixaEtaria || '').slice(0, 40),
    generoPredominante: ['equilibrado', 'feminino', 'masculino'].includes(x.generoPredominante) ? x.generoPredominante : 'equilibrado',
    publico: String(x.publico || '').slice(0, 200),
    anunciantes: (Array.isArray(x.anunciantes) ? x.anunciantes : []).map((s) => String(s).slice(0, 40)).slice(0, 5),
    confianca: ['baixa', 'media', 'alta'].includes(x.confianca) ? x.confianca : 'baixa',
    justificativa: String(x.justificativa || '').slice(0, 600),
  };
}

/** Pergunta para a IA, com tudo que o servidor juntou. */
export function audiencePrompt({ name, unitName, city, state, population, setup, poi, hours }) {
  const seg = VENUE_SEGMENTS[setup.segment] || VENUE_SEGMENTS.outro;
  const place = AUDIENCE_PLACEMENTS[setup.placement] || AUDIENCE_PLACEMENTS.interna;
  const { hoursPerDay, daysPerWeek } = openSchedule(hours);
  return [
    'Estime o movimento de pessoas e o perfil do público desta tela de mídia indoor no Brasil.',
    `Tela: ${name || 'sem nome'}${unitName ? `, na unidade ${unitName}` : ''}.`,
    `Estabelecimento: ${seg.label}. Posição da TV: ${place.label}.`,
    `Local: ${[city, state].filter(Boolean).join(' - ') || 'cidade não identificada'}${population ? `, município com ${population.toLocaleString('pt-BR')} habitantes (IBGE)` : ''}.`,
    `Entorno pelo OpenStreetMap: ${describePoi(poi)}.`,
    `Funciona cerca de ${hoursPerDay} horas por dia, ${daysPerWeek} dias por semana.`,
    setup.visitorsDay ? `O cliente informou cerca de ${setup.visitorsDay} clientes por dia.` : '',
    'Use números conservadores e realistas para o Brasil. Se faltar informação, diga confiança baixa.',
  ].filter(Boolean).join('\n');
}

/**
 * Leituras do QR por tela nos últimos N dias (resposta de /v1/qr do servidor de mídias).
 * Leituras antigas, de antes da contagem por dia, entram pelo total da tela.
 */
export function qrReadsByScreen(qr = {}, days = 30, now = Date.now()) {
  const from = new Date(now - (days - 1) * 86400_000);
  const fromIso = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
  const out = {};
  for (const m of Object.values(qr?.media || {})) {
    for (const [sid, sc] of Object.entries(m?.screens || {})) {
      const n = sc?.days ? Object.entries(sc.days).filter(([d]) => d >= fromIso).reduce((a, [, v]) => a + (Number(v) || 0), 0) : Number(sc?.n) || 0;
      out[sid] = (out[sid] || 0) + n;
    }
  }
  return out;
}
