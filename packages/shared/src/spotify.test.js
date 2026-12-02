import { describe, it, expect } from 'vitest';
import { spotifyLink, spotifyOembedUrl, spotifyTracks, normalizeApp, APP_KINDS } from './index.js';

describe('Playlist do Spotify', () => {
  it('lê os formatos de link', () => {
    const id = '37i9dQZF1DXcBWIGoYBM5M';
    const want = { type: 'playlist', id, url: `https://open.spotify.com/playlist/${id}` };
    expect(spotifyLink(`https://open.spotify.com/playlist/${id}?si=abc123`)).toEqual(want);
    expect(spotifyLink(`https://open.spotify.com/intl-pt/playlist/${id}`)).toEqual(want);
    expect(spotifyLink(`open.spotify.com/embed/playlist/${id}`)).toEqual(want);
    expect(spotifyLink(`spotify:playlist:${id}`)).toEqual(want);
    expect(spotifyLink('https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy').type).toBe('album');
    expect(spotifyLink('https://spotify.link/AbCdEf123')).toMatchObject({ short: true, id: null });
    expect(spotifyLink('https://youtube.com/watch?v=x')).toBeNull();
    expect(spotifyLink('https://open.spotify.com/user/fulano')).toBeNull();
    expect(spotifyLink('')).toBeNull();
  });
  it('oEmbed, faixas e padrões', () => {
    expect(spotifyOembedUrl('https://open.spotify.com/playlist/x')).toBe('https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Fplaylist%2Fx');
    expect(spotifyTracks('a\n\n b \nc\nd\ne\nf')).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(APP_KINDS.spotify.group).toBe('Interação');
    expect(normalizeApp({ kind: 'spotify', config: { url: 'u' } }).config).toMatchObject({ url: 'u', showQr: true, theme: 'night' });
  });
});
