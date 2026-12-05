/**
 * Aparência dos aplicativos: as mesmas opções valem para todos os tipos (relógio, clima, enquete,
 * loterias…). Fica em app.config.style e vira variáveis de CSS e classes no desenho do app
 * (AppView), no player e na prévia do painel.
 *
 * Grupos (30+ opções): paleta pronta; cores próprias (fundo, texto, destaque); fundo (cor, degradê,
 * imagem com escurecer e desfocar, textura); ilustração (ligada, desenho, posição, tamanho,
 * intensidade); brilho; fonte, tamanho do texto, peso, maiúsculas, alinhamento; cartões (estilo,
 * cantos, sombra); moldura (tipo e cor); espaçamento; animação de entrada; logo (imagem, canto,
 * tamanho); formato compacto nas zonas estreitas.
 */

/** 30 paletas prontas (as 5 primeiras são as que já existiam). */
export const APP_PALETTES = {
  night: { label: 'Noite', bg: '#0E1A2B', fg: '#F4F1EA', accent: '#E3A72F' },
  brand: { label: 'Vértice', bg: '#13294B', fg: '#FFFFFF', accent: '#E3A72F' },
  light: { label: 'Claro', bg: '#F4F1EA', fg: '#0E1A2B', accent: '#B8401F' },
  wine: { label: 'Vinho', bg: '#3B1020', fg: '#FBEFE6', accent: '#F2B544' },
  green: { label: 'Verde', bg: '#0F3B2E', fg: '#F1F7EF', accent: '#F2C14E' },
  ocean: { label: 'Oceano', bg: '#06324A', fg: '#EAF6FB', accent: '#3FD0C9' },
  sunset: { label: 'Pôr do sol', bg: '#3A1238', fg: '#FFF1E8', accent: '#FF8A4C' },
  coffee: { label: 'Café', bg: '#2A1A12', fg: '#F6EADF', accent: '#D9A066' },
  bakery: { label: 'Padaria', bg: '#FFF4E2', fg: '#3B2416', accent: '#C2571A' },
  mint: { label: 'Menta', bg: '#E8F7F1', fg: '#0F3B2E', accent: '#11896B' },
  sky: { label: 'Céu', bg: '#EAF3FF', fg: '#0B2545', accent: '#1F6FEB' },
  rose: { label: 'Rosé', bg: '#FFF0F3', fg: '#4A1426', accent: '#E0457B' },
  lavender: { label: 'Lavanda', bg: '#F1ECFF', fg: '#2B1A55', accent: '#7A4FE0' },
  graphite: { label: 'Grafite', bg: '#1C1F24', fg: '#ECEFF3', accent: '#9AE66E' },
  black: { label: 'Preto e ouro', bg: '#0A0A0A', fg: '#F5F0E6', accent: '#D4AF37' },
  white: { label: 'Branco limpo', bg: '#FFFFFF', fg: '#141414', accent: '#E63946' },
  neon: { label: 'Neon', bg: '#0B0420', fg: '#F2F0FF', accent: '#00F5D4' },
  citrus: { label: 'Cítrico', bg: '#FFF8D6', fg: '#2F3A12', accent: '#E58E00' },
  forest: { label: 'Floresta', bg: '#14281D', fg: '#EEF5E9', accent: '#A7C957' },
  terracotta: { label: 'Terracota', bg: '#5A2A1B', fg: '#FBEFE3', accent: '#F4A259' },
  navy: { label: 'Marinho', bg: '#0B1F3A', fg: '#F2F5FA', accent: '#F25C54' },
  pharmacy: { label: 'Farmácia', bg: '#EFFAF6', fg: '#073B2F', accent: '#00A36C' },
  sport: { label: 'Esporte', bg: '#101820', fg: '#FFFFFF', accent: '#FEE715' },
  candy: { label: 'Doceria', bg: '#FFE8F0', fg: '#4B1631', accent: '#FF5C8A' },
  beach: { label: 'Praia', bg: '#FFF6E5', fg: '#08415C', accent: '#00A6A6' },
  carnival: { label: 'Carnaval', bg: '#2B0A3D', fg: '#FFF4D6', accent: '#FFC300' },
  christmas: { label: 'Natal', bg: '#7A0E12', fg: '#FFF7EC', accent: '#2E8B57' },
  junina: { label: 'São João', bg: '#3D1E06', fg: '#FFF2D6', accent: '#FF7A00' },
  steel: { label: 'Aço', bg: '#E6EAEF', fg: '#1F2933', accent: '#3E7CB1' },
  wine2: { label: 'Bordô e creme', bg: '#F7EFE5', fg: '#5C0F1F', accent: '#A4161A' },
};

