import { useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_KINDS, TICKER_SPEEDS, normalizeApp, appDefaultSeconds, geocodeUrl, weatherUrl, summarizeWeather,
  youtubeId, safeHttpUrl, formatDateTime, sheetCsvUrl, sheetTable, qrContent, parsePrice,
  APP_SOURCES, sampleComments, sampleSongs, commentLink, blockPattern, blockedWordList,
  voteLink, pollOptions, normalizeQueueConfig, sampleQueue, sampleTally, samplePhotos,
  APP_PRESETS, surveyLink, normalizeSurveyQuestions, parseM3u, companyProfile, businessProfile,
  liveQuestions, publicQuestions, quizLink, sampleLiveQuiz, liveImages,
  musicTracks, musicVoteLink, nextDuel,
  fixFeedUrl, wheelPublic, normalizeCampaign,
} from '@vertice/shared';
import { AppView } from '@vertice/shared/apps';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import {
  PageHeader, Button, Card, Loading, EmptyState, useToast, useConfirm, Modal, Input, Select, Toggle, Segmented, IconButton, Chip,
} from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { siteBase } from '../data/site.js';
import { LiveQuizHost } from './LiveQuizHost.jsx';
import { AppStyleFields } from './AppStyle.jsx';
import { NewsFields } from './NewsFields.jsx';
import { NewAppFields, validateNewApp, useSourcePreview, CityField, OPEN_METEO_KEY } from './AppFields.jsx';
import { MoreAppFields, validateMoreApp, ClockExtra, YoutubeFields, SheetMode, usePhotoUrl } from './MoreFields.jsx';
import { LiveAppFields, validateLiveApp } from './LiveFields.jsx';

// Catálogo: os tipos de aplicativo e os atalhos prontos (portais, campeonatos, playlist, IPTV).
const CATALOG = [
  ...Object.entries(APP_KINDS).filter(([, d]) => !d.managed).map(([kind, d]) => ({ id: kind, kind, ...d })),
  ...APP_PRESETS.map((p) => ({ ...p, preset: true })),
];
/** Aplicativos de interação com o público: criados e configurados em Conteúdo › Interação. */
export const INTERACTION_KINDS = Object.entries(APP_KINDS).filter(([, d]) => d.group === 'Interação' && !d.managed).map(([k]) => k);
const isInteraction = (kind) => INTERACTION_KINDS.includes(kind);
const OTHERS = CATALOG.filter((d) => !isInteraction(d.kind));
const GROUPS = ['Todos', ...new Set(OTHERS.map((d) => d.group))];
// Cor e ícone de cada tipo: cartão e menu ficam fáceis de reconhecer de longe.
const GROUP_LOOK = {
  Todos: { icon: 'apps', tone: '#e3a33b' },
  'Para o seu ramo': { icon: 'sparkles', tone: '#e3a33b' },
  Informação: { icon: 'megaphone', tone: '#3b82f6' },
  Tempo: { icon: 'sun', tone: '#06b6d4' },
  Notícias: { icon: 'news', tone: '#ef4444' },
  Esportes: { icon: 'ball', tone: '#22c55e' },
  Economia: { icon: 'coin', tone: '#eab308' },
  Calendário: { icon: 'calendar', tone: '#a855f7' },
  Interação: { icon: 'message', tone: '#ec4899' },
  Atendimento: { icon: 'bell', tone: '#f97316' },
  Academia: { icon: 'dumbbell', tone: '#14b8a6' },
  Web: { icon: 'globe', tone: '#6366f1' },
  Vendas: { icon: 'tag', tone: '#10b981' },
  Entretenimento: { icon: 'tv', tone: '#f43f5e' },
  Integração: { icon: 'plug', tone: '#8b5cf6' },
  'Comunicação interna': { icon: 'users', tone: '#84cc16' },
};
const look = (g) => GROUP_LOOK[g] || { icon: 'apps', tone: '#e3a33b' };
const FEEDS = [
  ['g1 Brasil', 'https://g1.globo.com/rss/g1/'],
  ['g1 Pernambuco', 'https://g1.globo.com/rss/g1/pe/'],
  ['g1 Economia', 'https://g1.globo.com/rss/g1/economia/'],
];

/**
 * Aplicativos: conteúdo que se atualiza sozinho. Cada app configurado vira uma "mídia" do tipo
 * app e entra nas playlists como qualquer imagem.
 */
/**
 * Aplicativos. Com `interaction`, mostra só os de interação com o público (mural, fotos, pedidos
 * de música, enquete, quiz, pesquisa, Spotify), dentro da página Interação; sem, mostra os outros.
 */
// Apps ligados a um mural, votação ou fila ao vivo: a cópia dividiria o mesmo mural; crie um novo.
const NAO_DUPLICA = new Set(['comments', 'photowall', 'songs', 'poll', 'livequiz', 'queue', 'timer', 'survey']);

