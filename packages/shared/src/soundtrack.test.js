import { describe, it, expect } from 'vitest';
import {
  soundtrackToken, parseZones, parseNowPlaying, soundtrackNowPlaying, soundtrackAction, soundtrackCall,
  normalizeBorder, normalizeLayout, buildManifest, APP_KINDS, sampleSongs,
} from './index.js';

const reply = (body, status = 200) => async () => ({ ok: status < 400, status, json: async () => body });

describe('Soundtrack', () => {
  it('token: aceita com ou sem "Basic", recusa lixo', () => {
    const t = 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=';
    expect(soundtrackToken(` Basic ${t} `)).toBe(t);
    expect(soundtrackToken('curto')).toBe('');
    expect(soundtrackToken('tem espaço no meio de tudo isso aqui')).toBe('');
  });
  it('zonas e tocando agora', () => {
    const data = { me: { accounts: { edges: [{ node: { businessName: 'Bar', locations: { edges: [{ node: { name: 'Centro', soundZones: { edges: [{ node: { id: 'z1', name: 'Salão', isPaired: true } }] } } }] } } }] } } };
    expect(parseZones(data)).toEqual([{ id: 'z1', name: 'Salão', location: 'Centro', account: 'Bar', paired: true }]);
    expect(parseNowPlaying({ nowPlaying: { track: { title: 'Flor de Lis', artists: [{ name: 'Djavan' }], album: { image: { url: 'u' } } } } })).toEqual({ title: 'Flor de Lis', artist: 'Djavan', image: 'u' });
    expect(parseNowPlaying({ nowPlaying: { track: null } })).toBeNull();
  });
  it('tocando agora: se a API não conhece o campo, tenta a forma antiga', async () => {
    let n = 0;
    const fetchFn = async (_u, init) => {
      n += 1;
      const q = JSON.parse(init.body).query;
      if (q.includes('title')) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'Cannot query field "title" on type "Track"' }] }) };
      return { ok: true, status: 200, json: async () => ({ data: { nowPlaying: { track: { name: 'Anunciação', artists: [{ name: 'Alceu Valença' }] } } } }) };
    };
    expect(await soundtrackNowPlaying('tok', 'z1', { fetchFn })).toEqual({ title: 'Anunciação', artist: 'Alceu Valença', image: null });
    expect(n).toBe(2);
  });
  it('ações: volume limitado, token recusado vira 401, ação inválida falha', async () => {
    let sent;
    const fetchFn = async (_u, init) => { sent = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ data: { setVolume: { __typename: 'X' } } }) }; };
    expect(await soundtrackAction('tok', { action: 'volume', zone: 'z1', volume: 40 }, { fetchFn })).toEqual({ ok: true, volume: 16 });
    expect(sent.variables).toEqual({ z: 'z1', v: 16 });
    await expect(soundtrackCall('tok', 'q', {}, { fetchFn: reply({}, 401) })).rejects.toMatchObject({ status: 401 });
    await expect(soundtrackAction('tok', { action: 'apagar', zone: 'z1' }, { fetchFn })).rejects.toThrow(/inválida/);
  });
});

describe('borda entre zonas', () => {
  it('normaliza e vai para o manifesto só quando ligada e com zonas', () => {
    expect(normalizeBorder({ enabled: 1, width: 7, color: '#abcdef', radius: 30 })).toEqual({ enabled: true, width: 8, color: '#ABCDEF', radius: 24, outer: false });
    expect(normalizeBorder({ color: 'red' }).color).toBe('#FFFFFF');
    expect(normalizeLayout({ template: 'side' }).border.enabled).toBe(false);
    const screen = { id: 's1' };
    const layouts = [{ id: 'l1', template: 'side', zones: { side: { playlistId: '' } }, screenIds: ['s1'], border: { enabled: true, width: 4, color: '#000000' } }];
    const m = buildManifest({ screen, schedules: [], playlists: [], media: [], company: {}, layouts });
    expect(m.layout.border).toMatchObject({ enabled: true, width: 4, color: '#000000' });
    const off = buildManifest({ screen, schedules: [], playlists: [], media: [], company: {}, layouts: [{ ...layouts[0], border: { enabled: false } }] });
    expect(off.layout.border).toBeUndefined();
  });
});

describe('pedido de música e tocando agora', () => {
  it('apps no catálogo e exemplos', () => {
    expect(APP_KINDS.songs.group).toBe('Interação');
    expect(APP_KINDS.nowplaying.defaults).toMatchObject({ zoneId: '', server: '' });
    expect(sampleSongs()).toHaveLength(5);
  });
});
