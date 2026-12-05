import { describe, it, expect } from 'vitest';
import { permissionList, permissionsPending } from './permissions.js';

describe('permissões do player', () => {
  it('cobra só o que falta e aceita pular', () => {
    const s = { kind: 'android', isDefault: false, canAutoOpen: false, canInstall: true, exactAlarms: true, noBatteryLimit: true };
    expect(permissionList(s).filter((p) => p.status === 'missing').map((p) => p.key)).toEqual(['inicial', 'sobrepor']);
    expect(permissionsPending(s)).toBe(true);
    expect(permissionsPending(s, ['inicial', 'sobrepor'])).toBe(false);
  });
  it('dono do dispositivo resolve tela inicial, sobrepor e instalar', () => {
    expect(permissionsPending({ kind: 'android', deviceOwner: true, isDefault: false, canAutoOpen: true, canInstall: false })).toBe(false);
  });
  it('APK antigo sem os campos novos e outros sistemas não travam', () => {
    expect(permissionsPending({ kind: 'android', isDefault: true, canOverlay: true })).toBe(false);
    expect(permissionsPending({ kind: 'windows', isDefault: false })).toBe(false);
    expect(permissionsPending(null)).toBe(false);
  });
});

describe('tela inicial travada (Android TV)', () => {
  it('não trava a TV quando o launcher do sistema sempre ganha e o sobrepor está liberado', () => {
    const s = { kind: 'android', isDefault: false, homeLocked: true, canAutoOpen: true, canInstall: true, exactAlarms: true, noBatteryLimit: true };
    expect(permissionList(s).find((p) => p.key === 'inicial').status).toBe('na');
    expect(permissionsPending(s)).toBe(false);
    expect(permissionsPending({ ...s, canAutoOpen: false, canOverlay: false })).toBe(true);
  });
});
