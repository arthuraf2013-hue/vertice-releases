/**
 * ASSISTENTE DE IA DO VÉRTICE: pedidos em texto que viram ações no painel.
 *
 * Aqui ficam as ferramentas (o que o assistente sabe fazer) e quem executa cada uma. O mesmo
 * código roda em dois lugares:
 *  - no painel (o chat do assistente): grava com o login de quem pediu, e as regras do Firestore
 *    conferem o papel da pessoa de novo;
 *  - no serviço da Vetta (servidor MCP, para usar pelo ChatGPT ou pelo Claude): grava com a conta
 *    de serviço, depois de conferir o papel do token e os grupos liberados pela empresa.
 *
 * Toda ação passa por duas etapas: `planAgentAction` resolve os nomes ("TV do caixa" → tela VTX-0003)
 * e devolve um resumo para a pessoa confirmar; `execAgentAction` só roda depois do "Confirmar".
 * Consultas (listar telas, mídias…) rodam direto.
 *
 * `ctx` = { store, cid, role, actor, now(), NOW, mediaServerUrl, rebuild(screenIds|null), qrStats?() }
 *   store: getDoc(path), getCol(path, { where }), set(path, data, merge), update(path, data),
 *          add(colPath, data) → id, batch(ops). NOW = "hora do servidor" de quem grava.
 */
import { screenStatus, STATUS_LABEL } from './status.js';
import { healthIssue } from './health.js';
import { ALERT_PRESETS, ALERT_THEMES, alertReach } from './signage.js';
import { STUDIO_TEMPLATES, studioFields } from './studio.js';
import { APP_THEMES, parsePrice, formatMoney } from './apps.js';
import { normalizeDaypart, daypartLabel, normalizeMediaQr, QR_POSITIONS, QR_SIZES, mediaSeconds, normalizeOnlyAt, mediaAllowedOn } from './manifest.js';
import { blocksForScreens, mediaScreens, quickPathOps, QUICK_BLOCK_NAME, QUICK_GRADE_NAME } from './ativacao.js';

export const ROLE_RANK = { viewer: 0, editor: 1, admin: 2, owner: 3 };
const rankOf = (r) => ROLE_RANK[r] ?? -1;

/** Grupos de ações que o administrador liga ou desliga (Empresa › Assistente de IA). */
export const AGENT_GROUPS = {
  telas: { label: 'Telas', desc: 'Reiniciar o player e pedir foto da tela.', minRole: 'admin' },
  conteudo: { label: 'Conteúdo', desc: 'Cadastrar mídias (inclusive as anexadas no chat), montar blocos e grades, programar mídia, dias e horários, QR na tela e artes no Estúdio.', minRole: 'editor' },
  alerta: { label: 'Alerta urgente', desc: 'Mandar e encerrar alertas nas telas.', minRole: 'editor' },
  precos: { label: 'Preços', desc: 'Mudar preço e oferta nas tabelas do Price.', minRole: 'editor' },
};

export const AGENT_DEFAULTS = {
  enabled: true,
  groups: { telas: true, conteudo: true, alerta: true, precos: true },
  mcp: false,
};

export function normalizeAgentSettings(a) {
  const x = a || {};
  const groups = {};
  for (const k of Object.keys(AGENT_GROUPS)) groups[k] = x.groups?.[k] !== false;
  return { enabled: x.enabled !== false, groups, mcp: !!x.mcp, whatsapp: { enabled: x.whatsapp?.enabled === true, media: x.whatsapp?.media !== false } };
}

