// Assistente de IA na demonstração: sem chave de IA, entende alguns pedidos por palavras-chave e
// devolve as mesmas respostas (texto e chamadas de ferramenta) que a IA de verdade devolveria.
// As ferramentas rodam de verdade sobre os dados de exemplo (planejar, confirmar e executar).

const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn', left: 299 });
let seq = 0;
const call = (name, input, before = '') => ({
  content: [...(before ? [{ type: 'text', text: before }] : []), { type: 'tool_use', id: `toolu_demo_${++seq}`, name, input }],
  stop_reason: 'tool_use',
  left: 299,
});

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const after = (t, re) => (re.exec(t)?.[1] || '').replace(/\s+(levando|para|pra|com|so|só|de segunda|das|nas|na|no)\b.*$/i, '').trim();

const DAYS = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
function parseDays(t) {
  const m = /de (domingo|segunda|terca|quarta|quinta|sexta|sabado)\w* a (domingo|segunda|terca|quarta|quinta|sexta|sabado)/.exec(t);
  if (!m) return null;
  const a = DAYS[m[1]];
  const b = DAYS[m[2]];
  const out = [];
  for (let d = a; ; d = (d + 1) % 7) { out.push(d); if (d === b) break; }
  return out;
}
const hour = (h) => `${String(Math.min(23, Number(h))).padStart(2, '0')}:00`;

// Cadastro pelo chat na demonstração: guarda os anexos da última mensagem e encadeia as ferramentas
// (uma por volta), como a IA de verdade faria.
let attached = [];
let queue = [];
let lastBlock = 'Café da manhã';
let attachNote = '';
const baseName = (n) => n.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

