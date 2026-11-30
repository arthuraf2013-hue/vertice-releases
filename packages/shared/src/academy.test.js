import { describe, it, expect } from 'vitest';
import { academySeries, clientSeries, seriesStats, academyProblems, playable, normalizeSeries, DEFAULT_SERIES } from './index.js';

const V = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

describe('Academia: séries de vídeos', () => {
  it('sem nada gravado, vêm as séries padrão, sem vídeo e sem publicar', () => {
    const s = academySeries(null);
    expect(s.map((x) => x.id)).toEqual(['telas', 'conteudo', 'aplicativos', 'comercial', 'gestao']);
    expect(s.flatMap((x) => x.lessons).every((l) => !l.published && !l.url)).toBe(true);
    expect(s[2].lessons.map((l) => l.title)).toContain('Mural de Recados');
    expect(DEFAULT_SERIES[0].lessons[0].id).toBe('telas-1');
  });

  it('cliente só vê aula publicada com vídeo válido; série sem aula assistível some', () => {
    const doc = { series: [
      { id: 'a', title: 'A', lessons: [{ id: '1', title: 'Pronta', url: V, published: true }, { id: '2', title: 'Rascunho', url: V, published: false }, { id: '3', title: 'Sem link', url: '', published: true }] },
      { id: 'b', title: 'B', lessons: [{ id: '4', title: 'Rascunho', url: V }] },
    ] };
    const c = clientSeries(doc);
    expect(c.map((s) => s.id)).toEqual(['a']);
    expect(c[0].lessons.map((l) => l.id)).toEqual(['1']);
    expect(playable({ published: true, url: 'https://youtu.be/dQw4w9WgXcQ' })).toBe(true);
    expect(playable({ published: true, url: 'https://exemplo.com/v' })).toBe(false);
  });

  it('a Vetta vê o resumo de cada série', () => {
    const s = normalizeSeries({ title: 'X', lessons: [{ title: 'a', url: V, published: true }, { title: 'b', url: V }, { title: 'c' }] });
    expect(seriesStats(s)).toEqual({ total: 3, published: 1, withVideo: 2, playable: 1 });
  });

  it('não deixa salvar título vazio, link que não é YouTube nem publicar sem vídeo', () => {
    expect(academyProblems([{ title: 'A', lessons: [{ title: 'ok', url: V, published: true }] }])).toEqual([]);
    const p = academyProblems([{ title: '', lessons: [{ title: '', url: 'http://x.com' }, { title: 'z', url: '', published: true }] }]);
    expect(p).toHaveLength(4);
    expect(p.join(' ')).toMatch(/sem nome/);
    expect(p.join(' ')).toMatch(/YouTube/);
    expect(p.join(' ')).toMatch(/para publicar/);
  });
});
