/**
 * Ilustrações dos aplicativos: um desenho de traço por tipo de app. Aparece grande e suave no
 * fundo de cada app (a cor vem do tema, por máscara) e pequeno no selo das zonas estreitas.
 * Desenhos próprios, em 200×200, só com traço (sem preenchimento), para a máscara ficar leve.
 */
const ART = {
  clock: '<circle cx="100" cy="100" r="70"/><circle cx="100" cy="100" r="56" stroke-dasharray="2 12"/><path d="M100 58v42l28 18"/><circle cx="100" cy="100" r="5"/>',
  weather: '<circle cx="78" cy="78" r="26"/><path d="M78 30v14M78 112v8M30 78h14M126 78h-6M44 44l10 10M112 44l-10 10M44 112l10-10"/><path d="M80 150h64a24 24 0 0 0 0-48 34 34 0 0 0-64-6 26 26 0 0 0 0 54z"/>',
  rain: '<path d="M56 112h84a26 26 0 0 0 0-52 36 36 0 0 0-68-6 28 28 0 0 0-16 58z"/><path d="M70 130l-8 18M100 130l-8 18M130 130l-8 18M85 156l-6 12M115 156l-6 12"/>',
  news: '<rect x="40" y="46" width="110" height="112" rx="10"/><path d="M150 76h14v70a12 12 0 0 1-24 0"/><path d="M58 70h74M58 90h74M58 110h40M58 130h40"/><rect x="106" y="106" width="26" height="28" rx="4"/>',
  sports: '<circle cx="100" cy="100" r="62"/><path d="M100 70l26 19-10 30H84l-10-30z"/><path d="M100 38v32M126 89l30-10M116 119l18 26M84 119l-18 26M74 89l-30-10"/>',
  trophy: '<path d="M66 40h68v36a34 34 0 0 1-68 0z"/><path d="M66 52H44a22 22 0 0 0 26 26M134 52h22a22 22 0 0 1-26 26"/><path d="M100 110v24M78 162h44M86 134h28v28H86z"/>',
  money: '<ellipse cx="88" cy="70" rx="44" ry="16"/><path d="M44 70v26c0 9 20 16 44 16s44-7 44-16V70"/><path d="M44 96v26c0 9 20 16 44 16 8 0 16-1 22-3"/><circle cx="138" cy="132" r="30"/><path d="M138 116v32M130 124h12a6 6 0 0 1 0 12h-8a6 6 0 0 0 0 12h12"/>',
  chart: '<path d="M36 160h132M36 160V40"/><path d="M52 128l30-30 24 20 46-52"/><path d="M136 66h16v16"/><circle cx="82" cy="98" r="5"/><circle cx="106" cy="118" r="5"/>',
  calendar: '<rect x="36" y="48" width="128" height="112" rx="14"/><path d="M36 82h128M70 34v26M130 34v26"/><path d="M60 104h16M92 104h16M124 104h16M60 132h16M92 132h16"/>',
  music: '<path d="M78 140V58l74-18v82"/><circle cx="62" cy="140" r="18"/><circle cx="136" cy="122" r="18"/><path d="M78 80l74-18"/>',
  chat: '<path d="M40 52h86a12 12 0 0 1 12 12v44a12 12 0 0 1-12 12H76l-24 20v-20H40a12 12 0 0 1-12-12V64a12 12 0 0 1 12-12z"/><path d="M148 86h12a12 12 0 0 1 12 12v40a12 12 0 0 1-12 12h-8v18l-20-18h-30"/><path d="M52 78h62M52 96h40"/>',
  poll: '<path d="M40 160h124"/><rect x="50" y="96" width="24" height="64" rx="4"/><rect x="88" y="56" width="24" height="104" rx="4"/><rect x="126" y="118" width="24" height="42" rx="4"/><path d="M94 40l6-8 6 8"/>',
  clover: '<circle cx="100" cy="72" r="26"/><circle cx="128" cy="100" r="26"/><circle cx="100" cy="128" r="26"/><circle cx="72" cy="100" r="26"/><path d="M100 100c10 30 24 46 46 58"/>',
  question: '<circle cx="100" cy="100" r="66"/><path d="M78 80a22 22 0 1 1 30 20c-6 3-8 8-8 14v6"/><circle cx="100" cy="140" r="4"/>',
  qr: '<rect x="40" y="40" width="46" height="46" rx="6"/><rect x="114" y="40" width="46" height="46" rx="6"/><rect x="40" y="114" width="46" height="46" rx="6"/><path d="M56 56h14v14H56zM130 56h14v14h-14zM56 130h14v14H56z"/><path d="M114 114h14v14M146 114h14M114 146h14v14M146 140v20h14"/>',
  tag: '<path d="M100 36h56a8 8 0 0 1 8 8v56l-70 70a10 10 0 0 1-14 0l-50-50a10 10 0 0 1 0-14z"/><circle cx="136" cy="64" r="10"/><path d="M82 112l26-26M76 92l14 14M100 124l14 14"/>',
  cup: '<path d="M44 82h96v34a44 44 0 0 1-44 44h-8a44 44 0 0 1-44-44z"/><path d="M140 92h12a18 18 0 0 1 0 36h-16"/><path d="M70 66c-6-10 6-16 0-26M96 66c-6-10 6-16 0-26M122 66c-6-10 6-16 0-26"/><path d="M36 172h120"/>',
  heart: '<path d="M100 160S40 122 40 82a30 30 0 0 1 60-8 30 30 0 0 1 60 8c0 40-60 78-60 78z"/><path d="M150 44l6-14 6 14 14 6-14 6-6 14-6-14-14-6z"/>',
  shield: '<path d="M100 32l58 22v42c0 36-24 62-58 74-34-12-58-38-58-74V54z"/><path d="M76 100l18 18 32-36"/>',
  star: '<path d="M100 34l20 42 46 6-34 32 8 46-40-22-40 22 8-46-34-32 46-6z"/>',
  dumbbell: '<rect x="30" y="74" width="20" height="52" rx="6"/><rect x="50" y="62" width="20" height="76" rx="6"/><rect x="150" y="74" width="20" height="52" rx="6"/><rect x="130" y="62" width="20" height="76" rx="6"/><path d="M70 100h60"/>',
  ticket: '<path d="M36 64h128v24a12 12 0 0 0 0 24v24H36v-24a12 12 0 0 0 0-24z"/><path d="M120 64v72" stroke-dasharray="6 8"/><path d="M58 90h40M58 110h28"/>',
  hourglass: '<path d="M60 36h80M60 164h80"/><path d="M68 36c0 40 64 44 64 64s-64 24-64 64M132 36c0 40-64 44-64 64s64 24 64 64"/><path d="M84 150h32l-16-14z"/>',
  camera: '<rect x="30" y="62" width="140" height="96" rx="14"/><path d="M72 62l10-18h36l10 18"/><circle cx="100" cy="110" r="28"/><circle cx="148" cy="82" r="5"/>',
  folder: '<path d="M32 60a10 10 0 0 1 10-10h38l14 16h64a10 10 0 0 1 10 10v74a10 10 0 0 1-10 10H42a10 10 0 0 1-10-10z"/><path d="M32 88h136"/>',
  leaf: '<path d="M44 156c0-70 44-112 120-116-4 76-46 120-116 120"/><path d="M44 156c24-34 52-60 88-82"/>',
  moon: '<path d="M126 42a64 64 0 1 0 32 98 52 52 0 0 1-32-98z"/><path d="M150 44l4-10 4 10 10 4-10 4-4 10-4-10-10-4zM164 90l3-7 3 7 7 3-7 3-3 7-3-7-7-3z"/>',
  film: '<rect x="38" y="44" width="124" height="112" rx="10"/><path d="M38 76h124M38 124h124M62 44v32M100 44v32M138 44v32M62 124v32M100 124v32M138 124v32"/><path d="M90 88l26 12-26 12z"/>',
  door: '<path d="M56 166V40h88v126"/><path d="M40 166h120"/><circle cx="126" cy="104" r="5"/>',
  radio: '<rect x="34" y="72" width="132" height="88" rx="14"/><circle cx="72" cy="116" r="22"/><path d="M110 100h40M110 116h40M110 132h28"/><path d="M60 72l80-32"/>',
  table: '<rect x="36" y="44" width="128" height="112" rx="10"/><path d="M36 76h128M36 102h128M36 128h128M78 44v112"/>',
  globe: '<circle cx="100" cy="100" r="64"/><path d="M36 100h128M100 36c-24 28-24 100 0 128M100 36c24 28 24 100 0 128"/>',
  sparkle: '<path d="M100 36l12 40 40 12-40 12-12 40-12-40-40-12 40-12z"/><path d="M152 132l5 14 14 5-14 5-5 14-5-14-14-5 14-5z"/>',
  wifi: '<path d="M40 86a86 86 0 0 1 120 0M58 106a60 60 0 0 1 84 0M76 126a34 34 0 0 1 48 0"/><circle cx="100" cy="148" r="7"/>',
  bell: '<path d="M60 136V96a40 40 0 0 1 80 0v40l14 14H46z"/><path d="M88 160a12 12 0 0 0 24 0"/>',
};

