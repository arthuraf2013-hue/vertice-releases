import { describe, it, expect } from 'vitest';
import {
  liveQuestions, publicQuestions, answerPoints, scoreRound, withRanks, questionClock, playerName, quizLink,
  playerId, answerId, bankLines, sampleLiveQuiz, APP_KINDS, quizImageKey, liveImages,
} from './index.js';

describe('quiz ao vivo', () => {
  const text = 'Capital do Brasil? | Brasília | Rio | São Paulo | Salvador\nCor do céu? | Azul | Verde';
  it('perguntas: gabarito certo mesmo embaralhando; o público não leva o gabarito', () => {
    const qs = liveQuestions(text);
    expect(qs).toHaveLength(2);
    expect(qs[0].options[qs[0].correct]).toBe('Brasília');
    expect(qs[1].options[qs[1].correct]).toBe('Azul');
    expect(liveQuestions(text)).toEqual(qs); // fixo para o mesmo texto
    expect(liveQuestions(text, { shuffle: false })[0].correct).toBe(0);
    expect(publicQuestions(qs)[0]).not.toHaveProperty('correct');
  });
  it('pontos: rápido vale mais; errada vale 0', () => {
    expect(answerPoints({ right: true, elapsedMs: 0, timeSec: 20 })).toBe(1000);
    expect(answerPoints({ right: true, elapsedMs: 10_000, timeSec: 20 })).toBe(750);
    expect(answerPoints({ right: true, elapsedMs: 99_000, timeSec: 20 })).toBe(500);
    expect(answerPoints({ right: false, elapsedMs: 0, timeSec: 20 })).toBe(0);
  });
  it('placar da rodada, contagem da pergunta e empates', () => {
    const players = [{ id: '1_a', name: 'Ana' }, { id: '1_b', name: 'Bia' }, { id: '1_c', name: 'Caio' }];
    const answers = [
      { id: '1_0_a', q: 0, option: 2, at: 1_000 }, { id: '1_0_b', q: 0, option: 2, at: 11_000 }, { id: '1_0_c', q: 0, option: 1, at: 2_000 },
      { id: '1_1_a', q: 1, option: 0, at: 21_000 }, { id: '1_1_c', q: 1, option: 3, at: 22_000 },
    ];
    const r = scoreRound({ players, answers, correct: [2, 3], starts: { 0: 1_000, 1: 20_000 }, timeSec: 20, upTo: 1 });
    expect(r.rows.map((x) => [x.name, x.score])).toEqual([['Ana', 1000], ['Caio', 950], ['Bia', 750]]);
    expect(r.counts).toEqual([1, 0, 0, 1]);
    expect(r.rows.find((x) => x.name === 'Caio').last).toEqual({ right: true, points: 950 });
    const only0 = scoreRound({ players, answers, correct: [2, 3], starts: { 0: 1_000, 1: 20_000 }, timeSec: 20, upTo: 0 });
    expect(only0.counts).toEqual([0, 1, 2, 0]);
    expect(withRanks([{ score: 10 }, { score: 10 }, { score: 5 }]).map((x) => x.rank)).toEqual([1, 1, 3]);
  });
  it('relógio, nome, links e ids', () => {
    expect(questionClock({ phase: 'question', sec: 20, startedAt: 0 }, 5_000).over).toBe(true); // sem início
    expect(questionClock({ phase: 'question', sec: 20, startedAt: 1_000 }, 6_000)).toMatchObject({ left: 15, over: false });
    expect(questionClock({ phase: 'question', sec: 20, startedAt: 1_000 }, 30_000).over).toBe(true);
    expect(playerName('  joão   da silva 🎉')).toBe('joão');
    expect(quizLink('https://v.com/', 'c1', 'q9')).toBe('https://v.com/quiz?e=c1&q=q9');
    expect([playerId(2, 'u'), answerId(2, 3, 'u')]).toEqual(['2_u', '2_3_u']);
    expect(bankLines(3, 1)).toHaveLength(3);
    expect(sampleLiveQuiz('reveal').quiz.state.correct).toBeGreaterThanOrEqual(0);
    expect(APP_KINDS.livequiz.group).toBe('Interação');
  });
  it('imagens: seguem a pergunta pelo texto, vão para o público e somem se a pergunta sai', () => {
    const k = quizImageKey('  Capital   do Brasil? ');
    expect(k).toBe('capital do brasil?');
    const qs = liveQuestions(text, { images: { [k]: 'https://m/x.jpg' } });
    expect(qs[0].image).toBe('https://m/x.jpg');
    expect(qs[1]).not.toHaveProperty('image');
    expect(publicQuestions(qs)[0]).toEqual({ q: qs[0].q, options: qs[0].options, image: 'https://m/x.jpg' });
    expect(liveImages(text, { [k]: 'm1', 'outra?': 'm2', 'cor do céu?': '' })).toEqual({ [k]: 'm1' });
  });
});