/** Fontes empacotadas no app (funcionam sem internet na TV). */
export const APP_FONTS = {
  padrao: { label: 'Padrão (Manrope)', body: "'Manrope', system-ui, sans-serif", display: "'Sora', 'Manrope', sans-serif" },
  sora: { label: 'Sora (moderna)', body: "'Sora', sans-serif", display: "'Sora', sans-serif" },
  poppins: { label: 'Poppins (redonda)', body: "'Poppins', sans-serif", display: "'Poppins', sans-serif" },
  montserrat: { label: 'Montserrat (vitrine)', body: "'Montserrat', sans-serif", display: "'Montserrat', sans-serif" },
  nunito: { label: 'Nunito (suave)', body: "'Nunito', sans-serif", display: "'Nunito', sans-serif" },
  oswald: { label: 'Oswald (condensada)', body: "'Oswald', sans-serif", display: "'Oswald', sans-serif" },
  bebas: { label: 'Bebas Neue (cartaz)', body: "'Manrope', sans-serif", display: "'Bebas Neue', 'Oswald', sans-serif" },
  playfair: { label: 'Playfair (elegante)', body: "'Lora', serif", display: "'Playfair Display', serif" },
  lora: { label: 'Lora (serifa)', body: "'Lora', serif", display: "'Lora', serif" },
  pacifico: { label: 'Pacifico (manuscrita)', body: "'Nunito', sans-serif", display: "'Pacifico', cursive" },
  mono: { label: 'Mono (técnica)', body: "'JetBrains Mono', monospace", display: "'JetBrains Mono', monospace" },
};

export const STYLE_OPTIONS = {
  bgMode: { theme: 'Cor da paleta', gradient: 'Degradê', image: 'Imagem' },
  pattern: { none: 'Sem textura', dots: 'Bolinhas', grid: 'Quadriculado', lines: 'Listras', diagonal: 'Diagonais', waves: 'Ondas', noise: 'Granulado' },
  decoPos: { br: 'Canto inferior direito', bl: 'Canto inferior esquerdo', tr: 'Canto superior direito', tl: 'Canto superior esquerdo', center: 'Centro' },
  card: { glass: 'Vidro', solid: 'Sólido', outline: 'Contorno', flat: 'Sem cartão' },
  shadow: { none: 'Sem sombra', soft: 'Suave', strong: 'Forte' },
  frame: { none: 'Sem moldura', thin: 'Fina', thick: 'Grossa', double: 'Dupla', neon: 'Neon' },
  pad: { compact: 'Compacto', normal: 'Normal', spacious: 'Arejado' },
  anim: { fade: 'Surgir', slide: 'Deslizar', zoom: 'Aproximar', none: 'Sem animação' },
  align: { auto: 'Como o app desenha', left: 'À esquerda', center: 'Centralizado' },
  weight: { normal: 'Normal', bold: 'Mais forte' },
  titleCase: { normal: 'Normal', upper: 'MAIÚSCULAS' },
  logoPos: { tr: 'Canto superior direito', tl: 'Canto superior esquerdo', br: 'Canto inferior direito', bl: 'Canto inferior esquerdo' },
  compact: { auto: 'Automático nas zonas estreitas', never: 'Sempre o desenho completo' },
};

