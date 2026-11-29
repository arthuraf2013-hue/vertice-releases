import { describe, it, expect } from 'vitest';
import { STUDIO_BY_PROFILE, STUDIO_THEME_BY_PROFILE, studioPresets } from './studioPerfil.js';
import { BUSINESS_PROFILES } from './perfil.js';
import { STUDIO_TEMPLATES } from './studio.js';
import { APP_THEMES, APP_KINDS } from './apps.js';

describe('modelos do Estúdio por ramo', () => {
  it('todo ramo tem peças, tema válido e cada peça cai num bloco do kit', () => {
    for (const [key, p] of Object.entries(BUSINESS_PROFILES)) {
      const presets = studioPresets(key, { companyName: 'Loja X' });
      expect(presets.length).toBeGreaterThanOrEqual(4);
      const real = p.like || key;
      const blocks = BUSINESS_PROFILES[real].blocks.map((b) => b.key);
      for (const piece of presets) {
        expect(STUDIO_TEMPLATES[piece.template]).toBeTruthy();
        expect(APP_THEMES[piece.theme]).toBeTruthy();
        expect(blocks).toContain(piece.block);
      }
      expect(APP_THEMES[STUDIO_THEME_BY_PROFILE[real]]).toBeTruthy();
    }
  });

  it('os campos vêm completos e só com campos do modelo', () => {
    for (const piece of studioPresets('padaria')) {
      const keys = STUDIO_TEMPLATES[piece.template].fields.map((f) => f[0]);
      expect(Object.keys(piece.fields).sort()).toEqual([...keys].sort());
    }
  });

  it('as chaves das peças não se repetem no ramo', () => {
    for (const ps of Object.values(STUDIO_BY_PROFILE)) expect(new Set(ps.map((p) => p.key)).size).toBe(ps.length);
  });

  it('boas-vindas leva o nome da empresa; ramo desconhecido cai no genérico', () => {
    expect(studioPresets('academia', { companyName: 'Forma Fit' }).at(-1).fields.title).toBe('Forma Fit');
    expect(studioPresets('nao-existe')[0].key).toBe('destaque');
  });

  it('os aplicativos sugeridos de cada ramo existem', () => {
    for (const p of Object.values(BUSINESS_PROFILES)) for (const k of p.apps || []) expect(APP_KINDS[k], k).toBeTruthy();
  });
});
