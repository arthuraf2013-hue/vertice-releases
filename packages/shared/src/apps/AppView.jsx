import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  appTheme, weatherLabel, formatMoney, youtubeEmbedUrl, safeHttpUrl, TICKER_SPEEDS, APP_KINDS, parsePrice, filterNews, newsAge, staleFeed, NEWS_LAYOUTS,
} from '../apps.js';
import { qrMatrix, qrPath, qrContent } from '../qr.js';
import { studioFields, studioLines, studioColors } from '../studio.js';
import { langOfMoment, LANG_FLAG } from '../inteligencia.js';
import {
  Rain, Air, SunMoon, Matches, Standings, Headlines, Currency, Indicators, Holidays, Agenda, Countdown, Birthdays,
  OnThisDay, WorldClock, Quote, Comments, Songs,
} from './DataApps.jsx';
import { QueueView, TimerView, PollView, PhotoWallView, StreamView, DriveView, LiveQuizView } from './LiveApps.jsx';
import {
  LotteryView, HoroscopeView, QuizView, CinemaView, AgroView, TributeView, ClassesView, FitnessView, RoomView, SurveyView,
  PowerBiView, HtmlView, RadioView, SafetyView, HighlightView, SpotifyView, NowPlayingView,
  YouTubeFrame,
} from './MoreApps.jsx';
import { NoticesView } from './Mural.jsx';
import { CouponView, KioskView, PulseView } from './PublicoApps.jsx';
import { WheelView, RaffleView, ScoreboardView, GoalView, BusView, ChurchView, CanteenView, ParcelsView, VisitorsView } from './AoVivoApps.jsx';
import { compactOf, CompactView, fitText } from './Compact.jsx';
import { artMask } from './Illustrations.jsx';
import { normalizeStyle, styleColors, APP_FONTS } from '../appstyle.js';
export { Illustration, ART_NAMES } from './Illustrations.jsx';
import { youtubeSourceUrl, clockDate, sheetSeries } from '../more.js';
export { useAudio } from './MoreApps.jsx';
export { LayoutGrid, BottomBar, ClosedScreen, AlertScreen, MediaQr } from './Signage.jsx';

/**
 * Desenho de um aplicativo na TV. O mesmo componente roda no player e na prévia do painel.
 * Tudo é desenhado num quadro fixo (1920×1080 ou 1080×1920, conforme a tela) e escalado
 * para caber: fica igual numa TV 4K, numa TV box HD e na miniatura do painel.
 *
 * @param {{ app: {kind:string, config:object, data?:object}, weather?: object|null, feed?: {source:string, items:object[]}|null,
 *           data?: object|null, comments?: object[]|null, now?: number, status?: 'loading'|'error'|null }} props
 *   data: o que a fonte do app devolveu (feeds.js); comments: aprovados do mural.
 */
