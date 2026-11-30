import { describe, it, expect } from 'vitest';
import { activeNotices, muralPages, muralPageIndex, noticeExpiry, untilLabel, normalizeNotice, MURAL_TEMPLATES, NOTICE_CATEGORIES, APP_KINDS } from './index.js';

const at = (s) => new Date(s).getTime();
const n = (o) => ({ title: 'A', text: 'x', category: 'comunicado', ...o });

describe('Mural de Recados', () => {
  it('cada modelo tem nome, descrição e tamanho da página; o app existe no catálogo', () => {
    expect(Object.keys(MURAL_TEMPLATES)).toEqual(['cortica', 'corporativo', 'umporvez', 'lousa', 'lista']);
    expect(APP_KINDS.notices.defaults.template).toBe('cortica');
    expect(Object.keys(NOTICE_CATEGORIES)).toContain('geral');
  });

  it('prazo: só a data vale até o fim do dia; com hora, até a hora', () => {
    expect(noticeExpiry('')).toBeNull();
    expect(noticeExpiry('2026-12-02')).toBe(new Date(2026, 11, 2, 23, 59, 59, 999).getTime());
    expect(noticeExpiry('2026-12-02T21:37')).toBe(new Date(2026, 11, 2, 21, 37).getTime());
    expect(untilLabel('2026-12-02T21:37')).toBe('até 02/12 às 21h37');
    expect(untilLabel('2026-12-02')).toBe('até 02/12');
    expect(untilLabel('')).toBe('');
  });

  it('some o recado vencido e o vazio; fixado vem primeiro', () => {
    const now = new Date(2026, 11, 2, 22, 0).getTime();
    const list = [n({ id: 'a', title: 'normal' }), n({ id: 'b', title: 'vencido', until: '2026-12-02T21:37' }), n({ id: 'c', title: '', text: '' }), n({ id: 'd', title: 'fixo', pinned: true }), n({ id: 'e', title: 'hoje', until: '2026-12-02' })];
    expect(activeNotices(list, now).map((x) => x.id)).toEqual(['d', 'a', 'e']);
  });

  it('normaliza: categoria desconhecida vira geral, texto é cortado, prazo inválido some', () => {
    const r = normalizeNotice({ category: 'x', title: 'a'.repeat(200), text: 'b'.repeat(500), until: 'amanhã' });
    expect(r.category).toBe('geral'); expect(r.title).toHaveLength(60); expect(r.text).toHaveLength(240); expect(r.until).toBe('');
  });

  it('urgente ganha tela só dele, antes dos outros; o resto vai em páginas do modelo', () => {
    const list = ['1', '2', '3', '4', '5'].map((id) => n({ id })).concat(n({ id: 'u', urgent: true }));
    const p = muralPages(list, { template: 'cortica' });
    expect(p.map((x) => [x.urgent, x.items.map((i) => i.id).join('')])).toEqual([[true, 'u'], [false, '123'], [false, '45']]);
    expect(muralPages(list, { template: 'cortica', portrait: true }).length).toBe(1 + 3);
    expect(muralPages(list, { template: 'umporvez' }).length).toBe(1 + 5);
    expect(muralPages([], {})).toEqual([]);
  });

  it('a página troca no mesmo instante em todas as TVs', () => {
    expect(muralPageIndex(1, 10, 123456)).toBe(0);
    expect(muralPageIndex(3, 10, at('2026-12-02T10:00:00Z'))).toBe(muralPageIndex(3, 10, at('2026-12-02T10:00:09Z')));
    expect(muralPageIndex(3, 10, 0)).toBe(0);
    expect(muralPageIndex(3, 10, 10_000)).toBe(1);
    expect(muralPageIndex(3, 10, 30_000)).toBe(0);
  });
});
