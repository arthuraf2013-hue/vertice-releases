import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backupConfig, backupDevido, destinoSeguro, copiarIncremental } from './backup.js';

test('config: padrão, desligado e hora inválida', () => {
  assert.deepEqual(backupConfig({}, { root: 'C:/Vertice' }), { ligado: true, destino: 'C:/Vertice/backup/midias', hora: '03:30', padrao: true });
  assert.equal(backupConfig({ BACKUP_DESTINO: 'D:\\bk', BACKUP_HORA: '4:05' }).hora, '04:05');
  assert.equal(backupConfig({ BACKUP_DESTINO: 'desligado' }).ligado, false);
  assert.equal(backupConfig({ BACKUP_HORA: '99:99' }).hora, '03:30');
  assert.equal(backupConfig({}, { platform: 'linux' }).destino, '/var/backups/vertice/midias');
});

test('devido: só depois da hora e uma vez por dia', () => {
  const b = { hora: '03:30', hoje: '2026-11-29' };
  assert.equal(backupDevido({ ...b, agora: '03:29' }), false);
  assert.equal(backupDevido({ ...b, agora: '03:30' }), true);
  assert.equal(backupDevido({ ...b, agora: '10:00', ultimoDia: '2026-11-28' }), true);
  assert.equal(backupDevido({ ...b, agora: '10:00', ultimoDia: '2026-11-29' }), false);
});

test('destino seguro', () => {
  assert.equal(destinoSeguro('C:/Vertice/dados/midias', 'C:/Vertice/dados/midias/bk'), false);
  assert.equal(destinoSeguro('C:/Vertice/dados/midias', 'C:/Vertice/dados/midias'), false);
  assert.equal(destinoSeguro('C:/Vertice/dados/midias', 'D:/bk'), true);
  assert.equal(destinoSeguro('C:/Vertice/dados/midias', 'C:/Vertice/dados/midias2'), true);
});

test('copia só o novo, não apaga e refaz o que mudou', async () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
  const o = path.join(t, 'o'), d = path.join(t, 'd');
  fs.mkdirSync(path.join(o, 'emp1'), { recursive: true });
  fs.writeFileSync(path.join(o, 'emp1', 'a.mp4'), 'aaaa');
  fs.writeFileSync(path.join(o, 'b.jpg'), 'bb');
  let r = await copiarIncremental(o, d);
  assert.equal(r.copiados, 2); assert.equal(r.bytes, 6); assert.deepEqual(r.erros, []);
  r = await copiarIncremental(o, d);
  assert.equal(r.copiados, 0); assert.equal(r.iguais, 2);
  fs.writeFileSync(path.join(o, 'b.jpg'), 'bbbbbb');
  fs.rmSync(path.join(o, 'emp1', 'a.mp4'));
  r = await copiarIncremental(o, d);
  assert.equal(r.copiados, 1);
  assert.equal(fs.readFileSync(path.join(d, 'b.jpg'), 'utf8'), 'bbbbbb');
  assert.ok(fs.existsSync(path.join(d, 'emp1', 'a.mp4')), 'removida na origem continua no backup');
  assert.ok(!fs.readdirSync(d).some((n) => n.endsWith('.parte')));
});