export function Apps({ interaction = false, editId = null, onDone = null } = {}) {
  const { base, companyId, can, member, company } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const media = useCol(`${base}/media`, { where: [['type', '==', 'app']] });
  const playlists = useCol(`${base}/playlists`);
  const segment = companyProfile(company);
  const forMe = new Set(segment ? businessProfile(segment).apps : []);
  const RAMO = 'Para o seu ramo';
  const [group, setGroup] = useState(segment ? RAMO : 'Todos');
  const [edit, setEdit] = useState(null);
  const [mineQ, setMineQ] = useState('');
  const [soSemUso, setSoSemUso] = useState(false);
  // Só a janela de configurar um app já criado (aberta da biblioteca da playlist ou da tela).
  const aberto = useRef(false);
  useEffect(() => {
    if (!editId || aberto.current || !media) return;
    const m = media.find((x) => x.id === editId);
    if (!m || !APP_KINDS[m.app?.kind]) { onDone?.(); return; }
    aberto.current = true;
    setEdit({ id: m.id, kind: m.app.kind, name: m.name, seconds: m.defaultDurationSec || '', config: normalizeApp(m.app).config });
  }, [editId, media]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (editId && aberto.current && !edit) onDone?.(); }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps
  const [host, setHost] = useState(null);
  const [iptv, setIptv] = useState(false);
  const [q, setQ] = useState('');
  const FAV = 'Favoritos';
  const favKey = `vx-app-fav-${companyId}`;
  const [favs, setFavs] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem(favKey) || '[]')); } catch { return new Set(); } });
  const toggleFav = (kind) => setFavs((cur) => {
    const n = new Set(cur);
    if (n.has(kind)) n.delete(kind); else n.add(kind);
    try { localStorage.setItem(favKey, JSON.stringify([...n])); } catch { /* sem armazenamento */ }
    return n;
  });

  const usage = useMemo(() => {
    const m = new Map();
    for (const p of playlists || []) for (const it of p.items || []) m.set(it.mediaId, (m.get(it.mediaId) || new Set()).add(p.name));
    return m;
  }, [playlists]);

  if (!media) return <Loading />;
  const mine = media.filter((m) => APP_KINDS[m.app?.kind] && !APP_KINDS[m.app.kind].managed && isInteraction(m.app.kind) === interaction).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const term = norm(q.trim());
  const inGroup = (d) => group === 'Todos' || (group === FAV ? favs.has(d.kind) : group === RAMO ? forMe.has(d.kind) && !d.preset : d.group === group);
  const catalog = interaction ? CATALOG.filter((d) => isInteraction(d.kind)) : CATALOG.filter((d) => !isInteraction(d.kind) && (term ? (norm(`${d.label} ${d.group}`).includes(term) || norm(d.desc).split(/[^a-z0-9]+/).some((w) => term.length >= 4 && w.startsWith(term))) : inGroup(d)))
    .sort((a, b) => (favs.has(b.kind) - favs.has(a.kind)) || ((forMe.has(b.kind) && !b.preset) - (forMe.has(a.kind) && !a.preset)));
  const groups = [FAV, ...(segment ? [RAMO, ...GROUPS] : GROUPS)];

  const open = (kind, existing, preset) => {
    const def = APP_KINDS[kind];
    setEdit(existing
      ? { id: existing.id, kind, name: existing.name, seconds: existing.defaultDurationSec || '', config: normalizeApp(existing.app).config }
      : { kind, name: preset?.name || def.label, seconds: '', config: { ...def.defaults, ...(preset?.config || {}) } });
  };

  const save = async (e) => {
    const data = {
      type: 'app',
      name: e.name.trim() || APP_KINDS[e.kind].label,
      app: { kind: e.kind, config: e.config },
      defaultDurationSec: Number(e.seconds) || null,
      updatedAt: api.NOW,
    };
    if (e.kind === 'comments' || e.kind === 'photowall' || e.kind === 'songs') return saveBoard(e, data);
    if (e.kind === 'poll') return savePoll(e, data);
    if (e.kind === 'livequiz') return saveLiveQuiz(e, data);
    if (e.kind === 'queue' || e.kind === 'timer') return saveLive(e, data);
    if (['wheel', 'raffle', 'scoreboard', 'goal', 'visitors', 'coupon', 'pulse'].includes(e.kind)) return saveLiveDoc(e, data);
    if (e.kind === 'flights' || e.kind === 'reviews') { e = { ...e, config: { ...e.config, server: api.mediaServerUrl || e.config.server || '' } }; data.app = { kind: e.kind, config: e.config }; }
    if (e.kind === 'survey') return saveSurvey(e, data);
    if (e.kind === 'spotify' && (e.config.vote || e.id)) return saveSpotify(e, data);
    if (e.id) {
      await api.update(`${base}/media/${e.id}`, data);
      if (usage.has(e.id)) await rebuildManifests(companyId);
      toast(usage.has(e.id) ? 'Aplicativo salvo. As telas já recebem a mudança.' : 'Aplicativo salvo.');
    } else {
      await api.add(`${base}/media`, { ...data, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' });
      toast('Aplicativo criado. Coloque numa playlist para ele aparecer nas telas.');
    }
    setEdit(null);
  };

  /** Mural de comentários (ou de fotos): a mídia do app, o mural público e a moderação, no mesmo lote. */
  const saveBoard = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const c = e.config;
    const words = blockedWordList(c.blockedWords);
    const config = { ...c, boardId: id, link: commentLink(siteBase(), companyId, id) };
    const ops = [
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: e.kind, config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: e.kind, config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      {
        op: 'set',
        merge: true,
        path: `${base}/commentBoards/${id}`,
        data: {
          title: (c.title || 'Comentários').slice(0, 60), question: (c.question || '').slice(0, 140), autoApprove: !!c.autoApprove,
          companyName: company?.name || '', theme: c.theme || 'brand', kind: e.kind === 'photowall' ? 'photos' : e.kind === 'songs' ? 'songs' : 'comments', updatedAt: api.NOW, ...(e.id ? {} : { open: true }),
          ...(e.kind === 'photowall' ? { frameUrl: c.frameMediaId ? (await api.getDoc(`${base}/media/${c.frameMediaId}`))?.url || '' : '' } : {}),
        },
      },
      { op: 'set', path: `${base}/commentSettings/${id}`, data: { autoApprove: !!c.autoApprove, words, blockPattern: blockPattern(words) } },
    ];
    await api.batch(ops);
    if (usage.has(id)) await rebuildManifests(companyId);
    toast(e.id ? 'Mural salvo.' : `Mural criado. Coloque numa playlist e acompanhe ${e.kind === 'photowall' ? 'as fotos' : e.kind === 'songs' ? 'os pedidos de música' : 'os comentários'} em Interação.`);
    setEdit(null);
  };

  /**
   * Playlist do Spotify com votação: a mídia, a votação pública (lista e duelo da vez) e o placar.
   * Mudou a lista ou o jeito de votar, os votos recomeçam. Desligou a votação: ela fecha.
   */
  const saveSpotify = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const c = e.config;
    const prev = e.id ? await api.getDoc(`${base}/musicVotes/${id}`) : null;
    if (!c.vote) {
      await api.batch([
        { op: 'update', path: `${base}/media/${id}`, data },
        ...(prev ? [{ op: 'update', path: `${base}/musicVotes/${id}`, data: { open: false, updatedAt: api.NOW } }] : []),
      ]);
      if (usage.has(id)) await rebuildManifests(companyId);
      toast('Aplicativo salvo.');
      setEdit(null);
      return;
    }
    const tracks = musicTracks(c.tracks);
    const mode = c.voteMode === 'duel' ? 'duel' : 'rank';
    const config = { ...c, voteMode: mode, voteId: id, voteLink: musicVoteLink(siteBase(), companyId, id) };
    const changed = !prev || prev.mode !== mode || JSON.stringify(prev.tracks || []) !== JSON.stringify(tracks);
    const round = prev ? (Number(prev.round) || 0) + (changed ? 1 : 0) : 0;
    const ops = [
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'spotify', config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'spotify', config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      {
        op: 'set', merge: true, path: `${base}/musicVotes/${id}`,
        data: {
          title: (c.title || c.headline || 'Playlist').slice(0, 80), mode, tracks, round, url: c.url || '', companyName: company?.name || '', theme: c.theme || 'night', updatedAt: api.NOW,
          duel: mode === 'duel' ? (changed || !prev?.duel ? nextDuel(tracks.length) : prev.duel) : null,
          history: changed ? [] : (prev.history || []),
          ...(prev && prev.open !== false ? {} : { open: true }),
        },
      },
      ...(changed ? [{ op: 'set', path: `${base}/musicTallies/${id}`, data: { round, score: {}, duel: {}, total: 0 } }] : []),
    ];
    await api.batch(ops);
    if (usage.has(id)) await rebuildManifests(companyId);
    toast(changed && prev ? 'Salvo. A lista mudou, então os votos recomeçaram.' : e.id ? 'Aplicativo salvo.' : 'Votação criada. Coloque numa playlist; acompanhe em Interação › Músicas.');
    setEdit(null);
  };

  /** Enquete: a mídia, a pergunta pública e o placar. Mudou as respostas, os votos recomeçam. */
  const savePoll = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const options = pollOptions(e.config.options);
    const config = { ...e.config, options, pollId: id, link: voteLink(siteBase(), companyId, id) };
    const prev = e.id ? await api.getDoc(`${base}/polls/${id}`) : null;
    const changed = !prev || JSON.stringify(prev.options || []) !== JSON.stringify(options);
    const round = prev ? (Number(prev.round) || 0) + (changed ? 1 : 0) : 0;
    const ops = [
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'poll', config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'poll', config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      { op: 'set', merge: true, path: `${base}/polls/${id}`, data: { question: config.question.slice(0, 120), options, round, companyName: company?.name || '', theme: config.theme || 'brand', updatedAt: api.NOW, ...(prev ? {} : { open: true }) } },
      ...(changed ? [{ op: 'set', path: `${base}/pollTallies/${id}`, data: { round, counts: {}, total: 0 } }] : []),
    ];
    await api.batch(ops);
    if (usage.has(id)) await rebuildManifests(companyId);
    toast(e.id ? (changed && prev ? 'Enquete salva. As respostas mudaram, então os votos recomeçaram.' : 'Enquete salva.') : 'Enquete criada. Coloque numa playlist; os votos aparecem ao vivo.');
    setEdit(null);
  };

  /**
   * Quiz ao vivo: a mídia, o jogo público (perguntas sem gabarito) e o gabarito só da equipe.
   * Mudou as perguntas, a partida volta para a sala de espera numa rodada nova.
   */
  const saveLiveQuiz = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const imageIds = liveImages(e.config.list, e.config.images);
    const c = { ...e.config, images: imageIds };
    // Imagens: o jogo público leva a url (a TV e o celular mostram direto).
    const ids = [...new Set([...Object.values(imageIds), c.coverMediaId].filter(Boolean))];
    const docs = await Promise.all(ids.map((mid) => api.getDoc(`${base}/media/${mid}`).catch(() => null)));
    const urlOf = new Map(docs.filter(Boolean).map((d) => [d.id, d.url]));
    const images = Object.fromEntries(Object.entries(imageIds).map(([k, mid]) => [k, urlOf.get(mid)]).filter(([, u]) => u));
    const qs = liveQuestions(c.list, { shuffle: c.shuffle !== false, images });
    const config = { ...c, quizId: id, link: quizLink(siteBase(), companyId, id) };
    const prev = e.id ? await api.getDoc(`${base}/liveQuizzes/${id}`) : null;
    const questions = publicQuestions(qs);
    // Só texto e alternativas reiniciam a partida; trocar uma imagem não.
    const bare = (l) => JSON.stringify((l || []).map(({ q, options }) => ({ q, options })));
    const changed = !prev || bare(prev.questions) !== bare(questions);
    const round = (Number(prev?.state?.round) || 0) + (prev && changed ? 1 : 0);
    const timeSec = Math.max(5, Math.min(60, Number(c.timeSec) || 20));
    await api.batch([
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'livequiz', config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'livequiz', config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      {
        op: 'set', merge: true, path: `${base}/liveQuizzes/${id}`,
        data: {
          title: (c.title || 'Quiz ao vivo').slice(0, 40), questions, timeSec, companyName: company?.name || '', theme: c.theme || 'brand', cover: urlOf.get(c.coverMediaId) || null, updatedAt: api.NOW,
          ...(prev ? {} : { open: true }),
          ...(!prev || changed ? { state: { round, phase: 'lobby', q: 0, sec: timeSec, correct: null, counts: [], top: [] } } : {}),
        },
      },
      { op: 'set', path: `${base}/liveQuizKeys/${id}`, data: { correct: qs.map((q) => q.correct) } },
    ]);
    if (usage.has(id)) await rebuildManifests(companyId);
    toast(e.id ? (prev && changed ? 'Quiz salvo. As perguntas mudaram, então a partida voltou para a sala de espera.' : 'Quiz salvo.') : 'Quiz criado. Clique em Apresentar para colocar na TV e começar.');
    setEdit(null);
  };

  /** Pesquisa: a mídia (QR na TV) e o questionário público. Mudou as perguntas, começa uma rodada nova. */
  const saveSurvey = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const questions = normalizeSurveyQuestions(e.config.questions);
    const config = { ...e.config, questions, surveyId: id, link: surveyLink(siteBase(), companyId, id) };
    const prev = e.id ? await api.getDoc(`${base}/surveys/${id}`) : null;
    const changed = !prev || JSON.stringify(prev.questions || []) !== JSON.stringify(questions);
    const round = prev ? (Number(prev.round) || 0) + (changed ? 1 : 0) : 0;
    await api.batch([
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'survey', config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: 'survey', config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      { op: 'set', merge: true, path: `${base}/surveys/${id}`, data: { title: String(config.title || '').slice(0, 50), questions, round, companyName: company?.name || '', theme: config.theme || 'brand', updatedAt: api.NOW, ...(prev ? {} : { open: true }) } },
    ]);
    if (usage.has(id)) await rebuildManifests(companyId);
    toast(e.id ? (changed && prev ? 'Pesquisa salva. As perguntas mudaram, então começou uma rodada nova de respostas.' : 'Pesquisa salva.') : 'Pesquisa criada. Coloque numa playlist; o relatório fica em Interação › Pesquisas.');
    setEdit(null);
  };

  /** Lista IPTV: cada canal escolhido vira um app "TV ao vivo". */
  const importChannels = async (channels) => {
    const ops = channels.map((ch) => ({
      op: 'set',
      path: `${base}/media/${api.newId(`${base}/media`)}`,
      data: {
        type: 'app', name: ch.name, app: { kind: 'stream', config: { ...APP_KINDS.stream.defaults, url: ch.url, title: ch.name, group: ch.group || '' } },
        defaultDurationSec: null, sizeBytes: 0, createdAt: api.NOW, updatedAt: api.NOW, createdBy: member?.name || '',
      },
    }));
    for (let i = 0; i < ops.length; i += 400) await api.batch(ops.slice(i, i + 400));
    toast(`${channels.length} ${channels.length === 1 ? 'canal importado' : 'canais importados'}. Eles aparecem em Seus aplicativos e já podem entrar nas playlists.`);
    setIptv(false);
  };

  /** Senhas e cronômetro: a mídia e o documento que a TV escuta (o estado ao vivo). */
  const saveLive = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const col = e.kind === 'queue' ? 'queues' : 'timers';
    const virtualLink = `${siteBase().replace(/\/$/, '')}/fila?e=${encodeURIComponent(companyId)}&f=${id}`;
    const config = { ...e.config, ...(e.kind === 'queue' ? { ...normalizeQueueConfig(e.config), queueId: id, virtualLink } : { timerId: id }) };
    const live = e.kind === 'queue'
      ? { title: config.title, types: config.types, counters: config.counters, digits: config.digits, virtual: !!config.virtual, companyName: company?.name || '', updatedAt: api.NOW }
      : { title: config.title || '', updatedAt: api.NOW };
    const ops = [
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: e.kind, config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: e.kind, config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      e.id
        ? { op: 'set', merge: true, path: `${base}/${col}/${id}`, data: live }
        : { op: 'set', path: `${base}/${col}/${id}`, data: e.kind === 'queue' ? { ...live, seq: {}, current: null, history: [] } : { ...live, status: 'stopped', startedAt: null, pausedAt: null, pausedMs: 0 } },
    ];
    await api.batch(ops);
    if (usage.has(id)) await rebuildManifests(companyId);
    toast(e.id ? 'Aplicativo salvo.' : e.kind === 'queue' ? 'Fila criada. Coloque numa playlist e chame as senhas em Operação › Chamar senha.' : 'Cronômetro criado. Coloque numa playlist e comande em Operação › Cronômetro.');
    setEdit(null);
  };

  /**
   * Roleta, sorteio, placar, meta e recepção: a mídia e o documento ao vivo (mesmo id), com o link
   * público no próprio app (a TV mostra o QR).
   */
  const saveLiveDoc = async (e, data) => {
    const id = e.id || api.newId(`${base}/media`);
    const site = siteBase().replace(/\/$/, '');
    const cid = encodeURIComponent(companyId);
    const c = e.config;
    const spec = {
      wheel: { col: 'wheels', key: 'wheelId', link: `${site}/roleta?e=${cid}&r=${id}`, doc: { ...wheelPublic(c, company?.name), theme: c.theme || 'night' } },
      raffle: { col: 'raffles', key: 'raffleId', link: `${site}/sorteio?e=${cid}&s=${id}`, doc: { title: String(c.title || 'Sorteio').slice(0, 60), prize: String(c.prize || '').slice(0, 80), allowJoin: c.allowJoin !== false, companyName: company?.name || '' } },
      scoreboard: { col: 'scoreboards', key: 'scoreId', doc: { title: c.title || '', teamA: c.teamA || 'Time A', teamB: c.teamB || 'Time B' } },
      goal: { col: 'goals', key: 'goalId', doc: { title: c.title || '', target: Number(c.target) || 0 } },
      coupon: { col: 'couponCampaigns', key: 'campaignId', link: `${site}/cupom?e=${cid}&c=${id}`, doc: { ...normalizeCampaign(c), companyName: company?.name || '', theme: c.theme || 'brand' } },
      pulse: { col: 'pulses', key: 'pulseId', link: `${site}/opiniao?e=${cid}&p=${id}`, doc: { question: String(c.question || '').slice(0, 120), thanks: String(c.thanks || '').slice(0, 80), open: true, companyName: company?.name || '', theme: c.theme || 'brand' } },
      visitors: { col: 'visitorDesks', key: 'deskId', link: `${site}/visita?e=${cid}&v=${id}`, doc: { title: c.title || 'Check-in', companyName: company?.name || '', hosts: String(c.hosts || '').split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 40), open: true } },
    }[e.kind];
    const config = { ...c, [spec.key]: id, ...(spec.link ? { link: spec.link } : {}) };
    const fresh = { scoreboard: { scoreA: 0, scoreB: 0, period: 1, running: false, startedAt: null, elapsedMs: 0 }, goal: { current: 0 }, raffle: { state: { phase: 'idle', winners: [] } }, coupon: { issued: 0 } }[e.kind] || {};
    const ops = [
      e.id
        ? { op: 'update', path: `${base}/media/${id}`, data: { ...data, app: { kind: e.kind, config } } }
        : { op: 'set', path: `${base}/media/${id}`, data: { ...data, app: { kind: e.kind, config }, sizeBytes: 0, createdAt: api.NOW, createdBy: member?.name || '' } },
      e.id
        ? { op: 'set', merge: true, path: `${base}/${spec.col}/${id}`, data: { ...spec.doc, updatedAt: api.NOW } }
        : { op: 'set', path: `${base}/${spec.col}/${id}`, data: { ...spec.doc, ...fresh, updatedAt: api.NOW } },
    ];
    await api.batch(ops);
    if (usage.has(id)) await rebuildManifests(companyId);
    const where = { coupon: 'Os cupons e a conversão aparecem em Operação › Ao vivo › Cupons.', pulse: 'O resultado aparece em Operação › Ao vivo › Opinião.', wheel: 'Os cupons aparecem em Operação › Ao vivo › Cupons.', raffle: 'Sorteie em Operação › Ao vivo › Sorteio.', scoreboard: 'Comande o placar em Operação › Ao vivo › Placar.', goal: c.source === 'sheet' ? 'O valor vem da planilha.' : 'Atualize o valor em Operação › Ao vivo › Meta.', visitors: 'Imprima o QR e veja quem chegou em Operação › Ao vivo › Visitantes.' }[e.kind];
    toast(e.id ? 'Aplicativo salvo.' : `Aplicativo criado. Coloque numa playlist. ${where}`);
    setEdit(null);
  };

  const remove = async (m) => {
    const used = usage.get(m.id);
    const ok = await confirm({
      title: `Excluir "${m.name}"?`,
      message: `${used ? `Ele sai das playlists: ${[...used].join(', ')}.` : 'Ele não está em nenhuma playlist.'}${m.app?.kind === 'comments' || m.app?.kind === 'songs' ? ` Os ${m.app?.kind === 'songs' ? 'pedidos' : 'comentários do mural'} também são apagados.` : m.app?.kind === 'photowall' ? ' As fotos enviadas também são apagadas.' : m.app?.kind === 'poll' || (m.app?.kind === 'spotify' && m.app?.config?.vote) ? ' Os votos também são apagados.' : m.app?.kind === 'survey' ? ' As respostas também são apagadas.' : ''}`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    const ops = [{ op: 'delete', path: `${base}/media/${m.id}` }];
    if (m.app?.kind === 'comments' || m.app?.kind === 'photowall' || m.app?.kind === 'songs') {
      // O mural sai junto: comentários (e fotos), moderação e a página pública.
      const comments = await api.getCol(`${base}/commentBoards/${m.id}/comments`);
      for (const cm of comments) {
        ops.push({ op: 'delete', path: `${base}/commentBoards/${m.id}/comments/${cm.id}` });
        const file = /\/m\/[^/]+\/([^/?#]+)$/.exec(cm.photo || '')?.[1];
        if (file) api.deleteFile(`${base}/media/${file}`).catch(() => {});
      }
      ops.push({ op: 'delete', path: `${base}/commentBoards/${m.id}` }, { op: 'delete', path: `${base}/commentSettings/${m.id}` });
    }
    if (m.app?.kind === 'poll') {
      const votes = await api.getCol(`${base}/polls/${m.id}/votes`);
      for (const v of votes.slice(0, 400)) ops.push({ op: 'delete', path: `${base}/polls/${m.id}/votes/${v.id}` });
      ops.push({ op: 'delete', path: `${base}/polls/${m.id}` }, { op: 'delete', path: `${base}/pollTallies/${m.id}` });
    }
    if (m.app?.kind === 'spotify' && m.app?.config?.voteId) {
      const votes = await api.getCol(`${base}/musicVotes/${m.id}/votes`).catch(() => []);
      for (const v of votes.slice(0, 400)) ops.push({ op: 'delete', path: `${base}/musicVotes/${m.id}/votes/${v.id}` });
      ops.push({ op: 'delete', path: `${base}/musicVotes/${m.id}` }, { op: 'delete', path: `${base}/musicTallies/${m.id}` });
    }
    if (m.app?.kind === 'survey') {
      const resp = await api.getCol(`${base}/surveys/${m.id}/responses`);
      for (const r of resp.slice(0, 450)) ops.push({ op: 'delete', path: `${base}/surveys/${m.id}/responses/${r.id}` });
      ops.push({ op: 'delete', path: `${base}/surveys/${m.id}` });
    }
    if (m.app?.kind === 'livequiz') {
      for (const sub of ['players', 'answers', 'scores']) {
        const docs = await api.getCol(`${base}/liveQuizzes/${m.id}/${sub}`);
        for (const d of docs.slice(0, 150)) ops.push({ op: 'delete', path: `${base}/liveQuizzes/${m.id}/${sub}/${d.id}` });
      }
      ops.push({ op: 'delete', path: `${base}/liveQuizzes/${m.id}` }, { op: 'delete', path: `${base}/liveQuizKeys/${m.id}` });
    }
    if (m.app?.kind === 'queue') ops.push({ op: 'delete', path: `${base}/queues/${m.id}` });
    if (m.app?.kind === 'timer') ops.push({ op: 'delete', path: `${base}/timers/${m.id}` });
    for (const p of playlists || []) {
      if ((p.items || []).some((it) => it.mediaId === m.id)) {
        ops.push({ op: 'update', path: `${base}/playlists/${p.id}`, data: { items: p.items.filter((it) => it.mediaId !== m.id), updatedAt: api.NOW } });
      }
    }
    await api.batch(ops);
    if (used) await rebuildManifests(companyId);
    toast('Aplicativo excluído.');
  };

  // Seus aplicativos: busca e filtro "fora das playlists" quando a lista cresce.
  const mq = norm(mineQ.trim());
  const mineShown = mine.filter((m) => (!mq || norm(`${m.name} ${APP_KINDS[m.app.kind].label}`).includes(mq)) && (!soSemUso || !usage.get(m.id)));
  const semUso = mine.filter((m) => !usage.get(m.id)).length;
  // Duplicar: abre o editor como app novo, com a mesma configuração (apps com mural/votação ao vivo não).
  const duplicate = (m) => {
    setEdit({ kind: m.app.kind, name: `${m.name} (cópia)`.slice(0, 80), seconds: m.defaultDurationSec || '', config: { ...normalizeApp(m.app).config } });
  };
  const mineList = mine.length > 0 && (
        <Card title={interaction ? 'Suas interações' : 'Seus aplicativos'} icon={interaction ? 'message' : 'apps'}>
          {mine.length > 5 && (
            <div className="vx-list-tools">
              <div className="vx-search"><Icon name="search" /><input className="vx-input" placeholder="Buscar nos seus aplicativos" value={mineQ} onChange={(e) => setMineQ(e.target.value)} aria-label="Buscar nos seus aplicativos" /></div>
              <div className="vx-filter-chips">
                <button type="button" className={!soSemUso ? 'is-on' : ''} onClick={() => setSoSemUso(false)}>Todos <small>{mine.length}</small></button>
                <button type="button" className={soSemUso ? 'is-on' : ''} onClick={() => setSoSemUso(true)} disabled={!semUso}>Fora das playlists <small>{semUso}</small></button>
              </div>
            </div>
          )}
          <div className="vx-apps-mine">
            {!mineShown.length && <p className="vx-faint">Nenhum aplicativo encontrado.</p>}
            {mineShown.map((m) => {
              const def = APP_KINDS[m.app.kind];
              const used = usage.get(m.id);
              return (
                <div key={m.id} className="vx-app-row">
                  <span className="vx-tile"><Icon name={def.icon} /></span>
                  <div className="vx-app-row-text">
                    <b>{m.name}</b>
                    <span className="vx-faint">{def.label} · {used ? `em ${used.size} ${used.size === 1 ? 'playlist' : 'playlists'}` : 'fora das playlists'}{m.updatedAt ? ` · editado ${formatDateTime(m.updatedAt)}` : ''}</span>
                  </div>
                  {m.app.kind === 'livequiz' && <Button size="sm" variant="primary" icon="play" onClick={() => setHost(m)}>Apresentar</Button>}
                  {can('editor') && (
                    <div className="vx-row-actions">
                      <Button size="sm" icon="edit" onClick={() => open(m.app.kind, m)}>Configurar</Button>
                      {!NAO_DUPLICA.has(m.app.kind) && !(m.app.kind === 'spotify' && m.app.config?.vote) && <IconButton icon="copy" label={`Duplicar ${m.name}`} variant="ghost" onClick={() => duplicate(m)} />}
                      <IconButton icon="trash" label={`Excluir ${m.name}`} variant="danger" onClick={() => remove(m)} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
  );

  if (editId) return <>{edit && <AppEditor value={edit} onChange={setEdit} onClose={() => setEdit(null)} onSave={save} />}{confirmDialog}</>;

  if (interaction) {
    return (
      <>
        {host && <LiveQuizHost media={host} onClose={() => setHost(null)} />}
        {mineList}
        {can('editor') && (
          <Card title={mine.length ? 'Criar outra interação' : 'Criar uma interação'} icon="plus">
            <div className="vx-apps-grid vx-apps-grid-compact">
              {catalog.map((d) => (
                <button key={d.id} type="button" className="vx-card vx-app-card vx-app-card-pick" style={{ '--tone': look(d.group).tone }} onClick={() => open(d.kind, null, d.preset ? d : null)}>
                  <div className="vx-app-card-top"><span className="vx-tile vx-app-ico"><Icon name={d.icon} /></span></div>
                  <h3>{d.label}</h3>
                  <p className="vx-faint">{d.desc}</p>
                </button>
              ))}
            </div>
          </Card>
        )}
        {edit && <AppEditor value={edit} onChange={setEdit} onClose={() => setEdit(null)} onSave={save} />}
        {confirmDialog}
      </>
    );
  }

  return (
    <div className="vx-page">
      <PageHeader overline="CONTEÚDO" title="Aplicativos" subtitle="Conteúdo que se atualiza sozinho. Escolha, configure e coloque numa playlist." />
      {host && <LiveQuizHost media={host} onClose={() => setHost(null)} />}
      {mineList}

      <div className="vx-apps-layout">
        <nav className="vx-card vx-apps-groups" aria-label="Tipos de aplicativo">
          <span className="vx-overline">Explorar por tipo</span>
          {groups.map((g) => (
            <button key={g} type="button" className={group === g ? 'is-on' : ''} onClick={() => setGroup(g)} style={{ '--tone': look(g).tone }}>
              <span className="vx-apps-group-name"><span className="vx-apps-group-ico"><Icon name={look(g).icon} /></span>{g}</span><span className="vx-num">{g === 'Todos' ? OTHERS.length : g === FAV ? OTHERS.filter((d) => favs.has(d.kind)).length : g === RAMO ? OTHERS.filter((d) => forMe.has(d.kind) && !d.preset).length : OTHERS.filter((d) => d.group === g).length}</span>
            </button>
          ))}
          <div className="vx-apps-hint">
            <Icon name="tag" />
            <span>Tabela de preços fica em <a href="#/price">Price</a>; peças de oferta e aviso, no <a href="#/estudio">Estúdio</a>; mural, enquete, quiz e votação de músicas, em <a href="#/comentarios">Interação</a>.</span>
          </div>
        </nav>
        <div className="vx-apps-main">
        <div className="vx-search vx-apps-search"><Icon name="search" /><input className="vx-input" placeholder={`Buscar entre ${OTHERS.length} aplicativos`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar aplicativo" /></div>
        {!catalog.length && <p className="vx-faint vx-apps-none">{term ? 'Nenhum aplicativo com esse nome.' : group === FAV ? 'Marque a estrela de um aplicativo para ele aparecer aqui.' : 'Nada neste grupo.'}</p>}
        <div className="vx-apps-grid">
          {catalog.map((d) => (
            <div key={d.id} className="vx-card vx-app-card" style={{ '--tone': look(d.group).tone }}>
              <div className="vx-app-card-top">
                {d.brand ? <span className="vx-tile vx-tile-brand" style={{ background: d.brand }}>{d.label.slice(0, 3)}</span> : <span className="vx-tile vx-app-ico"><Icon name={d.icon} /></span>}
                {forMe.has(d.kind) && !d.preset ? <Chip tone="online">Para o seu ramo</Chip> : <span className="vx-app-group">{d.group}</span>}
                <button type="button" className={`vx-app-fav ${favs.has(d.kind) ? 'is-on' : ''}`} onClick={() => toggleFav(d.kind)} aria-pressed={favs.has(d.kind)} aria-label={favs.has(d.kind) ? `Tirar ${d.label} dos favoritos` : `Favoritar ${d.label}`} title={favs.has(d.kind) ? 'Tirar dos favoritos' : 'Favoritar'}>{favs.has(d.kind) ? '★' : '☆'}</button>
              </div>
              <h3>{d.label}</h3>
              <p className="vx-faint">{d.desc}</p>
              {can('editor') && <Button size="sm" icon={d.action ? 'upload' : 'plus'} onClick={() => (d.action === 'iptv' ? setIptv(true) : open(d.kind, null, d.preset ? d : null))}>{d.action ? 'Importar lista' : 'Configurar'}</Button>}
            </div>
          ))}
        </div>
        </div>
      </div>

      {edit && <AppEditor value={edit} onChange={setEdit} onClose={() => setEdit(null)} onSave={save} />}
      {iptv && <IptvImport onClose={() => setIptv(false)} onImport={importChannels} />}
      {confirmDialog}
    </div>
  );
}

function AppEditor({ value, onChange, onClose, onSave }) {
  const [busy, setBusy] = useState(false);
  const def = APP_KINDS[value.kind];
  const c = value.config;
  const set = (p) => onChange({ ...value, config: { ...c, ...p } });
  const problem = validate(value);
  const photo = usePhotoUrl(c.imageMediaId);
  const submit = async () => {
    setBusy(true);
    try { await onSave(value); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={1040} icon={def.icon} title={value.id ? `Configurar ${def.label.toLowerCase()}` : `Novo aplicativo: ${def.label}`}
      subtitle={def.desc}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={submit} loading={busy} disabled={!!problem} title={problem || undefined}>Salvar aplicativo</Button></>}>
      <div className="vx-app-editor">
        <div className="vx-form">
          <div className="vx-form-row">
            <Input label="Nome" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
            <Input label="Tempo na playlist (s)" type="number" min={3} max={3600} value={value.seconds} placeholder={String(appDefaultSeconds(value.kind))} onChange={(e) => onChange({ ...value, seconds: e.target.value })} />
          </div>
          {value.kind === 'clock' && (
            <>
              <Input label="Mensagem (opcional)" value={c.message} maxLength={80} onChange={(e) => set({ message: e.target.value })} placeholder="Ex.: Bom dia! Pão quentinho até as 10h." />
              <ClockExtra c={c} set={set} />
              <Toggle label="Mostrar a data" checked={c.showDate !== false} onChange={(v) => set({ showDate: v })} />
              <Toggle label="Mostrar os segundos" checked={!!c.showSeconds} onChange={(v) => set({ showSeconds: v })} />
            </>
          )}
          {value.kind === 'ticker' && (
            <>
              <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
              <label className="vx-field">
                <span className="vx-label">Avisos (um por linha)</span>
                <textarea className="vx-input vx-textarea" rows={5} value={(c.lines || []).join('\n')} onChange={(e) => set({ lines: e.target.value.split('\n').slice(0, 12) })} />
              </label>
              <Segmented label="Velocidade" value={c.speed} onChange={(v) => set({ speed: v })}
                options={Object.keys(TICKER_SPEEDS).map((k) => ({ value: k, label: { slow: 'Devagar', normal: 'Normal', fast: 'Rápido' }[k] }))} />
            </>
          )}
          {value.kind === 'weather' && <WeatherFields c={c} set={set} />}
          {value.kind === 'rss' && (
            <>
              <Input label="Endereço do feed (RSS)" value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://g1.globo.com/rss/g1/" />
              {c.url && fixFeedUrl(c.url) !== c.url.trim() && (
                <p className="vx-help">Esse endereço parou de atualizar; a TV já usa o novo: {fixFeedUrl(c.url)}{' '}
                  <button type="button" className="vx-link" onClick={() => set({ url: fixFeedUrl(c.url) })}>Trocar aqui</button></p>
              )}
              <div className="vx-chips">{FEEDS.map(([n, u]) => <button key={u} type="button" className="vx-chip-btn" onClick={() => set({ url: u, source: c.source || n })}>{n}</button>)}</div>
              <div className="vx-form-row">
                <Input label="Nome da fonte na tela" value={c.source} maxLength={40} onChange={(e) => set({ source: e.target.value })} placeholder="Ex.: g1 Pernambuco" />
                <Select label="Notícias na tela" value={String(c.count)} onChange={(e) => set({ count: Number(e.target.value) })} options={[3, 4, 5, 6, 8].map((n) => ({ value: String(n), label: String(n) }))} />
              </div>
              <NewsFields c={c} set={set} />
            </>
          )}
          {value.kind === 'web' && (
            <>
              <Input label="Endereço do site" value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://www.sualoja.com.br/cardapio" help="Alguns sites bloqueiam a exibição dentro de outros apps; nesse caso a tela fica em branco." />
              <Select label="Recarregar a página" value={String(c.reloadMin || 0)} onChange={(e) => set({ reloadMin: Number(e.target.value) })}
                options={[[0, 'Nunca'], [5, 'A cada 5 min'], [15, 'A cada 15 min'], [60, 'A cada 1 h']].map(([v, l]) => ({ value: String(v), label: l }))} />
            </>
          )}
          {value.kind === 'youtube' && <YoutubeFields c={c} set={set} />}
          {value.kind === 'qr' && <QrFields c={c} set={set} />}
          {value.kind === 'sheet' && (
            <>
              <Input label="Link da planilha do Google" value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/…"
                help={'Na planilha: Compartilhar → "Qualquer pessoa com o link" pode ver. Ou Arquivo → Compartilhar → Publicar na Web. A aba certa vai pelo link (gid).'} />
              <Input label="Título na tela (opcional)" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} placeholder="Ex.: Escala da semana" />
              <div className="vx-form-row">
                <Select label="Linhas na tela" value={String(c.rows)} onChange={(e) => set({ rows: Number(e.target.value) })} options={[5, 8, 10, 12, 15, 20].map((n) => ({ value: String(n), label: String(n) }))} />
                <Toggle label="Primeira linha é o cabeçalho" checked={c.header !== false} onChange={(v) => set({ header: v })} />
              </div>
              <SheetMode c={c} set={set} />
            </>
          )}
          <NewAppFields kind={value.kind} c={c} set={set} />
          <MoreAppFields kind={value.kind} c={c} set={set} />
          <LiveAppFields kind={value.kind} c={c} set={set} />
          {!['youtube', 'web', 'html', 'powerbi', 'stream', 'cinema'].includes(value.kind) && <AppStyleFields kind={value.kind} c={c} set={set} />}
          {problem && <p className="vx-help vx-help-warn"><Icon name="alert" />{problem}</p>}
        </div>
        <AppPreview app={{ kind: value.kind, config: c }} imageSrc={photo} />
      </div>
    </Modal>
  );
}

function validate(v) {
  const c = v.config;
  const fresh = validateNewApp(v.kind, c) || validateMoreApp(v.kind, c) || validateLiveApp(v.kind, c);
  if (fresh) return fresh;
  if (v.kind === 'weather' && (c.lat == null || c.lon == null)) return 'Escolha a cidade.';
  if (v.kind === 'rss' && !safeHttpUrl(c.url)) return 'Informe o endereço do feed (começando com https://).';
  if (v.kind === 'web' && !safeHttpUrl(c.url)) return 'Informe o endereço do site (começando com https://).';
  if (v.kind === 'youtube' && (!c.source || c.source === 'video') && !youtubeId(c.url)) return 'Cole um link de vídeo do YouTube.';
  if (v.kind === 'ticker' && !(c.lines || []).some((l) => l.trim())) return 'Escreva pelo menos um aviso.';
  if (v.kind === 'sheet' && !sheetCsvUrl(c.url)) return 'Cole o link de uma planilha do Google (docs.google.com/spreadsheets/…).';
  if (v.kind === 'qr') {
    if (c.mode === 'pix' && (!c.pixKey?.trim() || !c.pixName?.trim() || !c.pixCity?.trim())) return 'Para o Pix, informe a chave, o nome e a cidade de quem recebe.';
    if (c.mode === 'link' && !safeHttpUrl(c.url)) return 'Informe o link (começando com https://).';
    if (!qrContent(c)) return 'Preencha o conteúdo do QR Code.';
  }
  return null;
}

const QR_MODES = [{ value: 'link', label: 'Link' }, { value: 'wifi', label: 'Wi-Fi' }, { value: 'pix', label: 'Pix' }, { value: 'text', label: 'Texto' }];
const QR_TITLES = { link: 'Aponte a câmera do celular', wifi: 'Conecte-se ao nosso Wi-Fi', pix: 'Pague com Pix', text: 'Aponte a câmera do celular' };

function QrFields({ c, set }) {
  const mode = (m) => set({ mode: m, title: Object.values(QR_TITLES).includes(c.title) || !c.title ? QR_TITLES[m] : c.title });
  return (
    <>
      <Segmented label="O que o QR abre" value={c.mode} onChange={mode} options={QR_MODES} />
      {c.mode === 'link' && <Input label="Link" value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://instagram.com/sualoja" />}
      {c.mode === 'wifi' && (
        <>
          <div className="vx-form-row">
            <Input label="Nome da rede" value={c.ssid} maxLength={32} onChange={(e) => set({ ssid: e.target.value })} />
            <Input label="Senha" value={c.password} maxLength={63} onChange={(e) => set({ password: e.target.value })} />
          </div>
          <div className="vx-form-row">
            <Select label="Segurança" value={c.security || 'WPA'} onChange={(e) => set({ security: e.target.value })} options={[{ value: 'WPA', label: 'WPA/WPA2 (o comum)' }, { value: 'WEP', label: 'WEP' }, { value: 'nopass', label: 'Sem senha' }]} />
            <Toggle label="Mostrar a senha na tela" checked={c.showPassword !== false} onChange={(v) => set({ showPassword: v })} />
          </div>
        </>
      )}
      {c.mode === 'pix' && (
        <>
          <Input label="Chave Pix" value={c.pixKey} maxLength={77} onChange={(e) => set({ pixKey: e.target.value })} placeholder="CNPJ, e-mail, telefone (+55…) ou chave aleatória" />
          <div className="vx-form-row">
            <Input label="Nome de quem recebe" value={c.pixName} maxLength={25} onChange={(e) => set({ pixName: e.target.value })} />
            <Input label="Cidade" value={c.pixCity} maxLength={15} onChange={(e) => set({ pixCity: e.target.value })} />
          </div>
          <div className="vx-form-row">
            <Input label="Valor fixo (opcional)" inputMode="decimal" value={c.pixAmount} onChange={(e) => set({ pixAmount: e.target.value })} placeholder="Em branco: o cliente digita" />
            <Input label="Mensagem (opcional)" value={c.pixMessage} maxLength={40} onChange={(e) => set({ pixMessage: e.target.value })} />
          </div>
          {parsePrice(c.pixAmount) == null && c.pixAmount && <p className="vx-help vx-help-warn"><Icon name="alert" />Valor não entendido; use, por exemplo, 12,90.</p>}
          <p className="vx-help">Confira lendo o QR da prévia com o app do seu banco antes de colocar nas telas.</p>
        </>
      )}
      {c.mode === 'text' && (
        <label className="vx-field">
          <span className="vx-label">Texto</span>
          <textarea className="vx-input vx-textarea" rows={3} maxLength={500} value={c.text} onChange={(e) => set({ text: e.target.value })} />
        </label>
      )}
      <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
      <Input label="Subtítulo (opcional)" value={c.subtitle} maxLength={80} onChange={(e) => set({ subtitle: e.target.value })} placeholder="Ex.: Siga a gente e ganhe 10% na próxima compra" />
    </>
  );
}

function WeatherFields({ c, set }) {
  return (
    <>
      <CityField c={c} set={set} />
      <Select label="Previsão" value={String(c.days)} onChange={(e) => set({ days: Number(e.target.value) })} options={[3, 4, 5].map((n) => ({ value: String(n), label: `${n} dias` }))} />
    </>
  );
}

/** Prévia ao vivo, igual à TV (mesmo componente do player). */
export function AppPreview({ app, portraitDefault = false, imageSrc = null }) {
  const [portrait, setPortrait] = useState(portraitDefault);
  // Fundo e logo da Aparência (imagens da biblioteca).
  const sty = app.config?.style || {};
  const bgUrl = usePhotoUrl(sty.bgMode === 'image' ? sty.bgImageMediaId : null);
  const logoUrl = usePhotoUrl(sty.logoMediaId || null);
  const [weather, setWeather] = useState(null);
  const [status, setStatus] = useState(null);
  const c = app.config || {};
  useEffect(() => {
    if (app.kind !== 'weather' || c.lat == null) { setWeather(null); return undefined; }
    let alive = true;
    setStatus('loading');
    fetch(weatherUrl(c.lat, c.lon, c.days || 4, OPEN_METEO_KEY))
      .then((r) => r.json())
      .then((j) => { if (alive) { setWeather(summarizeWeather(j, c.days || 4)); setStatus(null); } })
      .catch(() => alive && setStatus('error'));
    return () => { alive = false; };
  }, [app.kind, c.lat, c.lon, c.days]);
  // Planilha: tenta ler de verdade (planilha publicada costuma deixar); senão, tabela de exemplo.
  const [table, setTable] = useState(null);
  const csvUrl = app.kind === 'sheet' ? sheetCsvUrl(c.url) : null;
  useEffect(() => {
    if (!csvUrl) { setTable(null); return undefined; }
    let alive = true;
    fetch(csvUrl).then((r) => (r.ok ? r.text() : Promise.reject())).then((txt) => alive && setTable({ ...sheetTable(txt, { header: c.header !== false, rows: c.rows }), real: true }))
      .catch(() => alive && setTable({ ...sheetTable(SAMPLE_SHEET, { header: c.header !== false, rows: c.rows }), real: false }));
    return () => { alive = false; };
  }, [csvUrl, c.header, c.rows]);
  // Notícias: o navegador do painel não lê feeds de outros sites; a TV lê. Na prévia, manchetes de exemplo.
  const feed = app.kind === 'rss' ? { source: c.source || 'Notícias', items: SAMPLE_NEWS } : null;
  // Apps de dados: a fonte de verdade quando o navegador deixa ler; senão, exemplo.
  const src = useSourcePreview(app.kind, c);
  const shown = (app.kind === 'comments' || app.kind === 'photowall' || app.kind === 'songs') && !c.link ? { ...app, config: { ...c, link: `${siteBase()}comentar` } }
    : app.kind === 'poll' && !c.link ? { ...app, config: { ...c, link: `${siteBase()}votar` } }
      : app.kind === 'survey' && !c.link ? { ...app, config: { ...c, link: `${siteBase()}pesquisa` } }
        : app.kind === 'livequiz' && !c.link ? { ...app, config: { ...c, link: `${siteBase()}quiz` } }
          : app.kind === 'spotify' && c.vote && !c.voteLink ? { ...app, config: { ...c, voteLink: `${siteBase()}musica` } } : app;
  const [np, setNp] = useState(null);
  const { companyId: npCid } = useSession();
  useEffect(() => {
    if (app.kind !== 'nowplaying' || !c.zoneId) { setNp(null); return undefined; }
    let alive = true;
    api.soundtrackNow(npCid, c.zoneId).then((r) => alive && setNp({ now: r.now || null })).catch(() => alive && setNp({ now: null }));
    return () => { alive = false; };
  }, [app.kind, c.zoneId, npCid]);
  const [lqPhase, setLqPhase] = useState('lobby');
  const { base: lqBase } = useSession();
  const lqImgs = useCol(app.kind === 'livequiz' && lqBase ? `${lqBase}/media` : null, { where: [['type', '==', 'image']] }) || [];
  const lqPreview = app.kind === 'livequiz' ? (() => {
    const d = sampleLiveQuiz(lqPhase);
    const urls = Object.fromEntries(Object.entries(c.images || {}).map(([k, mid]) => [k, lqImgs.find((m) => m.id === mid)?.url]).filter(([, u]) => u));
    const full = liveQuestions(c.list, { shuffle: c.shuffle !== false, images: urls });
    const mine = full.length >= 2;
    const counts = [2, 1, 0, 0].map((x, i) => (mine && i === full[1].correct ? 9 : x));
    return { ...d, quiz: { ...d.quiz, title: c.title, cover: lqImgs.find((m) => m.id === c.coverMediaId)?.url || null, questions: mine ? publicQuestions(full) : d.quiz.questions,
      state: { ...d.quiz.state, sec: Number(c.timeSec) || 20, ...(mine && lqPhase === 'reveal' ? { correct: full[1].correct, counts } : {}) } } };
  })() : null;
  const live = lqPreview || (app.kind === 'nowplaying' ? (np || { now: { title: 'Águas de Março', artist: 'Elis Regina & Tom Jobim', image: null } }) : app.kind === 'queue' ? sampleQueue() : app.kind === 'timer' ? { demoElapsed: 10 + 4 * 60 + 37 } : app.kind === 'poll' ? { tally: sampleTally(pollOptions(c.options).length || 3) } : null);
  return (
    <div className="vx-app-preview">
      <div className="vx-section-head">
        <span className="vx-label">Prévia na TV</span>
        <Segmented value={portrait ? 'p' : 'l'} onChange={(v) => setPortrait(v === 'p')} options={[{ value: 'l', label: 'Deitada' }, { value: 'p', label: 'Em pé' }]} />
      </div>
      <div className={`vx-app-screen ${portrait ? 'is-portrait' : ''}`}>
        <AppView app={shown} weather={weather} feed={feed} table={table} data={live || src.data} comments={app.kind === 'comments' ? sampleComments() : app.kind === 'photowall' ? samplePhotos() : app.kind === 'songs' ? sampleSongs() : null} imageSrc={imageSrc} styleSrc={{ bg: bgUrl, logo: logoUrl }} status={src.status || status} preview />
      </div>
      {app.kind === 'livequiz' && (
        <Segmented value={lqPhase} onChange={setLqPhase} options={[{ value: 'lobby', label: 'Sala de espera' }, { value: 'question', label: 'Pergunta' }, { value: 'reveal', label: 'Resposta' }, { value: 'podium', label: 'Pódio' }]} />
      )}
      {app.kind === 'rss' && <p className="vx-help">Na prévia aparecem notícias de exemplo (já com os filtros). A TV mostra as do feed.</p>}
      {app.kind === 'sheet' && table && !table.real && <p className="vx-help">O navegador não deixou ler a planilha daqui; a prévia mostra uma tabela de exemplo. A TV lê a planilha direto.</p>}
      {APP_SOURCES[app.kind] && src.data && !src.real && <p className="vx-help">Prévia com dados de exemplo: o navegador do painel não lê essa fonte direto. A TV lê.</p>}
      {app.kind === 'comments' && <p className="vx-help">Na prévia aparecem comentários de exemplo. A TV mostra os que você aprovar.</p>}
      {app.kind === 'photowall' && <p className="vx-help">Na prévia aparecem fotos de exemplo. A TV mostra as que você aprovar.</p>}
      {(app.kind === 'queue' || app.kind === 'timer' || app.kind === 'poll') && <p className="vx-help">Prévia com dados de exemplo. Na TV, tudo muda ao vivo.</p>}
      {app.kind === 'stream' && <p className="vx-help">A transmissão toca só na TV (precisa de internet lá).</p>}
      {(app.kind === 'cinema' || app.kind === 'powerbi') && <p className="vx-help">O vídeo e o relatório abrem só na TV; aqui aparece o desenho da tela.</p>}
      {app.kind === 'radio' && <p className="vx-help">O som toca só na TV.</p>}
      {app.kind === 'quiz' && <p className="vx-help">Prévia parada na primeira pergunta. Na TV, as perguntas passam com a contagem e a resposta.</p>}
    </div>
  );
}

const SAMPLE_SHEET = 'Dia,Turno,Responsável\nSegunda,Manhã,Ana\nSegunda,Tarde,Bruno\nTerça,Manhã,Carla\nTerça,Tarde,Diego\nQuarta,Manhã,Edu\nQuarta,Tarde,Fernanda';

const SAMPLE_NEWS = [
  { title: 'Feira de artesanato reúne 200 expositores no Marco Zero neste fim de semana', summary: 'Evento gratuito vai até domingo, com música ao vivo e praça de alimentação.', image: 'https://images.unsplash.com/photo-1533900298318-6b8da08a523e?w=900&q=70', date: new Date(Date.now() - 25 * 60000).toISOString(), link: 'https://exemplo.com.br/feira' },
  { title: 'Previsão indica sol e mar calmo nas praias do litoral sul', image: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=600&q=70', date: new Date(Date.now() - 70 * 60000).toISOString() },
  { title: 'Nova ciclofaixa liga bairros da zona norte ao centro', image: 'https://images.unsplash.com/photo-1507035895480-2b3156c31fc8?w=600&q=70', date: new Date(Date.now() - 3 * 3600000).toISOString() },
  { title: 'Festival gastronômico tem pratos a partir de R$ 25', image: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=600&q=70', date: new Date(Date.now() - 5 * 3600000).toISOString() },
  { title: 'PM é preso depois de atirar em bar (escondida pelo filtro de crime)', date: new Date(Date.now() - 40 * 60000).toISOString() },
  { title: 'Biblioteca pública amplia horário e abre aos sábados', image: 'https://images.unsplash.com/photo-1521587760476-6c12a4b040da?w=600&q=70', date: new Date(Date.now() - 8 * 3600000).toISOString() },
];

/** Importar lista M3U do fornecedor de IPTV: escolhe os canais e cria um app "TV ao vivo" para cada. */
function IptvImport({ onClose, onImport }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const channels = useMemo(() => parseM3u(text), [text]);
  const sel = picked || new Set(channels.map((_, i) => i));
  const toggle = (i) => { const n = new Set(sel); if (n.has(i)) n.delete(i); else n.add(i); setPicked(n); };
  const readFile = async (f) => { if (f) { setText(await f.text()); setPicked(null); } };
  const submit = async () => {
    setBusy(true);
    try { await onImport(channels.filter((_, i) => sel.has(i))); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={860} icon="tv" title="Importar canais IPTV" subtitle="Lista M3U do seu fornecedor. Cada canal vira um item para playlists, grupos de telas e zonas."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!sel.size} onClick={submit}>{sel.size ? `Importar ${sel.size} ${sel.size === 1 ? 'canal' : 'canais'}` : 'Importar'}</Button></>}>
      <div className="vx-form">
        <label className="vx-field">
          <span className="vx-label">Arquivo .m3u</span>
          <input type="file" accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain" onChange={(e) => readFile(e.target.files?.[0])} />
        </label>
        <label className="vx-field">
          <span className="vx-label">Ou cole o conteúdo da lista</span>
          <textarea className="vx-input vx-textarea vx-mono" rows={5} value={text} onChange={(e) => { setText(e.target.value); setPicked(null); }} placeholder={'#EXTM3U\n#EXTINF:-1 tvg-logo="…" group-title="Notícias",Canal 1\nhttps://…/canal1.m3u8'} spellCheck={false} />
        </label>
        {channels.length > 0 && (
          <div className="vx-field">
            <span className="vx-label">{channels.length} canais na lista</span>
            <div className="vx-iptv-list">
              {channels.map((ch, i) => (
                <label key={`${ch.url}${i}`} className="vx-iptv-row">
                  <input type="checkbox" checked={sel.has(i)} onChange={() => toggle(i)} />
                  <b>{ch.name}</b>
                  {ch.group && <span className="vx-faint">{ch.group}</span>}
                </label>
              ))}
            </div>
          </div>
        )}
        {text && !channels.length && <p className="vx-help vx-help-warn"><Icon name="alert" />Não encontramos canais. A lista precisa ter linhas #EXTINF seguidas do link de cada canal.</p>}
        <p className="vx-help">Exiba só canais que o seu contrato com o fornecedor permite em ponto comercial. Canais em .m3u8 tocam no player Android, Windows e web; .ts e outros formatos dependem do aparelho.</p>
      </div>
    </Modal>
  );
}