export const STYLE_DEFAULTS = {
  palette: '', bg: '', fg: '', accent: '', bg2: '', gradAngle: 135,
  bgMode: 'theme', bgImageMediaId: '', bgDim: 45, bgBlur: 0, pattern: 'none', patternOpacity: 8,
  deco: true, decoArt: '', decoPos: 'br', decoSize: 46, decoOpacity: 10, glow: true,
  font: 'padrao', scale: 100, weight: 'normal', titleCase: 'normal', align: 'auto',
  card: 'glass', radius: 30, shadow: 'soft', frame: 'none', frameColor: '', pad: 'normal',
  anim: 'fade', logoMediaId: '', logoPos: 'tr', logoSize: 12, compact: 'auto',
};

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (n, a, b, d) => (Number.isFinite(Number(n)) ? Math.min(b, Math.max(a, Number(n))) : d);
const pick = (v, list, d) => (Object.prototype.hasOwnProperty.call(list, v) ? v : d);

/** Estilo completo e seguro (o que vier errado volta ao padrão). */
export function normalizeStyle(s = {}) {
  const x = { ...STYLE_DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
  return {
    palette: APP_PALETTES[x.palette] ? x.palette : '',
    bg: HEX.test(x.bg) ? x.bg : '', fg: HEX.test(x.fg) ? x.fg : '', accent: HEX.test(x.accent) ? x.accent : '', bg2: HEX.test(x.bg2) ? x.bg2 : '',
    gradAngle: clamp(x.gradAngle, 0, 360, 135),
    bgMode: pick(x.bgMode, STYLE_OPTIONS.bgMode, 'theme'),
    bgImageMediaId: String(x.bgImageMediaId || '').slice(0, 64), bgDim: clamp(x.bgDim, 0, 90, 45), bgBlur: clamp(x.bgBlur, 0, 30, 0),
    pattern: pick(x.pattern, STYLE_OPTIONS.pattern, 'none'), patternOpacity: clamp(x.patternOpacity, 2, 30, 8),
    deco: x.deco !== false, decoArt: String(x.decoArt || '').slice(0, 20), decoPos: pick(x.decoPos, STYLE_OPTIONS.decoPos, 'br'),
    decoSize: clamp(x.decoSize, 20, 100, 46), decoOpacity: clamp(x.decoOpacity, 0, 40, 10), glow: x.glow !== false,
    font: APP_FONTS[x.font] ? x.font : 'padrao', scale: clamp(x.scale, 70, 150, 100),
    weight: pick(x.weight, STYLE_OPTIONS.weight, 'normal'), titleCase: pick(x.titleCase, STYLE_OPTIONS.titleCase, 'normal'), align: pick(x.align, STYLE_OPTIONS.align, 'auto'),
    card: pick(x.card, STYLE_OPTIONS.card, 'glass'), radius: clamp(x.radius, 0, 60, 30), shadow: pick(x.shadow, STYLE_OPTIONS.shadow, 'soft'),
    frame: pick(x.frame, STYLE_OPTIONS.frame, 'none'), frameColor: HEX.test(x.frameColor) ? x.frameColor : '', pad: pick(x.pad, STYLE_OPTIONS.pad, 'normal'),
    anim: pick(x.anim, STYLE_OPTIONS.anim, 'fade'), logoMediaId: String(x.logoMediaId || '').slice(0, 64), logoPos: pick(x.logoPos, STYLE_OPTIONS.logoPos, 'tr'),
    logoSize: clamp(x.logoSize, 5, 30, 12), compact: pick(x.compact, STYLE_OPTIONS.compact, 'auto'),
  };
}

/** Cores finais: paleta escolhida (ou a do tema do app) com as cores próprias por cima. */
export function styleColors(base, style) {
  const s = normalizeStyle(style);
  const p = APP_PALETTES[s.palette] || base;
  return { bg: s.bg || p.bg, fg: s.fg || p.fg, accent: s.accent || p.accent };
}

/** Quantas opções de aparência o app tem (para a tela de configuração). */
export const STYLE_OPTION_COUNT = Object.keys(STYLE_DEFAULTS).length;
