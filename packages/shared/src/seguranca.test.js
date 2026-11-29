import { describe, it, expect } from 'vitest';
import { safetyDays, safetyRecord, safetyDigits, highlightPeriod, APP_KINDS, SAFETY_TEMPLATES, HIGHLIGHT_TEMPLATES } from './index.js';

describe('Dias sem acidente', () => {
  it('conta os dias pelo calendário do fuso da tela e sobe à meia-noite', () => {
    const at = (iso) => Date.parse(iso);
    expect(safetyDays('2026-11-01', at('2026-11-29T15:00:00Z'), 'America/Recife')).toBe(28);
    expect(safetyDays('2026-11-29', at('2026-11-30T02:59:00Z'), 'America/Recife')).toBe(0); // 23:59 em Recife
    expect(safetyDays('2026-11-29', at('2026-11-30T03:00:00Z'), 'America/Recife')).toBe(1); // meia-noite
    expect(safetyDays('2026-12-25', at('2026-11-29T15:00:00Z'), 'America/Recife')).toBe(0);
    expect(safetyDays('', at('2026-11-29T15:00:00Z'))).toBe(0);
  });
  it('recorde nunca fica abaixo da contagem; placar com 3 casas', () => {
    expect(safetyRecord({ record: 412 }, 128)).toBe(412);
    expect(safetyRecord({ record: 100 }, 128)).toBe(128);
    expect(safetyDigits(7)).toEqual(['0', '0', '7']);
    expect(safetyDigits(1234)).toEqual(['1', '2', '3', '4']);
  });
  it('tipos e modelos', () => {
    expect(APP_KINDS.safety.defaults.template).toBe('escudo');
    expect(Object.keys(SAFETY_TEMPLATES)).toHaveLength(4);
    expect(Object.keys(HIGHLIGHT_TEMPLATES)).toHaveLength(4);
    expect(highlightPeriod({ period: 'Outubro' })).toBe('Outubro');
    expect(highlightPeriod({}, Date.parse('2026-11-15T12:00:00Z'))).toBe('novembro de 2026');
  });
});
