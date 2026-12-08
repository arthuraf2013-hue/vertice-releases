import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSpin } from './publico.js';

const wheel = { open: true, perDay: 1, validDays: 7, prizes: [{ label: '10% off', weight: 1, coupon: true }, { label: 'Não foi dessa vez', weight: 1, coupon: false }] };

test('giro: prêmio pelo sorteio e cupom quando o prêmio tem', () => {
  const a = planSpin({ wheel, rnd: () => 0.1, codeRnd: () => 0, now: 0 });
  assert.equal(a.label, '10% off');
  assert.equal(a.code, 'VX-AAAA-AA');
  assert.equal(a.validUntil, 7 * 86_400_000);
  const b = planSpin({ wheel, rnd: () => 0.9 });
  assert.equal(b.label, 'Não foi dessa vez');
  assert.equal(b.code, null);
});

test('giro: limite por dia, roleta fechada, sem prêmios e prêmios em texto', () => {
  assert.equal(planSpin({ wheel, spinsToday: 1 }).status, 429);
  assert.equal(planSpin({ wheel: { ...wheel, perDay: 3 }, spinsToday: 2 }).error, undefined);
  assert.equal(planSpin({ wheel: { ...wheel, open: false } }).status, 409);
  assert.equal(planSpin({ wheel: null }).status, 404);
  assert.equal(planSpin({ wheel: { prizes: [] } }).status, 409);
  assert.equal(planSpin({ wheel: { prizes: 'Café | 1 | cupom' }, rnd: () => 0 }).label, 'Café');
});
