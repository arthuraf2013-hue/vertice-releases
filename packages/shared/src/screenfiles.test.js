import { describe, it, expect } from 'vitest';
import { fileStatus, screenPlaylists, filesSummary, moveItem, slotUseLabel } from './screenfiles.js';

const img = (pid, idx, mediaId, extra = {}) => ({ key: `${pid}:${idx}`, mediaId, type: 'image', url: `https://x/${mediaId}.png`, durationSec: 10, ...extra });

describe('situação dos arquivos na TV', () => {
  const files = { ready: ['a', 'p1'], pending: ['b', 'p2'], status: 'syncing' };
  it('baixada, baixando, falhou e aguardando', () => {
    expect(fileStatus(img('p', 0, 'a'), files)).toBe('ready');
    expect(fileStatus(img('p', 1, 'b'), files)).toBe('downloading');
    expect(fileStatus(img('p', 1, 'b'), { ...files, status: 'error' })).toBe('failed');
    expect(fileStatus(img('p', 2, 'c'), files)).toBe('waiting');
  });
  it('app não tem arquivo; player antigo não informa', () => {
    expect(fileStatus({ type: 'app', mediaId: 'x' }, files)).toBe('app');
    expect(fileStatus(img('p', 0, 'a'), null)).toBe('unknown');
  });
  it('arte em vários arquivos só está baixada com todas as partes', () => {
    const it2 = img('p', 0, 'a', { composite: { parts: [{ mediaId: 'p1' }, { mediaId: 'p2' }] } });
    expect(fileStatus(it2, files)).toBe('downloading');
  });
});

describe('playlists da tela', () => {
  const manifest = {
    slots: [{ id: 's:0', scheduleName: 'Semana', days: [1, 2, 3, 4, 5], start: '00:00', end: '24:00', priority: 0, items: [img('pA', 0, 'a'), img('pA', 2, 'c')] }],
    fallback: [img('pB', 0, 'b')],
  };
  const playlists = [
    { id: 'pA', name: 'Manhã', items: [{ mediaId: 'a' }, { mediaId: 'z' }, { mediaId: 'c' }] },
    { id: 'pB', name: 'Padrão', items: [{ mediaId: 'b' }] },
  ];
  const monday = new Date(2026, 11, 7, 10, 0);
  it('mostra a playlist inteira, marcando o que não passa nesta tela', () => {
    const g = screenPlaylists(manifest, playlists, { files: { ready: ['a', 'b'], pending: ['c'], status: 'syncing' }, date: monday });
    expect(g[0].playlistId).toBe('pA');
    expect(g[0].current).toBe(true);
    expect(g[0].rows.map((r) => r.status)).toEqual(['ready', 'off', 'downloading']);
    expect(g[1].uses[0].kind).toBe('fallback');
  });
  it('no domingo a padrão está no ar e vem primeiro', () => {
    const sunday = new Date(2026, 11, 6, 10, 0);
    expect(screenPlaylists(manifest, playlists, { date: sunday })[0].playlistId).toBe('pB');
  });
  it('item fora da validade', () => {
    const m2 = { ...manifest, slots: [{ ...manifest.slots[0], items: [img('pA', 0, 'a', { validTo: '2026-01-01' })] }] };
    const g = screenPlaylists(m2, playlists, { date: monday });
    expect(g.find((x) => x.playlistId === 'pA').rows[0].status).toBe('expired');
  });
  it('resumo conta cada mídia uma vez', () => {
    const g = screenPlaylists(manifest, playlists, { files: { ready: ['a', 'b'], pending: ['c'], status: 'error' }, date: monday });
    expect(filesSummary(g)).toMatchObject({ total: 3, ready: 2, failed: 1 });
  });
});

describe('ordem e rótulos', () => {
  it('move sem perder campos', () => {
    expect(moveItem([{ m: 1, d: 5 }, { m: 2 }, { m: 3 }], 2, 0)).toEqual([{ m: 3 }, { m: 1, d: 5 }, { m: 2 }]);
    expect(moveItem([1, 2], 0, 5)).toEqual([1, 2]);
  });
  it('rótulo da faixa', () => {
    expect(slotUseLabel({ kind: 'slot', scheduleName: 'Semana', days: [1, 2, 3, 4, 5], start: '08:00', end: '12:00' })).toBe('Semana · Seg a Sex, 08:00–12:00');
    expect(slotUseLabel({ kind: 'slot', scheduleName: 'S', days: [0, 6], start: '1', end: '2' })).toBe('S · Dom, Sáb, 1–2');
    expect(slotUseLabel({ kind: 'fallback' })).toMatch(/padrão/);
  });
});

describe('zonas do layout em "Mídias desta tela"', () => {
  it('mostra os apps e playlists das zonas junto, com o nome da zona', async () => {
    const { screenPlaylists, slotUseLabel } = await import('./screenfiles.js');
    const manifest = {
      slots: [], fallback: [{ key: 'p1:0', mediaId: 'm1', type: 'image', durationSec: 10 }],
      layout: { zones: { side: [{ key: 'zona-side:0', mediaId: 'app1', type: 'app', name: 'Notícias g1', durationSec: 3600 }], foot: [{ key: 'p2:0', mediaId: 'app2', type: 'app', durationSec: 10 }, { key: 'p2:1', mediaId: 'm3', type: 'image', durationSec: 10 }] } },
    };
    const g = screenPlaylists(manifest, [{ id: 'p1', name: 'Principal', items: [{ mediaId: 'm1' }] }, { id: 'p2', name: 'Rodapé', items: [{ mediaId: 'app2' }, { mediaId: 'm3' }] }]);
    expect(g.map((x) => x.name)).toEqual(['Principal', 'Notícias g1', 'Rodapé']);
    expect(g[1].editable).toBe(false);
    expect(g[2].editable).toBe(true);
    expect(g[2].rows.map((r) => r.status)).toEqual(['app', 'unknown']);
    expect(slotUseLabel(g[1].uses[0])).toBe('Zona: Coluna lateral');
  });
});
