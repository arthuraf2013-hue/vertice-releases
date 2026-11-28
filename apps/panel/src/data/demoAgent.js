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

export async function demoAgent({ messages }) {
  await new Promise((r) => setTimeout(r, 650));
  const last = messages[messages.length - 1];
  const results = Array.isArray(last.content) ? last.content.filter((b) => b.type === 'tool_result') : [];
  if (results.length) {
    const r = results[results.length - 1];
    const body = typeof r.content === 'string' ? r.content : (r.content || []).map((c) => c.text || '').join('\n');
    if (/cancelou/i.test(body)) return text('Tudo bem, não mudei nada.');
    if (r.is_error) return text(body);
    if (/^\d+ de \d+ telas com problema/.test(body)) {
      return text(`${body}\n\nPara as que estão sem contato, confira se a TV está ligada e com internet. Se a imagem estiver parada, posso reiniciar o player pelo painel: é só pedir.`);
    }
    return text(body);
  }
  const t = fold(typeof last.content === 'string' ? last.content : (last.content || []).map((b) => b.text || '').join(' '));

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
