/**
 * Soundtrack (música ambiente licenciada para empresas): cliente mínimo da API GraphQL.
 * A música toca no player da própria Soundtrack (app ou aparelho no local); o Vértice lê o que está
 * tocando e manda tocar, pausar, pular e o volume. O token fica só no servidor de mídias da empresa.
 * Documentação: https://api.soundtrackyourbrand.com/v2/docs
 */

export const SOUNDTRACK_API = 'https://api.soundtrackyourbrand.com/v2';
export const SOUNDTRACK_ACTIONS = ['play', 'pause', 'skip', 'volume'];
export const SOUNDTRACK_VOLUME_MAX = 16;

/** Token de API da Soundtrack (texto base64 longo). Aceita colado com "Basic " na frente. */
export function soundtrackToken(input = '') {
  const t = String(input || '').trim().replace(/^basic\s+/i, '');
  return /^[A-Za-z0-9+/=_-]{20,400}$/.test(t) ? t : '';
}

const ZONES_QUERY = `query VxZones {
  me { ...on PublicAPIClient { accounts(first: 10) { edges { node { businessName
    locations(first: 50) { edges { node { name soundZones(first: 50) { edges { node { id name isPaired } } } } } } } } } } }
}`;

/** Tentativas da consulta do que está tocando: a API trocou `name` por `title`; a capa pode faltar. */
const NOW_QUERIES = [
  'query VxNow($z: ID!) { nowPlaying(soundZone: $z) { track { title artists { name } album { image { url } } } } }',
  'query VxNow($z: ID!) { nowPlaying(soundZone: $z) { track { name artists { name } album { image { url } } } } }',
  'query VxNow($z: ID!) { nowPlaying(soundZone: $z) { track { name artists { name } } } }',
];

const MUTATIONS = {
  play: 'mutation VxPlay($z: ID!) { play(input: { soundZone: $z }) { __typename } }',
  pause: 'mutation VxPause($z: ID!) { pause(input: { soundZone: $z }) { __typename } }',
  skip: 'mutation VxSkip($z: ID!) { skipTrack(input: { soundZone: $z }) { __typename } }',
  volume: 'mutation VxVol($z: ID!, $v: Volume!) { setVolume(input: { soundZone: $z, volume: $v }) { __typename } }',
};

/** Erro com `status` (HTTP) para o servidor traduzir. */
function fail(message, status) {
  return Object.assign(new Error(message), { status });
}

/** Uma chamada GraphQL. `fetchFn` é injetável (testes). */
export async function soundtrackCall(token, query, variables = {}, { fetchFn = fetch, api = SOUNDTRACK_API } = {}) {
  const res = await fetchFn(api, {
    method: 'POST',
    headers: { Authorization: `Basic ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401 || res.status === 403) throw fail('A Soundtrack recusou o token.', 401);
  if (res.status === 429) throw fail('Muitas chamadas para a Soundtrack agora. Tente de novo em um minuto.', 429);
  if (!res.ok) throw fail(`A Soundtrack respondeu ${res.status}.`, 502);
  const body = await res.json();
  if (body.errors?.length) throw fail(String(body.errors[0].message || 'Erro da Soundtrack.'), 400);
  return body.data;
}

/** Zonas de som da conta: [{ id, name, location, account, paired }]. */
export function parseZones(data) {
  const out = [];
  for (const a of data?.me?.accounts?.edges || []) {
    for (const l of a.node?.locations?.edges || []) {
      for (const z of l.node?.soundZones?.edges || []) {
        if (z.node?.id) out.push({ id: z.node.id, name: z.node.name || 'Zona', location: l.node.name || '', account: a.node.businessName || '', paired: z.node.isPaired !== false });
      }
    }
  }
  return out;
}

export async function soundtrackZones(token, opts) {
  return parseZones(await soundtrackCall(token, ZONES_QUERY, {}, opts));
}

/** O que está tocando: { title, artist, image } ou null (zona parada). */
export function parseNowPlaying(data) {
  const t = data?.nowPlaying?.track;
  if (!t) return null;
  return {
    title: String(t.title || t.name || '').slice(0, 120),
    artist: (t.artists || []).map((a) => a?.name).filter(Boolean).join(', ').slice(0, 120),
    image: t.album?.image?.url || null,
  };
}

export async function soundtrackNowPlaying(token, zone, opts) {
  let last;
  for (const q of NOW_QUERIES) {
    try {
      return parseNowPlaying(await soundtrackCall(token, q, { z: zone }, opts));
    } catch (e) {
      last = e;
      // Só tenta a próxima forma quando o erro é de campo da consulta; token ou rede param aqui.
      if (e.status !== 400 || !/field|cannot query/i.test(e.message)) throw e;
    }
  }
  throw last;
}

/** Tocar, pausar, pular ou volume (0 a 16). */
export async function soundtrackAction(token, { action, zone, volume } = {}, opts) {
  if (!SOUNDTRACK_ACTIONS.includes(action)) throw fail('Ação inválida.', 400);
  if (!zone) throw fail('Escolha a zona de som.', 400);
  const v = Math.max(0, Math.min(SOUNDTRACK_VOLUME_MAX, Math.round(Number(volume) || 0)));
  await soundtrackCall(token, MUTATIONS[action], action === 'volume' ? { z: zone, v } : { z: zone }, opts);
  return { ok: true, ...(action === 'volume' ? { volume: v } : {}) };
}
