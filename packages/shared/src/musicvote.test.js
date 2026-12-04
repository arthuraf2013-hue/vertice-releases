import { describe, it, expect } from 'vitest';
import { musicTracks, splitTrack, musicVoteLink, musicVoteId, nextDuel, rankOrder, duelResult, tallyAfter, duelWinner } from './musicvote.js';

describe('votação de músicas', () => {
  it('lê as músicas, uma por linha, até 20', () => {
    expect(musicTracks('A - x\n\n B \n')).toEqual(['A - x', 'B']);
    expect(musicTracks(Array.from({ length: 30 }, (_, i) => `m${i}`).join('\n'))).toHaveLength(20);
    expect(splitTrack('Asa Branca - Luiz Gonzaga')).toEqual({ title: 'Asa Branca', artist: 'Luiz Gonzaga' });
    expect(splitTrack('Só o nome')).toEqual({ title: 'Só o nome', artist: '' });
  });
  it('link e id do voto', () => {
    expect(musicVoteLink('https://v.app/', 'c1', 'm1')).toBe('https://v.app/musica?e=c1&m=m1');
    expect(musicVoteId(2, 'd', 'u')).toBe('2_d_u');
    expect(musicVoteId(0, 3, 'u')).toBe('0_3_u');
  });
  it('ordem votada: mais pontos sobem, empate mantém a ordem', () => {
    const r = rankOrder(['a', 'b', 'c'], { score: { 2: 3, 0: -1 } });
    expect(r.map((x) => x.i)).toEqual([2, 1, 0]);
    expect(r[0].moved).toBe(2);
    expect(rankOrder(['a', 'b'], null).map((x) => x.i)).toEqual([0, 1]);
  });
  it('duelo: placar, porcentagem e vencedora', () => {
    const d = duelResult(['a', 'b', 'c'], [0, 2], { duel: { 2: 3, 0: 1 } });
    expect(d.a.pct).toBe(25);
    expect(d.b.pct).toBe(75);
    expect(d.leader).toBe(2);
    expect(duelResult(['a', 'b'], [0, 1], {}).a.pct).toBe(50);
    expect(duelWinner([0, 2], { duel: { 0: 2, 2: 2 } })).toBe(0);
    expect(duelWinner([0, 2], { duel: { 2: 5 } })).toBe(2);
  });
  it('próximo duelo segue a lista e não repete as que acabaram de tocar', () => {
    expect(nextDuel(5)).toEqual([0, 1]);
    expect(nextDuel(5, [0, 1], [1])).toEqual([2, 3]);
    expect(nextDuel(4, [2, 3], [3, 0])).toEqual([1, 0]);
    const p = nextDuel(3, [1, 2], [2]);
    expect(p).toHaveLength(2);
    expect(new Set(p).size).toBe(2);
    expect(nextDuel(1)).toBeNull();
  });
  it('placar depois do voto', () => {
    expect(tallyAfter({ round: 1, score: { 2: 1 }, total: 4 }, { track: 2, dir: -1 })).toMatchObject({ score: { 2: 0 }, total: 5, last: '2' });
    expect(tallyAfter({}, { mode: 'duel', track: 1 })).toMatchObject({ duel: { 1: 1 }, total: 1, last: 'd' });
  });
});
