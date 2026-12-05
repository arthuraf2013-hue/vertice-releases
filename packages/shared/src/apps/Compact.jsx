/**
 * Aplicativo em zona estreita: faixa larga (rodapé, topo) ou coluna fina (lateral).
 * Desenhar o app de 16:9 e encolher deixava tudo minúsculo; aqui cada tipo vira uma lista de
 * itens grandes (título, valor, bolinhas da loteria…) que se arrumam no formato da zona e
 * passam em páginas quando não cabem todos.
 */
import { useEffect, useState } from 'react';
import { weatherLabel, formatMoney } from '../apps.js';
import { prizeText } from '../more.js';
import { pollResults } from '../interact.js';
import { filterNews, newsAge } from '../apps.js';
import { countdownParts, zoneTime, WORLD_ZONES, parseBirthdays, birthdaysOf, quoteOfDay } from '../feeds.js';
import { qrContent, qrMatrix, qrPath } from '../qr.js';
import { APP_KINDS } from '../apps.js';
import { rankOrder, duelResult, musicTracks } from '../musicvote.js';
import { Illustration } from './Illustrations.jsx';

const p2 = (n) => String(n).padStart(2, '0');
const hm = (ms) => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const dm = (ms) => { const d = new Date(ms); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`; };
const num = (v, max = 2) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: Math.min(2, max), maximumFractionDigits: max });
const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/**
 * O que um app mostra em zona estreita, ou null (o app usa o desenho normal).
 * @returns {{ title: string, kicker?: string, items: { big: string, small?: string, tone?: 'up'|'down'|'accent', balls?: string[], wide?: boolean }[], color?: string } | null}
 */
export function compactOf(app, { data, weather, feed, comments, now = Date.now() } = {}) {
  const c = app?.config || {};
  switch (app?.kind) {
    case 'clock': {
      const d = new Date(now);
      return { title: 'Agora', items: [{ big: `${p2(d.getHours())}:${p2(d.getMinutes())}`, small: d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) }] };
    }
    case 'weather': {
      if (!weather) return { title: c.city || 'Clima', items: [{ big: '—', small: 'Carregando a previsão' }] };
      const l = weatherLabel(weather.code);
      return {
        title: c.city || 'Clima', kicker: 'Clima agora',
        items: [
          { big: `${weather.temp}°`, small: l.text, tone: 'accent' },
          { big: `${weather.max}° / ${weather.min}°`, small: 'Máxima e mínima' },
          ...(weather.days || []).slice(0, 3).map((x) => ({ big: `${x.max}° / ${x.min}°`, small: `${WEEK[new Date(`${x.date}T12:00`).getDay()]} · ${weatherLabel(x.code).text}` })),
        ],
      };
    }
    case 'rss': case 'headlines': {
      const list = filterNews(app.kind === 'rss' ? feed?.items || [] : data?.items || [], c, now);
      if (!list.length) return null;
      return {
        title: app.kind === 'rss' ? c.source || feed?.source || '' : '', kicker: app.kind === 'rss' ? 'Notícias' : 'Manchetes', news: true,
        items: list.slice(0, 8).map((x) => ({ big: x.title, small: [x.source, newsAge(x.date, now)].filter(Boolean).join(' · '), img: c.showImages !== false ? x.image : null, wide: true })),
      };
    }
    case 'lottery': return data?.games?.length ? {
      title: 'Loterias', kicker: 'Resultado CAIXA',
      items: data.games.map((g) => ({ big: g.label, balls: g.numbers, small: `Concurso ${g.number}${g.nextPrize ? ` · próximo ${prizeText(g.nextPrize)}` : ''}${g.accumulated ? ' · acumulou' : ''}`, color: g.color, wide: true })),
    } : null;
    case 'standings': return data?.rows?.length ? {
      title: data.league || 'Classificação', kicker: 'Classificação',
      items: data.rows.slice(0, 10).map((r) => ({ big: `${r.pos}º ${r.team}`, small: `${r.pts} pts · ${r.win}V ${r.draw}E ${r.loss}D`, tone: r.pos === 1 ? 'accent' : undefined })),
    } : null;
    case 'matches': {
      if (!data) return null;
      const res = (data.results || []).map((m) => ({ big: `${m.home} ${m.homeScore} × ${m.awayScore} ${m.away}`, small: `Resultado · ${dm(m.at)}` }));
      const up = (data.upcoming || []).map((m) => ({ big: `${m.home} × ${m.away}`, small: `${m.live ? 'Ao vivo' : `${dm(m.at)} às ${hm(m.at)}`}${m.venue ? ` · ${m.venue}` : ''}`, tone: m.live ? 'accent' : undefined }));
      return res.length || up.length ? { title: data.league || 'Jogos', kicker: 'Jogos', items: [...up, ...res].slice(0, 8) } : null;
    }
    case 'currency': return data?.rows?.length ? {
      title: 'Cotações', kicker: 'Câmbio',
      items: data.rows.map((r) => ({ big: `${r.code} ${r.bid >= 1000 ? formatMoney(r.bid) : `R$ ${num(r.bid, r.bid < 10 ? 4 : 2)}`}`, small: `${r.name} · ${r.pct > 0 ? '+' : ''}${num(r.pct)}%`, tone: r.pct > 0 ? 'up' : r.pct < 0 ? 'down' : undefined })),
    } : null;
    case 'indicators': return data?.rows?.length ? { title: 'Indicadores', items: data.rows.map((r) => ({ big: `${num(r.value)}${r.unit.startsWith('%') ? '%' : ''}`, small: `${r.label}${r.date ? ` · ${r.date}` : ''}`, tone: 'accent' })) } : null;
    case 'holidays': return data?.items?.length ? { title: 'Próximos feriados', items: data.items.slice(0, 6).map((h) => ({ big: h.name, small: `${h.date.split('-').reverse().slice(0, 2).join('/')} · ${h.inDays === 0 ? 'hoje' : h.inDays === 1 ? 'amanhã' : `em ${h.inDays} dias`}` })) } : null;
    case 'agenda': return data?.items?.length ? { title: data.title || 'Agenda', items: data.items.slice(0, 6).map((e) => ({ big: e.title, small: `${dm(e.at)}${e.allDay ? '' : ` às ${hm(e.at)}`}${e.place ? ` · ${e.place}` : ''}` })) } : null;
    case 'onthisday': return data?.items?.length ? { title: 'Neste dia', kicker: data.date, items: data.items.map((x) => ({ big: String(x.year), small: x.text, tone: 'accent' })) } : null;
    case 'rain': return data ? { title: data.city || 'Chuva', kicker: 'Chuva', items: [{ big: data.umbrella ? 'Leve guarda-chuva' : 'Sem chuva forte', small: data.headline, tone: 'accent', wide: true }, ...(data.hours || []).filter((_, i) => i % 3 === 0).slice(0, 4).map((h) => ({ big: `${h.prob}%`, small: `${h.time} · ${h.temp}°` }))] } : null;
    case 'air': return data ? { title: data.city || 'Ar e sol', items: [{ big: `Ar ${data.air?.label || ''}`, small: `Índice ${data.aqi}`, tone: 'accent' }, { big: `UV ${num(data.uv, 1)}`, small: data.uvInfo?.label || '' }] } : null;
    case 'sunmoon': return data ? { title: data.city || 'Sol e lua', items: [{ big: data.sunrise, small: 'Nascer do sol', tone: 'accent' }, { big: data.sunset, small: 'Pôr do sol' }, { big: data.moon?.name || '', small: `${data.moon?.illum ?? ''}% iluminada` }] } : null;
    case 'poll': {
      const r = pollResults(c.options || [], data?.tally || {});
      return { title: c.question || 'Enquete', kicker: 'Vote pelo QR', items: r.rows.map((x) => ({ big: `${x.pct}%`, small: x.label, tone: x.leader ? 'accent' : undefined })) };
    }
    case 'spotify': {
      if (!c.vote) return null;
      const list = data?.mv?.tracks?.length ? data.mv.tracks : musicTracks(c.tracks);
      if ((data?.mv?.mode || c.voteMode) === 'duel') {
        const d = duelResult(list, data?.mv?.duel || [0, 1], data?.tally || {});
        return d ? { title: 'Qual toca em seguida?', kicker: 'Vote pelo QR', items: [d.a, d.b].map((s) => ({ big: `${s.pct}%`, small: s.title, tone: d.leader === s.i ? 'accent' : undefined })) } : null;
      }
      return { title: 'A ordem quem decide é você', kicker: 'Vote pelo QR', items: rankOrder(list, data?.tally || {}).slice(0, 5).map((r) => ({ big: `${r.pos + 1}º ${r.title}`, small: r.artist, tone: r.pos === 0 ? 'accent' : undefined })) };
    }
    case 'comments': case 'songs': return comments?.length ? { title: c.title || (app.kind === 'songs' ? 'Pedidos de música' : 'Mural'), items: comments.slice(0, 6).map((x) => ({ big: x.text || x.song || '', small: x.name || '', wide: true })) } : null;
    case 'quote': {
      const q = quoteOfDay(c.list, new Date(now));
      return { title: c.title || 'Frase do dia', items: [{ big: `“${q.text}”`, small: q.author, wide: true }] };
    }
    case 'countdown': {
      const p = countdownParts(c.target, now);
      if (!p) return null;
      if (p.done) return { title: c.title || 'Contagem', items: [{ big: c.doneText || 'Chegou o dia!', tone: 'accent', wide: true }] };
      return { title: c.title || 'Faltam', items: [{ big: String(p.days), small: p.days === 1 ? 'dia' : 'dias', tone: 'accent' }, { big: p2(p.hours), small: 'horas' }, { big: p2(p.minutes), small: 'minutos' }] };
    }
    case 'worldclock': return {
      title: 'Agora em', items: (c.zones?.length ? c.zones : ['America/Sao_Paulo']).slice(0, 6).map((z) => {
        const t = zoneTime(z, now);
        return { big: t?.time || '--:--', small: WORLD_ZONES[z] || z.split('/').pop().replace(/_/g, ' ') };
      }),
    };
    case 'birthdays': {
      const list = birthdaysOf(parseBirthdays(c.list), new Date(now), c.scope);
      return list.length ? { title: c.title || 'Aniversariantes', items: list.slice(0, 12).map((b) => ({ big: b.name, small: b.today ? 'Hoje!' : `Dia ${b.day}`, tone: b.today ? 'accent' : undefined })) } : null;
    }
    case 'ticker': return (c.lines || []).filter(Boolean).length ? { title: c.title || 'Avisos', items: c.lines.filter(Boolean).slice(0, 12).map((l) => ({ big: l, wide: true })) } : null;
    case 'qr': {
      const text = qrContent(c);
      return text ? { title: c.title || 'Aponte a câmera', kicker: c.mode === 'wifi' ? 'Wi-Fi grátis' : c.mode === 'pix' ? 'Pague com Pix' : 'QR Code', qr: text, items: c.mode === 'wifi' && c.ssid ? [{ big: c.ssid, small: c.password ? `Senha: ${c.password}` : 'Rede aberta', wide: true }] : c.subtitle ? [{ big: c.subtitle, wide: true }] : [] } : null;
    }
    case 'price': {
      const its = app.data?.items || [];
      return its.length ? { title: app.data.title || 'Preços', items: its.slice(0, 16).map((it) => ({ big: formatMoney(it.price), small: it.name, tone: it.oldPrice ? 'accent' : undefined })) } : null;
    }
    case 'poll_qr': return null;
    default: {
      // Os outros apps de informação: o título e o texto principal, em grande.
      if (['studio', 'tribute', 'highlight', 'safety', 'fitness', 'photowall', 'cinema', 'drive', 'notices', 'livequiz', 'quiz', 'survey', 'stream', 'youtube', 'web', 'html', 'powerbi', 'sheet', 'timer', 'queue', 'radio'].includes(app?.kind)) return null;
      const label = APP_KINDS[app?.kind]?.label;
      const text = c.message || c.subtitle || c.slogan || c.reason || '';
      return label ? { title: c.title || c.name || label, items: text ? [{ big: text, wide: true }] : [{ big: c.title || label, wide: true }] } : null;
    }
  }
}

/** Página atual: troca a cada `sec` quando há mais páginas. */
function usePage(pages, sec = 7) {
  const [i, setI] = useState(0);
  useEffect(() => {
    setI(0);
    if (pages < 2) return undefined;
    const t = setInterval(() => setI((x) => (x + 1) % pages), sec * 1000);
    return () => clearInterval(t);
  }, [pages, sec]);
  return Math.min(i, Math.max(0, pages - 1));
}

/**
 * @param {{ kind: string, info: ReturnType<typeof compactOf>, shape: 'strip'|'column', W: number, H: number }} p
 */
/**
 * Maior letra em que o texto cabe INTEIRO na caixa (w × h), sem cortar com "…".
 * Estimativa por caracteres por linha (Sora/Manrope ≈ 0,53 da altura por letra) com folga para a quebra de palavras.
 */
export function fitText(text, w, h, max = 72, min = 26, line = 1.16) {
  const len = Math.max(1, String(text || '').length);
  // A palavra mais comprida também tem de caber numa linha (sem hifenizar "Se-nhora").
  const longa = Math.max(1, ...String(text || '').split(/\s+/).map((p) => p.length));
  for (let fs = max; fs >= min; fs -= 2) {
    if (longa * fs * 0.6 > w) continue;
    const cpl = Math.max(1, Math.floor(w / (fs * 0.56)));
    const lines = Math.ceil((len * 1.12) / cpl);
    if (lines * fs * line <= h) return fs;
  }
  return min;
}

/**
 * Notícias em zona estreita (coluna ou faixa): barrinha "NOTÍCIAS · fonte" em cima, foto grande
 * ocupando boa parte da zona e a manchete inteira, com a letra no maior tamanho que cabe.
 */
function CompactNews({ info, shape, W, H }) {
  const strip = shape === 'strip' || W > H * 1.6;
  const pad = strip ? 22 : 26;
  const bar = strip ? 46 : 64;
  const gap = 20;
  const avail = { w: W - pad * 2, h: H - pad * 2 - bar - 14 };
  const per = strip ? Math.max(1, Math.floor(avail.w / 1250)) : avail.h > 1750 ? 2 : 1;
  const pages = Math.ceil(info.items.length / per);
  const page = usePage(pages, 9);
  const items = info.items.slice(page * per, page * per + per);
  const itemW = strip ? (avail.w - gap * (per - 1)) / per : avail.w;
  const itemH = strip ? avail.h : (avail.h - gap * (per - 1)) / per;
  return (
    <div className={`vxn ${strip ? 'vxn-strip' : 'vxn-col'}`} style={{ padding: pad }}>
      <div className="vxn-bar" style={{ height: bar }}>
        <i />
        <span className="vxn-kicker">{info.kicker || 'Notícias'}</span>
        {info.title && <span className="vxn-src">{info.title}</span>}
        {pages > 1 && <span className="vxn-dots">{Array.from({ length: Math.min(pages, 6) }, (_, k) => <b key={k} className={k === page % 6 ? 'is-on' : ''} />)}</span>}
      </div>
      <div className="vxn-items" key={page} style={{ gap }}>
        {items.map((it, k) => {
          const temImg = !!it.img;
          if (strip) {
            const imgW = temImg ? Math.min(itemW * 0.45, itemH * 1.6) : 0;
            const tw = itemW - imgW - (temImg ? 26 : 0) - 8;
            const fs = fitText(it.big, tw, itemH - 40, 64, 24);
            return (
              <div key={k} className="vxn-item" style={{ width: itemW, height: itemH }}>
                {temImg && <NewsPhoto src={it.img} style={{ width: imgW, height: itemH }} />}
                <div className="vxn-text" style={{ width: tw }}>
                  <b className="vxn-title" style={{ fontSize: fs }}>{it.big}</b>
                  {it.small && <span className="vxn-meta">{it.small}</span>}
                </div>
              </div>
            );
          }
          const imgH = temImg ? Math.round(itemH * 0.52) : 0;
          const th = itemH - imgH - (temImg ? 24 : 0) - 70;
          const fs = fitText(it.big, itemW - 8, th, 76, 28);
          return (
            <div key={k} className="vxn-item" style={{ height: itemH }}>
              {temImg && <NewsPhoto src={it.img} style={{ width: '100%', height: imgH }} />}
              <div className="vxn-text">
                <b className="vxn-title" style={{ fontSize: fs }}>{it.big}</b>
                {it.small && <span className="vxn-meta">{it.small}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function NewsPhoto({ src, style }) {
  const [bad, setBad] = useState(false);
  if (bad) return null;
  return <img className="vxn-img" src={src} alt="" style={style} referrerPolicy="no-referrer" onError={() => setBad(true)} />;
}

export function CompactView({ kind, info, shape, W, H }) {
  if (info.news) return <CompactNews info={info} shape={shape} W={W} H={H} />;
  const strip = shape === 'strip';
  const wide = info.items.some((x) => x.wide);
  // Quantos cabem: na faixa, pela largura; na coluna, pela altura.
  const balls = info.items.some((x) => x.balls);
  const per = strip
    ? Math.max(1, Math.floor((W - 560) / (wide ? 1600 : 520)))
    : balls ? 1 : Math.max(1, Math.floor((H - 380) / (wide ? 420 : 230)));
  const pages = Math.ceil(info.items.length / per);
  const page = usePage(pages);
  const items = info.items.slice(page * per, page * per + per);
  // Largura de cada item e o tamanho da letra grande para o texto caber inteiro.
  const itemW = strip ? (W - 560 - 22 * (items.length - 1)) / Math.max(1, items.length) - 64 : W - 128;
  const fit = (it) => {
    if (it.wide) return undefined;
    const len = Math.max(3, String(it.big).length);
    return { fontSize: `${Math.max(40, Math.min(strip ? 92 : 76, Math.floor(itemW / (len * 0.56))))}px` };
  };
  return (
    <div className={`vxc vxc-${shape}`}>
      <div className="vxc-head">
        <span className="vxc-ico"><Illustration kind={kind} mode="icon" /></span>
        <div className="vxc-titles">
          {info.kicker && <span className="vxc-kicker">{info.kicker}</span>}
          <b className="vxc-title">{info.title}</b>
        </div>
      </div>
      <div className="vxc-items" key={page}>
        {items.map((it, k) => (
          <div key={k} className={`vxc-item ${it.tone ? `is-${it.tone}` : ''} ${it.wide ? 'is-wide' : ''} ${it.img ? 'has-img' : ''}`} style={it.color ? { '--vxc-c': it.color } : undefined}>
            {it.img && <img className="vxc-img" src={it.img} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
            <b className="vxc-big" style={fit(it)}>{it.big}</b>
            {it.balls && <span className="vxc-balls">{it.balls.map((n) => <i key={n}>{n}</i>)}</span>}
            {it.small && <span className="vxc-small">{it.small}</span>}
          </div>
        ))}
      </div>
      {info.qr && <CompactQr text={info.qr} />}
      {pages > 1 && <div className="vxc-dots">{Array.from({ length: pages }, (_, k) => <i key={k} className={k === page ? 'is-on' : ''} />)}</div>}
    </div>
  );
}

function CompactQr({ text }) {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length;
  return (
    <div className="vxc-qr">
      <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} aria-hidden shapeRendering="crispEdges"><rect x="-1" y="-1" width={n + 2} height={n + 2} fill="#fff" /><path d={qrPath(m)} fill="#0b1020" /></svg>
    </div>
  );
}
