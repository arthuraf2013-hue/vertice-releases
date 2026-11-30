// Mural de Recados: o quadro de avisos da empresa na TV. Conta e filtro sem rede (testados em mural.test.js).

export const MURAL_LIMITS = { max: 30, title: 60, text: 240, author: 40 };

/** Categorias: cor do papel e do texto de cada tipo de recado. */
export const NOTICE_CATEGORIES = {
  comunicado: { label: 'Comunicado', paper: '#DCE8FB', ink: '#1E3A8A', accent: '#2F6FE0' },
  parabens: { label: 'Parabéns', paper: '#FBD5E8', ink: '#831843', accent: '#DB2777' },
  lembrete: { label: 'Lembrete', paper: '#FDF1B0', ink: '#5B4A06', accent: '#CA9A04' },
  evento: { label: 'Evento', paper: '#D6F0DC', ink: '#14532D', accent: '#16A34A' },
  seguranca: { label: 'Segurança', paper: '#FFE0CC', ink: '#7C2D12', accent: '#EA580C' },
  geral: { label: 'Geral', paper: '#ECECEC', ink: '#27272A', accent: '#6B7280' },
};

/** Modelos de tela (cada um com horizontal e vertical). */
export const MURAL_TEMPLATES = {
  cortica: { label: 'Quadro de cortiça', desc: 'Quadro de cortiça com post-its coloridos por categoria, presos por alfinetes.', perPage: 3, perPagePortrait: 2 },
  corporativo: { label: 'Corporativo', desc: 'Cartões limpos nas cores da empresa, com o ícone da categoria e a logomarca no topo.', perPage: 3, perPagePortrait: 3 },
  umporvez: { label: 'Um por vez', desc: 'Um recado grande por tela, com foto em destaque quando houver.', perPage: 1, perPagePortrait: 1 },
  lousa: { label: 'Lousa', desc: 'Quadro-negro com moldura de madeira e o texto claro, como escrito a giz.', perPage: 3, perPagePortrait: 2 },
  lista: { label: 'Lista', desc: 'Todos os recados em linhas, com a categoria, ideal para muitos avisos de uma vez.', perPage: 5, perPagePortrait: 7 },
};

export const NOTICE_SAMPLES = [
  { id: 's1', category: 'comunicado', title: 'Reunião geral', text: 'Sexta-feira, às 9h, no auditório. Contamos com a presença de todos.', author: 'Diretoria', pinned: true, urgent: false, until: '' },
  { id: 's2', category: 'parabens', title: 'Aniversariantes da semana', text: 'Parabéns à Ana, do Atendimento, e ao Bruno, da Logística! Muita saúde e sucesso.', author: 'RH', pinned: false, urgent: false, until: '' },
  { id: 's3', category: 'lembrete', title: 'Uso do crachá', text: 'Lembre-se de usar o crachá em todas as áreas da empresa.', author: 'Segurança do Trabalho', pinned: false, urgent: false, until: '' },
];

let seq = 0;
export const newNoticeId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;

export function blankNotice() {
  return { id: newNoticeId(), category: 'comunicado', title: '', text: '', author: '', pinned: false, urgent: false, until: '' };
}

/** Limpa um recado vindo do editor (tamanhos, categoria que existe). */
export function normalizeNotice(n = {}) {
  return {
    id: String(n.id || newNoticeId()),
    category: NOTICE_CATEGORIES[n.category] ? n.category : 'geral',
    title: String(n.title || '').trim().slice(0, MURAL_LIMITS.title),
    text: String(n.text || '').trim().slice(0, MURAL_LIMITS.text),
    author: String(n.author || '').trim().slice(0, MURAL_LIMITS.author),
    pinned: !!n.pinned,
    urgent: !!n.urgent,
    until: /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(n.until || '') ? n.until : '',
  };
}

/** Quando o recado sai do mural, em ms. Só data: vale até o fim do dia. Vazio: sem prazo. */
export function noticeExpiry(until) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(until || '');
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  return m[4] === undefined
    ? new Date(+y, +mo - 1, +d, 23, 59, 59, 999).getTime()
    : new Date(+y, +mo - 1, +d, +h, +mi, 0, 0).getTime();
}

/** Recados que estão valendo agora: com texto, dentro do prazo, fixados primeiro (a ordem do editor se mantém). */
export function activeNotices(list, now = Date.now()) {
  const ok = (Array.isArray(list) ? list : []).map(normalizeNotice)
    .filter((n) => (n.title || n.text) && !((noticeExpiry(n.until) ?? Infinity) < now))
    .slice(0, MURAL_LIMITS.max);
  return [...ok.filter((n) => n.pinned), ...ok.filter((n) => !n.pinned)];
}

/**
 * As telas do mural, na ordem em que passam: cada recado urgente ganha uma tela só dele (em vermelho),
 * antes dos outros; os demais entram em páginas do tamanho do modelo.
 * @returns {{ urgent: boolean, items: object[] }[]}
 */
export function muralPages(list, { template = 'cortica', portrait = false, now = Date.now() } = {}) {
  const all = activeNotices(list, now);
  const per = (MURAL_TEMPLATES[template] || MURAL_TEMPLATES.cortica)[portrait ? 'perPagePortrait' : 'perPage'];
  const pages = all.filter((n) => n.urgent).map((n) => ({ urgent: true, items: [n] }));
  const rest = all.filter((n) => !n.urgent);
  for (let i = 0; i < rest.length; i += per) pages.push({ urgent: false, items: rest.slice(i, i + per) });
  return pages;
}

/** Qual tela está no ar: troca a cada `everySec`, igual em todas as TVs. */
export function muralPageIndex(count, everySec, now = Date.now()) {
  if (count <= 1) return 0;
  return Math.floor(now / (Math.max(3, Number(everySec) || 10) * 1000)) % count;
}

/** "até 02/12 às 21h37" (ou só "até 02/12" quando não tem hora). */
export function untilLabel(until) {
  const m = /^\d{4}-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(until || '');
  if (!m) return '';
  return `até ${m[2]}/${m[1]}${m[3] !== undefined ? ` às ${m[3]}h${m[4]}` : ''}`;
}