export function AppView({ app, weather = null, feed = null, table = null, data = null, comments = null, imageSrc = null, styleSrc = null, now, status = null, preview = false }) {
  if (!app || !APP_KINDS[app.kind]) return <div className="vxa vxa-empty" />;
  const c = app.config || {};
  if (app.kind === 'youtube') {
    const src = c.source === 'playlist' || c.source === 'live' ? youtubeSourceUrl({ ...c, muted: c.muted !== false }) : youtubeEmbedUrl(c.url, { muted: c.muted !== false });
    return src
      ? <YouTubeFrame src={src} />
      : <Missing text="Link do YouTube inválido" />;
  }
  if (app.kind === 'stream') return <StreamView c={c} preview={preview} />;
  if (app.kind === 'powerbi') return <PowerBiView c={c} now={now} preview={preview} />;
  if (app.kind === 'html') return <HtmlView c={c} />;
  if (app.kind === 'cinema') return <CinemaView c={c} now={now} preview={preview} />;
  const image = imageSrc || app.image?.url || null;
  if (app.kind === 'web') {
    const src = safeHttpUrl(c.url);
    return src ? <WebFrame src={src} reloadMin={Number(c.reloadMin) || 0} /> : <Missing text="Endereço do site inválido" />;
  }
  const themeKey = app.kind === 'price' ? app.data?.theme : c.theme;
  // Aparência (Aparência no painel): paleta, cores, fundo, ilustração, fonte, cartões, moldura…
  const st = normalizeStyle(c.style);
  const t = styleColors(app.kind === 'studio' ? studioColors(appTheme(themeKey), c.colors) : appTheme(themeKey), c.style);
  const font = APP_FONTS[st.font];
  const vars = {
    '--vxa-bg': t.bg, '--vxa-fg': t.fg, '--vxa-accent': t.accent, '--vxa-deco': artMask(st.decoArt || app.kind),
    '--vxa-radius': `${st.radius}px`, '--vxa-zoom': st.scale / 100, '--vxa-deco-size': `${st.decoSize}%`, '--vxa-deco-op': st.decoOpacity / 100,
    '--vxa-pat-op': st.patternOpacity / 100, '--vxa-frame-c': st.frameColor || t.accent, '--vxa-logo': `${st.logoSize}%`,
    ...(st.font !== 'padrao' ? { '--font-body': font.body, '--vxa-font-display': font.display } : {}),
  };
  const cls = [
    `st-card-${st.card}`, `st-shadow-${st.shadow}`, `st-pad-${st.pad}`, `st-anim-${st.anim}`, `st-deco-${st.decoPos}`,
    st.deco ? '' : 'st-nodeco', st.glow ? '' : 'st-noglow', st.scale !== 100 ? 'st-zoom' : '', st.weight === 'bold' ? 'st-bold' : '',
    st.titleCase === 'upper' ? 'st-upper' : '', st.align !== 'auto' ? `st-align-${st.align}` : '', st.font !== 'padrao' ? 'st-font' : '',
  ].filter(Boolean).join(' ');
  const layers = <StyleLayers st={st} t={t} bgSrc={styleSrc?.bg || app.styleImages?.bg?.url || null} logoSrc={styleSrc?.logo || app.styleImages?.logo?.url || null} />;
  // Zona estreita (faixa ou coluna): o app se redesenha em itens grandes, se souber.
  const compact = st.compact === 'never' ? null : compactOf(app, { data, weather, feed, comments, now });
  return (
    <Stage bg={t.bg} compact={!!compact}>
      {({ portrait, shape, W, H }) => (shape === 'strip' || shape === 'column') && compact ? (
        <div className={`vxa vxa-k-${app.kind} is-${shape} ${compact.news ? 'is-cnews' : ''} ${cls}`} style={vars}>
          {layers}
          <CompactView kind={st.decoArt || app.kind} info={compact} shape={shape} W={W} H={H} />
        </div>
      ) : (
        <div className={`vxa vxa-k-${app.kind} ${portrait ? 'is-portrait' : ''} is-${shape} ${(portrait ? H / W > 1.95 : H / W > 0.66) ? 'is-tall' : ''} ${cls}`} style={vars}>
          {layers}
          {app.kind === 'clock' && <Clock c={c} now={now} />}
          {app.kind === 'ticker' && <Ticker c={c} />}
          {app.kind === 'weather' && <Weather c={c} w={weather} status={status} portrait={portrait} />}
          {app.kind === 'rss' && <News c={c} feed={feed} status={status} portrait={portrait} now={now} />}
          {app.kind === 'price' && <Price data={app.data} portrait={portrait} />}
          {app.kind === 'qr' && <Qr c={c} portrait={portrait} />}
          {app.kind === 'sheet' && <Sheet c={c} table={table} status={status} portrait={portrait} />}
          {app.kind === 'studio' && <Studio c={c} image={image} portrait={portrait} now={now} />}
          {app.kind === 'rain' && <Rain c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'air' && <Air c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'sunmoon' && <SunMoon c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'matches' && <Matches c={c} d={data} status={status} now={now} portrait={portrait} />}
          {app.kind === 'standings' && <Standings c={c} d={data} status={status} />}
          {app.kind === 'headlines' && <Headlines c={c} d={data} status={status} now={now} />}
          {app.kind === 'currency' && <Currency c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'indicators' && <Indicators c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'holidays' && <Holidays c={c} d={data} status={status} />}
          {app.kind === 'agenda' && <Agenda c={c} d={data} status={status} now={now} />}
          {app.kind === 'onthisday' && <OnThisDay c={c} d={data} status={status} />}
          {app.kind === 'countdown' && <Countdown c={c} now={now} />}
          {app.kind === 'birthdays' && <Birthdays c={c} now={now} portrait={portrait} />}
          {app.kind === 'worldclock' && <WorldClock c={c} now={now} portrait={portrait} />}
          {app.kind === 'quote' && <Quote c={c} now={now} />}
          {app.kind === 'comments' && <Comments c={c} comments={comments} now={now} portrait={portrait} />}
          {app.kind === 'songs' && <Songs c={c} comments={comments} now={now} portrait={portrait} />}
          {app.kind === 'photowall' && <PhotoWallView c={c} comments={comments} now={now} portrait={portrait} />}
          {app.kind === 'poll' && <PollView c={c} d={data} portrait={portrait} />}
          {app.kind === 'livequiz' && <LiveQuizView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'queue' && <QueueView c={c} d={data} portrait={portrait} />}
          {app.kind === 'wheel' && <WheelView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'raffle' && <RaffleView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'scoreboard' && <ScoreboardView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'goal' && <GoalView c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'bus' && <BusView c={c} now={now} portrait={portrait} />}
          {app.kind === 'church' && <ChurchView c={c} now={now} portrait={portrait} />}
          {app.kind === 'canteen' && <CanteenView c={c} now={now} portrait={portrait} />}
          {app.kind === 'parcels' && <ParcelsView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'visitors' && <VisitorsView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'coupon' && <CouponView c={c} image={image} portrait={portrait} />}
          {app.kind === 'kiosk' && <KioskView c={c} image={image} portrait={portrait} />}
          {app.kind === 'pulse' && <PulseView c={c} d={data} portrait={portrait} />}
          {app.kind === 'timer' && <TimerView c={c} d={data} now={now} portrait={portrait} />}
          {app.kind === 'drive' && <DriveView c={c} d={data} status={status} now={now} />}
          {app.kind === 'lottery' && <LotteryView c={c} d={data} status={status} now={now} portrait={portrait} />}
          {app.kind === 'horoscope' && <HoroscopeView c={c} now={now} portrait={portrait} />}
          {app.kind === 'quiz' && <QuizView c={c} now={now} portrait={portrait} demoElapsed={preview ? 4 : undefined} />}
          {app.kind === 'agro' && <AgroView c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'tribute' && <TributeView c={c} image={image} portrait={portrait} />}
          {app.kind === 'safety' && <SafetyView c={c} image={image} now={now} portrait={portrait} />}
          {app.kind === 'highlight' && <HighlightView c={c} image={image} now={now} portrait={portrait} />}
          {app.kind === 'classes' && <ClassesView c={c} now={now} portrait={portrait} />}
          {app.kind === 'fitness' && <FitnessView c={c} now={now} image={image} />}
          {app.kind === 'room' && <RoomView c={c} d={data} status={status} now={now} portrait={portrait} />}
          {app.kind === 'survey' && <SurveyView c={c} now={now} portrait={portrait} />}
          {app.kind === 'radio' && <RadioView c={c} image={image} preview={preview} />}
          {app.kind === 'spotify' && <SpotifyView c={c} d={data} image={image} portrait={portrait} />}
          {app.kind === 'nowplaying' && <NowPlayingView c={c} d={data} status={status} portrait={portrait} />}
          {app.kind === 'notices' && <NoticesView c={c} now={now} portrait={portrait} preview={preview} />}
        </div>
      )}
    </Stage>
  );
}