const KIND_ART = {
  clock: 'clock', worldclock: 'globe', countdown: 'hourglass', timer: 'hourglass',
  weather: 'weather', rain: 'rain', air: 'leaf', sunmoon: 'moon',
  rss: 'news', headlines: 'news', onthisday: 'calendar', holidays: 'calendar', agenda: 'calendar', birthdays: 'heart',
  matches: 'sports', standings: 'trophy',
  currency: 'money', indicators: 'chart', agro: 'leaf', lottery: 'clover',
  comments: 'chat', songs: 'music', spotify: 'music', nowplaying: 'music', radio: 'radio', photowall: 'camera',
  poll: 'poll', survey: 'poll', quiz: 'question', livequiz: 'question',
  qr: 'qr', price: 'tag', studio: 'sparkle', tribute: 'heart', safety: 'shield', highlight: 'star',
  fitness: 'dumbbell', classes: 'dumbbell', queue: 'ticket', room: 'door', drive: 'folder', sheet: 'table',
  horoscope: 'moon', cinema: 'film', notices: 'bell', quote: 'chat', ticker: 'news',
  wheel: 'star', raffle: 'sparkle', scoreboard: 'trophy', goal: 'chart', bus: 'globe', flights: 'globe', church: 'heart', canteen: 'calendar', parcels: 'bell', visitors: 'star', coupon: 'tag', reviews: 'star', kiosk: 'sparkle', pulse: 'poll',
};

