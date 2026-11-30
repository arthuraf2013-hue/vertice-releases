// Testes do agente de atualização (sem rede nem Firebase).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  manifestUrls, compareVersions, newestManifest, inWindow, shouldUpdate, normalizeCentral, filterEnv, mergeEnvText,
} from './agente-logica.js';

const man = (version, extra = {}) => ({ version, sha256: 'a'.repeat(64), size: 1000, urls: [`https://x/${version}.tgz`], ...extra });

test('espelhos: três caminhos padrão ou os que vierem na configuração', () => {
  assert.equal(manifestUrls().length, 3);
  assert.ok(manifestUrls()[0].includes('/releases/latest/download/server-update.json'));
  assert.deepEqual(manifestUrls('a/b', 'https://m1/x.json, http://inseguro/x.json'), ['https://m1/x.json']);
});

test('fica com o manifesto mais novo e válido', () => {
  assert.equal(compareVersions('0.3.10', '0.3.9'), 1);
  assert.equal(compareVersions('dev', '0.0.1'), -1);
  assert.equal(newestManifest([man('0.3.9'), man('0.3.11'), man('0.4.0', { sha256: 'x' }), null]).version, '0.3.11');
  assert.equal(newestManifest([]), null);
});

test('janela de atualização (inclusive virando a noite)', () => {
  assert.equal(inWindow({ start: '02:00', end: '05:00' }, '03:10'), true);
  assert.equal(inWindow({ start: '02:00', end: '05:00' }, '12:00'), false);
  assert.equal(inWindow({ start: '23:00', end: '04:00' }, '01:00'), true);
  assert.equal(inWindow(null, '12:00'), true);
});

test('decide quando atualizar', () => {
  const base = { installed: '0.3.9', manifest: man('0.3.10'), central: {}, hhmm: '03:00' };
  assert.equal(shouldUpdate(base).update, true);
  assert.equal(shouldUpdate({ ...base, hhmm: '14:00', central: { window: { start: '02:00', end: '05:00' } } }).update, false);
  assert.equal(shouldUpdate({ ...base, hhmm: '14:00', force: true }).update, true);
  assert.equal(shouldUpdate({ ...base, installed: '0.3.10' }).reason, 'em dia');
  assert.equal(shouldUpdate({ ...base, central: { pauseUpdates: true } }).update, false);
  assert.equal(shouldUpdate({ ...base, central: { pin: '0.3.9' } }).update, false);
  assert.equal(shouldUpdate({ ...base, failedVersion: '0.3.10' }).update, false);
  assert.equal(shouldUpdate({ ...base, failedVersion: '0.3.10', force: true }).update, true);
  assert.equal(shouldUpdate({ ...base, central: { window: null }, hhmm: '15:00' }).update, true);
  assert.equal(normalizeCentral({}).window, null);
  assert.equal(shouldUpdate({ ...base, central: {}, hhmm: '15:00' }).update, true);
  assert.deepEqual(normalizeCentral({ window: { start: '02:00', end: '05:00' } }).window, { start: '02:00', end: '05:00' });
});

test('configuração central: só chaves permitidas e sem segredos', () => {
  assert.deepEqual(filterEnv('midias', { AGENT_MODEL: 'claude-sonnet-5-5', ANTHROPIC_API_KEY: 'sk-x', AI_DAILY_LIMIT: 80, MAX_UPLOAD_MB: 'a\nb' }), { AGENT_MODEL: 'claude-sonnet-5-5', AI_DAILY_LIMIT: '80' });
  assert.deepEqual(filterEnv('alertas', { SMTP_PASS: 'x', VETTA_EMAIL: 'v@x.com' }), { VETTA_EMAIL: 'v@x.com' });
  const r = mergeEnvText('﻿A=1\r\nAI_DAILY_LIMIT=60\n', { AI_DAILY_LIMIT: '80', AGENT_MODEL: 'm' });
  assert.equal(r.text, 'A=1\nAI_DAILY_LIMIT=80\nAGENT_MODEL=m\n');
  assert.equal(r.changed, true);
  assert.equal(mergeEnvText('A=1\n', { A: '1' }).changed, false);
});