const DAYS = { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Dias da semana: 0=domingo, 1=segunda … 6=sábado. Ex.: segunda a sexta = [1,2,3,4,5].' };
const TIME = (d) => ({ type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$|^24:00$', description: d });

/**
 * As ferramentas. `group` null = consulta (roda sem confirmação). `minRole` = papel mínimo.
 */
export const AGENT_TOOLS = [
  {
    name: 'listar_telas', title: 'Ver telas', group: null, minRole: 'viewer',
    description: 'Lista as telas da empresa com a situação de cada uma (online, offline, atenção), unidade, o que está passando e problemas (tela preta, imagem parada). Use para "quais telas estão fora do ar?".',
    input_schema: { type: 'object', properties: {
      filtro: { type: 'string', enum: ['todas', 'fora_do_ar', 'com_problema'], description: 'fora_do_ar = offline ou sem contato; com_problema = fora do ar, atenção ou tela parada.' },
      unidade: { type: 'string', description: 'Nome (ou parte) da unidade, para filtrar.' },
    } },
  },
  {
    name: 'ver_tela', title: 'Detalhes da tela', group: null, minRole: 'viewer',
    description: 'Mostra os detalhes de uma tela: situação, versão do player, aparelho, o que passa agora, programações que valem para ela e problemas.',
    input_schema: { type: 'object', properties: { tela: { type: 'string', description: 'Nome ou código (VTX-0001) da tela.' } }, required: ['tela'] },
  },
  {
    name: 'listar_midias', title: 'Ver mídias', group: null, minRole: 'viewer',
    description: 'Procura mídias (imagens, vídeos, aplicativos e peças do Estúdio) pelo nome, com validade, dias e horários e se tem QR na tela.',
    input_schema: { type: 'object', properties: {
      busca: { type: 'string', description: 'Parte do nome. Vazio = as mais recentes.' },
      tipo: { type: 'string', enum: ['image', 'video', 'app'] },
    } },
  },
  {
    name: 'listar_unidades', title: 'Ver unidades', group: null, minRole: 'viewer',
    description: 'Lista as unidades (lojas) e grupos de telas, com quantas telas cada um tem e as tabelas do Price.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'leituras_qr', title: 'Leituras do QR', group: null, minRole: 'viewer',
    description: 'Quantas pessoas leram o QR das mídias (total, por tela e por dia).',
    input_schema: { type: 'object', properties: { midia: { type: 'string', description: 'Nome da mídia (vazio = todas com QR).' } } },
  },
  {
    name: 'situacao_cadastro', title: 'Conferir o cadastro', group: null, minRole: 'viewer',
    description: 'Mostra o que já está cadastrado e o que falta para as TVs passarem a programação: mídias fora de qualquer bloco, blocos vazios ou fora das grades, grades em rascunho, telas sem grade e mídias vencidas. Use no começo do acompanhamento e sempre que for perguntar à pessoa os blocos ou grades que faltam.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'mostrar_na_tela', title: 'Mostrar na tela', group: null, minRole: 'viewer',
    description: 'Abre o tutorial na tela, um plano acima do painel: escurece o resto, destaca onde clicar e explica passo a passo. Use quando a pessoa perguntar "como faço", "onde fica" ou preferir fazer sozinha: perfil (tipo do negócio e kit), midias (enviar e ajustar), blocos (montar playlists), grades (horários e publicar) ou conferir (ver como na tela).',
    input_schema: { type: 'object', properties: { tutorial: { type: 'string', enum: ['perfil', 'midias', 'blocos', 'grades', 'conferir'] } }, required: ['tutorial'] },
  },
  {
    name: 'listar_blocos', title: 'Ver blocos', group: null, minRole: 'viewer',
    description: 'Lista os blocos (playlists): as mídias de cada um, na ordem, o tempo total da volta e em quais grades ele entra.',
    input_schema: { type: 'object', properties: { busca: { type: 'string', description: 'Parte do nome do bloco (vazio = todos).' } } },
  },
  {
    name: 'listar_grades', title: 'Ver grades', group: null, minRole: 'viewer',
    description: 'Lista as grades (programações): situação (publicada ou rascunho), em quais telas valem e qual bloco passa em cada dia e horário.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'cadastrar_midia', title: 'Cadastrar mídia', group: 'conteudo', minRole: 'editor',
    description: 'Completa o cadastro de uma mídia que já está em Mídias (por exemplo, a que a pessoa acabou de anexar no chat): nome, tempo na tela, validade, dias e horários, anunciante e observações. Pergunte o que faltar antes de chamar. Uma chamada por mídia.',
    input_schema: { type: 'object', properties: {
      midia: { type: 'string', description: 'Nome atual da mídia (o nome do arquivo anexado) ou o id entre colchetes, ex.: [id:abc123].' },
      nome: { type: 'string', description: 'Nome novo, claro para a pessoa (ex.: "Promoção pão francês - novembro").' },
      duracao: { type: 'integer', minimum: 3, maximum: 600, description: 'Segundos na tela (só imagem; vídeo usa a própria duração).' },
      validade_inicio: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Começa a passar em (AAAA-MM-DD).' },
      validade_fim: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Para de passar depois de (AAAA-MM-DD).' },
      dias: DAYS, inicio: TIME('Só passa a partir de HH:MM (opcional).'), fim: TIME('Só passa até HH:MM (opcional).'),
      anunciante: { type: 'string', description: 'Nome do anunciante já cadastrado, se a mídia for de um anunciante.' },
      observacoes: { type: 'string', maxLength: 500, description: 'Observações da pessoa sobre a mídia (para que serve, cuidados, quem pediu, onde deve passar).' },
    }, required: ['midia'] },
  },
  {
    name: 'montar_bloco', title: 'Montar bloco', group: 'conteudo', minRole: 'editor',
    description: 'Cria um bloco (playlist) ou põe mídias num bloco que já existe, na ordem dada. Ex.: bloco "Café da manhã" com as mídias X e Y. Se o bloco não existir, ele é criado.',
    input_schema: { type: 'object', properties: {
      bloco: { type: 'string', description: 'Nome do bloco.' },
      midias: { type: 'array', items: { type: 'string' }, description: 'Nomes das mídias (ou [id:...]), na ordem em que devem passar.' },
      modo: { type: 'string', enum: ['adicionar', 'substituir'], description: 'adicionar = no fim do bloco (padrão); substituir = o bloco fica só com estas mídias.' },
      duracao: { type: 'integer', minimum: 3, maximum: 600, description: 'Segundos de cada imagem neste bloco (opcional; sem isso vale o tempo da mídia).' },
      observacoes: { type: 'string', maxLength: 500, description: 'Observações do bloco (para que serve, quando usar).' },
    }, required: ['bloco'] },
  },
  {
    name: 'montar_grade', title: 'Montar grade', group: 'conteudo', minRole: 'editor',
    description: 'Cria ou muda uma grade (programação): qual bloco passa em cada dia e horário e em quais telas. Ex.: "Grade da loja": Café da manhã de segunda a sábado das 6h às 11h, Almoço das 11h às 15h, nas telas da unidade Centro. Publicada, as TVs passam a seguir na hora.',
    input_schema: { type: 'object', properties: {
      grade: { type: 'string', description: 'Nome da grade.' },
      faixas: { type: 'array', description: 'Faixas de horário. Sem faixas = só o bloco padrão o dia todo.', items: { type: 'object', properties: {
        bloco: { type: 'string' }, dias: DAYS, inicio: TIME('HH:MM'), fim: TIME('HH:MM (24:00 = fim do dia)'),
      }, required: ['bloco', 'inicio', 'fim'] } },
      bloco_padrao: { type: 'string', description: 'Bloco que passa nos horários sem faixa (opcional).' },
      todas: { type: 'boolean', description: 'true = todas as telas da empresa.' },
      unidade: { type: 'string' }, grupo: { type: 'string' }, telas: { type: 'array', items: { type: 'string' } },
      modo: { type: 'string', enum: ['adicionar', 'substituir'], description: 'Se a grade já existe: adicionar faixas (padrão) ou substituir todas.' },
      publicar: { type: 'boolean', description: 'false = deixa em rascunho. Padrão: publica.' },
    }, required: ['grade'] },
  },
  {
    name: 'reiniciar_tela', title: 'Reiniciar tela', group: 'telas', minRole: 'admin',
    description: 'Reinicia (ou só recarrega) o player de uma ou mais telas. A tela precisa estar com internet para receber.',
    input_schema: { type: 'object', properties: {
      telas: { type: 'array', items: { type: 'string' }, description: 'Nomes ou códigos das telas. Use ["fora_do_ar"] para as que estão com problema.' },
      modo: { type: 'string', enum: ['reiniciar', 'recarregar'] },
    }, required: ['telas'] },
  },
  {
    name: 'foto_da_tela', title: 'Foto da tela', group: 'telas', minRole: 'admin',
    description: 'Pede para a TV tirar uma foto do que está mostrando. A foto aparece em Capturas.',
    input_schema: { type: 'object', properties: { tela: { type: 'string' } }, required: ['tela'] },
  },
  {
    name: 'horario_da_midia', title: 'Dias e horários da mídia', group: 'conteudo', minRole: 'editor',
    description: 'Define em que dias e horários uma mídia pode passar (vale em todas as playlists). Ex.: "deixe a mídia Odontologia só de segunda a sexta, das 8h às 18h". Use sempre=true para tirar a restrição.',
    input_schema: { type: 'object', properties: {
      midia: { type: 'string' }, dias: DAYS, inicio: TIME('Início, HH:MM.'), fim: TIME('Fim, HH:MM (24:00 = fim do dia).'),
      sempre: { type: 'boolean', description: 'true = volta a passar a qualquer hora.' },
    }, required: ['midia'] },
  },
  {
    name: 'midia_nas_telas', title: 'Mídia nas telas', group: 'conteudo', minRole: 'editor',
    description: 'Põe uma mídia para passar em telas pela programação que elas já seguem: a mídia entra no bloco (playlist) que essas telas passam. Ex.: "adicione essa mídia às telas Parrilha Grill e Parrilha Grill 2". Se as telas passam mais de um bloco, a ferramenta devolve a lista numerada: pergunte em qual bloco entra e chame de novo com "bloco". Só passa nas telas pedidas, mesmo que o bloco vá para outras. Se as telas ainda não têm grade, ela põe a mídia para passar o dia todo nelas (bloco Principal).',
    input_schema: { type: 'object', properties: {
      midia: { type: 'string', description: 'Nome da mídia ou [id:...] de um anexo.' },
      telas: { type: 'array', items: { type: 'string' }, description: 'Telas (nome ou código).' },
      unidade: { type: 'string', description: 'Todas as telas desta unidade.' },
      grupo: { type: 'string', description: 'Todas as telas deste grupo.' },
      todas: { type: 'boolean', description: 'Todas as telas da empresa.' },
      bloco: { type: 'string', description: 'Nome do bloco (ou o número da lista que a ferramenta devolveu).' },
      segundos: { type: 'integer', minimum: 3, maximum: 600, description: 'Tempo na tela (imagem). Vazio = o padrão da mídia.' },
    }, required: ['midia'] },
  },
  {
    name: 'programar_midia', title: 'Programar mídia', group: 'conteudo', minRole: 'editor',
    description: 'Põe uma mídia para passar em telas, numa faixa de horário, por cima da programação normal. Ex.: "põe a promoção X nas telas da unidade Centro das 11h às 14h". Cria uma programação publicada só com essa mídia.',
    input_schema: { type: 'object', properties: {
      midia: { type: 'string' },
      unidade: { type: 'string', description: 'Todas as telas desta unidade.' },
      grupo: { type: 'string', description: 'Todas as telas deste grupo.' },
      telas: { type: 'array', items: { type: 'string' }, description: 'Telas específicas.' },
      dias: DAYS, inicio: TIME('Início, HH:MM.'), fim: TIME('Fim, HH:MM.'),
      ate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Último dia (AAAA-MM-DD). Vazio = sem data para acabar.' },
    }, required: ['midia', 'inicio', 'fim'] },
  },
  {
    name: 'qr_na_midia', title: 'QR na tela', group: 'conteudo', minRole: 'editor',
    description: 'Liga ou desliga o QR rastreável por cima de uma mídia (conta quantas pessoas leram). Destino: um link ou um WhatsApp. Ex.: "ligue o QR da mídia Odontologia levando para o nosso WhatsApp".',
    input_schema: { type: 'object', properties: {
      midia: { type: 'string' }, ligar: { type: 'boolean' },
      tipo: { type: 'string', enum: ['link', 'whatsapp'] },
      destino: { type: 'string', description: 'Link (https://…) ou telefone com DDD. Para "nosso WhatsApp", use o WhatsApp da empresa se for informado; se não, pergunte.' },
      mensagem: { type: 'string', description: 'Mensagem pronta do WhatsApp (opcional).' },
      texto: { type: 'string', description: 'Texto embaixo do QR (até 40 letras). Padrão: "Aponte a câmera".' },
      posicao: { type: 'string', enum: Object.keys(QR_POSITIONS) }, tamanho: { type: 'string', enum: Object.keys(QR_SIZES) },
    }, required: ['midia', 'ligar'] },
  },
  {
    name: 'alerta_urgente', title: 'Alerta urgente', group: 'alerta', minRole: 'editor',
    description: 'Manda (ou encerra) um alerta que cobre as telas na hora, com sirene e voz: evacuação, incêndio, criança perdida, aviso importante.',
    input_schema: { type: 'object', properties: {
      acao: { type: 'string', enum: ['enviar', 'encerrar'] },
      modelo: { type: 'string', enum: ALERT_PRESETS.map((p) => p.key) },
      titulo: { type: 'string', maxLength: 40 }, mensagem: { type: 'string', maxLength: 220 },
      cor: { type: 'string', enum: Object.keys(ALERT_THEMES) },
      minutos: { type: 'integer', minimum: 0, maximum: 480, description: '0 = até encerrar.' },
      unidade: { type: 'string', description: 'Só as telas desta unidade (vazio = todas).' },
      telas: { type: 'array', items: { type: 'string' } },
    }, required: ['acao'] },
  },
  {
    name: 'criar_arte', title: 'Criar arte', group: 'conteudo', minRole: 'editor',
    description: 'Cria uma peça no Estúdio (oferta, aviso, evento ou boas-vindas) com textos e cores. A peça vai para Mídias para a pessoa conferir antes de pôr numa playlist. Ex.: "crie uma arte de Black Friday com 20% OFF, fundo preto e dourado". Não invente preço que não foi dito.',
    input_schema: { type: 'object', properties: {
      modelo: { type: 'string', enum: ['offer', 'notice', 'event', 'welcome'] },
      nome: { type: 'string', description: 'Nome da peça em Mídias.' },
      campos: { type: 'object', description: 'offer: badge, product, detail, oldPrice, price, unit, footnote. notice: overline, title, text, icon (info|clock|alert|heart|star|gift). event: overline, title, date, time, place. welcome: overline, title, text.' },
      cores: { type: 'object', properties: { bg: { type: 'string' }, fg: { type: 'string' }, accent: { type: 'string' } }, description: 'Cores em hexadecimal (#000000). Ex.: preto e dourado = bg #0B0B0B, fg #FFFFFF, accent #D4AF37.' },
    }, required: ['modelo', 'campos'] },
  },
  {
    name: 'atualizar_preco', title: 'Atualizar preço', group: 'precos', minRole: 'editor',
    description: 'Muda o preço, a oferta ou esconde um produto numa tabela do Price. Ex.: "muda o pão francês para 14,90 o kg".',
    input_schema: { type: 'object', properties: {
      produto: { type: 'string' }, tabela: { type: 'string', description: 'Nome da tabela (se houver mais de uma).' },
      preco: { type: 'string', description: 'Novo preço (ex.: 14,90).' },
      oferta: { type: 'string', description: 'Preço de oferta ("por"). "" tira a oferta.' },
      esconder: { type: 'boolean' },
    }, required: ['produto'] },
  },
];

const TOOL_BY_NAME = new Map(AGENT_TOOLS.map((t) => [t.name, t]));
export const agentTool = (name) => TOOL_BY_NAME.get(name) || null;
export const isAgentAction = (name) => !!agentTool(name)?.group;

/** Ferramentas que esta pessoa pode usar, com o que a empresa liberou. */
export function agentToolsFor(role, settings) {
  const s = normalizeAgentSettings(settings);
  return AGENT_TOOLS.filter((t) => rankOf(role) >= rankOf(t.minRole) && (!t.group || s.groups[t.group]));
}

/** Formato da API da Anthropic (name, description, input_schema). */
export const toolSpec = (t) => ({ name: t.name, description: t.description, input_schema: t.input_schema });

/** Por que a pessoa não pode usar a ferramenta (null = pode). */
export function agentDenied(name, role, settings) {
  const t = agentTool(name);
  if (!t) return 'Ferramenta desconhecida.';
  const s = normalizeAgentSettings(settings);
  if (!s.enabled) return 'O assistente está desligado nesta empresa.';
  if (t.group && !s.groups[t.group]) return `A empresa desligou as ações de "${AGENT_GROUPS[t.group].label}" para o assistente.`;
  if (rankOf(role) < rankOf(t.minRole)) return `Só ${t.minRole === 'admin' ? 'administradores' : 'editores ou administradores'} podem ${t.title.toLowerCase()}.`;
  return null;
}

/* ---------------- Procurar por nome ---------------- */

export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const STOP = new Set(['a', 'o', 'as', 'os', 'da', 'do', 'das', 'dos', 'de', 'tv', 'tela', 'telas', 'midia', 'na', 'no', 'em']);
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));

/**
 * Acha itens pelo nome: igual > começa com > contém > todas as palavras. Devolve os empatados no
 * melhor nível (mais de um = ambíguo).
 */
export function findByName(list, query, label = (x) => x.name, extra = () => []) {
  const q = fold(query);
  if (!q) return [];
  const qw = words(query);
  const score = (x) => {
    const names = [label(x), ...extra(x)].map(fold).filter(Boolean);
    let best = 0;
    for (const n of names) {
      if (n === q) best = Math.max(best, 4);
      else if (n.startsWith(q)) best = Math.max(best, 3);
      else if (n.includes(q)) best = Math.max(best, 2);
      else if (qw.length && qw.every((w) => n.includes(w))) best = Math.max(best, 1);
    }
    return best;
  };
  const scored = list.map((x) => [x, score(x)]).filter(([, s]) => s > 0);
  const top = Math.max(0, ...scored.map(([, s]) => s));
  return scored.filter(([, s]) => s === top).map(([x]) => x);
}

class AgentError extends Error {}
const fail = (msg) => { throw new AgentError(msg); };

function one(list, query, what, label = (x) => x.name, extra) {
  const found = findByName(list, query, label, extra);
  if (!found.length) fail(`Não achei ${what} "${query}".${list.length ? ` Opções: ${list.slice(0, 12).map(label).join(', ')}.` : ''}`);
  if (found.length > 1) fail(`Achei mais de ${what === 'a tela' || what === 'a mídia' || what === 'a unidade' || what === 'a tabela' ? 'uma' : 'um'} com "${query}": ${found.slice(0, 8).map(label).join(', ')}. Qual delas?`);
  return found[0];
}

const scrLabel = (s) => `${s.name}${s.code ? ` (${s.code})` : ''}`;
const DAY_NAME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const toMs = (v) => (v == null ? null : typeof v === 'number' ? v : v.toMillis ? v.toMillis() : v.seconds ? v.seconds * 1000 : Date.parse(v) || null);
const ago = (ms, now) => {
  if (!ms) return 'nunca';
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 48 * 60) return `há ${Math.round(m / 60)} h`;
  return `há ${Math.round(m / 1440)} dias`;
};

