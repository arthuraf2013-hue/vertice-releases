import { describe, it, expect } from 'vitest';
import { chosenScreens, blocksForScreens, mediaScreens, applyMediaBlocks, activationPlan } from './ativacao.js';

const screens = [
  { id: 's1', name: 'Caixa', groupIds: ['g1'], unitId: 'u1', lastSeen: Date.now() },
  { id: 's2', name: 'Vitrine', groupIds: ['g1'], unitId: 'u1' },
  { id: 's3', name: 'Avulsa', groupIds: [], unitId: 'u2' },
];
const playlists = [
  { id: 'p1', name: 'Ofertas', items: [{ mediaId: 'm1' }] },
  { id: 'p2', name: 'Institucional', items: [] },
  { id: 'p3', name: 'Sem grade', items: [{ mediaId: 'm2' }] },
];
const schedules = [
  { id: 'a', name: 'Grade loja', status: 'published', groupIds: ['g1'], slots: [{ playlistId: 'p1' }], fallbackPlaylistId: 'p2' },
  { id: 'b', name: 'Rascunho', status: 'draft', screenIds: ['s3'], slots: [{ playlistId: 'p3' }] },
];

describe('caminho da mídia até a TV', () => {
  it('tela escolhida direto ou pelo grupo (grupo é opcional)', () => {
    expect(chosenScreens({ screenIds: ['s3'] }, screens).map((s) => s.id)).toEqual(['s3']);
    expect(chosenScreens({ groupIds: ['g1'], screenIds: ['s3'] }, screens)).toHaveLength(3);
    expect(chosenScreens({ unitIds: ['u1'] }, screens)).toHaveLength(2);
    expect(chosenScreens({ allScreens: true }, screens)).toHaveLength(3);
  });
  it('blocos que alcançam as telas escolhidas e telas sem grade publicada', () => {
    const r = blocksForScreens({ groupIds: ['g1'], screenIds: ['s3'] }, { screens, schedules, playlists });
    expect(r.blocks.map((b) => b.id).sort()).toEqual(['p1', 'p2']);
    expect(r.blocks.find((b) => b.id === 'p1')).toMatchObject({ reach: 2, grades: ['Grade loja'] });
    expect(r.noGrade.map((s) => s.id)).toEqual(['s3']);
    expect(r.otherBlocks.map((b) => b.id)).toEqual(['p3']);
  });
  it('onde a mídia passa e mudança de blocos', () => {
    expect(mediaScreens('m1', { screens, schedules, playlists }).map((s) => s.id)).toEqual(['s1', 's2']);
    expect(mediaScreens('m2', { screens, schedules, playlists })).toEqual([]);
    const ch = applyMediaBlocks(['m1', 'm9'], ['p2'], playlists);
    expect(ch.find((c) => c.id === 'p1').items).toEqual([]);
    expect(ch.find((c) => c.id === 'p2').items.map((i) => i.mediaId)).toEqual(['m1', 'm9']);
    expect(ch.find((c) => c.id === 'p3')).toBeUndefined();
  });
});

describe('plano de ativação', () => {
  it('conta passos por frente e aponta o próximo', () => {
    const plan = activationPlan({ company: {}, screens, media: [{ id: 'm1' }, { id: 'm2' }], playlists, schedules });
    expect(plan.total).toBe(10);
    const conteudo = plan.modules.find((m) => m.id === 'conteudo');
    expect(conteudo.steps.find((s) => s.id === 'grade')).toMatchObject({ done: false, detail: '2 de 3 telas com grade publicada' });
    expect(conteudo.steps.find((s) => s.id === 'chegar')).toMatchObject({ done: false, detail: '1 mídia não passa em nenhuma tela' });
    expect(plan.next).toMatchObject({ id: 'horario' });
    const vazio = activationPlan({});
    expect(vazio.next).toMatchObject({ id: 'parear', path: '/downloads' });
    expect(vazio.complete).toBe(false);
  });
});
