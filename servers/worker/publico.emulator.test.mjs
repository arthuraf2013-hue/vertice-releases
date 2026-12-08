// Ponta a ponta dos serviços do público contra os emuladores (Firestore + Auth):
//   firebase emulators:exec --only firestore,auth --project demo-vertice "node servers/worker/publico.emulator.test.mjs"
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { startPublico } from './publico.js';

process.env.GCLOUD_PROJECT = 'demo-vertice';
initializeApp({ projectId: 'demo-vertice' });
const db = getFirestore();
const sent = [];
const server = startPublico({ db, auth: getAuth(), FieldValue, Timestamp, log: () => {}, env: { PUBLICO_PORT: '8795', FILA_SWEEP_MS: '600000' }, whatsapp: async (to, text) => { sent.push([to, text]); return 'ok'; } });
await new Promise((r) => setTimeout(r, 300));
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const anonToken = async () => (await (await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' })).json()).idToken;
const call = async (method, path, token, body) => { const r = await fetch(`http://127.0.0.1:8795${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return [r.status, await r.json()]; };
const ok = (m) => console.log(`✔ ${m}`);

await db.doc('companies/c1').set({ name: 'Padaria', status: 'active' });
await db.doc('companies/c1/wheels/w1').set({ title: 'Roleta', open: true, perDay: 1, validDays: 7, prizes: [{ label: 'Café', weight: 1, coupon: true }] });
await db.doc('companies/c1/queues/q1').set({ title: 'Fila', virtual: true, companyName: 'Padaria', types: [{ prefix: 'A', label: 'Normal' }], counters: ['Guichê 1'], digits: 3, seq: { A: 4 }, current: null });
await db.doc('companies/c1/couponCampaigns/k1').set({ title: 'Promo', offer: '10% off', validDays: 3, perDevice: 1, maxTotal: 2, open: true, issued: 0 });
try {
  const t1 = await anonToken(); const t2 = await anonToken(); const t3 = await anonToken();
  // Roleta
  let [st, b] = await call('POST', '/v1/x/roleta/c1/w1', t1, { name: 'Ana' });
  assert.equal(st, 200); assert.equal(b.label, 'Café'); assert.match(b.coupon, /^VX-/);
  assert.equal((await db.doc(`companies/c1/coupons/${b.coupon}`).get()).data().status, 'active');
  assert.equal((await db.doc('companies/c1/wheels/w1').get()).data().last.name, 'Ana');
  [st] = await call('POST', '/v1/x/roleta/c1/w1', t1, { name: 'Ana' });
  assert.equal(st, 429); ok('roleta: gira, gera cupom, avisa a TV e respeita o limite do dia');
  [st] = await call('POST', '/v1/x/roleta/c1/w1', null, { name: 'Ana' });
  assert.equal(st, 401); ok('roleta: sem login não gira');
  // Fila virtual
  [st, b] = await call('GET', '/v1/x/fila/c1/q1');
  assert.equal(st, 200); assert.equal(b.types[0].prefix, 'A');
  [st, b] = await call('POST', '/v1/x/fila/c1/q1', t1, { prefix: 'A', phone: '(81) 99999-0000' });
  assert.equal(b.label, 'A005');
  [, b] = await call('POST', '/v1/x/fila/c1/q1', t1, { prefix: 'A' });
  assert.equal(b.label, 'A005'); assert.equal(b.again, true);
  [, b] = await call('POST', '/v1/x/fila/c1/q1', t2, { prefix: 'A' });
  assert.equal(b.label, 'A006'); ok('fila: senha virtual em sequência, uma por aparelho');
  [st, b] = await call('GET', '/v1/x/fila/c1/q1/minha', t2);
  assert.equal(b.state, 'soon'); assert.equal(b.ahead, 1);
  await db.doc('companies/c1/queues/q1').update({ seq: { A: 4 }, current: null });
  await server.sweepTickets();
  assert.equal(sent.length, 1); assert.match(sent[0][1], /A005 está chegando/); assert.equal(sent[0][0], '5581999990000');
  await db.doc('companies/c1/queues/q1').update({ seq: { A: 5 }, current: { prefix: 'A', n: 5, counter: 'Guichê 1' } });
  await server.sweepTickets();
  assert.match(sent[1][1], /A005 foi chamada no Guichê 1/);
  await server.sweepTickets();
  assert.equal(sent.length, 2);
  assert.equal((await db.doc(`virtualTickets/c1_q1_${(await getAuth().verifyIdToken(t1)).uid}`).get()).data().status, 'called');
  ok('fila: WhatsApp quando está chegando e quando chama, uma vez cada');
  // Cupom de campanha
  [st, b] = await call('POST', '/v1/x/cupom/c1/k1', t1, { name: 'Ana' });
  assert.equal(st, 200); assert.equal(b.offer, '10% off');
  const code = b.code;
  [st, b] = await call('POST', '/v1/x/cupom/c1/k1', t1, {});
  assert.equal(b.code, code); assert.equal(b.again, true);
  [st, b] = await call('POST', '/v1/x/cupom/c1/k1', t2, {});
  assert.equal(st, 200);
  [st, b] = await call('POST', '/v1/x/cupom/c1/k1', t3, {});
  assert.equal(st, 409); assert.match(b.error, /acabaram/);
  assert.equal((await db.doc('companies/c1/couponCampaigns/k1').get()).data().issued, 2);
  ok('cupom: um por aparelho, mesmo cupom de novo, limite total');
} finally {
  server.close();
}
process.exit(0);
