import { describe, it, expect } from 'vitest';
import { suggestedFolders, folderCounts, inFolder, folderName } from './index.js';

describe('pastas da biblioteca', () => {
  it('sugestões do ramo sem repetir', () => {
    const s = suggestedFolders('padaria');
    expect(s.length).toBeGreaterThanOrEqual(5);
    expect(s.map((x) => x.name)).toContain('Recebidas pelo WhatsApp');
    expect(new Set(s.map((x) => x.name.toLowerCase())).size).toBe(s.length);
    expect(suggestedFolders('nao-existe')[0].name).toBe('Promoções');
  });
  it('conta e filtra; pasta apagada vira sem pasta', () => {
    const media = [{ id: 'a', folderId: 'f1' }, { id: 'b' }, { id: 'c', folderId: 'sumiu' }];
    const folders = [{ id: 'f1', name: 'Promo' }];
    expect(folderCounts(media, folders)).toEqual({ all: 3, none: 2, f1: 1 });
    expect(inFolder(media, 'none', folders).map((m) => m.id)).toEqual(['b', 'c']);
    expect(inFolder(media, 'f1', folders).map((m) => m.id)).toEqual(['a']);
    expect(inFolder(media, 'all', folders)).toHaveLength(3);
    expect(folderName('Promo', folders)).toBe('Promo 2');
    expect(folderName('  ', folders)).toBe('Nova pasta');
  });
});