export async function demoAgent({ messages }) {
  await new Promise((r) => setTimeout(r, 650));
  const last = messages[messages.length - 1];
  const results = Array.isArray(last.content) ? last.content.filter((b) => b.type === 'tool_result') : [];
  if (results.length) {
    const r = results[results.length - 1];
    const body = typeof r.content === 'string' ? r.content : (r.content || []).map((c) => c.text || '').join('\n');
    if (/cancelou/i.test(body)) { queue = []; return text('Tudo bem, não mudei nada.'); }
    if (r.is_error) { queue = []; return text(body); }
    if (queue.length) { const [name, input] = queue.shift(); return call(name, input); }
    if (/^Bloco ".+" (criado|atualizado)/.test(body)) return text(`${body}\n\nPróximo passo: pôr o bloco na grade, para as TVs passarem nos horários certos. Quer que eu inclua na \"Grade da semana\", de segunda a sábado das 6h às 11h?`);
    if (/^Tutorial "/.test(body)) return text('Abri o passo a passo na tela: é só seguir o destaque dourado. Quando terminar, eu continuo aqui com você.');
    if (/^Cadastro:/.test(body)) return text(`${body}\n\nQuer começar pelo que falta? Me diga o horário de cada bloco e eu monto a grade.`);
    if (/^\d+ de \d+ telas com problema/.test(body)) {
      return text(`${body}\n\nPara as que estão sem contato, confira se a TV está ligada e com internet. Se a imagem estiver parada, posso reiniciar o player pelo painel: é só pedir.`);
    }
    return text(body);
  }
  const raw = typeof last.content === 'string' ? last.content : (last.content || []).map((b) => b.text || '').join(' ');
  const t = fold(raw);

  // Anexos: pergunta o que falta para cadastrar.
  if (/anexos ja enviados/.test(t)) {
    attachNote = raw.split('\n\nAnexos')[0].replace(/^Anexei estes arquivos\. Me ajuda a cadastrar\?$/, '').trim();
    attached = [...raw.matchAll(/\[id:([\w-]+)\] ([^(\n]+?) \(/g)].map((m) => ({ id: m[1], name: m[2].trim() }));
    const list = attached.map((a) => a.name).join(', ');
    return text(`Recebi ${attached.length === 1 ? 'o arquivo' : `${attached.length} arquivos`} (${list}) e já estão em Mídias. Para cadastrar do seu jeito, me conta:\n1. Para que ${attached.length === 1 ? 'serve' : 'servem'}? (vou usar para dar um nome claro)\n2. Em qual bloco entram: Café da manhã, Tarde e lanches, Sexta da pizza, Institucional ou um bloco novo?\n3. Quanto tempo cada imagem fica na tela?\n4. Tem data para sair do ar?\n5. Alguma observação para a equipe?`);
  }
  if (attached.length && /bloco|cafe|manha|tarde|institucional|segundos|ate \d/.test(t)) {
    const dur = Number(/(\d{1,3})\s*(s|seg)/.exec(t)?.[1]) || 10;
    const until = /ate (\d{1,2})\/(\d{1,2})/.exec(t);
    const validTo = until ? `2026-${until[2].padStart(2, '0')}-${until[1].padStart(2, '0')}` : undefined;
    const bloco = /cafe da manha/.test(t) ? 'Café da manhã' : /tarde/.test(t) ? 'Tarde e lanches' : /institucional/.test(t) ? 'Institucional' : (/bloco (?:novo )?(?:chamado )?"?([^",.]+)/.exec(raw)?.[1] || 'Novidades').trim();
    const obs = (/obs(?:ervacao|ervação)?:?\s*(.+)$/i.exec(raw)?.[1] || '').trim();
    const motivo = (/(?:são|sao|é|e) (?:a |as |o |os )?(.+)$/i.exec(attachNote)?.[1] || attachNote).trim();
    lastBlock = bloco;
    queue = [
      ...attached.map((a, i) => ['cadastrar_midia', {
        midia: `[id:${a.id}]`, nome: motivo ? `${motivo.charAt(0).toUpperCase()}${motivo.slice(1)}${attached.length > 1 ? ` ${i + 1}` : ''}` : baseName(a.name),
        duracao: dur, ...(validTo ? { validade_fim: validTo } : {}), ...(obs ? { observacoes: obs } : {}),
      }]),
      ['montar_bloco', { bloco, midias: attached.map((a) => `[id:${a.id}]`) }],
    ];
    attached = [];
    const [name, input] = queue.shift();
    return call(name, input, 'Perfeito. Vou cadastrar uma por uma e depois pôr no bloco; confirme cada cartão.');
  }
  // "Como faço / onde fica / me mostra": abre o tutorial na tela.
  if (/como (eu )?(faco|cadastro|monto|crio|publico|envio)|onde fica|me mostr|mostra na tela|perfil do (meu )?negocio/.test(t)) {
    const tut = /perfil|negocio/.test(t) ? 'perfil' : /grade|program|horario|public/.test(t) ? 'grades' : /bloco|playlist/.test(t) ? 'blocos' : /confer|ver como/.test(t) ? 'conferir' : 'midias';
    return call('mostrar_na_tela', { tutorial: tut });
  }
  if (/cadastrar as minhas midias|ensina como funciona/.test(t)) {
    return text('Mídia é cada imagem ou vídeo que passa na TV. O jeito mais rápido: clique no clipe aqui embaixo (ou arraste os arquivos para este chat). Eu envio para Mídias, pergunto para que serve cada uma, em qual bloco entra, o tempo na tela, a validade e as observações, e cadastro. Depois tudo fica em Conteúdo › Mídias, onde você também pode enviar direto.');
  }
  if (/montar os blocos|montar a grade|o que falta/.test(t)) return call('situacao_cadastro', {});
  if (/grade da semana|das 6h as 11h|sim, inclu/.test(t)) {
    return call('montar_grade', { grade: 'Grade da semana', todas: true, faixas: [{ bloco: lastBlock, dias: [1, 2, 3, 4, 5, 6], inicio: '06:00', fim: '11:00' }] });
  }

  if (/fora do ar|offline|com problema|paradas?\b|sem sinal/.test(t)) return call('listar_telas', { filtro: 'com_problema' });
  if (/reinici|reinicie|recarreg/.test(t)) {
    const tela = after(t, /(?:tv|tela)\s+(?:do|da|de)?\s*(.+)$/) || 'caixa 1';
    return call('reiniciar_tela', { telas: [tela], modo: /recarreg/.test(t) ? 'recarregar' : 'reiniciar' });
  }
  if (/\bqr\b/.test(t)) {
    const midia = after(t, /midia\s+(.+)$/) || 'bolo de rolo';
    return call('qr_na_midia', { midia, ligar: !/deslig|tire|remov/.test(t), tipo: /whats/.test(t) ? 'whatsapp' : 'link', destino: /whats/.test(t) ? '' : 'https://padariaboamassa.com.br/encomendas' });
  }
  if (/\barte\b|\bpeca\b|black friday/.test(t)) {
    const pct = /(\d{1,2})\s*%/.exec(t)?.[1];
    return call('criar_arte', {
      modelo: 'offer', nome: 'Black Friday',
      campos: { badge: 'BLACK FRIDAY', product: pct ? `${pct}% OFF` : 'Ofertas imperdíveis', detail: 'Em toda a loja, só nesta sexta', footnote: 'Enquanto durar o estoque' },
      cores: /preto|dourad/.test(t) ? { bg: '#0B0B0B', fg: '#FFFFFF', accent: '#D4AF37' } : undefined,
    });
  }
  if (/(so|somente|apenas) de|das \d+h? (as|a) \d+h?/.test(t) && /midia/.test(t)) {
    const midia = after(t, /midia\s+(.+)$/) || 'pão francês';
    const hrs = /das (\d{1,2})h?\D+(\d{1,2})h?/.exec(t);
    return call('horario_da_midia', { midia, dias: parseDays(t) || [1, 2, 3, 4, 5], inicio: hrs ? hour(hrs[1]) : '08:00', fim: hrs ? hour(hrs[2]) : '18:00' });
  }
  if (/(poe|coloca|programa|passa).*(promo|midia)/.test(t)) {
    const hrs = /das (\d{1,2})h?\D+(\d{1,2})h?/.exec(t);
    const unidade = after(t, /unidade\s+(.+)$/) || 'Boa Viagem';
    return call('programar_midia', { midia: after(t, /(?:promocao|promo|midia)\s+(.+?)\s+nas?\b/) || 'bolo de rolo', unidade, inicio: hrs ? hour(hrs[1]) : '11:00', fim: hrs ? hour(hrs[2]) : '14:00' });
  }
  if (/preco|custa|oferta de/.test(t)) {
    const v = /(\d+[.,]\d{2})/.exec(t)?.[1] || '13,90';
    return call('atualizar_preco', { produto: after(t, /(?:preco d[oa]|muda o|mude o)\s+(.+?)\s+(?:para|pra)\b/) || 'pão francês', preco: v });
  }
  if (/alerta|evacua|incendio|crianca perdida/.test(t)) {
    if (/encerr|tira|acab/.test(t)) return call('alerta_urgente', { acao: 'encerrar' });
    return call('alerta_urgente', { acao: 'enviar', modelo: /incendio/.test(t) ? 'fire' : /crianca/.test(t) ? 'child' : 'evacuation' });
  }
  if (/midias?|o que (esta )?passa/.test(t)) return call('listar_midias', { busca: '' });
  if (/unidade|loja|grupo/.test(t)) return call('listar_unidades', {});
  return text('Na demonstração eu entendo pedidos como: "quais telas estão fora do ar?", "reinicie a TV do caixa 1", "deixe a mídia Pão francês só de segunda a sexta, das 8h às 18h", "ligue o QR da mídia Bolo de rolo levando para o nosso WhatsApp", "crie uma arte de Black Friday com 20% OFF, fundo preto e dourado" ou "muda o preço do pão francês para 13,90". Com a chave da IA configurada eu entendo qualquer pedido.');
}

/** Leituras de QR de exemplo (o servidor de mídias guarda as de verdade). */
export function demoQrStats(now = Date.now()) {
  const day = (d) => { const x = new Date(now - d * 86400000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const days = {};
  for (let d = 0; d < 30; d++) days[day(d)] = Math.max(0, Math.round(5 + 4 * Math.sin(d / 2) + (d % 7 === 5 ? 6 : 0) - (d === 0 ? 3 : 0)));
  const total = Object.values(days).reduce((a, b) => a + b, 0);
  const hours = [0, 0, 0, 0, 0, 0, 2, 9, 14, 11, 8, 10, 16, 15, 7, 6, 8, 12, 15, 11, 6, 2, 0, 0];
  const k = total / hours.reduce((a, b) => a + b, 0);
  return {
    media: {
      m1: { total: Math.round(total * 0.4), unique: Math.round(total * 0.35), last: now - 40 * 60_000, days: Object.fromEntries(Object.entries(days).map(([d, n]) => [d, Math.round(n * 0.4)])), hours: hours.map((h) => Math.round(h * k * 0.4)), screens: { s1: { n: Math.round(total * 0.4), last: now - 40 * 60_000 } } },
      m3: {
        total, unique: Math.round(total * 0.82), last: now - 7 * 60_000, days, hours: hours.map((h) => Math.round(h * k)),
        screens: { s1: { n: Math.round(total * 0.48), last: now - 7 * 60_000 }, s2: { n: Math.round(total * 0.34), last: now - 52 * 60_000 }, s6: { n: total - Math.round(total * 0.48) - Math.round(total * 0.34), last: now - 5 * 3600_000 } },
      },
    },
  };
}

/** Estimativa de audiência no modo demonstração (sem rede): parecida com a do servidor de mídias. */
export function demoAudience(input = {}) {
  const praca = Number(input.lat) > -8.06; // Casa Forte (praça) × Boa Viagem (avenida)
  const vitrine = input.setup?.placement === 'vitrine' || input.setup?.placement === 'fachada';
  const poi = praca
    ? { shops: 38, food: 14, busStops: 4, stations: 0, schools: 2, offices: 9, health: 6, banks: 3, road: 'secondary', roadName: 'Praça de Casa Forte' }
    : { shops: 86, food: 31, busStops: 6, stations: 0, schools: 1, offices: 42, health: 11, banks: 7, road: 'primary', roadName: 'Avenida Conselheiro Aguiar' };
  return {
    at: Date.now(),
    poi, city: 'Recife', state: 'Pernambuco', population: 1488920,
    ai: {
      passantesDia: praca ? 5200 : 11800,
      visitantesDia: praca ? 850 : 1350,
      perfil: praca ? { ab: 55, c: 38, de: 7 } : { ab: 42, c: 46, de: 12 },
      faixaEtaria: praca ? '30 a 59 anos' : '25 a 49 anos',
      generoPredominante: 'equilibrado',
      publico: praca ? 'moradores do bairro e famílias na praça no fim de semana' : 'trabalhadores dos escritórios da avenida e moradores na hora do café',
      anunciantes: praca ? ['clínicas', 'imobiliárias', 'escolas', 'pet shops'] : ['academias', 'farmácias', 'bancos digitais', 'delivery'],
      confianca: 'media',
      justificativa: vitrine
        ? 'Rua com muito comércio e pontos de ônibus em frente; a vitrine pega quem passa a pé e de carro devagar.'
        : 'Padaria de bairro movimentada; a fila do caixa garante alguns minutos de atenção por cliente.',
    },
    errors: [],
    sources: { osm: true, ibge: true, ia: true },
  };
}