export const artOf = (kind) => ART[kind] || ART[KIND_ART[kind]] || ART.sparkle;

/** Desenhos que dá para escolher na Aparência (o nome do desenho também serve de "kind"). */
export const ART_NAMES = {
  clock: 'Relógio', weather: 'Sol e nuvem', rain: 'Chuva', news: 'Jornal', sports: 'Bola', trophy: 'Troféu', money: 'Moedas', chart: 'Gráfico',
  calendar: 'Calendário', music: 'Música', chat: 'Conversa', poll: 'Barras', clover: 'Trevo', question: 'Pergunta', qr: 'QR Code', tag: 'Etiqueta',
  cup: 'Xícara', heart: 'Coração', shield: 'Escudo', star: 'Estrela', dumbbell: 'Halter', ticket: 'Senha', hourglass: 'Ampulheta', camera: 'Câmera',
  folder: 'Pasta', leaf: 'Folha', moon: 'Lua', film: 'Filme', door: 'Porta', radio: 'Rádio', table: 'Tabela', globe: 'Globo', sparkle: 'Brilho',
  wifi: 'Wi-Fi', bell: 'Sino',
};

const svg = (inner, width = 6) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="none" stroke="#000" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

/** URL da ilustração para usar como máscara (a cor vem do CSS). */
export const artMask = (kind) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg(artOf(kind), 5))}")`;

/** Desenho em linha, na cor do texto em volta. */
export function Illustration({ kind, mode = 'icon' }) {
  return (
    <svg className={`vxa-ill vxa-ill-${mode}`} viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth={mode === 'icon' ? 12 : 5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: artOf(kind) }} />
  );
}