/** Camadas de fundo e de cima da aparência: imagem, degradê, textura, moldura e logo. */
function StyleLayers({ st, t, bgSrc, logoSrc }) {
  return (
    <>
      {st.bgMode === 'gradient' && <div className="vxa-layer vxa-l-grad" style={{ background: `linear-gradient(${st.gradAngle}deg, ${t.bg}, ${st.bg2 || `color-mix(in srgb, ${t.accent} 55%, ${t.bg})`})` }} />}
      {st.bgMode === 'image' && bgSrc && (
        <div className="vxa-layer vxa-l-img">
          <img src={bgSrc} alt="" style={st.bgBlur ? { filter: `blur(${st.bgBlur}px)`, transform: 'scale(1.06)' } : undefined} />
          <i style={{ background: t.bg, opacity: st.bgDim / 100 }} />
        </div>
      )}
      {st.pattern !== 'none' && <div className={`vxa-layer vxa-l-pat pat-${st.pattern}`} />}
      {st.frame !== 'none' && <div className={`vxa-layer vxa-l-frame fr-${st.frame}`} />}
      {logoSrc && <img className={`vxa-layer vxa-l-logo lg-${st.logoPos}`} src={logoSrc} alt="" />}
    </>
  );
}

/**
 * Formato da zona pela proporção (largura ÷ altura): faixa larga, coluna fina, em pé ou deitado.
 * Faixa e coluna usam o desenho compacto (quando o app tem um); os outros, o desenho normal.
 */
export function zoneShape(ratio) {
  if (ratio >= 2.4) return 'strip';
  if (ratio <= 0.5) return 'column';
  if (ratio <= 0.75) return 'portrait';
  return 'landscape';
}

/**
 * Tamanho do quadro de desenho para a zona: sempre na proporção dela (sem faixas sobrando) e
 * nunca menor que 1920×1080 (ou 1080×1920 em pé), para o desenho do app caber. Faixa e coluna
 * compactas usam um quadro baixo (ou estreito), o que deixa as letras grandes.
 */
export function stageSize(w, h, compact = false) {
  const ratio = Math.max(0.05, w / Math.max(1, h));
  const shape = zoneShape(ratio);
  if (compact && shape === 'strip') return { shape, W: Math.round(300 * ratio), H: 300 };
  if (compact && shape === 'column') return { shape, W: 500, H: Math.round(500 / ratio) };
  if (shape === 'portrait' || shape === 'column') {
    return ratio >= 1080 / 1920 ? { shape, W: Math.round(1920 * ratio), H: 1920 } : { shape, W: 1080, H: Math.round(1080 / ratio) };
  }
  return ratio >= 16 / 9 ? { shape, W: Math.round(1080 * ratio), H: 1080 } : { shape, W: 1920, H: Math.round(1920 / ratio) };
}