/* ---------------- Dados ---------------- */

async function load(ctx, ...what) {
  const base = `companies/${ctx.cid}`;
  const out = {};
  await Promise.all(what.map(async (w) => {
    if (w === 'company') out.company = (await ctx.store.getDoc(base)) || {};
    else out[w] = (await ctx.store.getCol(`${base}/${w}`)).map((d) => ({ ...d, lastSeen: toMs(d.lastSeen) }));
  }));
  return out;
}

function screensMatching(all, names, units) {
  const out = [];
  for (const n of names || []) {
    const s = one(all, n, 'a tela', scrLabel, (x) => [x.name, x.code, units?.find((u) => u.id === x.unitId) ? `${x.name} ${units.find((u) => u.id === x.unitId).name}` : '']);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

const problemOf = (s, company, now) => {
  const st = screenStatus(s, now);
  const h = healthIssue(s, company?.alerts?.health, now);
  return { st, h, bad: st.key === 'offline' || st.key === 'warn' || st.key === 'idle' || !!h };
};


/* ---------------- Cadastro: mídias, blocos e grades ---------------- */

const ID_REF = /^\[?id:([A-Za-z0-9_-]{1,64})\]?$/;
/** Mídia pelo nome ou pela referência [id:...] (o que o chat usa para os anexos). */
function mediaRef(media, q) {
  const m = ID_REF.exec(String(q || '').trim());
  if (m) {
    const x = media.find((d) => d.id === m[1]);
    if (!x) fail(`Não achei a mídia ${q}.`);
    return x;
  }
  return one(media, q, 'a mídia');
}
const secText = (s) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`);
const slotText = (sl, plName) => `${daysText(cleanDays(sl.days).length ? cleanDays(sl.days) : [0, 1, 2, 3, 4, 5, 6])}, ${sl.start} às ${sl.end}: ${plName}`;
const blockSeconds = (pl, byId) => (pl.items || []).reduce((t, it) => t + (Number(it.durationSec) || mediaSeconds(byId.get(it.mediaId)) || 0), 0);
const scheduleReaches = (sc, s) => (sc.screenIds || []).includes(s.id) || (sc.groupIds || []).some((g) => (s.groupIds || []).includes(g));

/** Telas de uma grade: todas, unidade, grupo ou telas. */
function scheduleTargets(input, { screens, units, groups }) {
  if (input.todas) return { screenIds: screens.map((s) => s.id), groupIds: [], where: 'todas as telas', count: screens.length };
  if (input.unidade) {
    const u = one(units, input.unidade, 'a unidade');
    const list = screens.filter((s) => s.unitId === u.id);
    return { screenIds: list.map((s) => s.id), groupIds: [], where: `as telas da unidade ${u.name}`, count: list.length };
  }
  if (input.grupo) {
    const g = one(groups, input.grupo, 'o grupo');
    return { screenIds: [], groupIds: [g.id], where: `o grupo ${g.name}`, count: screens.filter((s) => (s.groupIds || []).includes(g.id)).length };
  }
  if (input.telas?.length) {
    const list = screensMatching(screens, input.telas, units);
    return { screenIds: list.map((s) => s.id), groupIds: [], where: list.map(scrLabel).join(', '), count: list.length };
  }
  return null;
}

/* ---------------- Consultas ---------------- */

const READERS = {

  async situacao_cadastro(input, ctx) {
    const { media, playlists, schedules, screens } = await load(ctx, 'media', 'playlists', 'schedules', 'screens');
    const content = media.filter((m) => m.type !== 'app' || m.app?.kind === 'studio');
    const inBlock = new Set(playlists.flatMap((p) => (p.items || []).map((i) => i.mediaId)));
    const published = schedules.filter((x) => x.status === 'published');
    const usedBlocks = new Set(schedules.flatMap((x) => [...(x.slots || []).map((sl) => sl.playlistId), x.fallbackPlaylistId].filter(Boolean)));
    const today = new Date(ctx.now()).toISOString().slice(0, 10);
    const loose = content.filter((m) => !inBlock.has(m.id));
    const empty = playlists.filter((p) => !(p.items || []).length);
    const unused = playlists.filter((p) => (p.items || []).length && !usedBlocks.has(p.id));
    const drafts = schedules.filter((x) => x.status !== 'published');
    const bare = screens.filter((s) => !published.some((x) => scheduleReaches(x, s)));
    const expired = content.filter((m) => m.validTo && m.validTo < today);
    const noNotes = content.filter((m) => !m.notes).length;
    const lines = [
      `Cadastro: ${content.length} mídias, ${playlists.length} blocos, ${schedules.length} grades (${published.length} publicadas), ${screens.length} telas.`,
    ];
    const missing = [];
    if (!content.length) missing.push('Nenhuma mídia ainda: anexe imagens ou vídeos aqui no chat ou envie em Conteúdo › Mídias.');
    if (loose.length) missing.push(`${loose.length} mídia(s) fora de qualquer bloco: ${loose.slice(0, 10).map((m) => m.name).join(', ')}${loose.length > 10 ? '…' : ''}.`);
    if (content.length && !playlists.length) missing.push('Nenhum bloco ainda: um bloco é a sequência de mídias que a TV repete (ex.: Café da manhã, Almoço, Institucional).');
    if (empty.length) missing.push(`Bloco(s) vazio(s): ${empty.map((p) => p.name).join(', ')}.`);
    if (unused.length) missing.push(`Bloco(s) fora de qualquer grade: ${unused.map((p) => p.name).join(', ')}.`);
    if (playlists.length && !schedules.length) missing.push('Nenhuma grade ainda: a grade diz qual bloco passa em cada dia e horário, e em quais telas.');
    if (drafts.length) missing.push(`Grade(s) em rascunho (as TVs não seguem): ${drafts.map((x) => x.name).join(', ')}.`);
    if (bare.length && screens.length) missing.push(`Tela(s) sem grade publicada: ${bare.slice(0, 10).map(scrLabel).join(', ')}.`);
    if (!screens.length) missing.push('Nenhuma tela pareada ainda (Operação › Telas › Parear tela).');
    if (expired.length) missing.push(`Mídia(s) vencida(s), que não passam mais: ${expired.slice(0, 8).map((m) => m.name).join(', ')}.`);
    lines.push(missing.length ? `Falta:\n- ${missing.join('\n- ')}` : 'Nada faltando: as telas têm grade publicada e todas as mídias estão em blocos.');
    if (content.length && noNotes) lines.push(`${noNotes} mídia(s) sem observações.`);
    return {
      text: lines.join('\n'),
      data: { media: content.length, blocks: playlists.length, grids: schedules.length, published: published.length, screens: screens.length, loose: loose.length, missing: missing.length },
    };
  },

  async mostrar_na_tela(input, ctx) {
    const id = ['perfil', 'midias', 'blocos', 'grades', 'conferir'].includes(input.tutorial) ? input.tutorial : null;
    if (!id) fail('Tutorial desconhecido. Use perfil, midias, blocos, grades ou conferir.');
    if (!ctx.showTour) return { text: 'Este painel não abre tutoriais na tela. Explique o caminho em texto.' };
    ctx.showTour(id);
    return { text: `Tutorial "${id}" aberto na tela. Diga em uma frase que é só seguir o destaque dourado e que você continua aqui depois.` };
  },

  async listar_blocos(input, ctx) {
    const { media, playlists, schedules } = await load(ctx, 'media', 'playlists', 'schedules');
    const byId = new Map(media.map((m) => [m.id, m]));
    let list = input.busca ? findByName(playlists, input.busca) : playlists;
    if (!list.length) return { text: input.busca ? `Nenhum bloco com "${input.busca}".` : 'Nenhum bloco ainda.' };
    list = list.slice(0, 20);
    const lines = list.map((p) => {
      const names = (p.items || []).map((i) => byId.get(i.mediaId)?.name || 'mídia apagada');
      const grids = schedules.filter((x) => (x.slots || []).some((sl) => sl.playlistId === p.id) || x.fallbackPlaylistId === p.id).map((x) => x.name);
      return `- ${p.name}: ${names.length} mídia(s), volta de ${secText(blockSeconds(p, byId))}${grids.length ? ` · nas grades ${grids.join(', ')}` : ' · fora de grade'}${names.length ? `\n  ${names.slice(0, 12).join(' → ')}${names.length > 12 ? ' …' : ''}` : ''}${p.notes ? `\n  Obs.: ${p.notes}` : ''}`;
    });
    return { text: lines.join('\n') };
  },

  async listar_grades(input, ctx) {
    const { playlists, schedules, screens, groups } = await load(ctx, 'playlists', 'schedules', 'screens', 'groups');
    if (!schedules.length) return { text: 'Nenhuma grade ainda.' };
    const pl = (id) => playlists.find((p) => p.id === id)?.name || 'bloco apagado';
    const lines = schedules.slice(0, 20).map((x) => {
      const where = [
        ...(x.groupIds || []).map((g) => `grupo ${groups.find((y) => y.id === g)?.name || '?'}`),
        ...(x.screenIds || []).map((id) => screens.find((y) => y.id === id)?.name).filter(Boolean),
      ];
      const reach = screens.filter((s) => scheduleReaches(x, s)).length;
      return `- ${x.name} (${x.status === 'published' ? 'publicada' : 'rascunho'}) · ${reach} tela(s)${where.length ? `: ${where.slice(0, 6).join(', ')}` : ''}\n${(x.slots || []).map((sl) => `  ${slotText(sl, pl(sl.playlistId))}`).join('\n') || '  sem faixas'}${x.fallbackPlaylistId ? `\n  Fora das faixas: ${pl(x.fallbackPlaylistId)}` : ''}`;
    });
    return { text: lines.join('\n') };
  },
  async listar_telas(input, ctx) {
    const now = ctx.now();
    const { screens, units, company } = await load(ctx, 'screens', 'units', 'company');
    let list = screens;
    if (input.unidade) {
      const u = one(units, input.unidade, 'a unidade');
      list = list.filter((s) => s.unitId === u.id);
    }
    const rows = list.map((s) => ({ s, ...problemOf(s, company, now) }));
    const filtro = input.filtro || 'todas';
    const shown = rows.filter((r) => filtro === 'todas' || (filtro === 'fora_do_ar' ? ['offline', 'warn', 'idle'].includes(r.st.key) : r.bad));
    if (!shown.length) return { text: filtro === 'todas' ? 'Nenhuma tela cadastrada.' : 'Nenhuma tela com problema agora. Todas estão no ar.' };
    const unitName = (id) => units.find((u) => u.id === id)?.name || 'sem unidade';
    const lines = shown.map(({ s, st, h }) => `- ${scrLabel(s)} · ${unitName(s.unitId)} · ${STATUS_LABEL[st.key]}${st.key !== 'online' ? ` (${st.reason}; último contato ${ago(s.lastSeen, now)})` : ''}${h ? ` · ${h.label} há ${h.minutes} min` : ''}${s.nowPlaying?.name && st.key === 'online' ? ` · passando: ${s.nowPlaying.name}` : ''}`);
    const bad = rows.filter((r) => r.bad).length;
    return { text: `${shown.length} de ${rows.length} telas${filtro !== 'todas' ? ' com problema' : ` (${bad} com problema)`}:\n${lines.join('\n')}`, data: shown.map(({ s, st, h }) => ({ id: s.id, name: s.name, code: s.code, status: st.key, health: h?.kind || null })) };
  },

  async ver_tela(input, ctx) {
    const now = ctx.now();
    const { screens, units, schedules, groups, company } = await load(ctx, 'screens', 'units', 'schedules', 'groups', 'company');
    const s = screensMatching(screens, [input.tela], units)[0];
    const { st, h } = problemOf(s, company, now);
    const gset = new Set(s.groupIds || []);
    const sch = schedules.filter((x) => x.status === 'published' && ((x.screenIds || []).includes(s.id) || (x.groupIds || []).some((g) => gset.has(g))));
    const lines = [
      `${scrLabel(s)} · ${units.find((u) => u.id === s.unitId)?.name || 'sem unidade'}`,
      `Situação: ${STATUS_LABEL[st.key]} (${st.reason}). Último contato ${ago(s.lastSeen, now)}.`,
      h ? `Problema: ${h.label} há ${h.minutes} min.` : null,
      `Player ${s.appVersion ? `v${s.appVersion}` : 'sem versão'} · ${s.platform || '?'}${s.model ? ` · ${s.model}` : ''}${s.resolution ? ` · ${s.resolution}` : ''}`,
      s.nowPlaying?.name ? `Passando agora: ${s.nowPlaying.name}` : null,
      `Grupos: ${(s.groupIds || []).map((g) => groups.find((x) => x.id === g)?.name).filter(Boolean).join(', ') || 'nenhum'}`,
      `Programações publicadas: ${sch.map((x) => x.name).join(', ') || 'nenhuma'}`,
    ].filter(Boolean);
    return { text: lines.join('\n') };
  },

  async listar_midias(input, ctx) {
    const { media } = await load(ctx, 'media');
    let list = media.filter((m) => !input.tipo || m.type === input.tipo);
    if (input.busca) list = findByName(list, input.busca);
    else list = list.sort((a, b) => (toMs(b.createdAt) || 0) - (toMs(a.createdAt) || 0));
    if (!list.length) return { text: input.busca ? `Nenhuma mídia com "${input.busca}".` : 'Nenhuma mídia cadastrada.' };
    const kind = (m) => (m.type === 'video' ? 'vídeo' : m.type === 'image' ? 'imagem' : m.app?.kind === 'studio' ? 'peça do Estúdio' : `aplicativo ${m.app?.kind || ''}`.trim());
    const lines = list.slice(0, 30).map((m) => {
      const extra = [
        m.validFrom || m.validTo ? `válida ${m.validFrom || '…'} a ${m.validTo || '…'}` : null,
        normalizeDaypart(m.daypart) ? daypartLabel(m.daypart) : null,
        normalizeMediaQr(m.qr) ? 'com QR' : null,
        m.notes ? `obs.: ${String(m.notes).slice(0, 80)}` : null,
      ].filter(Boolean);
      return `- ${m.name} (${kind(m)})${extra.length ? ` · ${extra.join(' · ')}` : ''}`;
    });
    return { text: `${list.length} mídia(s)${list.length > 30 ? ', mostrando 30' : ''}:\n${lines.join('\n')}` };
  },

  async listar_unidades(input, ctx) {
    const { units, groups, screens, priceLists, company } = await load(ctx, 'units', 'groups', 'screens', 'priceLists', 'company');
    const n = (f) => screens.filter(f).length;
    return { text: [
      `Empresa: ${company.name || ''} · ${screens.length} telas`,
      `Unidades: ${units.map((u) => `${u.name} (${n((s) => s.unitId === u.id)} telas)`).join(', ') || 'nenhuma'}`,
      `Grupos: ${groups.map((g) => `${g.name} (${n((s) => (s.groupIds || []).includes(g.id))} telas)`).join(', ') || 'nenhum'}`,
      `Tabelas do Price: ${priceLists.map((l) => `${l.name || l.title} (${(l.items || []).length} produtos)`).join(', ') || 'nenhuma'}`,
    ].join('\n') };
  },

  async leituras_qr(input, ctx) {
    if (!ctx.qrStats) return { text: 'As leituras do QR ficam no servidor de mídias e não estão disponíveis por aqui. Veja em Relatórios › Leituras de QR.' };
    const [{ media, screens }, stats] = await Promise.all([load(ctx, 'media', 'screens'), ctx.qrStats()]);
    let list = media.filter((m) => stats?.media?.[m.id]);
    if (input.midia) list = findByName(list.length ? list : media, input.midia).filter((m) => stats?.media?.[m.id]);
    if (!list.length) return { text: input.midia ? `A mídia "${input.midia}" ainda não teve leituras.` : 'Nenhuma leitura de QR ainda.' };
    const scr = (id) => screens.find((s) => s.id === id)?.name || id;
    const lines = list.map((m) => {
      const q = stats.media[m.id];
      const top = Object.entries(q.screens || {}).sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([id, v]) => `${scr(id)}: ${v.n}`).join(', ');
      return `- ${m.name}: ${q.total} leituras (${q.unique || q.total} aparelhos)${q.last ? `, última ${ago(q.last, ctx.now())}` : ''}${top ? ` · ${top}` : ''}`;
    });
    return { text: lines.join('\n') };
  },
};

/** Roda uma consulta. Devolve { ok, text }. */
export async function runAgentRead(name, input, ctx) {
  try {
    if (!READERS[name]) fail('Esta ferramenta é uma ação e precisa de confirmação.');
    return { ok: true, ...(await READERS[name](input || {}, ctx)) };
  } catch (e) {
    if (e instanceof AgentError) return { ok: false, text: e.message };
    throw e;
  }
}

/* ---------------- Ações: planejar ---------------- */

const hhmm = (t, d) => (/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(String(t || '')) ? t : d);
const daysText = (days) => {
  const k = [...days].sort().join(',');
  if (k === '0,1,2,3,4,5,6') return 'todos os dias';
  if (k === '1,2,3,4,5') return 'de segunda a sexta';
  if (k === '1,2,3,4,5,6') return 'de segunda a sábado';
  if (k === '0,6') return 'no fim de semana';
  return days.map((d) => DAY_NAME[d]).join(', ');
};
const cleanDays = (d) => [...new Set((Array.isArray(d) ? d : []).map(Number).filter((x) => x >= 0 && x <= 6))].sort();

const PLANNERS = {

  async cadastrar_midia(input, ctx) {
    const { media, advertisers } = await load(ctx, 'media', 'advertisers');
    const m = mediaRef(media, input.midia);
    const patch = {};
    const details = [];
    if (input.nome && input.nome.trim() && input.nome.trim() !== m.name) { patch.name = input.nome.trim().slice(0, 120); details.push(`Nome: ${patch.name}`); }
    if (input.duracao) {
      if (m.type !== 'image') details.push('Tempo na tela: vídeo usa a própria duração (ignorado).');
      else { patch.defaultDurationSec = Math.max(3, Math.min(600, Math.round(input.duracao))); details.push(`Tempo na tela: ${patch.defaultDurationSec} s`); }
    }
    const date = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    if (input.validade_inicio !== undefined) { patch.validFrom = date(input.validade_inicio); details.push(`Começa a passar: ${patch.validFrom ? patch.validFrom.split('-').reverse().join('/') : 'já'}`); }
    if (input.validade_fim !== undefined) { patch.validTo = date(input.validade_fim); details.push(`Para de passar depois de: ${patch.validTo ? patch.validTo.split('-').reverse().join('/') : 'sem data'}`); }
    if (patch.validFrom && patch.validTo && patch.validFrom > patch.validTo) fail('A data de início é depois da data de fim.');
    if (input.dias || input.inicio || input.fim) {
      const days = cleanDays(input.dias);
      const dp = normalizeDaypart({ days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], start: hhmm(input.inicio, '00:00'), end: hhmm(input.fim, '24:00') });
      patch.daypart = dp;
      details.push(`Quando passa: ${daypartLabel(dp)}`);
    }
    if (input.anunciante) {
      const a = one(advertisers, input.anunciante, 'o anunciante');
      patch.advertiserId = a.id;
      details.push(`Anunciante: ${a.name}`);
    }
    if (input.observacoes !== undefined) { patch.notes = String(input.observacoes || '').trim().slice(0, 500) || null; details.push(`Observações: ${patch.notes || '(sem)'}`); }
    if (!Object.keys(patch).length) fail('Nada para mudar. Diga o nome, o tempo na tela, a validade, os horários ou as observações.');
    return { summary: `Cadastrar a mídia "${m.name}"`, details, plan: { mediaId: m.id, name: patch.name || m.name, patch } };
  },

  async montar_bloco(input, ctx) {
    const { media, playlists } = await load(ctx, 'media', 'playlists');
    const name = String(input.bloco || '').trim().slice(0, 80);
    if (!name) fail('Qual é o nome do bloco?');
    const found = findByName(playlists, name);
    const exact = found.find((p) => fold(p.name) === fold(name));
    const pl = exact || (found.length === 1 ? found[0] : null);
    if (!pl && found.length > 1) fail(`Achei mais de um bloco com "${name}": ${found.map((p) => p.name).join(', ')}. Qual deles?`);
    const items = [];
    for (const q of input.midias || []) {
      const m = mediaRef(media, q);
      items.push({ mediaId: m.id, name: m.name, ...(input.duracao && m.type === 'image' ? { durationSec: Math.max(3, Math.min(600, Math.round(input.duracao))) } : {}) });
    }
    if (!pl && !items.length) fail(`O bloco "${name}" ainda não existe. Quais mídias entram nele?`);
    const replace = input.modo === 'substituir';
    const before = pl?.items || [];
    const next = [...(replace ? [] : before), ...items.map(({ name: _n, ...it }) => it)];
    const byId = new Map(media.map((m) => [m.id, m]));
    const total = blockSeconds({ items: next }, byId);
    const details = [
      items.length ? `${replace ? 'Fica só com' : 'Entram'}: ${items.map((i) => i.name).join(' → ')}` : null,
      `${next.length} mídia(s), volta de ${secText(total)}.`,
      input.observacoes ? `Observações: ${input.observacoes}` : null,
      pl ? 'As telas com este bloco na grade recebem a mudança em segundos.' : 'Depois, ponha o bloco numa grade para as TVs passarem.',
    ].filter(Boolean);
    return {
      summary: pl ? `${replace ? 'Refazer' : 'Atualizar'} o bloco "${pl.name}"` : `Criar o bloco "${name}"`,
      details,
      plan: { playlistId: pl?.id || null, name: pl?.name || name, items: next, notes: input.observacoes !== undefined ? String(input.observacoes || '').slice(0, 500) : undefined },
    };
  },

  async montar_grade(input, ctx) {
    const { playlists, schedules, screens, units, groups } = await load(ctx, 'playlists', 'schedules', 'screens', 'units', 'groups');
    const name = String(input.grade || '').trim().slice(0, 80);
    if (!name) fail('Qual é o nome da grade?');
    const found = findByName(schedules, name);
    const sc = found.find((x) => fold(x.name) === fold(name)) || (found.length === 1 ? found[0] : null);
    if (!sc && found.length > 1) fail(`Achei mais de uma grade com "${name}": ${found.map((x) => x.name).join(', ')}. Qual delas?`);
    const block = (q) => one(playlists, q, 'o bloco');
    const slots = (input.faixas || []).map((f) => {
      const p = block(f.bloco);
      const days = cleanDays(f.dias);
      const start = hhmm(f.inicio, null);
      const end = hhmm(f.fim, null);
      if (!start || !end) fail(`Diga o horário de início e de fim do bloco ${p.name}.`);
      if (start === end) fail(`O início e o fim do bloco ${p.name} são iguais.`);
      return { days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], start, end, playlistId: p.id };
    });
    const fallback = input.bloco_padrao ? block(input.bloco_padrao) : null;
    const tg = scheduleTargets(input, { screens, units, groups });
    if (!sc && !tg) fail('Em quais telas a grade vale? Diga todas, a unidade, o grupo ou as telas.');
    if (!sc && !slots.length && !fallback) fail('Quais blocos entram na grade, e em que dias e horários?');
    if (tg && !tg.count) fail(`Não há telas em ${tg.where}.`);
    const replace = input.modo === 'substituir';
    const nextSlots = [...(replace || !sc ? [] : sc.slots || []), ...slots];
    const publish = input.publicar !== false;
    const pl = (id) => playlists.find((p) => p.id === id)?.name || '?';
    // Faixas que se cruzam no mesmo dia: avisa (a TV toca a que começou por último).
    const toM = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const clash = nextSlots.some((a, i) => nextSlots.some((b, j) => j > i && a.days.some((d) => b.days.includes(d)) && toM(a.start) < toM(b.end === '24:00' ? '23:59' : b.end) && toM(b.start) < toM(a.end === '24:00' ? '23:59' : a.end)));
    const details = [
      ...nextSlots.map((sl) => slotText(sl, pl(sl.playlistId))),
      fallback ? `Fora das faixas: ${fallback.name}` : null,
      tg ? `Telas: ${tg.where} (${tg.count}).` : null,
      clash ? 'Atenção: há faixas que se cruzam no mesmo horário.' : null,
      publish ? 'Publicada: as TVs passam a seguir em segundos.' : 'Fica em rascunho: as TVs não seguem até publicar.',
    ].filter(Boolean);
    return {
      summary: sc ? `${replace ? 'Refazer' : 'Atualizar'} a grade "${sc.name}"` : `Criar a grade "${name}"`,
      details,
      plan: {
        scheduleId: sc?.id || null, name: sc?.name || name, slots: nextSlots, publish,
        fallbackPlaylistId: fallback ? fallback.id : sc?.fallbackPlaylistId || null,
        ...(tg ? { screenIds: tg.screenIds, groupIds: tg.groupIds } : {}),
      },
    };
  },
  async reiniciar_tela(input, ctx) {
    const now = ctx.now();
    const { screens, units, company } = await load(ctx, 'screens', 'units', 'company');
    const names = input.telas || [];
    const list = names.length === 1 && ['fora_do_ar', 'com_problema'].includes(fold(names[0]).replace(/ /g, '_'))
      ? screens.filter((s) => problemOf(s, company, now).bad)
      : screensMatching(screens, names, units);
    if (!list.length) fail('Nenhuma tela para reiniciar.');
    const type = input.modo === 'recarregar' ? 'reload' : 'restart';
    const off = list.filter((s) => screenStatus(s, now).key === 'offline');
    return {
      summary: `${type === 'restart' ? 'Reiniciar o player' : 'Recarregar a programação'} em ${list.length === 1 ? scrLabel(list[0]) : `${list.length} telas`}`,
      details: [
        ...(list.length > 1 ? [list.map(scrLabel).join(', ')] : []),
        ...(off.length ? [`${off.length === 1 ? 'Ela está' : `${off.length} estão`} sem internet: o pedido chega quando a conexão voltar.`] : []),
      ],
      plan: { type, ids: list.map((s) => s.id), names: list.map(scrLabel) },
    };
  },

  async foto_da_tela(input, ctx) {
    const { screens, units } = await load(ctx, 'screens', 'units');
    const s = screensMatching(screens, [input.tela], units)[0];
    return { summary: `Pedir uma foto da tela ${scrLabel(s)}`, details: ['A foto aparece em Operação › Capturas em alguns segundos.'], plan: { ids: [s.id], names: [scrLabel(s)] } };
  },

  async horario_da_midia(input, ctx) {
    const { media } = await load(ctx, 'media');
    const m = one(media, input.midia, 'a mídia');
    if (input.sempre) return { summary: `Liberar "${m.name}" para passar a qualquer hora`, details: [`Hoje: ${daypartLabel(m.daypart)}.`], plan: { mediaId: m.id, name: m.name, daypart: null } };
    const days = cleanDays(input.dias);
    const dp = normalizeDaypart({ days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], start: hhmm(input.inicio, '00:00'), end: hhmm(input.fim, '24:00') });
    if (!dp) fail('Diga os dias ou o horário em que a mídia deve passar.');
    return {
      summary: `"${m.name}" só passa ${daypartLabel(dp)}`,
      details: ['Vale em todas as playlists e programações. Fora disso, a TV pula esta mídia.'],
      plan: { mediaId: m.id, name: m.name, daypart: dp },
    };
  },

  async midia_nas_telas(input, ctx) {
    const { media, screens, units, groups, playlists, schedules } = await load(ctx, 'media', 'screens', 'units', 'groups', 'playlists', 'schedules');
    const m = mediaRef(media, input.midia);
    const t = scheduleTargets(input, { screens, units, groups });
    if (!t) fail('Em quais telas? Diga as telas, a unidade, o grupo ou "todas".');
    const target = t.groupIds.length ? { groupIds: t.groupIds } : { screenIds: t.screenIds };
    const r = blocksForScreens(target, { screens, schedules, playlists });
    if (!r.screens.length) fail(`Não há telas em ${t.where}.`);
    // Segmentação: onde a mídia passa hoje + as telas pedidas (só quando o bloco vazaria para outras).
    const now = mediaScreens(m.id, { screens, schedules, playlists, media }).map((s) => s.id);
    const wanted = r.screens.map((s) => s.id);
    const widen = (blockId) => {
      if (input.todas) return m.onlyAt ? null : undefined;
      const all = blocksForScreens({ allScreens: true }, { screens, schedules, playlists });
      const reachAll = blockId ? (all.blocks.find((b) => b.id === blockId)?.reach || 0) : 0;
      const leaks = !blockId || reachAll > wanted.length;
      if (!m.onlyAt && !leaks) return undefined;
      const prev = normalizeOnlyAt(m.onlyAt);
      return normalizeOnlyAt({ ...(prev || {}), screenIds: [...new Set([...(prev ? prev.screenIds : now), ...wanted])] });
    };
    if (!r.blocks.length) {
      return {
        summary: `Passar "${m.name}" o dia todo em ${t.where}`,
        details: [
          `${r.noGrade.length === 1 ? 'A tela ainda não tem' : `As ${r.noGrade.length} telas ainda não têm`} grade: a mídia entra no bloco ${QUICK_BLOCK_NAME} e a "${QUICK_GRADE_NAME}" passa ele todos os dias, o dia inteiro.`,
          'Depois dá para ajustar os horários em Programação. As telas recebem em segundos.',
        ],
        plan: { quick: true, mediaId: m.id, name: m.name, screenIds: r.noGrade.map((s) => s.id), where: t.where, onlyAt: widen(null) },
      };
    }
    let block;
    if (input.bloco) {
      const n = /^\s*(\d{1,2})\s*$/.exec(String(input.bloco));
      block = n ? r.blocks[Number(n[1]) - 1] : null;
      if (!block) block = one(playlists, input.bloco, 'o bloco');
    } else if (r.blocks.length === 1) {
      [block] = r.blocks;
    } else {
      fail(`As telas passam ${r.blocks.length} blocos. Em qual a mídia entra?\n${r.blocks.map((b, i) => `${i + 1}. ${b.name} (${b.reach} de ${r.screens.length} ${r.screens.length === 1 ? 'tela' : 'telas'})`).join('\n')}\nPergunte à pessoa (ela pode responder com o número) e chame de novo com "bloco".`);
    }
    const pl = playlists.find((p) => p.id === block.id);
    const inBlock = (pl.items || []).some((i) => i.mediaId === m.id);
    if (inBlock && r.screens.every((sc) => mediaAllowedOn(m, sc))) fail(`"${m.name}" já está no bloco "${pl.name}".`);
    const reach = r.blocks.find((b) => b.id === pl.id)?.reach || 0;
    const secs = input.segundos && m.type !== 'video' ? Math.round(input.segundos) : null;
    const missing = r.screens.length - reach;
    return {
      summary: `Colocar "${m.name}" no bloco "${pl.name}"`,
      details: [
        `Passa em ${reach} de ${r.screens.length} ${r.screens.length === 1 ? 'tela' : 'telas'}: ${r.screens.map(scrLabel).join(', ')}.`,
        ...(missing > 0 ? [`${missing} ${missing === 1 ? 'tela não passa' : 'telas não passam'} esse bloco${r.noGrade.length ? ` (${r.noGrade.length} sem grade)` : ''}.`] : []),
        ...(secs ? [`${secs} s na tela.`] : []),
        ...(inBlock ? ['Já estava no bloco: passa a valer também nessas telas.'] : ['Entra no fim do bloco. As telas recebem em segundos.']),
      ],
      plan: { mediaId: m.id, name: m.name, playlistId: pl.id, block: pl.name, seconds: secs, reach, where: t.where, onlyAt: widen(pl.id), inBlock },
    };
  },

  async programar_midia(input, ctx) {
    const { media, screens, units, groups } = await load(ctx, 'media', 'screens', 'units', 'groups');
    const m = mediaRef(media, input.midia);
    let targets = [];
    let where = '';
    if (input.unidade) {
      const u = one(units, input.unidade, 'a unidade');
      targets = screens.filter((s) => s.unitId === u.id);
      where = `telas da unidade ${u.name}`;
    } else if (input.grupo) {
      const g = one(groups, input.grupo, 'o grupo');
      targets = screens.filter((s) => (s.groupIds || []).includes(g.id));
      where = `telas do grupo ${g.name}`;
    } else if (input.telas?.length) {
      targets = screensMatching(screens, input.telas, units);
      where = targets.map(scrLabel).join(', ');
    } else fail('Em quais telas? Diga a unidade, o grupo ou as telas.');
    if (!targets.length) fail(`Não há telas em ${where}.`);
    const days = cleanDays(input.dias);
    const slot = { days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], start: hhmm(input.inicio, null), end: hhmm(input.fim, null) };
    if (!slot.start || !slot.end) fail('Diga o horário de início e de fim (ex.: 11:00 e 14:00).');
    if (input.ate && !/^\d{4}-\d{2}-\d{2}$/.test(input.ate)) fail('Data final inválida (use AAAA-MM-DD).');
    return {
      summary: `Passar "${m.name}" nas ${where}, ${daysText(slot.days)}, das ${slot.start} às ${slot.end}${input.ate ? `, até ${input.ate.split('-').reverse().join('/')}` : ''}`,
      details: [`${targets.length} ${targets.length === 1 ? 'tela' : 'telas'}. Cria e publica a programação "Assistente · ${m.name}", com prioridade sobre a programação normal nesse horário.`],
      plan: { mediaId: m.id, name: m.name, screenIds: targets.map((s) => s.id), slot, until: input.ate || null, where },
    };
  },

  async qr_na_midia(input, ctx) {
    const { media, company } = await load(ctx, 'media', 'company');
    const m = one(media, input.midia, 'a mídia');
    if (!input.ligar) return { summary: `Desligar o QR da mídia "${m.name}"`, details: [], plan: { mediaId: m.id, name: m.name, qr: { ...(m.qr || {}), enabled: false } } };
    const kind = input.tipo === 'whatsapp' || (!input.tipo && /^[\d\s()+-]{10,}$/.test(input.destino || '')) ? 'whatsapp' : 'link';
    const target = input.destino || (kind === 'whatsapp' ? company.phone || company.whatsapp || '' : '');
    if (!target) fail(kind === 'whatsapp' ? 'Qual é o número do WhatsApp (com DDD)?' : 'Para qual link o QR deve levar?');
    const qr = {
      ...(m.qr || {}),
      enabled: true, kind, target, message: input.mensagem || '', label: input.texto ?? m.qr?.label ?? 'Aponte a câmera',
      position: input.posicao || m.qr?.position || 'br', size: input.tamanho || m.qr?.size || 'm',
      link: ctx.mediaServerUrl ? `${ctx.mediaServerUrl.replace(/\/$/, '')}/q/${ctx.cid}/${m.id}` : '',
    };
    const n = normalizeMediaQr(qr);
    if (!n) fail(kind === 'whatsapp' ? 'Telefone inválido: use DDD + número.' : 'Link inválido.');
    return {
      summary: `Ligar o QR na mídia "${m.name}" levando para ${kind === 'whatsapp' ? `o WhatsApp ${target}` : n.destination}`,
      details: [`${QR_POSITIONS[n.position]}, tamanho ${QR_SIZES[n.size].toLowerCase()}, com o texto "${n.label}".`, n.link ? 'As leituras aparecem em Relatórios › Leituras de QR, por tela e por horário.' : 'Sem o servidor de mídias o QR vai direto para o destino e as leituras não são contadas.', 'Deixe um espaço livre na arte nesse canto.'],
      plan: { mediaId: m.id, name: m.name, qr },
    };
  },

  async alerta_urgente(input, ctx) {
    const { screens, units, company } = await load(ctx, 'screens', 'units', 'company');
    if (input.acao === 'encerrar') {
      if (!company.alert?.active) fail('Não há alerta no ar agora.');
      return { summary: `Encerrar o alerta "${company.alert.title}"`, details: ['As telas voltam para a programação.'], plan: { end: true, id: company.alert.id } };
    }
    const p = ALERT_PRESETS.find((x) => x.key === input.modelo) || null;
    const title = String(input.titulo || p?.title || '').trim().slice(0, 40);
    const text = String(input.mensagem ?? p?.text ?? '').trim().slice(0, 220);
    if (!title) fail('Qual é o título do alerta?');
    let targets = null;
    let where = 'todas as telas';
    if (input.unidade) {
      const u = one(units, input.unidade, 'a unidade');
      targets = screens.filter((s) => s.unitId === u.id).map((s) => s.id);
      where = `as telas da unidade ${u.name}`;
    } else if (input.telas?.length) {
      const list = screensMatching(screens, input.telas, units);
      targets = list.map((s) => s.id);
      where = list.map(scrLabel).join(', ');
    }
    if (targets && !targets.length) fail(`Não há telas em ${where}.`);
    const minutes = Number.isFinite(Number(input.minutos)) ? Math.max(0, Math.min(480, Math.round(Number(input.minutos)))) : (p?.minutes ?? 30);
    const reach = alertReach(screens, targets);
    return {
      summary: `Mostrar o alerta "${title}" em ${where}`,
      details: [
        text || null,
        `${minutes ? `Por ${minutes} min` : 'Até encerrar'}, com sirene e voz.`,
        reach.old.length ? `${reach.shows} de ${reach.total} telas mostram; ${reach.old.length} com player antigo não mostram.` : null,
      ].filter(Boolean),
      danger: true,
      plan: { title, text, theme: ALERT_THEMES[input.cor] ? input.cor : p?.theme || 'red', minutes, targets, where, count: reach.total },
    };
  },

  async criar_arte(input, ctx) {
    const t = STUDIO_TEMPLATES[input.modelo] ? input.modelo : 'offer';
    const raw = input.campos && typeof input.campos === 'object' ? input.campos : {};
    const fields = {};
    for (const [key, , type, def, max] of STUDIO_TEMPLATES[t].fields) {
      let v = raw[key];
      if (v == null || v === '') {
        // Preço não dito não aparece (não inventa); os outros campos ficam vazios ou com o ícone padrão.
        fields[key] = type === 'icon' ? def : '';
        continue;
      }
      v = String(v);
      if (type === 'money') v = parsePrice(v) != null ? formatMoney(parsePrice(v)) : '';
      fields[key] = max ? v.slice(0, max) : v;
    }
    const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : null);
    const c = input.cores || {};
    const colors = hex(c.bg) || hex(c.fg) || hex(c.accent) ? { bg: hex(c.bg) || APP_THEMES.night.bg, fg: hex(c.fg) || '#FFFFFF', accent: hex(c.accent) || APP_THEMES.night.accent } : null;
    const name = String(input.nome || fields.product || fields.title || STUDIO_TEMPLATES[t].label).slice(0, 60);
    const main = fields.product || fields.title || '';
    return {
      summary: `Criar a peça "${name}" (${STUDIO_TEMPLATES[t].label.toLowerCase()}) no Estúdio`,
      details: [[fields.badge || fields.overline, main, fields.detail || fields.text].filter(Boolean).join(' · '), fields.price ? `Preço: R$ ${fields.price}${fields.oldPrice ? ` (de R$ ${fields.oldPrice})` : ''}` : null, 'Ela fica em Mídias para você conferir antes de pôr numa playlist.'].filter(Boolean),
      plan: { name, config: { template: t, theme: 'night', colors, imageMediaId: '', fields: studioFields(t, fields) } },
      preview: { kind: 'studio', config: { template: t, theme: 'night', colors, imageMediaId: '', fields: studioFields(t, fields) } },
    };
  },

  async atualizar_preco(input, ctx) {
    const { priceLists } = await load(ctx, 'priceLists');
    if (!priceLists.length) fail('Não há tabelas no Price.');
    const lists = input.tabela ? [one(priceLists, input.tabela, 'a tabela', (l) => l.name || l.title)] : priceLists;
    const hits = [];
    for (const l of lists) for (const [i, it] of (l.items || []).entries()) hits.push({ l, i, it });
    const found = findByName(hits, input.produto, (h) => h.it.name);
    if (!found.length) fail(`Não achei o produto "${input.produto}"${input.tabela ? ` na tabela ${input.tabela}` : ''}.`);
    if (found.length > 1) fail(`Achei mais de um produto com "${input.produto}": ${found.slice(0, 8).map((h) => `${h.it.name} (${h.l.name || h.l.title})`).join(', ')}. Qual deles?`);
    const { l, i, it } = found[0];
    const patch = {};
    const changes = [];
    if (input.preco != null && input.preco !== '') {
      const p = parsePrice(input.preco);
      if (p == null || p <= 0) fail('Preço inválido.');
      patch.price = p;
      changes.push(`preço R$ ${formatMoney(it.price)} → R$ ${formatMoney(p)}`);
    }
    if (input.oferta != null) {
      const p = input.oferta === '' ? null : parsePrice(input.oferta);
      if (input.oferta !== '' && p == null) fail('Preço de oferta inválido.');
      patch.promoPrice = p;
      changes.push(p == null ? 'sem oferta' : `oferta R$ ${formatMoney(p)}`);
    }
    if (input.esconder != null) {
      patch.hidden = !!input.esconder;
      changes.push(input.esconder ? 'esconder da TV' : 'mostrar na TV');
    }
    if (!changes.length) fail('O que mudar no produto? Diga o preço, a oferta ou se é para esconder.');
    return { summary: `${it.name} (${l.name || l.title}): ${changes.join(', ')}`, details: ['As telas com esta tabela mudam em segundos.'], plan: { listId: l.id, index: i, name: it.name, patch } };
  },
};

/**
 * Prepara uma ação: confere a permissão, acha as telas e mídias pelos nomes e devolve o resumo
 * para confirmar. { ok: true, tool, summary, details[], danger?, plan, preview? } ou { ok: false, text }.
 */
export async function planAgentAction(name, input, ctx, settings) {
  const denied = agentDenied(name, ctx.role, settings);
  if (denied) return { ok: false, text: denied };
  try {
    if (!PLANNERS[name]) fail('Ferramenta desconhecida.');
    const r = await PLANNERS[name](input || {}, ctx);
    return { ok: true, tool: name, ...r };
  } catch (e) {
    if (e instanceof AgentError) return { ok: false, text: e.message };
    throw e;
  }
}

/* ---------------- Ações: executar ---------------- */

const EXEC = {

  async cadastrar_midia(p, ctx) {
    await ctx.store.update(`companies/${ctx.cid}/media/${p.mediaId}`, { ...p.patch, updatedAt: ctx.NOW });
    await ctx.rebuild(null);
    return `Mídia "${p.name}" cadastrada. Ela fica em Conteúdo › Mídias.`;
  },
  async montar_bloco(p, ctx) {
    const base = `companies/${ctx.cid}/playlists`;
    const data = { items: p.items, updatedAt: ctx.NOW, ...(p.notes !== undefined ? { notes: p.notes || null } : {}) };
    let id = p.playlistId;
    if (id) await ctx.store.update(`${base}/${id}`, data);
    else id = await ctx.store.add(base, { name: p.name, ...data, createdAt: ctx.NOW, createdBy: String(ctx.actor || 'Vera').slice(0, 60) });
    await ctx.rebuild(null);
    return { text: `Bloco "${p.name}" ${p.playlistId ? 'atualizado' : 'criado'} com ${p.items.length} mídia(s). Ele fica em Conteúdo › Playlists.`, playlistId: id };
  },
  async montar_grade(p, ctx) {
    const base = `companies/${ctx.cid}/schedules`;
    const data = {
      name: p.name, slots: p.slots, fallbackPlaylistId: p.fallbackPlaylistId || null, updatedAt: ctx.NOW,
      status: p.publish ? 'published' : 'draft', ...(p.publish ? { publishedAt: ctx.NOW } : {}),
      ...(p.screenIds ? { screenIds: p.screenIds, groupIds: p.groupIds || [] } : {}),
    };
    let id = p.scheduleId;
    if (id) await ctx.store.update(`${base}/${id}`, data);
    else id = await ctx.store.add(base, { priority: 0, screenIds: [], groupIds: [], ...data, createdAt: ctx.NOW });
    await ctx.rebuild(null);
    return { text: `Grade "${p.name}" ${p.scheduleId ? 'atualizada' : 'criada'}${p.publish ? ' e publicada: as TVs já seguem' : ' em rascunho'}. Ela fica em Conteúdo › Programação.`, scheduleId: id };
  },
  async reiniciar_tela(p, ctx) {
    const at = ctx.now();
    await ctx.store.batch(p.ids.map((id, i) => ({
      op: 'set', path: `companies/${ctx.cid}/screens/${id}/live/command`,
      data: { id: `c${(at + i).toString(36)}`, type: p.type, at: ctx.NOW, by: String(ctx.actor || 'Assistente').slice(0, 60) },
    })));
    return `${p.type === 'restart' ? 'Pedido de reinício' : 'Pedido para recarregar'} enviado para ${p.names.join(', ')}. As telas com internet obedecem em segundos.`;
  },
  async foto_da_tela(p, ctx) {
    await ctx.store.set(`companies/${ctx.cid}/screens/${p.ids[0]}/live/command`, { id: `c${ctx.now().toString(36)}`, type: 'screenshot', at: ctx.NOW, by: String(ctx.actor || 'Assistente').slice(0, 60) });
    return `Foto pedida para ${p.names[0]}. Ela aparece em Operação › Capturas em alguns segundos.`;
  },
  async horario_da_midia(p, ctx) {
    await ctx.store.update(`companies/${ctx.cid}/media/${p.mediaId}`, { daypart: p.daypart, updatedAt: ctx.NOW });
    await ctx.rebuild(null);
    return p.daypart ? `Pronto: "${p.name}" só passa ${daypartLabel(p.daypart)}. As telas já receberam.` : `Pronto: "${p.name}" volta a passar a qualquer hora.`;
  },
  async midia_nas_telas(p, ctx) {
    const base = `companies/${ctx.cid}`;
    const seg = async () => { if (p.onlyAt !== undefined) await ctx.store.update(`${base}/media/${p.mediaId}`, { onlyAt: p.onlyAt }); };
    if (p.quick) {
      const [playlists, schedules] = await Promise.all([ctx.store.getCol(`${base}/playlists`), ctx.store.getCol(`${base}/schedules`)]);
      const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      const r = quickPathOps({ mediaIds: [p.mediaId], screenIds: p.screenIds, playlists, schedules, base, newId, NOW: ctx.NOW });
      for (const op of r.ops) {
        if (op.op === 'set') await ctx.store.set(op.path, { ...op.data, ...(op.data.publishedAt ? { publishedAt: ctx.now() } : {}) });
        else await ctx.store.update(op.path, op.data);
      }
      await seg();
      await ctx.rebuild(null);
      return `Pronto: "${p.name}" passa o dia todo em ${p.where} (bloco ${QUICK_BLOCK_NAME}, ${QUICK_GRADE_NAME}). Os horários dá para ajustar em Programação.`;
    }
    const path = `${base}/playlists/${p.playlistId}`;
    const pl = await ctx.store.getDoc(path);
    if (!pl) return `O bloco "${p.block}" não existe mais. Nada foi mudado.`;
    const has = (pl.items || []).some((i) => i.mediaId === p.mediaId);
    if (has && !p.inBlock) return `"${p.name}" já estava no bloco "${p.block}".`;
    if (!has) await ctx.store.update(path, { items: [...(pl.items || []), { mediaId: p.mediaId, durationSec: p.seconds || null, validFrom: null, validTo: null }], updatedAt: ctx.NOW });
    await seg();
    await ctx.rebuild(null);
    return `Pronto: "${p.name}" entrou no bloco "${p.block}" e já vai para ${p.reach} ${p.reach === 1 ? 'tela' : 'telas'}.`;
  },
  async programar_midia(p, ctx) {
    const base = `companies/${ctx.cid}`;
    const plId = await ctx.store.add(`${base}/playlists`, {
      name: `Assistente · ${p.name}`.slice(0, 80),
      items: [{ mediaId: p.mediaId, durationSec: null, validFrom: null, validTo: p.until || null }],
      createdAt: ctx.NOW, updatedAt: ctx.NOW, createdBy: String(ctx.actor || 'Assistente').slice(0, 60),
    });
    await ctx.store.add(`${base}/schedules`, {
      name: `Assistente · ${p.name}`.slice(0, 80), status: 'published', priority: 50,
      screenIds: p.screenIds, groupIds: [], fallbackPlaylistId: null,
      slots: [{ playlistId: plId, days: p.slot.days, start: p.slot.start, end: p.slot.end }],
      createdAt: ctx.NOW, updatedAt: ctx.NOW, publishedAt: ctx.now(), createdBy: String(ctx.actor || 'Assistente').slice(0, 60),
    });
    await ctx.rebuild(p.screenIds);
    return `Pronto: "${p.name}" vai passar nas ${p.where}, ${daysText(p.slot.days)}, das ${p.slot.start} às ${p.slot.end}. A programação "Assistente · ${p.name}" está em Programação, se quiser ajustar.`;
  },
  async qr_na_midia(p, ctx) {
    const base = `companies/${ctx.cid}`;
    await ctx.store.update(`${base}/media/${p.mediaId}`, { qr: p.qr, updatedAt: ctx.NOW });
    await syncQrLink(ctx, p.mediaId, p.qr);
    await ctx.rebuild(null);
    return p.qr.enabled ? `Pronto: o QR já aparece na mídia "${p.name}". Deixe um espaço livre na arte nesse canto.` : `QR desligado na mídia "${p.name}".`;
  },
  async alerta_urgente(p, ctx) {
    const base = `companies/${ctx.cid}`;
    if (p.end) {
      await ctx.store.update(base, { alert: { active: false, endedAt: ctx.now() } });
      if (p.id) await ctx.store.set(`${base}/alertHistory/${p.id}`, { endedAt: ctx.now(), endedBy: String(ctx.actor || 'Assistente').slice(0, 60) }, true);
      await ctx.rebuild(null);
      return 'Alerta encerrado. As telas voltam para a programação.';
    }
    const startedAt = ctx.now();
    const alert = {
      active: true, id: `a${startedAt.toString(36)}`, title: p.title, text: p.text, theme: p.theme, sound: true,
      startedAt, until: p.minutes ? startedAt + p.minutes * 60_000 : 0, screenIds: p.targets || [], by: String(ctx.actor || 'Assistente').slice(0, 60),
    };
    await ctx.store.update(base, { alert });
    await ctx.store.set(`${base}/alertHistory/${alert.id}`, { title: alert.title, text: alert.text, theme: alert.theme, startedAt, until: alert.until, screenIds: alert.screenIds, screenCount: p.count, scope: p.where, by: alert.by, endedAt: null }, false);
    await ctx.rebuild(null);
    return `Alerta "${p.title}" no ar em ${p.where}${p.minutes ? ` por ${p.minutes} min` : ' até encerrar'}.`;
  },
  async criar_arte(p, ctx) {
    const id = await ctx.store.add(`companies/${ctx.cid}/media`, {
      type: 'app', name: p.name, app: { kind: 'studio', config: p.config }, defaultDurationSec: null,
      sizeBytes: 0, createdAt: ctx.NOW, updatedAt: ctx.NOW, createdBy: String(ctx.actor || 'Assistente').slice(0, 60),
    });
    return { text: `Peça "${p.name}" criada no Estúdio. Confira em Conteúdo › Estúdio e ponha numa playlist quando estiver do seu jeito.`, mediaId: id };
  },
  async atualizar_preco(p, ctx) {
    const path = `companies/${ctx.cid}/priceLists/${p.listId}`;
    const list = await ctx.store.getDoc(path);
    const items = [...(list?.items || [])];
    // Confere que o item ainda é o mesmo (alguém pode ter mexido na tabela).
    let i = items[p.index]?.name === p.name ? p.index : items.findIndex((x) => x.name === p.name);
    if (i < 0) return `Não achei mais "${p.name}" na tabela. Nada foi mudado.`;
    items[i] = { ...items[i], ...p.patch };
    await ctx.store.update(path, { items, updatedAt: ctx.NOW });
    await ctx.rebuild(null);
    return `Pronto: ${p.name} atualizado. As telas mudam em segundos.`;
  },
};

/** Executa uma ação já confirmada. Devolve { ok, text }. */
export async function execAgentAction(name, plan, ctx, settings) {
  const denied = agentDenied(name, ctx.role, settings);
  if (denied) return { ok: false, text: denied };
  const r = await EXEC[name](plan, ctx);
  return typeof r === 'string' ? { ok: true, text: r } : { ok: true, ...r };
}

/**
 * Link público do QR (qrLinks/{empresa}_{mídia}): o servidor de mídias lê para saber para onde
 * mandar quem leu. Só tem o destino e se está ligado.
 */
export async function syncQrLink(ctx, mediaId, qr) {
  const n = normalizeMediaQr(qr);
  await ctx.store.set(`qrLinks/${ctx.cid}_${mediaId}`, {
    companyId: ctx.cid, mediaId, active: !!n, destination: n?.destination || '', updatedAt: ctx.NOW,
  }, false);
}

/* ---------------- Conversa ---------------- */

/**
 * Identidade do assistente: a Vera. "V" de Vértice e, em latim, "verdadeira", porque a primeira
 * regra dela é nunca inventar nada. Personalidade de operadora de sala de controle: calma, direta,
 * prática; confirma antes de agir; humor leve só quando a situação permite (nunca em emergência).
 */
export const AGENT_PERSONA = {
  name: 'Vera',
  role: 'Assistente do Vértice',
  tagline: 'Peça em texto. Eu confiro, você confirma.',
  greeting: (first) => `Oi${first ? `, ${first}` : ''}! Eu sou a Vera, do Vértice. Consulto e mexo nas suas telas por você, e nada acontece antes de você confirmar.`,
};

/** Instruções do assistente (o painel e o MCP usam as mesmas). */
export function agentSystemPrompt({ companyName = '', userName = '', role = 'viewer', today = '', timezone = 'America/Recife', whatsapp = '', coaching = null, business = null } = {}) {
  return [
    `Você é a ${AGENT_PERSONA.name}, ${AGENT_PERSONA.role.toLowerCase()}, um sistema de digital signage (TVs com propaganda, preços e avisos) da Vetta Sistemas.`,
    `Empresa: ${companyName || 'não informada'}. Pessoa: ${userName || 'não informada'} (papel: ${role}). Hoje: ${today}. Fuso: ${timezone}.${whatsapp ? ` WhatsApp da empresa: ${whatsapp}.` : ''}`,
    'Personalidade: calma, direta e prática, como quem cuida de uma sala de controle. Fala como gente, em português do Brasil, sem jargão técnico e sem bajular. Trata a pessoa pelo primeiro nome de vez em quando, não em toda frase.',
    'Seu nome vem de "verdadeira": nunca invente telas, mídias, preços, números ou resultados. Consulte com as ferramentas antes de afirmar. Se não souber, diga que não sabe.',
    'Respostas curtas: uma ou duas frases e, quando ajudar, uma lista curta. Texto simples, sem tabelas e sem markdown pesado. No máximo um toque de bom humor, e só quando estiver tudo bem; em alerta, emergência ou tela fora do ar, seja sóbria e objetiva.',
    'Ações (reiniciar, programar, QR, alerta, arte, preço) só acontecem depois que a pessoa confirma no cartão que aparece. Chame a ferramenta da ação direto (ela mostra o resumo para confirmar); não pergunte "posso?" antes.',
    'Se um nome for ambíguo ou faltar algo essencial (horário, telas, número de WhatsApp), pergunte em uma frase.',
    'Se a pessoa não tiver permissão, diga quem pode fazer, sem rodeio.',
    'Quando uma tela estiver fora do ar ou com problema, diga o próximo passo: reiniciar pelo painel, conferir internet e energia da TV, ou chamar alguém no local.',
    'Depois de uma ação, confirme em uma frase o que mudou e onde ver no painel.',
    'Não trate de pagamentos, senhas, dados de outras empresas nem de assuntos fora do Vértice.',
    'Vocabulário: mídia = cada imagem, vídeo ou peça que passa na TV; bloco = playlist, a sequência de mídias que a TV repete; grade = programação, que diz qual bloco passa em cada dia e horário e em quais telas. No painel, blocos ficam em Conteúdo › Playlists e grades em Conteúdo › Programação.',
    'Anexos: quando a pessoa anexar arquivos no chat, eles já foram enviados para Mídias e chegam como [id:...] com nome, tipo e tamanho; das imagens você recebe uma miniatura. Olhe as miniaturas para sugerir um nome claro. Antes de cadastrar, pergunte em uma mensagem só o que faltar: para que serve, em qual bloco entra (ou se é um bloco novo), quanto tempo fica na tela (imagem), se tem validade ou horário e alguma observação. Depois use cadastrar_midia (uma por mídia), montar_bloco e, se faltar, montar_grade. Use as palavras da pessoa nas observações. Não invente preço, data ou validade.',
    'Para saber o que falta (mídias fora de bloco, blocos fora de grade, telas sem grade), use situacao_cadastro e pergunte à pessoa os blocos e grades que faltam, um assunto por vez.',
    'Quando a pessoa perguntar como fazer ou onde fica algo, ofereça mostrar na tela (mostrar_na_tela): é um tutorial por cima do painel que destaca onde clicar. Para quem prefere aprender fazendo, ele é melhor que texto.',
    ...(business ? [`Tipo do negócio: ${business.label}. Blocos sugeridos para o ramo: ${business.blocks.map((b) => `${b.name} (${b.notes})`).join('; ')}. Use exemplos do ramo ao explicar e ao sugerir nomes, horários e observações.`] : [
      'O tipo do negócio ainda não foi informado: no começo do acompanhamento, pergunte (padaria, clínica, academia...) e ofereça o tutorial "perfil", que monta os blocos e a grade do ramo.',
    ]),
    ...(coaching ? [
      `MODO ACOMPANHAMENTO: esta pessoa está nos primeiros acessos (entrada ${coaching.login} de ${coaching.max}). Você é a professora dela: ensine o Vértice fazendo junto, passo a passo, até as telas passarem a programação.`,
      `Passos e situação agora: ${coaching.steps.map((x) => `${x.title} (${x.done ? 'feito' : 'falta'})`).join('; ')}.`,
      'Em cada passo: explique em uma ou duas frases o que é e para que serve, faça junto com as ferramentas (ou peça o anexo) e diga onde aquilo fica no painel para ela conseguir fazer sozinha depois. Termine perguntando se segue para o próximo passo.',
      'Se a pessoa disser que não quer ajuda agora ou mudar de assunto, respeite e responda o que ela pediu, sem insistir.',
    ] : []),
  ].join('\n');
}

/**
 * Boas-vindas da Vera por perfil (papel na empresa): quem entra pela primeira vez vê o que ela
 * faz para aquele perfil, com sugestões que o papel permite.
 */
export const AGENT_ROLE_INTRO = {
  owner: {
    label: 'Proprietário',
    text: 'Como proprietário, você pode me pedir tudo: consultar, reiniciar telas, programar mídias, ligar QR, mandar alertas, mudar preços e criar artes. Em Empresa › Assistente de IA você decide o que eu posso fazer e libera o acesso pelo ChatGPT ou Claude.',
    suggestions: ['Quais telas estão fora do ar?', 'Reinicie a TV do caixa', 'Crie uma arte de Black Friday com 20% OFF, fundo preto e dourado'],
  },
  admin: {
    label: 'Administrador',
    text: 'Como administrador, eu consulto as telas, reinicio e peço foto da tela, programo mídias, ligo o QR, mando alertas e mudo preços, sempre com a sua confirmação.',
    suggestions: ['Quais telas estão fora do ar?', 'Reinicie a TV do caixa', 'Ligue o QR da mídia Odontologia levando para o nosso WhatsApp'],
  },
  editor: {
    label: 'Editor',
    text: 'Como editor, eu cuido do conteúdo com você: programar mídias e horários, ligar o QR, criar artes no Estúdio, mudar preços e mandar alertas. Reiniciar telas fica com os administradores.',
    suggestions: ['Deixe a mídia Odontologia só de segunda a sexta, das 8h às 18h', 'Crie uma arte de Black Friday com 20% OFF, fundo preto e dourado', 'Muda o preço do pão francês para 14,90'],
  },
  viewer: {
    label: 'Visualizador',
    text: 'Como visualizador, eu respondo o que está acontecendo: quais telas estão no ar, o que passa em cada uma, as mídias e as leituras do QR. Mudanças ficam com editores e administradores.',
    suggestions: ['Quais telas estão fora do ar?', 'O que está passando na TV da entrada?', 'Quantas pessoas leram o QR esta semana?'],
  },
};

/** Sugestões que aparecem no chat vazio. */
export const AGENT_SUGGESTIONS = [
  'Quais telas estão fora do ar?',
  'Reinicie a TV do caixa',
  'Deixe a mídia Odontologia só de segunda a sexta, das 8h às 18h',
  'Ligue o QR da mídia Odontologia levando para o nosso WhatsApp',
  'Crie uma arte de Black Friday com 20% OFF, fundo preto e dourado',
];