/** Quadro escalado para caber no espaço disponível. */
function Stage({ bg, compact = false, children }) {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 1920, h: 1080 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setBox({ w: el.clientWidth || 1920, h: el.clientHeight || 1080 });
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { shape, W, H } = stageSize(box.w, box.h, compact);
  const portrait = shape === 'portrait' || shape === 'column';
  const s = Math.min(box.w / W, box.h / H);
  return (
    <div ref={ref} className="vxa-stage" style={{ background: bg }}>
      <div className="vxa-canvas" style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${s})` }}>
        {children({ portrait, shape, W, H })}
      </div>
    </div>
  );
}

function Missing({ text }) {
  return <div className="vxa-missing">{text}</div>;
}

function WebFrame({ src, reloadMin }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!reloadMin) return undefined;
    const t = setInterval(() => setN((x) => x + 1), reloadMin * 60_000);
    return () => clearInterval(t);
  }, [reloadMin]);
  return <iframe key={n} className="vxa-frame" src={src} title="Site" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" />;
}

/* ---------------- Relógio ---------------- */

function useClock(now) {
  const [t, setT] = useState(() => now || Date.now());
  useEffect(() => {
    if (now) return undefined;
    const id = setInterval(() => setT(Date.now()), 1000);
    return () => clearInterval(id);
  }, [now]);
  return new Date(now || t);
}

function Clock({ c, now }) {
  const d = useClock(now);
  const p = (n) => String(n).padStart(2, '0');
  const date = clockDate(d, c.dateFormat || 'long');
  if (c.style === 'analog' || c.style === 'both') {
    return (
      <div className={`vxa-clock-an ${c.style === 'both' ? 'is-both' : ''}`}>
        <AnalogClock d={d} seconds={!!c.showSeconds} />
        <div className="vxa-clock-side">
          {c.style === 'both' && <div className="vxa-clock-time vxa-clock-time-sm">{p(d.getHours())}:{p(d.getMinutes())}</div>}
          {c.showDate !== false && <div className="vxa-clock-date">{date}</div>}
          {c.message && <div className="vxa-clock-msg">{c.message}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="vxa-center">
      <div className="vxa-clock-time">
        {p(d.getHours())}<span className="vxa-blink">:</span>{p(d.getMinutes())}
        {c.showSeconds && <small>{p(d.getSeconds())}</small>}
      </div>
      {c.showDate !== false && <div className="vxa-clock-date">{date}</div>}
      {c.message && <div className="vxa-clock-msg">{c.message}</div>}
    </div>
  );
}

/** Relógio de ponteiros desenhado (SVG): marcas das horas, ponteiros e o de segundos na cor de destaque. */
function AnalogClock({ d, seconds }) {
  const h = (d.getHours() % 12) + d.getMinutes() / 60;
  const m = d.getMinutes() + d.getSeconds() / 60;
  const hand = (deg, len, w, color) => <line x1="0" y1="0" x2="0" y2={-len} stroke={color} strokeWidth={w} strokeLinecap="round" transform={`rotate(${deg})`} />;
  return (
    <svg className="vxa-analog" viewBox="-110 -110 220 220" aria-label={`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`}>
      <circle r="104" fill="none" stroke="currentColor" strokeOpacity=".18" strokeWidth="4" />
      {Array.from({ length: 60 }, (_, i) => (
        <line key={i} x1="0" y1={i % 5 ? -94 : -86} x2="0" y2="-100" stroke="currentColor" strokeOpacity={i % 5 ? 0.35 : 0.9} strokeWidth={i % 5 ? 1.2 : 3.5} transform={`rotate(${i * 6})`} />
      ))}
      {hand(h * 30, 52, 7, 'currentColor')}
      {hand(m * 6, 80, 4.5, 'currentColor')}
      {seconds && hand(d.getSeconds() * 6, 88, 1.8, 'var(--vxa-accent)')}
      <circle r="6" fill="var(--vxa-accent)" />
    </svg>
  );
}

/* ---------------- Avisos ---------------- */

function Ticker({ c }) {
  const lines = (Array.isArray(c.lines) ? c.lines : String(c.lines || '').split('\n')).map((l) => String(l).trim()).filter(Boolean);
  const text = lines.join('     •     ') || ' ';
  const speed = TICKER_SPEEDS[c.speed] || TICKER_SPEEDS.normal;
  // Duração pelo tamanho do texto: a faixa anda sempre na mesma velocidade.
  const dur = Math.max(8, (text.length * 28 + 1920) / speed);
  return (
    <>
      <div className="vxa-center vxa-ticker-body">
        <div className="vxa-over">AVISOS</div>
        <div className="vxa-ticker-title">{c.title || 'Avisos'}</div>
        {lines[0] && <div className="vxa-ticker-first">{lines[0]}</div>}
      </div>
      <div className="vxa-marquee">
        <div className="vxa-marquee-track" style={{ animationDuration: `${dur}s` }}>
          <span>{text}</span><span aria-hidden>{text}</span>
        </div>
      </div>
    </>
  );
}

/* ---------------- Clima ---------------- */

const WEEKDAY = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
};

function Weather({ c, w, status, portrait }) {
  if (!w) {
    return (
      <div className="vxa-center">
        <WeatherIcon name="cloudSun" size={220} />
        <div className="vxa-weather-city">{c.city || 'Escolha a cidade'}</div>
        <div className="vxa-muted">{status === 'error' ? 'Sem previsão agora. Tentando de novo…' : 'Carregando a previsão…'}</div>
      </div>
    );
  }
  const now = weatherLabel(w.code);
  return (
    <div className={`vxa-weather ${portrait ? 'col' : ''}`}>
      <div className="vxa-weather-now">
        <div className="vxa-over">{c.city}</div>
        <div className="vxa-weather-main">
          <WeatherIcon name={now.icon} size={portrait ? 260 : 300} />
          <div className="vxa-weather-temp">{w.temp}°</div>
        </div>
        <div className="vxa-weather-desc">{now.text}</div>
        <div className="vxa-muted vxa-weather-range">
          Máx. {w.max}° · Mín. {w.min}°{w.humidity != null ? ` · Umidade ${w.humidity}%` : ''}
        </div>
      </div>
      {!!w.days?.length && (
        <div className="vxa-weather-days">
          {w.days.map((d) => (
            <div key={d.date} className="vxa-weather-day">
              <b>{WEEKDAY(d.date)}</b>
              <WeatherIcon name={weatherLabel(d.code).icon} size={110} />
              <span><strong>{d.max}°</strong> {d.min}°</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function WeatherIcon({ name, size = 120 }) {
  const sun = <><circle cx="32" cy="32" r="12" fill="var(--vxa-accent)" />{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <rect key={a} x="30.5" y="6" width="3" height="9" rx="1.5" fill="var(--vxa-accent)" transform={`rotate(${a} 32 32)`} />)}</>;
  const cloud = (x = 0, y = 0, op = 1) => <path transform={`translate(${x} ${y})`} opacity={op} fill="var(--vxa-fg)" d="M20 50h26a10 10 0 0 0 0-20 14 14 0 0 0-27-3 11 11 0 0 0 1 23z" />;
  const drops = [22, 32, 42].map((x) => <rect key={x} x={x} y="52" width="3" height="9" rx="1.5" fill="#6CB6FF" transform={`rotate(15 ${x} 56)`} />);
  const shapes = {
    sun,
    cloudSun: <><g transform="translate(-8 -8) scale(.8)">{sun}</g>{cloud(4, 4)}</>,
    cloud: <>{cloud(-8, -10, 0.5)}{cloud(2, 0)}</>,
    rain: <>{cloud(0, -6)}{drops}</>,
    storm: <>{cloud(0, -6)}<path d="M33 46l-6 10h6l-3 8 9-12h-6l3-6z" fill="var(--vxa-accent)" /></>,
  };
  return <svg className="vxa-wicon" width={size} height={size} viewBox="0 0 64 64" aria-hidden>{shapes[name] || shapes.cloud}</svg>;
}

/* ---------------- Notícias ---------------- */

/**
 * Notícias com foto: manchete grande, uma por vez, cartões ou só títulos. Os filtros (assuntos
 * escondidos, palavras, só recentes, só com foto) valem antes de escolher o que aparece.
 */
function News({ c, feed, status, portrait, now }) {
  const all = filterNews(feed?.items || [], c, now || Date.now());
  const count = Math.max(1, Math.min(8, Number(c.count) || 5));
  const items = all.slice(0, count);
  const source = c.source || feed?.source || 'Notícias';
  const layout = NEWS_LAYOUTS[c.layout] ? c.layout : 'lead';
  const imgs = c.showImages !== false;
  const t = useNowTick(1000, now);
  if (!items.length) {
    return (
      <div className="vxa-news">
        <div className="vxa-over">{source}</div>
        <div className="vxa-muted vxa-news-lead">{status === 'error' ? 'Não consegui ler as notícias agora.' : staleFeed(feed?.items, now || Date.now()) ? `Este feed parou de atualizar (última notícia ${newsAge(staleFeed(feed.items), now || Date.now())}). Troque o endereço no painel.` : feed?.items?.length ? 'Nenhuma notícia passou pelos filtros.' : 'Carregando as manchetes…'}</div>
      </div>
    );
  }
  const meta = (it) => [c.source || feed?.source, c.showTime !== false ? newsAge(it.date, t) : ''].filter(Boolean).join(' · ');
  if (layout === 'carousel') {
    const every = Math.max(5, Number(c.everySec) || 10) * 1000;
    const i = Math.floor(t / every) % items.length;
    const it = items[i];
    return (
      <div className={`vxa-nw vxa-nw-car ${portrait ? 'col' : ''} ${imgs && it.image ? 'has-img' : ''}`} key={i}>
        {imgs && it.image && <NewsImg src={it.image} className="vxa-nw-car-img" />}
        <div className="vxa-nw-car-text">
          <span className="vxa-nw-chip">{meta(it) || source}</span>
          <div className="vxa-nw-car-title" style={{ fontSize: fitText(it.title, portrait ? 920 : 1450, portrait ? 760 : 420, portrait ? 96 : 104, 48, 1.08) }}>{it.title}</div>
          {c.showSummary !== false && it.summary && <p className="vxa-nw-sum">{it.summary}</p>}
          <div className="vxa-nw-dots">{items.map((_, k) => <i key={k} className={k === i ? 'is-on' : ''} />)}</div>
        </div>
        {c.showQr && it.link && <div className="vxa-nw-qr"><QrSvg text={it.link} size={210} /><span>Leia no celular</span></div>}
      </div>
    );
  }
  if (layout === 'cards') {
    const n = portrait ? Math.min(items.length, 4) : Math.min(items.length, 6);
    return (
      <div className={`vxa-nw vxa-nw-cards ${portrait ? 'col' : ''}`}>
        <div className="vxa-over">{source}</div>
        <div className="vxa-nw-grid" style={{ gridTemplateColumns: `repeat(${portrait ? (n > 2 ? 2 : 1) : Math.min(3, n)}, 1fr)` }}>
          {items.slice(0, n).map((it, k) => (
            <div key={k} className="vxa-nw-card">
              {imgs && it.image ? <NewsImg src={it.image} className="vxa-nw-card-img" /> : <div className="vxa-nw-card-img is-empty" />}
              <div className="vxa-nw-card-title">{it.title}</div>
              {c.showTime !== false && it.date && <span className="vxa-muted">{newsAge(it.date, t)}</span>}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (layout === 'list' || !imgs || !items[0].image) {
    return (
      <div className="vxa-news">
        <div className="vxa-over">{source}</div>
        <div className="vxa-news-lead">{items[0].title}</div>
        {c.showSummary !== false && items[0].summary && layout !== 'list' && <p className="vxa-nw-sum">{items[0].summary}</p>}
        <ul className="vxa-news-list">
          {items.slice(1).map((it, i) => <li key={i}>{it.title}{c.showTime !== false && it.date ? <small> · {newsAge(it.date, t)}</small> : null}</li>)}
        </ul>
      </div>
    );
  }
  const [lead, ...rest] = items;
  return (
    <div className={`vxa-nw vxa-nw-lead ${portrait ? 'col' : ''}`}>
      <div className="vxa-nw-lead-media">
        <NewsImg src={lead.image} className="vxa-nw-lead-img" />
        <span className="vxa-nw-chip">{meta(lead) || source}</span>
      </div>
      <div className="vxa-nw-lead-text">
        <div className="vxa-over">{source}</div>
        <div className="vxa-nw-lead-title" style={{ fontSize: fitText(lead.title, portrait ? 950 : 740, portrait ? 300 : 270, 68, 38, 1.12) }}>{lead.title}</div>
        {c.showSummary !== false && lead.summary && <p className="vxa-nw-sum">{lead.summary}</p>}
        <ul className="vxa-nw-more">
          {rest.slice(0, portrait ? 3 : 3).map((it, k) => (
            <li key={k}>
              {it.image ? <NewsImg src={it.image} className="vxa-nw-thumb" /> : <span className="vxa-nw-thumb is-empty" />}
              <span>{it.title}</span>
            </li>
          ))}
        </ul>
        {c.showQr && lead.link && <div className="vxa-nw-qr"><QrSvg text={lead.link} size={170} /><span>Leia no celular</span></div>}
      </div>
    </div>
  );
}

/** Foto da notícia: some sem deixar buraco se não carregar (site fora do ar ou sem internet). */
function NewsImg({ src, className }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <div className={`${className} is-empty`} />;
  return <img className={className} src={src} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
}

/** Relógio para trocar a notícia e mostrar "há 5 min". */
function useNowTick(ms, fixed) {
  const [t, setT] = useState(() => fixed ?? Date.now());
  useEffect(() => {
    if (fixed != null) return undefined;
    const id = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, fixed]);
  return fixed ?? t;
}

/* ---------------- Tabela de preços ---------------- */

function Price({ data, portrait }) {
  if (!data) return <div className="vxa-center vxa-muted">Tabela de preços vazia</div>;
  const items = data.items || [];
  const n = items.length || 1;
  const cards = data.layout === 'cards';
  const cols = cards
    ? (portrait ? (n <= 4 ? 1 : n <= 12 ? 2 : 3) : (n <= 3 ? n : n <= 8 ? 4 : n <= 15 ? 5 : 6))
    : portrait ? 1 : n > 7 ? 2 : 1;
  // Fonte encolhe quando há muitos itens por coluna, para tudo caber sem rolar.
  const perCol = Math.ceil(items.length / cols) || 1;
  // Espaço que sobra para as linhas (altura do quadro menos título, margens e rodapé).
  const avail = (portrait ? 1920 : 1080) - 330 - (data.subtitle ? 52 : 0) - (data.footer ? 80 : 0);
  const row = Math.max(48, Math.min(118, Math.floor(avail / perCol)));
  // Cartões: a letra acompanha o menor lado do cartão (altura ou largura útil).
  const cardH = (avail + 40 - 24 * (perCol - 1)) / perCol;
  const cardW = ((portrait ? 1080 : 1920) - 180 - 24 * (cols - 1)) / cols;
  const cardSize = Math.floor(Math.min(330, cardH, (cardW - 64) * 0.95));
  return (
    <div className="vxa-price">
      <header className="vxa-price-head">
        <div>
          <div className="vxa-price-title">{data.title}</div>
          {data.subtitle && <div className="vxa-muted vxa-price-sub">{data.subtitle}</div>}
        </div>
      </header>
      {cards ? (
        <div className="vxa-price-cards" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${perCol}, minmax(0, 1fr))`, '--card': `${cardSize}px` }}>
          {items.map((it, i) => (
            <div key={i} className={`vxa-price-card ${it.highlight ? 'is-hl' : ''}`}>
              <b>{it.name}{it.unit && <em> {it.unit}</em>}</b>
              {it.oldPrice != null && <span className="vxa-price-was"><span className="vxa-price-tag">OFERTA</span><s>{data.currency} {formatMoney(it.oldPrice)}</s></span>}
              <span className="vxa-price-val"><small>{data.currency}</small>{formatMoney(it.price)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="vxa-price-list" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${perCol}, minmax(0, ${row}px))`, gridAutoFlow: 'column', '--row': `${row}px` }}>
          {items.map((it, i) => (
            <div key={i} className={`vxa-price-row ${it.highlight ? 'is-hl' : ''}`}>
              <span className="vxa-price-name">{it.name}{it.unit && <em> {it.unit}</em>}</span>
              <span className="vxa-price-dots" />
              {it.oldPrice != null && <s>{formatMoney(it.oldPrice)}</s>}
              <span className="vxa-price-val"><small>{data.currency}</small>{formatMoney(it.price)}</span>
            </div>
          ))}
        </div>
      )}
      {data.footer && <footer className="vxa-price-foot vxa-muted">{data.footer}</footer>}
    </div>
  );
}

/* ---------------- QR Code ---------------- */

function QrSvg({ text, size }) {
  const m = qrMatrix(text);
  if (!m) return <div className="vxa-qr-box vxa-qr-empty" style={{ width: size, height: size }}>QR</div>;
  const n = m.length + 8; // margem de 4 módulos
  return (
    <div className="vxa-qr-box" style={{ width: size, height: size }}>
      <svg viewBox={`-4 -4 ${n} ${n}`} width="100%" height="100%" shapeRendering="crispEdges" aria-label="QR Code">
        <rect x="-4" y="-4" width={n} height={n} fill="#fff" />
        <path d={qrPath(m)} fill="#0E1A2B" />
      </svg>
    </div>
  );
}

function Qr({ c, portrait }) {
  const text = qrContent(c);
  const amount = parsePrice(c.pixAmount);
  return (
    <div className={`vxa-qr ${portrait ? 'col' : ''}`}>
      <QrSvg text={text} size={portrait ? 760 : 760} />
      <div className="vxa-qr-text">
        {c.mode === 'pix' && !/pix/i.test(c.title || '') && <div className="vxa-over">PAGUE COM PIX</div>}
        {c.mode === 'wifi' && !/wi-?fi/i.test(c.title || '') && <div className="vxa-over">WI-FI GRÁTIS</div>}
        <div className="vxa-qr-title">{c.title}</div>
        {c.subtitle && <div className="vxa-qr-sub">{c.subtitle}</div>}
        {c.mode === 'wifi' && c.ssid && (
          <div className="vxa-qr-facts">
            <span><small>Rede</small>{c.ssid}</span>
            {c.password && c.showPassword !== false && <span><small>Senha</small>{c.password}</span>}
          </div>
        )}
        {c.mode === 'pix' && (
          <div className="vxa-qr-facts">
            {amount ? <span><small>Valor</small>R$ {formatMoney(amount)}</span> : null}
            {c.pixName && <span><small>Para</small>{c.pixName}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Google Sheets ---------------- */

function Sheet({ c, table, status, portrait }) {
  if (!table || !table.rows?.length) {
    return (
      <div className="vxa-center">
        {c.title && <div className="vxa-ticker-title" style={{ fontSize: 96 }}>{c.title}</div>}
        <div className="vxa-muted" style={{ fontSize: 44 }}>{status === 'error' ? 'Não consegui ler a planilha. Ela está compartilhada para qualquer pessoa com o link?' : 'Carregando a planilha…'}</div>
      </div>
    );
  }
  if (c.mode === 'bars' || c.mode === 'ranking' || c.mode === 'kpis') return <SheetChart c={c} table={table} portrait={portrait} />;
  const n = table.rows.length + (table.head ? 1 : 0);
  const avail = (portrait ? 1920 : 1080) - 140 - (c.title ? 170 : 0);
  const fs = Math.max(22, Math.min(56, Math.floor(avail / (n * 1.9))));
  return (
    <div className="vxa-sheet">
      {c.title && <div className="vxa-price-title vxa-sheet-title">{c.title}</div>}
      <table style={{ fontSize: fs }}>
        {table.head && <thead><tr>{table.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>}
        <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Planilha como gráfico de barras, ranking (maior para menor, com medalhas) ou cartões de indicador com meta. */
function SheetChart({ c, table, portrait }) {
  const ranking = c.mode === 'ranking';
  const { rows } = sheetSeries(table, { sort: ranking, max: c.mode === 'kpis' ? (portrait ? 6 : 6) : Math.min(12, Number(c.rows) || 10) });
  if (c.mode === 'kpis') {
    return (
      <div className="vxa-dx">
        {c.title && <header className="vxa-dx-head"><div><div className="vxa-dx-title">{c.title}</div></div></header>}
        <div className={`vxa-kpis ${portrait ? 'col' : ''}`}>
          {rows.map((r) => (
            <div key={r.label} className={`vxa-kpi ${r.reached === true ? 'is-ok' : r.reached === false ? 'is-bad' : ''}`}>
              <span className="vxa-kpi-label">{r.label}</span>
              <b className="vxa-kpi-value">{r.raw}</b>
              {r.goal != null && <span className="vxa-kpi-goal">Meta: {r.goalRaw}<i style={{ width: `${Math.min(100, (r.value / (r.goal || 1)) * 100)}%` }} /></span>}
            </div>
          ))}
        </div>
      </div>
    );
  }
  const medal = ['#E3B23C', '#B9C2CC', '#C77D3A'];
  return (
    <div className="vxa-dx">
      {c.title && <header className="vxa-dx-head"><div><div className="vxa-dx-title">{c.title}</div></div></header>}
      <div className="vxa-bars">
        {rows.map((r, i) => (
          <div key={r.label} className="vxa-bar-row">
            {ranking && <span className="vxa-bar-pos" style={i < 3 ? { background: medal[i], color: '#1A1A1A' } : undefined}>{i + 1}</span>}
            <span className="vxa-bar-label">{r.label}</span>
            <div className="vxa-bar-track">
              <div className="vxa-bar-fill" style={{ width: `${Math.max(2, r.pct)}%` }} />
              {r.goal != null && <i className="vxa-bar-goal" style={{ left: `${Math.min(100, (r.goal / (Math.max(...rows.map((x) => Math.max(x.value, x.goal ?? 0))) || 1)) * 100)}%` }} />}
            </div>
            <b className="vxa-bar-value">{r.raw}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Estúdio ---------------- */

const ICON_PATHS = {
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  alert: <><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v5M12 18v.5" /></>,
  heart: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z" />,
  gift: <><rect x="3" y="9" width="18" height="12" rx="1" /><path d="M3 13h18M12 9v12M12 9c-2-4-6-4-6-1.5S9 9 12 9zm0 0c2-4 6-4 6-1.5S15 9 12 9z" /></>,
};

function StudioIcon({ name, size = 200 }) {
  return (
    <svg className="vxa-studio-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICON_PATHS[name] || ICON_PATHS.info}
    </svg>
  );
}

/** Idioma da vez da peça (português e as traduções se revezam). */
function useStudioLang(c) {
  const langs = Array.isArray(c.langs) ? c.langs.filter((l) => c.i18n?.[l]) : [];
  const every = Math.max(5, Number(c.langSec) || 15);
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (!langs.length) return undefined;
    const id = setInterval(() => setT(Date.now()), 1000);
    return () => clearInterval(id);
  }, [langs.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return langs.length ? langOfMoment(langs, t, every) : 'pt';
}

function Studio({ c, image, portrait }) {
  const lang = useStudioLang(c);
  const f = studioFields(c.template, lang === 'pt' ? c.fields : { ...c.fields, ...c.i18n[lang] });
  const multi = (c.langs || []).some((l) => c.i18n?.[l]);
  return (
    <>
      <StudioBody c={c} f={f} image={image} portrait={portrait} key={multi ? lang : 'pt'} />
      {multi && <div className="vxa-lang" key={`f-${lang}`}>{LANG_FLAG[lang]}</div>}
    </>
  );
}

function StudioBody({ c, f, image, portrait }) {
  const tpl = c.template || 'offer';
  const img = image ? <div className={`vxa-studio-img ${tpl === 'welcome' ? 'is-logo' : ''} ${c.imageCutout ? 'is-cutout' : ''}`}><img src={image} alt="" /></div> : null;
  const layout = `vxa-studio vxa-studio-${tpl} ${img ? 'has-img' : ''} ${portrait ? 'col' : ''}`;

  if (tpl === 'notice') {
    return (
      <div className={layout}>
        <div className="vxa-center">
          <StudioIcon name={f.icon} size={portrait ? 260 : 220} />
          {f.overline && <div className="vxa-over">{f.overline}</div>}
          <div className="vxa-studio-title">{f.title}</div>
          {f.text && <div className="vxa-studio-text">{f.text}</div>}
        </div>
      </div>
    );
  }
  if (tpl === 'welcome') {
    return (
      <div className={layout}>
        <div className="vxa-center">
          {img}
          {f.overline && <div className="vxa-over">{f.overline}</div>}
          <div className="vxa-studio-title">{f.title}</div>
          {f.text && <div className="vxa-studio-text">{f.text}</div>}
        </div>
      </div>
    );
  }
  if (tpl === 'menu') {
    const lines = studioLines(f.lines);
    return (
      <div className={layout}>
        <div className="vxa-studio-body">
          {f.overline && <div className="vxa-over">{f.overline}</div>}
          <div className="vxa-studio-title">{f.title}</div>
          <ul className="vxa-studio-list">
            {lines.map((l, i) => (
              <li key={i}><span>{l.name}</span><i />{l.price && <b>{parsePrice(l.price) != null ? `R$ ${formatMoney(parsePrice(l.price))}` : l.price}</b>}</li>
            ))}
          </ul>
          {f.footnote && <div className="vxa-muted vxa-studio-foot">{f.footnote}</div>}
        </div>
        {img}
      </div>
    );
  }
  if (tpl === 'event') {
    return (
      <div className={layout}>
        {img}
        <div className="vxa-studio-body">
          {f.overline && <div className="vxa-over">{f.overline}</div>}
          <div className="vxa-studio-title">{f.title}</div>
          <div className="vxa-studio-facts">
            {f.date && <span><StudioIcon name="star" size={56} />{f.date}</span>}
            {f.time && <span><StudioIcon name="clock" size={56} />{f.time}</span>}
            {f.place && <span><StudioIcon name="info" size={56} />{f.place}</span>}
          </div>
        </div>
      </div>
    );
  }
  // Oferta
  const price = parsePrice(f.price);
  const old = parsePrice(f.oldPrice);
  return (
    <div className={layout}>
      {img}
      <div className="vxa-studio-body">
        {f.badge && <span className="vxa-studio-badge">{f.badge}</span>}
        <div className="vxa-studio-title">{f.product}</div>
        {f.detail && <div className="vxa-studio-text">{f.detail}</div>}
        {old != null && price != null && old > price && <s className="vxa-studio-old">De R$ {formatMoney(old)}</s>}
        {price != null && (
          <div className="vxa-studio-price">
            <small>{old != null && old > price ? 'por R$' : 'R$'}</small>{formatMoney(price)}{f.unit && <em>/{f.unit}</em>}
          </div>
        )}
        {f.footnote && <div className="vxa-muted vxa-studio-foot">{f.footnote}</div>}
      </div>
    </div>
  );
}
