// Testes das regras do Firestore no emulador: `npm run test:rules`
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  doc, setDoc, getDoc, updateDoc, deleteDoc, writeBatch, collection, getDocs, query, where,
  serverTimestamp, Timestamp, runTransaction, collectionGroup, increment,
} from 'firebase/firestore';
import assert from 'node:assert/strict';

let env;
const CID = 'acme';
const MIN = 60_000;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-vertice',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env?.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid, token = {}) => env.authenticatedContext(uid, token).firestore();
const anon = () => env.unauthenticatedContext().firestore();

/** Empresa pronta com dona, editor e leitor (escrita sem regras). */
async function seedCompany() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'companies', CID), { name: 'Acme', ownerUid: 'owner', plan: 'start', screenLimit: 3, storageQuotaMB: 1024, storageUsedBytes: 0, screenSeq: 0 });
    await setDoc(doc(db, `companies/${CID}/members/owner`), { role: 'owner' });
    await setDoc(doc(db, `companies/${CID}/members/editor`), { role: 'editor' });
    await setDoc(doc(db, `companies/${CID}/members/viewer`), { role: 'viewer' });
    await setDoc(doc(db, 'companies', 'other'), { name: 'Outra', ownerUid: 'x' });
    await setDoc(doc(db, 'companies/other/members/x'), { role: 'owner' });
  });
}

/** Reproduz a transação de pareamento do painel. */
async function claim(db, code, kind, extra = {}) {
  return runTransaction(db, async (tx) => {
    const p = (await tx.get(doc(db, 'pairings', code))).data();
    const targetId = kind === 'screen' ? (extra.screenId || 'scr1') : p.uid;
    if (kind === 'screen') {
      const c = (await tx.get(doc(db, 'companies', CID))).data();
      tx.set(doc(db, `companies/${CID}/screens/${targetId}`), { code: 'VTX-0001', name: 'TV', deviceUid: p.uid, groupIds: [] });
      tx.update(doc(db, 'companies', CID), { screenSeq: (c.screenSeq || 0) + 1, screenCount: (c.screenCount || 0) + 1, screenOp: targetId });
    } else {
      tx.set(doc(db, `companies/${CID}/integrations/${targetId}`), { name: 'GerenciaAI', deviceUid: p.uid, unitId: extra.unitId ?? null });
    }
    tx.set(doc(db, 'devices', p.uid), { companyId: CID, kind, targetId, unitId: extra.unitId ?? null, pairingCode: code });
    tx.update(doc(db, 'pairings', code), { claimed: true, companyId: CID, targetId, companyName: 'Acme', claimedAt: serverTimestamp() });
  });
}
const DAY = 24 * 60 * MIN;
const trialCompany = (ownerUid, days = 14) => ({
  name: 'Loja', ownerUid, plan: 'start', screenLimit: 3, storageQuotaMB: 1024, storageUsedBytes: 0, screenSeq: 0, screenCount: 0,
  status: 'trial', trialEndsAt: Timestamp.fromMillis(Date.now() + days * DAY), createdAt: serverTimestamp(),
});
const pairingDoc = (uid, code, kind = 'screen', ttl = 30 * MIN) => ({
  code, kind, uid, claimed: false, appVersion: '0.1.0', createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + ttl),
});

test('conta nova cria empresa no plano Start e não consegue se dar plano maior', async () => {
  const db = as('u1', { email: 'Ana@Loja.com' });
  const ok = writeBatch(db);
  ok.set(doc(db, 'companies', 'c1'), trialCompany('u1'));
  ok.set(doc(db, 'companies/c1/members/u1'), { role: 'owner', name: 'Ana' });
  ok.set(doc(db, 'users/u1'), { companyId: 'c1' });
  await assertSucceeds(ok.commit());

  const db2 = as('u2');
  const bad = writeBatch(db2);
  bad.set(doc(db2, 'companies', 'c2'), { ...trialCompany('u2'), plan: 'rede', screenLimit: 100, storageQuotaMB: 51200 });
  await assertFails(bad.commit());
  // Ninguém se pendura numa empresa alheia.
  await assertFails(setDoc(doc(as('u3'), 'users/u3'), { companyId: 'c1' }));
  await assertFails(setDoc(doc(as('u3'), 'companies/c1/members/u3'), { role: 'owner' }));
});

test('convite: entra com o papel do convite, não com outro', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('owner'), 'invites/joana@loja.com'), { companyId: CID, role: 'viewer' }));
  await assertFails(setDoc(doc(as('editor'), 'invites/x@loja.com'), { companyId: CID, role: 'viewer' }));
  const db = as('joana', { email: 'Joana@Loja.com' });
  await assertFails(setDoc(doc(db, `companies/${CID}/members/joana`), { role: 'admin' }));
  const b = writeBatch(db);
  b.set(doc(db, `companies/${CID}/members/joana`), { role: 'viewer' });
  b.set(doc(db, 'users/joana'), { companyId: CID });
  b.delete(doc(db, 'invites/joana@loja.com'));
  await assertSucceeds(b.commit());
});

test('papéis: leitor só lê, editor publica conteúdo, admin mexe em telas', async () => {
  await seedCompany();
  await assertSucceeds(getDoc(doc(as('viewer'), 'companies', CID)));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/playlists/p1`), { name: 'x' }));
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/playlists/p1`), { name: 'x', items: [] }));
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/manifests/s1`), { slots: [] }));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/groups/g1`), { name: 'Caixas' }));
  await assertSucceeds(setDoc(doc(as('owner'), `companies/${CID}/groups/g1`), { name: 'Caixas' }));
  // Editor só mexe no contador de armazenamento; ninguém muda o próprio plano.
  await assertSucceeds(updateDoc(doc(as('editor'), 'companies', CID), { storageUsedBytes: 1000 }));
  await assertFails(updateDoc(doc(as('editor'), 'companies', CID), { name: 'Hack' }));
  await assertFails(updateDoc(doc(as('owner'), 'companies', CID), { plan: 'rede', screenLimit: 100 }));
  // Outra empresa é invisível.
  await assertFails(getDoc(doc(as('owner'), 'companies', 'other')));
  await assertFails(getDocs(collection(as('owner'), 'companies/other/media')));
});

test('pareamento de TV: código, reivindicação, manifesto e sinal de vida', async () => {
  await seedCompany();
  const tv = as('tv-1');
  await assertSucceeds(setDoc(doc(tv, 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3')));
  // Outra TV não sobrescreve um código existente; código com validade longa demais é recusado.
  await assertFails(setDoc(doc(as('tv-2'), 'pairings/AB2CD3'), pairingDoc('tv-2', 'AB2CD3')));
  await assertFails(setDoc(doc(as('tv-2'), 'pairings/ZZ2ZZ3'), pairingDoc('tv-2', 'ZZ2ZZ3', 'screen', 24 * 60 * MIN)));
  // Ninguém lista códigos.
  await assertFails(getDocs(collection(as('owner'), 'pairings')));
  // Editor não pareia; admin sim.
  await assertFails(claim(as('editor'), 'AB2CD3', 'screen'));
  await assertSucceeds(claim(as('owner'), 'AB2CD3', 'screen'));
  // Código já usado não é reivindicado de novo (nem por outra empresa).
  await assertFails(claim(as('x'), 'AB2CD3', 'screen'));

  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/manifests/scr1`), { slots: [] }));
  await assertSucceeds(getDoc(doc(tv, 'devices/tv-1')));
  await assertSucceeds(getDoc(doc(tv, `companies/${CID}/manifests/scr1`)));
  await assertFails(getDoc(doc(tv, `companies/${CID}/manifests/outra`)));
  await assertFails(getDocs(collection(tv, `companies/${CID}/media`)));
  // Sinal de vida: só os campos permitidos e com a hora do servidor.
  await assertSucceeds(updateDoc(doc(tv, `companies/${CID}/screens/scr1`), { lastSeen: serverTimestamp(), appVersion: '0.1.0', nowPlaying: null }));
  await assertFails(updateDoc(doc(tv, `companies/${CID}/screens/scr1`), { lastSeen: serverTimestamp(), name: 'Hack' }));
  await assertFails(updateDoc(doc(tv, `companies/${CID}/screens/scr1`), { lastSeen: Timestamp.fromMillis(Date.now() + 864e5) }));
});

test('aparelho não forja o próprio registro nem o de outro', async () => {
  await seedCompany();
  await assertFails(setDoc(doc(as('tv-9'), 'devices/tv-9'), { companyId: CID, kind: 'screen', targetId: 's1', pairingCode: 'AAAAAA' }));
  // Admin não registra um aparelho que não pediu código.
  await assertFails(setDoc(doc(as('owner'), 'devices/tv-9'), { companyId: CID, kind: 'screen', targetId: 's1', pairingCode: 'AAAAAA' }));
});

test('GerenciaAI: pareia, envia pedidos da própria unidade e a TV lê', async () => {
  await seedCompany();
  const pdv = as('pdv-1');
  await assertSucceeds(setDoc(doc(pdv, 'pairings/PD2V34'), pairingDoc('pdv-1', 'PD2V34', 'integration')));
  await assertSucceeds(claim(as('owner'), 'PD2V34', 'integration', { unitId: 'u1' }));
  const order = { number: '137', customerName: 'Maria Silva', status: 'preparing', unitId: 'u1', source: 'gerenciaai', terminal: 'Caixa 1', integrationUid: 'pdv-1', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), expireAt: Timestamp.fromMillis(Date.now() + 864e5) };
  await assertSucceeds(setDoc(doc(pdv, `companies/${CID}/orders/pdv-1_v1`), order));
  await assertSucceeds(updateDoc(doc(pdv, `companies/${CID}/orders/pdv-1_v1`), { status: 'ready', readyAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  // Id fora do padrão, outra unidade, status inválido ou campo extra: recusados.
  await assertFails(setDoc(doc(pdv, `companies/${CID}/orders/v2`), order));
  await assertFails(setDoc(doc(pdv, `companies/${CID}/orders/pdv-1_v3`), { ...order, unitId: 'u2' }));
  await assertFails(setDoc(doc(pdv, `companies/${CID}/orders/pdv-1_v4`), { ...order, status: 'paid' }));
  await assertFails(setDoc(doc(pdv, `companies/${CID}/orders/pdv-1_v5`), { ...order, cpf: '000' }));
  // Integração não lê mídias nem pedidos de outra empresa, e não escreve em outra empresa.
  await assertFails(getDocs(collection(pdv, `companies/${CID}/media`)));
  await assertFails(setDoc(doc(pdv, `companies/other/orders/pdv-1_v1`), order));
  // Uma TV da empresa lê os pedidos abertos.
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/TV2345'), pairingDoc('tv-1', 'TV2345')));
  await assertSucceeds(claim(as('owner'), 'TV2345', 'screen'));
  await assertSucceeds(getDocs(query(collection(as('tv-1'), `companies/${CID}/orders`), where('status', 'in', ['preparing', 'ready']))));
  // Anônimo sem pareamento, não.
  await assertFails(getDocs(collection(anon(), `companies/${CID}/orders`)));
  await assertFails(getDocs(collection(as('estranho'), `companies/${CID}/orders`)));
});

test('desconectar: admin apaga o aparelho e ele perde o acesso', async () => {
  await seedCompany();
  await setDoc(doc(as('tv-1'), 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3'));
  await claim(as('owner'), 'AB2CD3', 'screen');
  await assertFails(deleteDoc(doc(as('editor'), 'devices/tv-1')));
  await assertSucceeds(deleteDoc(doc(as('owner'), 'devices/tv-1')));
  await assertFails(getDoc(doc(as('tv-1'), `companies/${CID}/screens/scr1`)));
});

test('controle remoto: admin manda comando, a TV responde e manda a foto da tela', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3')));
  await assertSucceeds(claim(as('owner'), 'AB2CD3', 'screen'));
  const live = (db, n) => doc(db, `companies/${CID}/screens/scr1/live/${n}`);
  const tv = as('tv-1');
  // Só admin manda comando, só tipos conhecidos, com a hora do servidor.
  await assertSucceeds(setDoc(live(as('owner'), 'command'), { id: 'c1', type: 'screenshot', at: serverTimestamp(), by: 'owner' }));
  await assertFails(setDoc(live(as('editor'), 'command'), { id: 'c2', type: 'reload', at: serverTimestamp() }));
  await assertFails(setDoc(live(as('owner'), 'command'), { id: 'c3', type: 'rm -rf', at: serverTimestamp() }));
  await assertFails(setDoc(live(tv, 'command'), { id: 'c4', type: 'reload', at: serverTimestamp() }));
  // A TV lê o comando dela e responde; outra TV/empresa não.
  await assertSucceeds(getDoc(live(tv, 'command')));
  await assertSucceeds(setDoc(live(tv, 'diagnostics'), { at: serverTimestamp(), appVersion: '0.3.0', ack: { id: 'c1', ok: true } }, { merge: true }));
  await assertFails(setDoc(live(tv, 'diagnostics'), { at: serverTimestamp(), hack: true }));
  await assertSucceeds(setDoc(live(tv, 'screenshot'), { at: serverTimestamp(), image: 'data:image/jpeg;base64,AAAA' }));
  await assertFails(setDoc(live(tv, 'screenshot'), { at: serverTimestamp(), image: 'javascript:alert(1)' }));
  await assertFails(setDoc(live(as('owner'), 'screenshot'), { at: serverTimestamp(), image: 'data:image/jpeg;base64,AAAA' }));
  await assertSucceeds(getDoc(live(as('viewer'), 'diagnostics')));
  await assertFails(getDoc(live(as('x'), 'diagnostics')));
  await assertFails(getDoc(live(anon(), 'screenshot')));
});

test('capturas: a TV guarda e apaga o próprio histórico; o painel só lê', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3')));
  await assertSucceeds(claim(as('owner'), 'AB2CD3', 'screen'));
  const cap = (db, id) => doc(db, `companies/${CID}/screens/scr1/captures/${id}`);
  const tv = as('tv-1');
  await assertSucceeds(setDoc(cap(tv, '1'), { image: 'data:image/jpeg;base64,AAAA', at: serverTimestamp() }));
  await assertFails(setDoc(cap(tv, '2'), { image: 'data:image/png;base64,AAAA', at: serverTimestamp() }));
  await assertFails(setDoc(cap(tv, '3'), { image: 'data:image/jpeg;base64,AAAA', at: serverTimestamp(), extra: 1 }));
  await assertFails(setDoc(cap(as('owner'), '4'), { image: 'data:image/jpeg;base64,AAAA', at: serverTimestamp() }));
  await assertSucceeds(getDoc(cap(as('viewer'), '1')));
  await assertFails(getDoc(cap(as('x'), '1')));
  await assertSucceeds(deleteDoc(cap(tv, '1')));
});

test('relatórios: a TV grava só as exibições dela; membros leem', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3')));
  await assertSucceeds(claim(as('owner'), 'AB2CD3', 'screen'));
  const st = (db, id) => doc(db, `companies/${CID}/playStats/${id}`);
  const tv = as('tv-1');
  const data = (screenId = 'scr1', date = '2026-11-07') => ({ screenId, date, items: { m1: { plays: 3, seconds: 30, name: 'Pão' } }, updatedAt: serverTimestamp() });
  await assertSucceeds(setDoc(st(tv, 'scr1_2026-11-07'), data()));
  await assertSucceeds(setDoc(st(tv, 'scr1_2026-11-07'), data())); // reenviar o total do dia
  await assertFails(setDoc(st(tv, 'scr2_2026-11-07'), data('scr2'))); // outra tela
  await assertFails(setDoc(st(tv, 'scr1_2026-11-08'), data('scr1', '2026-11-07'))); // id não bate com o dia
  await assertFails(setDoc(st(as('owner'), 'scr1_2026-11-06'), data('scr1', '2026-11-06'))); // painel não inventa exibição
  await assertSucceeds(getDocs(query(collection(as('viewer'), `companies/${CID}/playStats`), where('date', '>=', '2026-11-01'))));
  await assertFails(getDoc(st(as('x'), 'scr1_2026-11-07')));
});

test('price: editor mantém as tabelas de preço; leitor só lê', async () => {
  await seedCompany();
  const pl = (db) => doc(db, `companies/${CID}/priceLists/L1`);
  await assertSucceeds(setDoc(pl(as('editor')), { name: 'Pães', items: [{ name: 'Pão', price: 12.9 }] }));
  await assertFails(setDoc(pl(as('viewer')), { name: 'x' }));
  await assertSucceeds(getDoc(pl(as('viewer'))));
  await assertFails(getDoc(pl(as('x'))));
});

test('anunciantes e video walls: editor grava; leitor só lê; de fora não vê', async () => {
  await seedCompany();
  for (const col of ['advertisers', 'videowalls']) {
    const d = (db) => doc(db, `companies/${CID}/${col}/x1`);
    await assertSucceeds(setDoc(d(as('editor')), { name: 'Teste' }));
    await assertFails(setDoc(d(as('viewer')), { name: 'x' }));
    await assertSucceeds(getDoc(d(as('viewer'))));
    await assertFails(getDoc(d(as('x'))));
  }
});

/* ---------- Comercial: licença, limite de telas e console da Vetta ---------- */

async function setCompany(data) {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'companies', CID), data));
}
async function pairScreen(code, tvUid, screenId) {
  await setDoc(doc(as(tvUid), `pairings/${code}`), pairingDoc(tvUid, code));
  return claim(as('owner'), code, 'screen', { screenId });
}

test('cadastro aberto: teste grátis com prazo da configuração; fechado pela Vetta, não cria', async () => {
  const mk = (uid, data) => {
    const db = as(uid, { email: `${uid}@loja.com` });
    const b = writeBatch(db);
    b.set(doc(db, 'companies', `c-${uid}`), data);
    b.set(doc(db, `companies/c-${uid}/members/${uid}`), { role: 'owner' });
    b.set(doc(db, `users/${uid}`), { companyId: `c-${uid}` });
    return b.commit();
  };
  await assertFails(mk('a1', { ...trialCompany('a1', 60) }));                       // teste longo demais
  await assertFails(mk('a2', { ...trialCompany('a2'), status: 'active' }));         // sem teste = de graça
  await assertFails(mk('a3', { ...trialCompany('a3'), paidUntil: Timestamp.fromMillis(Date.now() + 365 * DAY) }));
  await assertSucceeds(mk('a4', trialCompany('a4')));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'platform/settings'), { signupOpen: false, trialDays: 7 }));
  await assertFails(mk('a5', trialCompany('a5', 7)));
  // Qualquer um lê as configurações públicas; só a Vetta muda.
  await assertSucceeds(getDoc(doc(anon(), 'platform/settings')));
  await assertFails(setDoc(doc(as('a4'), 'platform/settings'), { signupOpen: true }));
});

test('limite de telas: conferido no servidor, contador anda junto com a tela', async () => {
  await seedCompany();
  await setCompany({ screenLimit: 2, screenCount: 0 });
  await assertSucceeds(pairScreen('AA2AA2', 'tv-1', 's1'));
  await assertSucceeds(pairScreen('BB2BB2', 'tv-2', 's2'));
  await assertFails(pairScreen('CC2CC2', 'tv-3', 's3'));
  // Tela criada sem mexer no contador, ou contador baixado à toa: recusado.
  await assertFails(setDoc(doc(as('owner'), `companies/${CID}/screens/s9`), { name: 'X' }));
  await assertFails(updateDoc(doc(as('owner'), 'companies', CID), { screenCount: 0, screenOp: 's1' }));
  // Excluir a tela libera a vaga.
  const db = as('owner');
  const b = writeBatch(db);
  b.delete(doc(db, `companies/${CID}/screens/s1`));
  b.update(doc(db, 'companies', CID), { screenCount: 1, screenOp: 's1' });
  await assertSucceeds(b.commit());
  await assertSucceeds(pairScreen('DD2DD2', 'tv-4', 's4'));
});

test('licença: vencida, fim do teste ou suspensa param a TV e a publicação', async () => {
  await seedCompany();
  await pairScreen('AB2CD3', 'tv-1', 'scr1');
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/manifests/scr1`), { slots: [] }));
  const tv = as('tv-1');
  const read = () => getDoc(doc(tv, `companies/${CID}/manifests/scr1`));
  const publish = () => setDoc(doc(as('editor'), `companies/${CID}/manifests/scr1`), { slots: [] });

  await setCompany({ status: 'active', paidUntil: Timestamp.fromMillis(Date.now() + 10 * DAY) });
  await assertSucceeds(read()); await assertSucceeds(publish());
  await setCompany({ paidUntil: Timestamp.fromMillis(Date.now() - 2 * DAY) });        // vencida, ainda na tolerância
  await assertSucceeds(read());
  await setCompany({ paidUntil: Timestamp.fromMillis(Date.now() - 6 * DAY) });        // passou da tolerância
  await assertFails(read()); await assertFails(publish());
  await assertSucceeds(getDoc(doc(as('viewer'), `companies/${CID}/manifests/scr1`)));  // o painel ainda vê
  await setCompany({ graceDays: 10 });
  await assertSucceeds(read());
  await setCompany({ status: 'trial', trialEndsAt: Timestamp.fromMillis(Date.now() - MIN) });
  await assertFails(read());
  await setCompany({ status: 'suspended', paidUntil: Timestamp.fromMillis(Date.now() + 30 * DAY) });
  await assertFails(read()); await assertFails(publish());
  // Bloqueada também não pareia tela nova.
  await assertFails(pairScreen('XY2XY3', 'tv-2', 's2'));
});

test('equipe da Vetta: adm convida, comercial define plano mas não mexe na plataforma', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'platformAdmins/vetta'), { name: 'Arthur' }));
  const adm = as('vetta', { email: 'arthur@vetta.com' });
  // Convite: só o adm convida, e só com papel válido.
  await assertSucceeds(setDoc(doc(adm, 'platformInvites/ana@vetta.com'), { role: 'comercial', name: 'Ana', invitedBy: 'Arthur', invitedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(adm, 'platformInvites/x@vetta.com'), { role: 'dono', name: 'X' }));
  await assertFails(setDoc(doc(as('owner', { email: 'o@x.com' }), 'platformInvites/o@x.com'), { role: 'adm', name: 'Eu' }));
  // A convidada entra e cria o próprio acesso com o papel do convite (não outro).
  const ana = as('ana', { email: 'ana@vetta.com' });
  await assertFails(setDoc(doc(ana, 'platformAdmins/ana'), { role: 'adm', name: 'Ana', email: 'ana@vetta.com' }));
  await assertSucceeds(setDoc(doc(ana, 'platformAdmins/ana'), { role: 'comercial', name: 'Ana', email: 'ana@vetta.com', createdAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(ana, 'platformInvites/ana@vetta.com')));
  // Sem convite, ninguém entra.
  await assertFails(setDoc(doc(as('owner', { email: 'o@x.com' }), 'platformAdmins/owner'), { role: 'comercial', name: 'Eu', email: 'o@x.com' }));
  // Comercial: cria cliente e define plano, telas, armazenamento e mensalidade.
  await assertSucceeds(updateDoc(doc(ana, 'companies', CID), { plan: 'pro', screenLimit: 18, storageQuotaMB: 12800, monthlyPrice: 279 }));
  await assertSucceeds(setDoc(doc(ana, 'companies/novo2'), { name: 'Loja', plan: 'start', soldBy: { uid: 'ana', name: 'Ana' } }));
  // Comercial não mexe em catálogo, configurações, servidores nem equipe.
  await assertFails(setDoc(doc(ana, 'platform/settings'), { plans: { start: { price: 1 } } }, { merge: true }));
  await assertFails(getDocs(collection(ana, 'platformServers')));
  await assertFails(setDoc(doc(ana, 'platformInvites/b@vetta.com'), { role: 'adm', name: 'B' }));
  await assertFails(updateDoc(doc(ana, 'platformAdmins/ana'), { role: 'adm' }));
  // Adm ajusta o catálogo, muda o papel e tira acesso dos outros, mas não o próprio.
  await assertSucceeds(setDoc(doc(adm, 'platform/settings'), { plans: { start: { price: 89 } } }, { merge: true }));
  // Séries de vídeos da Academia: adm cadastra; comercial não.
  await assertSucceeds(setDoc(doc(adm, 'platform/academy'), { series: [] }, { merge: true }));
  await assertFails(setDoc(doc(ana, 'platform/academy'), { series: [] }, { merge: true }));
  await assertSucceeds(updateDoc(doc(adm, 'platformAdmins/ana'), { role: 'adm' }));
  await assertFails(updateDoc(doc(adm, 'platformAdmins/vetta'), { role: 'comercial' }));
  await assertFails(deleteDoc(doc(adm, 'platformAdmins/vetta')));
  await assertSucceeds(deleteDoc(doc(adm, 'platformAdmins/ana')));
});

test('master, adm e revenda: o adm não é master e a revenda só vê os clientes dela', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'platformAdmins/vetta'), { name: 'Arthur' });
    await setDoc(doc(d, 'platformAdmins/bia'), { name: 'Bia', role: 'adm' });
    await setDoc(doc(d, 'platformAdmins/rev'), { name: 'Revenda Norte', role: 'revenda', licenses: 100 });
    await setDoc(doc(d, 'platformAdmins/rev2'), { name: 'Revenda Sul', role: 'revenda' });
    await setDoc(doc(d, 'companies/cr1'), { name: 'Cliente da revenda', resellerId: 'rev', plan: 'start', screenLimit: 3 });
  });
  const master = as('vetta', { email: 'arthur@vetta.com' });
  const bia = as('bia', { email: 'bia@vetta.com' });
  const rev = as('rev', { email: 'rev@x.com' });
  // Adm: catálogo de planos sim; configurações, servidores e outros adm não.
  await assertSucceeds(setDoc(doc(bia, 'platform/settings'), { plans: { start: { price: 79 } } }, { merge: true }));
  await assertFails(setDoc(doc(bia, 'platform/settings'), { trialDays: 30 }, { merge: true }));
  await assertFails(getDocs(collection(bia, 'platformServers')));
  await assertFails(setDoc(doc(bia, 'platformInvites/x@vetta.com'), { role: 'adm', name: 'X' }));
  await assertSucceeds(setDoc(doc(bia, 'platformInvites/r@x.com'), { role: 'revenda', name: 'Revenda Leste', licenses: 50 }));
  await assertFails(updateDoc(doc(bia, 'platformAdmins/vetta'), { role: 'comercial' }));
  await assertSucceeds(updateDoc(doc(bia, 'platformAdmins/rev2'), { licenses: 40 }));
  // Master: configurações e promove a adm; ninguém vira master.
  await assertSucceeds(setDoc(doc(master, 'platform/settings'), { trialDays: 30 }, { merge: true }));
  await assertSucceeds(updateDoc(doc(master, 'platformAdmins/rev2'), { role: 'adm' }));
  await assertFails(updateDoc(doc(master, 'platformAdmins/bia'), { role: 'master' }));
  // Revenda: só os clientes dela, com o plano; nada da Vetta.
  await assertSucceeds(getDoc(doc(rev, 'companies/cr1')));
  await assertFails(getDoc(doc(rev, 'companies', CID)));
  await assertSucceeds(getDocs(query(collection(rev, 'companies'), where('resellerId', '==', 'rev'))));
  await assertFails(getDocs(collection(rev, 'companies')));
  await assertSucceeds(updateDoc(doc(rev, 'companies/cr1'), { plan: 'pro', screenLimit: 15, monthlyPrice: 199 }));
  await assertFails(updateDoc(doc(rev, 'companies/cr1'), { resellerId: 'rev2' }));
  await assertFails(updateDoc(doc(rev, 'companies', CID), { plan: 'pro' }));
  const b = writeBatch(rev);
  b.set(doc(rev, 'companies/cr2'), { name: 'Novo', resellerId: 'rev', soldBy: { uid: 'rev', name: 'Revenda Norte' }, plan: 'start' });
  b.set(doc(rev, 'invites/dono@cr2.com'), { companyId: 'cr2', companyName: 'Novo', role: 'owner' });
  await assertSucceeds(b.commit());
  await assertFails(setDoc(doc(rev, 'companies/cr3'), { name: 'Sem revenda', plan: 'start' }));
  await assertFails(setDoc(doc(rev, 'invites/dono@x.com'), { companyId: CID, companyName: 'X', role: 'owner' }));
  await assertFails(getDocs(collection(rev, 'platformAdmins')));
  await assertFails(setDoc(doc(rev, 'platform/settings'), { plans: {} }, { merge: true }));
});

test('Vera no WhatsApp: código para ligar o número e liga/desliga pela própria pessoa', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'companies', CID, 'members', 'editor'), { whatsapp: { phone: '5581999990000', enabled: true, linkedAt: 1 } }));
  const ed = as('editor');
  const exp = Timestamp.fromMillis(Date.now() + 15 * 60_000);
  await assertSucceeds(setDoc(doc(ed, 'veraLinkCodes/123456'), { uid: 'editor', cid: CID, name: 'Ed', createdAt: serverTimestamp(), expiresAt: exp }));
  await assertFails(setDoc(doc(ed, 'veraLinkCodes/654321'), { uid: 'owner', cid: CID, name: 'Ed', createdAt: serverTimestamp(), expiresAt: exp }));
  await assertFails(setDoc(doc(ed, 'veraLinkCodes/111111'), { uid: 'editor', cid: CID, name: 'Ed', createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 3 * 3600_000) }));
  await assertFails(getDoc(doc(as('owner'), 'veraLinkCodes/123456')));
  await assertSucceeds(getDoc(doc(ed, 'veraLinkCodes/123456')));
  await assertFails(getDoc(doc(ed, 'veraPhones/5581999990000')));
  await assertSucceeds(updateDoc(doc(ed, 'companies', CID, 'members', 'editor'), { whatsapp: { phone: '5581999990000', enabled: false, linkedAt: 1 } }));
  await assertFails(updateDoc(doc(ed, 'companies', CID, 'members', 'editor'), { whatsapp: { phone: '5581000000000', enabled: true, linkedAt: 1 } }));
  await assertFails(updateDoc(doc(ed, 'companies', CID, 'members', 'editor'), { role: 'admin' }));
});

test('console da Vetta: vê e administra clientes; cliente não se promove', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'platformAdmins/vetta'), { name: 'Arthur' }));
  const v = as('vetta', { email: 'arthur@vetta.com' });
  await assertSucceeds(getDocs(collection(v, 'companies')));
  await assertFails(getDocs(collection(as('owner'), 'companies')));
  await assertSucceeds(getDocs(collection(v, `companies/${CID}/members`)));
  await assertSucceeds(updateDoc(doc(v, 'companies', CID), { plan: 'pro', screenLimit: 15, status: 'active', paidUntil: Timestamp.fromMillis(Date.now() + 30 * DAY) }));
  await assertSucceeds(setDoc(doc(v, `companies/${CID}/payments/p1`), { amount: 99.9, paidAt: serverTimestamp() }));
  await assertSucceeds(getDocs(collection(as('owner'), `companies/${CID}/payments`)));
  await assertFails(getDocs(collection(as('editor'), `companies/${CID}/payments`)));
  await assertFails(setDoc(doc(as('owner'), `companies/${CID}/payments/p2`), { amount: 1 }));
  await assertFails(updateDoc(doc(as('owner'), 'companies', CID), { status: 'active', paidUntil: Timestamp.fromMillis(Date.now() + 999 * DAY) }));
  await assertFails(setDoc(doc(as('owner'), 'platformAdmins/owner'), { name: 'eu' }));
  // Cliente novo criado pela Vetta, com convite para o dono.
  await assertSucceeds(setDoc(doc(v, 'companies/novo'), { name: 'Mercado Bom Preço', plan: 'pro', screenLimit: 15, status: 'active' }));
  await assertSucceeds(setDoc(doc(v, 'invites/dono@bompreco.com'), { companyId: 'novo', role: 'owner' }));
  await assertFails(setDoc(doc(as('owner'), 'invites/outro@x.com'), { companyId: CID, role: 'owner' }));
  const dono = as('dono', { email: 'dono@bompreco.com' });
  const b = writeBatch(dono);
  b.set(doc(dono, 'companies/novo/members/dono'), { role: 'owner' });
  b.set(doc(dono, 'users/dono'), { companyId: 'novo' });
  b.delete(doc(dono, 'invites/dono@bompreco.com'));
  await assertSucceeds(b.commit());
  // Situação de todas as telas, só para a Vetta.
  await assertSucceeds(getDocs(query(collectionGroup(v, 'screens'))));
  await assertFails(getDocs(query(collectionGroup(as('owner'), 'screens'))));
});

test('alertas: admin configura e pede teste; editor não', async () => {
  await seedCompany();
  await assertSucceeds(updateDoc(doc(as('owner'), 'companies', CID), { alerts: { enabled: true, emails: ['a@b.com'], offlineMinutes: 15 } }));
  await assertFails(updateDoc(doc(as('editor'), 'companies', CID), { alerts: { enabled: false } }));
  await assertSucceeds(setDoc(doc(as('owner'), `companies/${CID}/alertTests/t1`), { at: serverTimestamp(), by: 'owner' }));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/alertTests/t2`), { at: serverTimestamp(), by: 'editor' }));
});

/* ---------- Mural de comentários ---------- */

const BOARD = `companies/${CID}/commentBoards/mural1`;

/** Envio como a página pública faz: contador de envios + comentário, no mesmo lote. */
async function sendComment(uid, { id, status = 'pending', text = 'Muito bom!', name = 'Ana', reset } = {}) {
  const db = as(uid, { firebase: { sign_in_provider: 'anonymous' } });
  const limRef = doc(db, `commentLimits/${uid}`);
  const prev = (await getDoc(limRef)).data();
  const b = writeBatch(db);
  const startNew = reset ?? !prev;
  b.set(limRef, {
    windowStart: startNew ? serverTimestamp() : prev.windowStart,
    count: startNew ? 1 : prev.count + 1,
    lastAt: serverTimestamp(),
    lastId: id,
  });
  b.set(doc(db, `${BOARD}/comments/${id}`), { name, text, status, createdAt: serverTimestamp(), uid });
  return b.commit();
}

async function seedBoard({ autoApprove = false, open = true, blockPattern = 'a^' } = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, BOARD), { title: 'Recados', question: 'Gostou?', open, autoApprove, companyName: 'Acme', theme: 'brand' });
    await setDoc(doc(db, `companies/${CID}/commentSettings/mural1`), { autoApprove, blockPattern, words: [] });
  });
}

test('mural: editor cria o mural; qualquer um lê o título; leitor não mexe', async () => {
  await seedCompany();
  const board = { title: 'Recados', question: 'O que achou?', open: true, autoApprove: false, companyName: 'Acme', theme: 'brand', updatedAt: serverTimestamp() };
  await assertFails(setDoc(doc(as('viewer'), BOARD), board));
  await assertSucceeds(setDoc(doc(as('editor'), BOARD), board));
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/commentSettings/mural1`), { autoApprove: false, blockPattern: 'a^', words: [] }));
  await assertSucceeds(getDoc(doc(anon(), BOARD)));
  // Configuração de moderação (palavras bloqueadas) não é pública.
  await assertFails(getDoc(doc(anon(), `companies/${CID}/commentSettings/mural1`)));
  await assertFails(getDoc(doc(as('x'), `companies/${CID}/commentSettings/mural1`)));
  await assertFails(setDoc(doc(as('editor'), BOARD), { ...board, title: 'x'.repeat(61) }));
});

test('mural: visitante envia comentário; vai como "aguardando" e não lê o que outros mandaram', async () => {
  await seedCompany();
  await seedBoard();
  await assertSucceeds(sendComment('v1', { id: 'v1-1' }));
  // Sem login não envia; aprovado direto não (aprovação automática desligada).
  await assertFails(setDoc(doc(anon(), `${BOARD}/comments/x`), { name: '', text: 'oi oi', status: 'pending', createdAt: serverTimestamp(), uid: 'x' }));
  await assertFails(sendComment('v2', { id: 'v2-1', status: 'approved' }));
  // Sem o contador no mesmo lote, não entra.
  await assertFails(setDoc(doc(as('v3'), `${BOARD}/comments/v3-1`), { name: '', text: 'oi oi', status: 'pending', createdAt: serverTimestamp(), uid: 'v3' }));
  // Campos e tamanhos.
  await assertFails(sendComment('v4', { id: 'v4-1', text: 'x'.repeat(201) }));
  await assertFails(sendComment('v5', { id: 'v5-1', name: 'n'.repeat(31) }));
  // Visitante não lê comentários (nem o próprio).
  await assertFails(getDoc(doc(as('v1'), `${BOARD}/comments/v1-1`)));
  await assertFails(getDocs(collection(anon(), `${BOARD}/comments`)));
});

test('mural: até 3 envios a cada 10 minutos por aparelho; um comentário por lote', async () => {
  await seedCompany();
  await seedBoard();
  await assertSucceeds(sendComment('v1', { id: 'a1' }));
  await assertSucceeds(sendComment('v1', { id: 'a2' }));
  await assertSucceeds(sendComment('v1', { id: 'a3' }));
  await assertFails(sendComment('v1', { id: 'a4' }));
  // Zerar a contagem antes do tempo não passa.
  await assertFails(sendComment('v1', { id: 'a5', reset: true }));
  // Janela vencida (10 min atrás): começa outra.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'commentLimits/v1'), { windowStart: Timestamp.fromMillis(Date.now() - 11 * MIN) }));
  await assertFails(sendComment('v1', { id: 'a6', reset: false }));
  await assertSucceeds(sendComment('v1', { id: 'a7', reset: true }));
  // Dois comentários com um só contador: recusado.
  const db = as('v2');
  const b = writeBatch(db);
  b.set(doc(db, 'commentLimits/v2'), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp(), lastId: 'b1' });
  b.set(doc(db, `${BOARD}/comments/b1`), { name: '', text: 'um', status: 'pending', createdAt: serverTimestamp(), uid: 'v2' });
  b.set(doc(db, `${BOARD}/comments/b2`), { name: '', text: 'dois', status: 'pending', createdAt: serverTimestamp(), uid: 'v2' });
  await assertFails(b.commit());
  // O contador é só do próprio usuário.
  await assertFails(setDoc(doc(as('v3'), 'commentLimits/v1'), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp(), lastId: 'zz' }));
});

test('mural: aprovação automática respeita as palavras bloqueadas; mural fechado e licença vencida recusam', async () => {
  await seedCompany();
  await seedBoard({ autoApprove: true, blockPattern: '(?s).*(palavrão|feio).*' });
  await assertSucceeds(sendComment('v1', { id: 'c1', status: 'approved', text: 'Adorei o pão' }));
  await assertFails(sendComment('v2', { id: 'c2', status: 'approved', text: 'Que atendimento FEIO' }));
  await assertSucceeds(sendComment('v2', { id: 'c3', status: 'pending', text: 'Que atendimento FEIO' }));
  await assertFails(sendComment('v3', { id: 'c4', status: 'approved', name: 'Feio', text: 'oi oi' }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), BOARD), { open: false }));
  await assertFails(sendComment('v4', { id: 'c5' }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), BOARD), { open: true }));
  await setCompany({ status: 'suspended' });
  await assertFails(sendComment('v5', { id: 'c6' }));
});

test('mural: equipe modera; a TV lê só os aprovados', async () => {
  await seedCompany();
  await seedBoard();
  await pairScreen('MM2MM3', 'tv-1', 'scr1');
  await sendComment('v1', { id: 'p1', text: 'Aguardando' });
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `${BOARD}/comments/ok1`), { name: 'Bia', text: 'Aprovado', status: 'approved', createdAt: Timestamp.now(), uid: 'v9' }));
  const tv = as('tv-1');
  await assertSucceeds(getDocs(query(collection(tv, `${BOARD}/comments`), where('status', '==', 'approved'))));
  await assertFails(getDocs(collection(tv, `${BOARD}/comments`)));
  await assertFails(getDoc(doc(tv, `${BOARD}/comments/p1`)));
  // Leitor vê tudo, mas não modera; editor aprova, oculta e apaga.
  await assertSucceeds(getDocs(collection(as('viewer'), `${BOARD}/comments`)));
  await assertFails(updateDoc(doc(as('viewer'), `${BOARD}/comments/p1`), { status: 'approved', moderatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('editor'), `${BOARD}/comments/p1`), { status: 'approved', moderatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('editor'), `${BOARD}/comments/p1`), { text: 'editado pela loja' }));
  await assertSucceeds(updateDoc(doc(as('editor'), `${BOARD}/comments/p1`), { status: 'hidden', moderatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(as('editor'), `${BOARD}/comments/p1`)));
  // Outra empresa não vê nada.
  await assertFails(getDocs(collection(as('x'), `${BOARD}/comments`)));
});

/* ---------------- Recursos novos (zonas, alerta, senhas, cronômetro, enquete, fotos, auditoria, catálogo) ---------------- */

test('alerta urgente: editor envia e encerra; leitor não; editor não mexe no resto da empresa', async () => {
  await seedCompany();
  const alert = { active: true, id: 'a1', title: 'Atenção', text: 'Teste', theme: 'red', sound: true, startedAt: Date.now(), until: 0, screenIds: [], by: 'Ed' };
  await assertFails(updateDoc(doc(as('viewer'), 'companies', CID), { alert }));
  await assertSucceeds(updateDoc(doc(as('editor'), 'companies', CID), { alert }));
  await assertSucceeds(updateDoc(doc(as('editor'), 'companies', CID), { alert: { active: false, endedAt: Date.now() } }));
  await assertFails(updateDoc(doc(as('editor'), 'companies', CID), { alert, name: 'Outro nome' }));
  // Horário e catálogo: só admin.
  await assertFails(updateDoc(doc(as('editor'), 'companies', CID), { hours: { enabled: true } }));
  await assertSucceeds(updateDoc(doc(as('owner'), 'companies', CID), { hours: { enabled: true }, catalog: { enabled: true } }));
});

test('layouts e propostas: editor grava, leitor só lê, outra empresa nada', async () => {
  await seedCompany();
  const lay = { name: 'Caixas', template: 'side', zones: { side: { playlistId: 'p1' } }, bar: { enabled: true }, groupIds: ['g1'], screenIds: [], active: true };
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/layouts/l1`), lay));
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/layouts/l1`), lay));
  await assertSucceeds(getDoc(doc(as('viewer'), `companies/${CID}/layouts/l1`)));
  await assertFails(getDoc(doc(as('x'), `companies/${CID}/layouts/l1`)));
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/proposals/p1`), { client: 'Café', price: 100 }));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/proposals/p2`), { client: 'Café' }));
});

test('registro de atividades: cada um grava o seu, só admin lê, ninguém apaga', async () => {
  await seedCompany();
  const e = (uid) => ({ action: 'publish', area: 'Grade', targetId: 's1', targetName: 'Manhã', fields: ['status'], uid, byName: 'Ed', at: serverTimestamp() });
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/audit/a1`), e('editor')));
  await assertSucceeds(setDoc(doc(as('viewer'), `companies/${CID}/audit/a2`), e('viewer')));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/audit/a3`), e('owner'))); // em nome de outro
  await assertFails(setDoc(doc(as('x'), `companies/${CID}/audit/a4`), e('x'))); // de fora
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/audit/a5`), { ...e('editor'), at: Timestamp.fromMillis(Date.now() - DAY) }));
  await assertFails(getDoc(doc(as('editor'), `companies/${CID}/audit/a1`)));
  await assertSucceeds(getDoc(doc(as('owner'), `companies/${CID}/audit/a1`)));
  await assertFails(updateDoc(doc(as('owner'), `companies/${CID}/audit/a1`), { targetName: 'apagado' }));
  await assertFails(deleteDoc(doc(as('owner'), `companies/${CID}/audit/a1`)));
});

test('senhas e cronômetro: recepção (leitor) chama e inicia; não reconfigura; TV lê', async () => {
  await seedCompany();
  await pairScreen('QQ2QQ3', 'tv-q', 'scr1');
  const Q = `companies/${CID}/queues/q1`;
  await assertFails(setDoc(doc(as('viewer'), Q), { title: 'Senhas', seq: {}, current: null, history: [] }));
  await assertSucceeds(setDoc(doc(as('editor'), Q), { title: 'Senhas', types: [{ prefix: 'A', label: 'Normal' }], counters: ['G1'], seq: {}, current: null, history: [] }));
  await assertSucceeds(updateDoc(doc(as('viewer'), Q), { seq: { A: 1 }, current: { code: 'A001', counter: 'G1', at: Date.now(), n: 1 }, history: [], updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('viewer'), Q), { title: 'Outro' }));
  await assertFails(updateDoc(doc(as('x'), Q), { seq: { A: 2 } }));
  await assertSucceeds(getDoc(doc(as('tv-q'), Q)));
  await assertFails(updateDoc(doc(as('tv-q'), Q), { seq: { A: 9 } }));
  const T = `companies/${CID}/timers/t1`;
  await assertSucceeds(setDoc(doc(as('editor'), T), { title: 'WOD', status: 'stopped', startedAt: null, pausedAt: null, pausedMs: 0 }));
  await assertSucceeds(updateDoc(doc(as('viewer'), T), { status: 'running', startedAt: Date.now(), pausedMs: 0, updatedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('viewer'), T), { status: 'explodir' }));
  await assertSucceeds(getDoc(doc(as('tv-q'), T)));
  // Licença suspensa: a TV para de ler.
  await setCompany({ status: 'suspended' });
  await assertFails(getDoc(doc(as('tv-q'), Q)));
});

async function seedPoll({ open = true, round = 0 } = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `companies/${CID}/polls/e1`), { question: 'Sabor?', options: ['A', 'B', 'C'], open, round, companyName: 'Acme', theme: 'brand' });
    await setDoc(doc(db, `companies/${CID}/pollTallies/e1`), { round, counts: {}, total: 0 });
  });
}
function vote(uid, option, { round = 0, inc = 1, key = option, onlyVote = false, onlyTally = false } = {}) {
  const db = as(uid);
  const b = writeBatch(db);
  if (!onlyTally) b.set(doc(db, `companies/${CID}/polls/e1/votes/${round}_${uid}`), { option, at: serverTimestamp() });
  if (!onlyVote) b.update(doc(db, `companies/${CID}/pollTallies/e1`), { [`counts.o${key}`]: increment(inc), total: increment(1) });
  return b.commit();
}

test('enquete: um voto por aparelho, placar sobe 1 na opção votada, fechada não vota', async () => {
  await seedCompany();
  await seedPoll();
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/polls/e1`)));
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/pollTallies/e1`)));
  await assertSucceeds(vote('v1', 1));
  await assertFails(vote('v1', 2)); // segundo voto do mesmo aparelho
  await assertFails(vote('v2', 0, { key: 1 })); // placar na opção errada
  await assertFails(vote('v3', 0, { inc: 5 })); // soma mais de 1
  await assertFails(vote('v4', 0, { onlyVote: true })); // voto sem placar
  await assertFails(vote('v5', 0, { onlyTally: true })); // placar sem voto
  await assertFails(vote('v6', 7, { key: 7 })); // opção que não existe
  let t;
  await env.withSecurityRulesDisabled(async (ctx) => { t = (await getDoc(doc(ctx.firestore(), `companies/${CID}/pollTallies/e1`))).data(); });
  assert.deepEqual([t.total, t.counts.o1], [1, 1]);
  // Visitante não lê votos; editor zera (nova rodada) e o mesmo aparelho vota de novo.
  await assertFails(getDoc(doc(as('v1'), `companies/${CID}/polls/e1/votes/0_v1`)));
  const ed = as('editor');
  const r = writeBatch(ed);
  r.update(doc(ed, `companies/${CID}/polls/e1`), { round: 1 });
  r.set(doc(ed, `companies/${CID}/pollTallies/e1`), { round: 1, counts: {}, total: 0 });
  await assertSucceeds(r.commit());
  await assertSucceeds(vote('v1', 2, { round: 1 }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), `companies/${CID}/polls/e1`), { open: false }));
  await assertFails(vote('v7', 0, { round: 1 }));
});

async function seedMusic({ mode = 'rank', open = true, round = 0, duel = null } = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `companies/${CID}/musicVotes/sp1`), { title: 'Trilha', mode, tracks: ['A', 'B', 'C', 'D'], duel, open, round, history: [], companyName: 'Acme', theme: 'night', url: '' });
    await setDoc(doc(db, `companies/${CID}/musicTallies/sp1`), { round, score: {}, duel: {}, total: 0 });
  });
}
function musicVote(uid, { track, dir = 1, duel = false, round = 0, key, inc, onlyVote = false, onlyTally = false, last }) {
  const db = as(uid);
  const b = writeBatch(db);
  const id = duel ? `${round}_d_${uid}` : `${round}_${track}_${uid}`;
  if (!onlyTally) b.set(doc(db, `companies/${CID}/musicVotes/sp1/votes/${id}`), duel ? { track, at: serverTimestamp() } : { track, dir, at: serverTimestamp() });
  const k = key ?? track;
  if (!onlyVote) b.update(doc(db, `companies/${CID}/musicTallies/sp1`), duel
    ? { [`duel.${k}`]: increment(inc ?? 1), total: increment(1), last: last ?? 'd' }
    : { [`score.${k}`]: increment(inc ?? dir), total: increment(1), last: last ?? String(track) });
  return b.commit();
}

test('votação de músicas: subir e descer, um voto por música por aparelho', async () => {
  await seedCompany();
  await seedMusic();
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/musicVotes/sp1`)));
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/musicTallies/sp1`)));
  await assertSucceeds(musicVote('v1', { track: 2, dir: 1 }));
  await assertSucceeds(musicVote('v1', { track: 0, dir: -1 })); // outra música, pode
  await assertFails(musicVote('v1', { track: 2, dir: 1 })); // mesma música de novo
  await assertFails(musicVote('v2', { track: 1, dir: 1, key: 3, last: '3' })); // placar em outra música
  await assertFails(musicVote('v3', { track: 1, dir: 1, inc: 5 })); // soma mais de 1
  await assertFails(musicVote('v4', { track: 1, dir: 1, inc: -1 })); // voto sobe, placar desce
  await assertFails(musicVote('v5', { track: 1, dir: 2, inc: 2 })); // voto que vale 2
  await assertFails(musicVote('v6', { track: 9, dir: 1 })); // música que não existe
  await assertFails(musicVote('v7', { track: 1, onlyVote: true }));
  await assertFails(musicVote('v8', { track: 1, onlyTally: true }));
  await assertFails(musicVote('v9', { track: 1, duel: true })); // duelo com a votação em modo ranking
  let t;
  await env.withSecurityRulesDisabled(async (ctx) => { t = (await getDoc(doc(ctx.firestore(), `companies/${CID}/musicTallies/sp1`))).data(); });
  assert.deepEqual([t.total, t.score['2'], t.score['0']], [2, 1, -1]);
  await assertFails(getDoc(doc(as('v1'), `companies/${CID}/musicVotes/sp1/votes/0_2_v1`)));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), `companies/${CID}/musicVotes/sp1`), { open: false }));
  await assertFails(musicVote('v10', { track: 1 }));
});

test('votação de músicas: duelo, um voto por aparelho, só nas duas da vez', async () => {
  await seedCompany();
  await seedMusic({ mode: 'duel', duel: [1, 3] });
  await assertSucceeds(musicVote('v1', { track: 3, duel: true }));
  await assertFails(musicVote('v1', { track: 1, duel: true })); // segundo voto no mesmo duelo
  await assertFails(musicVote('v2', { track: 0, duel: true })); // fora do duelo
  await assertFails(musicVote('v3', { track: 1, duel: true, key: 3 })); // placar na outra
  await assertFails(musicVote('v4', { track: 1, dir: 1 })); // ranking com o modo duelo
  // Editor abre o próximo duelo: nova rodada, o mesmo aparelho vota de novo.
  const ed = as('editor');
  const r = writeBatch(ed);
  r.update(doc(ed, `companies/${CID}/musicVotes/sp1`), { round: 1, duel: [0, 2], history: [3] });
  r.set(doc(ed, `companies/${CID}/musicTallies/sp1`), { round: 1, score: {}, duel: {}, total: 0 });
  await assertSucceeds(r.commit());
  await assertSucceeds(musicVote('v1', { track: 2, duel: true, round: 1 }));
  await assertFails(setDoc(doc(as('v1'), `companies/${CID}/musicVotes/sp1`), { title: 'x', mode: 'duel', tracks: [], round: 9 }));
});

test('foto no telão: só foto deste mural, enviada pelo servidor; mural de texto não aceita foto', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `companies/${CID}/commentBoards/fotos1`), { title: 'Fotos', question: 'Mande', open: true, autoApprove: false, companyName: 'Acme', theme: 'night', kind: 'photos' });
    await setDoc(doc(db, `companies/${CID}/commentSettings/fotos1`), { autoApprove: false, blockPattern: 'a^', words: [] });
  });
  await seedBoard();
  const send = (uid, id, data, board = 'fotos1') => {
    const db = as(uid);
    const b = writeBatch(db);
    b.set(doc(db, `commentLimits/${uid}`), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp(), lastId: id });
    b.set(doc(db, `companies/${CID}/commentBoards/${board}/comments/${id}`), { name: 'Bia', text: '', status: 'pending', createdAt: serverTimestamp(), uid, ...data });
    return b.commit();
  };
  await assertSucceeds(send('v1', 'f1', { photo: `https://midias.loja.com/m/${CID}/p-fotos1-abc123.jpg` }));
  await assertFails(send('v2', 'f2', {})); // sem foto
  await assertFails(send('v3', 'f3', { photo: `https://midias.loja.com/m/${CID}/p-outro-abc.jpg` })); // de outro mural
  await assertFails(send('v4', 'f4', { photo: 'https://site-estranho.com/x.jpg' }));
  await assertFails(send('v5', 'f5', { photo: `https://midias.loja.com/m/${CID}/p-mural1-abc.jpg`, text: 'oi oi' }, 'mural1')); // mural de texto
});

test('quiz ao vivo: público lê sem gabarito, entra e responde só na pergunta atual; gabarito só da equipe', async () => {
  await seedCompany();
  const base = `companies/${CID}/liveQuizzes/lq1`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, base), { title: 'Quiz', timeSec: 20, open: true, questions: [{ q: 'P?', options: ['a', 'b', 'c'] }], state: { round: 1, phase: 'question', q: 0, sec: 20, startedAt: new Date() } });
    await setDoc(doc(db, `companies/${CID}/liveQuizKeys/lq1`), { correct: [1] });
  });
  await assertSucceeds(getDoc(doc(as('p1'), base)));
  await assertFails(getDoc(doc(as('p1'), `companies/${CID}/liveQuizKeys/lq1`)));
  await assertSucceeds(setDoc(doc(as('p1'), `${base}/players/1_p1`), { name: 'Ana', round: 1, at: serverTimestamp() }));
  await assertFails(setDoc(doc(as('p1'), `${base}/players/1_p2`), { name: 'Ana', round: 1, at: serverTimestamp() })); // id de outro
  await assertSucceeds(setDoc(doc(as('p1'), `${base}/answers/1_0_p1`), { option: 2, q: 0, round: 1, at: serverTimestamp() }));
  await assertFails(setDoc(doc(as('p1'), `${base}/answers/1_1_p1`), { option: 0, q: 1, round: 1, at: serverTimestamp() })); // pergunta errada
  await assertFails(setDoc(doc(as('p1'), `${base}/answers/1_0_p1`), { option: 9, q: 0, round: 1, at: serverTimestamp() })); // já respondeu / opção inválida
  await assertFails(setDoc(doc(as('p9'), `${base}/answers/1_0_p9`), { option: 0, q: 0, round: 1, at: serverTimestamp() })); // não entrou
  await assertSucceeds(updateDoc(doc(as('viewer'), base), { state: { round: 1, phase: 'reveal', q: 0, sec: 20, correct: 1 } }));
  await assertFails(updateDoc(doc(as('viewer'), base), { title: 'Outro' }));
});

test('pedido de música: editor cria o mural "songs"; público pede como comentário de texto', async () => {
  await seedCompany();
  const board = { title: 'Peça sua música', question: 'Qual música?', open: true, autoApprove: false, companyName: 'Acme', theme: 'night', kind: 'songs' };
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/commentBoards/musica1`), board));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/commentBoards/musica2`), { ...board, kind: 'outro' }));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/commentSettings/musica1`), { autoApprove: false, blockPattern: 'a^', words: [] }));
  const send = (uid, id, text) => {
    const db = as(uid);
    const b = writeBatch(db);
    b.set(doc(db, `commentLimits/${uid}`), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp(), lastId: id });
    b.set(doc(db, `companies/${CID}/commentBoards/musica1/comments/${id}`), { name: 'Bia', text, status: 'pending', createdAt: serverTimestamp(), uid });
    return b.commit();
  };
  await assertSucceeds(send('s1', 'p1', 'Evidências – Chitãozinho & Xororó'));
  await assertFails(send('s2', 'p2', 'x')); // curto demais
});

test('catálogo de mídia indoor: público lê; só o admin da empresa publica', async () => {
  await seedCompany();
  await assertFails(setDoc(doc(as('editor'), `publicCatalogs/${CID}`), { enabled: true }));
  await assertFails(setDoc(doc(as('x'), `publicCatalogs/${CID}`), { enabled: true }));
  await assertSucceeds(setDoc(doc(as('owner'), `publicCatalogs/${CID}`), { enabled: true, companyName: 'Acme', points: [] }));
  await assertSucceeds(getDoc(doc(anon(), `publicCatalogs/${CID}`)));
});

test('pesquisa: resposta anônima, uma por aparelho, formato conferido; só a equipe lê', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/surveys/p1`), {
    title: 'Opinião', questions: [{ type: 'nps', text: 'Nota?' }, { type: 'text', text: 'Sugestão?' }], open: true, round: 0, companyName: 'Acme', theme: 'brand',
  }));
  const answer = (uid, answers, id = `0_${uid}`) => setDoc(doc(as(uid), `companies/${CID}/surveys/p1/responses/${id}`), { answers, at: serverTimestamp() });
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/surveys/p1`)));
  await assertSucceeds(answer('a1', { q0: 9, q1: 'Ótimo atendimento' }));
  await assertFails(answer('a1', { q0: 10 })); // segunda resposta do mesmo aparelho
  await assertFails(answer('a2', { q0: 9 }, '0_outro')); // id de outra pessoa
  await assertFails(answer('a3', { q0: 99 })); // nota fora da faixa
  await assertFails(answer('a4', { q9: 1 })); // pergunta que não existe
  await assertFails(answer('a5', {})); // vazia
  await assertFails(answer('a6', { q1: 'x'.repeat(501) })); // texto longo demais
  await assertFails(getDoc(doc(as('a1'), `companies/${CID}/surveys/p1/responses/0_a1`))); // público não lê respostas
  await assertSucceeds(getDoc(doc(as('editor'), `companies/${CID}/surveys/p1/responses/0_a1`)));
  await assertFails(getDoc(doc(as('viewer'), `companies/${CID}/surveys/p1/responses/0_a1`)));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), `companies/${CID}/surveys/p1`), { open: false }));
  await assertFails(answer('a7', { q0: 5 }));
});

test('CRM e pedidos da loja: equipe usa o CRM; pedidos só o admin lê e ninguém grava pelo app', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/leads/l1`), { name: 'Farmácia', stage: 'novo' }));
  await assertSucceeds(getDoc(doc(as('viewer'), `companies/${CID}/leads/l1`)));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/leads/l2`), { name: 'X' }));
  await assertFails(getDoc(doc(as('x'), `companies/${CID}/leads/l1`)));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/storeOrders/o1`), { status: 'pending', value: 99 }));
  await assertSucceeds(getDoc(doc(as('owner'), `companies/${CID}/storeOrders/o1`)));
  await assertFails(getDoc(doc(as('editor'), `companies/${CID}/storeOrders/o1`)));
  await assertFails(updateDoc(doc(as('owner'), `companies/${CID}/storeOrders/o1`), { status: 'paid' }));
  await assertFails(setDoc(doc(as('owner'), `companies/${CID}/storeOrders/o2`), { status: 'paid' }));
  // Catálogo da loja: público lê; só a Vetta edita.
  await assertSucceeds(getDoc(doc(anon(), 'platform/store')));
  await assertFails(setDoc(doc(as('owner'), 'platform/store'), { items: [] }));
});

test('indicação: cadastro guarda o código de quem indicou, sem passar do tamanho', async () => {
  const db = as('u9');
  const ok = writeBatch(db);
  ok.set(doc(db, 'companies', 'c9'), { ...trialCompany('u9'), referredBy: 'ZHNCDM' });
  ok.set(doc(db, 'companies/c9/members/u9'), { role: 'owner', name: 'Ana' });
  ok.set(doc(db, 'users/u9'), { companyId: 'c9' });
  await assertSucceeds(ok.commit());
  const db2 = as('u10');
  const bad = writeBatch(db2);
  bad.set(doc(db2, 'companies', 'c10'), { ...trialCompany('u10'), referredBy: 'X'.repeat(40) });
  bad.set(doc(db2, 'companies/c10/members/u10'), { role: 'owner' });
  bad.set(doc(db2, 'users/u10'), { companyId: 'c10' });
  await assertFails(bad.commit());
  // O próprio cliente não se dá o prêmio.
  await assertFails(updateDoc(doc(as('u9'), 'companies/c9'), { referralRewarded: true }));
});

test('financeiro: faturas o admin da empresa lê e só a Vetta grava; históricos e consultas de grupo só a Vetta', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'platformAdmins/vetta'), { name: 'Arthur' });
    await setDoc(doc(f, `companies/${CID}/invoices/i1`), { status: 'open', amount: 99.9 });
    await setDoc(doc(f, 'mrrEvents/e1'), { cid: CID, type: 'new', delta: 99.9 });
    await setDoc(doc(f, 'licenseEvents/l1'), { cid: CID, type: 'activated' });
  });
  const v = as('vetta');
  await assertSucceeds(getDoc(doc(as('owner'), `companies/${CID}/invoices/i1`)));
  await assertFails(getDoc(doc(as('editor'), `companies/${CID}/invoices/i1`)));
  await assertFails(updateDoc(doc(as('owner'), `companies/${CID}/invoices/i1`), { status: 'paid' }));
  await assertSucceeds(updateDoc(doc(v, `companies/${CID}/invoices/i1`), { status: 'paid' }));
  await assertSucceeds(setDoc(doc(v, `companies/${CID}/invoices/i2`), { status: 'open', amount: 10 }));
  await assertSucceeds(getDocs(collectionGroup(v, 'invoices')));
  await assertSucceeds(getDocs(collectionGroup(v, 'payments')));
  await assertSucceeds(getDocs(collectionGroup(v, 'storeOrders')));
  await assertFails(getDocs(collectionGroup(as('owner'), 'invoices')));
  await assertSucceeds(getDoc(doc(v, 'mrrEvents/e1')));
  await assertSucceeds(getDocs(collection(v, 'licenseEvents')));
  await assertFails(getDoc(doc(as('owner'), 'mrrEvents/e1')));
  await assertFails(setDoc(doc(v, 'mrrEvents/e2'), { type: 'new' }));
  // O cliente não marca o próprio cancelamento nem adia a cobrança.
  await assertFails(updateDoc(doc(as('owner'), `companies/${CID}`), { cancelHoldUntil: new Date() }));
});

/* ---------- Tela parada, energia, emergência, QR na tela e assistente (Vera) ---------- */

test('tela parada e energia: a TV manda o diagnóstico e os minutos ligada; nada além disso', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3')));
  await assertSucceeds(claim(as('owner'), 'AB2CD3', 'screen'));
  const tv = as('tv-1');
  await assertSucceeds(updateDoc(doc(tv, `companies/${CID}/screens/scr1`), { lastSeen: serverTimestamp(), health: { kind: 'frozen', since: Date.now() - 6 * MIN, at: Date.now() } }));
  await assertSucceeds(updateDoc(doc(tv, `companies/${CID}/screens/scr1`), { lastSeen: serverTimestamp(), health: null }));
  const st = doc(tv, `companies/${CID}/playStats/scr1_2026-11-28`);
  const base = { screenId: 'scr1', date: '2026-11-28', items: {}, updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(st, { ...base, uptime: { on: 600, closed: 30 } }));
  await assertFails(setDoc(st, { ...base, uptime: { on: 2000, closed: 0 } })); // mais que um dia
  await assertFails(setDoc(st, { ...base, uptime: { on: 10, closed: 0, extra: 1 } }));
  // Potência da TV e valores da conta: admin.
  await assertSucceeds(updateDoc(doc(as('owner'), `companies/${CID}/screens/scr1`), { powerW: 95 }));
  await assertSucceeds(updateDoc(doc(as('owner'), `companies/${CID}`), { energy: { tariff: 0.9, watts: 100, co2: 0.04 } }));
  await assertFails(updateDoc(doc(as('editor'), `companies/${CID}`), { energy: { tariff: 0.1 } }));
});

test('emergência: editor dispara e registra no histórico; ninguém apaga o histórico', async () => {
  await seedCompany();
  const h = (db) => doc(db, `companies/${CID}/alertHistory/a1`);
  const data = { title: 'EMERGÊNCIA: EVACUAÇÃO', text: 'Saia', theme: 'red', startedAt: Date.now(), until: 0, screenIds: [], screenCount: 3, scope: 'Todas as telas', by: 'Ana', endedAt: null };
  await assertSucceeds(setDoc(h(as('editor')), data));
  await assertSucceeds(setDoc(h(as('editor')), { endedAt: Date.now(), endedBy: 'Ana' }, { merge: true }));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/alertHistory/a2`), data));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/alertHistory/a3`), { ...data, hack: 1 }));
  await assertFails(deleteDoc(h(as('owner'))));
  await assertSucceeds(getDoc(h(as('viewer'))));
});

test('QR na tela: destino público para o redirecionamento; só editor da própria empresa grava', async () => {
  await seedCompany();
  const ok = { companyId: CID, mediaId: 'm1', active: true, destination: 'https://wa.me/5581999990000', updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(as('editor'), `qrLinks/${CID}_m1`), ok));
  await assertSucceeds(getDoc(doc(anon(), `qrLinks/${CID}_m1`)));
  await assertFails(getDocs(collection(anon(), 'qrLinks')));
  await assertFails(setDoc(doc(as('viewer'), `qrLinks/${CID}_m2`), { ...ok, mediaId: 'm2' }));
  await assertFails(setDoc(doc(as('editor'), `qrLinks/${CID}_m3`), { ...ok, mediaId: 'm3', destination: 'javascript:alert(1)' }));
  await assertFails(setDoc(doc(as('editor'), `qrLinks/other_m1`), { ...ok, companyId: 'other' })); // outra empresa
  await assertFails(setDoc(doc(as('editor'), `qrLinks/${CID}_m9`), ok)); // id não bate
});

test('assistente: admin configura e cria acesso MCP sem passar do próprio papel; editor não', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/members/adm`), { role: 'admin' }));
  await assertSucceeds(updateDoc(doc(as('owner'), `companies/${CID}`), { assistant: { enabled: true, groups: { telas: false }, mcp: true } }));
  await assertFails(updateDoc(doc(as('editor'), `companies/${CID}`), { assistant: { enabled: false } }));
  const id = 'a'.repeat(64);
  const tok = (role) => ({ name: 'ChatGPT', role, prefix: 'abc…', createdBy: 'Ana', createdAt: serverTimestamp() });
  await assertSucceeds(setDoc(doc(as('adm'), `companies/${CID}/aiTokens/${id}`), tok('editor')));
  await assertFails(setDoc(doc(as('adm'), `companies/${CID}/aiTokens/${'b'.repeat(64)}`), tok('owner')));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/aiTokens/${'c'.repeat(64)}`), tok('viewer')));
  await assertFails(setDoc(doc(as('adm'), `companies/${CID}/aiTokens/naoehash`), tok('viewer')));
  await assertFails(getDoc(doc(as('editor'), `companies/${CID}/aiTokens/${id}`)));
  await assertSucceeds(deleteDoc(doc(as('adm'), `companies/${CID}/aiTokens/${id}`)));
});

test('servidores: agentes reportam pelo Admin SDK; só a Vetta lê, manda comando e muda as regras', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'platformAdmins/vetta'), { name: 'Arthur' });
    await setDoc(doc(f, 'platformServers/srv-1'), { name: 'VPS', version: '0.3.9' });
  });
  const v = as('vetta');
  await assertSucceeds(getDocs(collection(v, 'platformServers')));
  await assertFails(getDoc(doc(as('owner'), 'platformServers/srv-1')));
  await assertSucceeds(updateDoc(doc(v, 'platformServers/srv-1'), { command: { id: 'c1', type: 'update', at: Date.now() } }));
  await assertFails(updateDoc(doc(v, 'platformServers/srv-1'), { command: { id: 'c2', type: 'rm -rf' } }));
  await assertFails(updateDoc(doc(v, 'platformServers/srv-1'), { version: '9.9.9' }));
  await assertFails(setDoc(doc(v, 'platformServers/srv-2'), { name: 'falso' }));
  await assertSucceeds(setDoc(doc(v, 'platformConfig/servers'), { autoUpdate: true, window: { start: '02:00', end: '05:00' } }));
  await assertFails(getDoc(doc(anon(), 'platformConfig/servers')));
  await assertFails(getDoc(doc(as('owner'), 'platformConfig/servers')));
});

test('sobreposição, tarefas agendadas e audiência: quem grava cada parte', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/AB2CD4'), pairingDoc('tv-1', 'AB2CD4')));
  await assertSucceeds(claim(as('owner'), 'AB2CD4', 'screen'));
  const tv = as('tv-1');
  const scr = `companies/${CID}/screens/scr1`;
  // A TV manda os períodos fora do player e os apps do aparelho; listas grandes, não.
  await assertSucceeds(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), away: [{ f: 1, u: 2 }], apps: [{ pkg: 'com.google.android.youtube.tv', label: 'YouTube', home: false }] }));
  await assertFails(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), away: Array.from({ length: 9 }, () => ({ f: 1, u: 2 })) }));
  await assertSucceeds(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), home: { isDefault: true, kind: 'android', name: null, overlay: true, at: 1 } }));
  await assertFails(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), home: 'sim' }));
  // Mídias baixadas e as que faltam (Mídias desta tela).
  await assertSucceeds(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), files: { ready: ['m1', 'm2'], pending: ['m3'], status: 'syncing', at: 1 } }));
  await assertFails(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), files: { ready: Array.from({ length: 301 }, (_, i) => `m${i}`), pending: [], status: 'synced', at: 1 } }));
  await assertFails(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), files: { ready: [], pending: [], status: 'synced', at: 1, extra: 1 } }));
  await assertFails(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), stayFront: { on: false } }));
  await assertFails(updateDoc(doc(tv, scr), { lastSeen: serverTimestamp(), audience: { viewersDay: 1e6 } })); // a TV não mexe na audiência
  // Sobreposição: editor; tarefas: admin.
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/overlays/o1`), { kind: 'ticker', text: 'Oferta' }));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/overlays/o2`), { kind: 'ticker', text: 'x' }));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/deviceTasks/t1`), { kind: 'tv' }));
  await assertSucceeds(setDoc(doc(as('owner'), `companies/${CID}/deviceTasks/t1`), { kind: 'tv' }));
  await assertSucceeds(getDocs(collection(as('viewer'), `companies/${CID}/deviceTasks`)));
  // Audiência, horário individual e preço: admin.
  await assertSucceeds(updateDoc(doc(as('owner'), scr), { audienceSetup: { placement: 'caixa' }, hoursMode: 'own', audience: { viewersDay: 200 } }));
  await assertSucceeds(updateDoc(doc(as('owner'), `companies/${CID}`), { adPricing: { cpm: 20 } }));
  await assertFails(updateDoc(doc(as('editor'), `companies/${CID}`), { adPricing: { cpm: 1 } }));
  await assertSucceeds(updateDoc(doc(as('owner'), `companies/${CID}`), { profile: { segment: 'padaria', appliedAt: 1 } }));
  await assertFails(updateDoc(doc(as('editor'), `companies/${CID}`), { profile: { segment: 'clinica' } }));
});

test('Vera: cada pessoa grava o próprio progresso do acompanhamento; observações da mídia pelo editor', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'users/editor'), { companyId: CID }));
  await assertSucceeds(updateDoc(doc(as('editor'), 'users/editor'), { vera: { [CID]: { logins: 2, lastAt: 1 } } }));
  await assertFails(updateDoc(doc(as('viewer'), 'users/editor'), { vera: { [CID]: { dismissed: true } } }));
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), `companies/${CID}/media/mx`), { name: 'a.jpg', type: 'image' }));
  await assertSucceeds(updateDoc(doc(as('editor'), `companies/${CID}/media/mx`), { notes: 'Só no caixa' }));
  await assertFails(updateDoc(doc(as('viewer'), `companies/${CID}/media/mx`), { notes: 'x' }));
});

test('localização em tempo real: a TV manda a posição e o trajeto do dia dela; a equipe lê', async () => {
  await seedCompany();
  await assertSucceeds(setDoc(doc(as('tv-1'), 'pairings/AB2CD3'), pairingDoc('tv-1', 'AB2CD3')));
  await assertSucceeds(claim(as('owner'), 'AB2CD3', 'screen'));
  const tv = as('tv-1');
  await assertSucceeds(updateDoc(doc(as('owner'), `companies/${CID}/screens/scr1`), { tracking: { on: true, sec: 15 } }));
  const pos = doc(tv, `companies/${CID}/screens/scr1/live/position`);
  await assertSucceeds(setDoc(pos, { lat: -8.06, lng: -34.87, acc: 8, speed: 11.2, heading: 90, at: serverTimestamp() }));
  await assertSucceeds(setDoc(pos, { error: 'gps', at: serverTimestamp() }));
  await assertFails(setDoc(pos, { lat: 120, lng: 0, at: serverTimestamp() })); // fora do mundo
  await assertFails(setDoc(pos, { lat: -8, lng: -34, at: serverTimestamp(), extra: 1 }));
  await assertSucceeds(getDoc(doc(as('viewer'), `companies/${CID}/screens/scr1/live/position`)));
  const tr = (id) => doc(tv, `companies/${CID}/tracks/${id}`);
  const t = { screenId: 'scr1', date: '2026-12-05', points: [{ t: 1, a: -8.06, o: -34.87, v: 30 }], updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(tr('scr1_2026-12-05'), t));
  await assertFails(setDoc(tr('scr2_2026-12-05'), { ...t, screenId: 'scr2' })); // trajeto de outra tela
  await assertFails(setDoc(tr('scr1_2026-12-06'), t)); // id não bate com a data
  await assertSucceeds(getDoc(doc(as('viewer'), `companies/${CID}/tracks/scr1_2026-12-05`)));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/tracks/scr1_2026-12-05`), t));
});

test('densidade de pessoas: a equipe guarda e lê a medição de cada área', async () => {
  await seedCompany();
  const d = (who, key = 'm8p08_m34p92_m8p04_m34p88') => doc(as(who), `companies/${CID}/densidade/${key}`);
  const v = { bbox: [-8.08, -34.92, -8.04, -34.88], pts: '-8.06,-34.9,6', n: 1, partial: 0, at: serverTimestamp() };
  await assertSucceeds(setDoc(d('viewer'), v));
  await assertSucceeds(getDoc(d('editor')));
  await assertFails(getDoc(d('x')));
  await assertFails(setDoc(d('x'), v)); // quem não é da empresa
  await assertFails(setDoc(d('viewer'), { ...v, extra: 1 }));
  await assertFails(setDoc(d('viewer'), { ...v, pts: 'x'.repeat(400001) }));
  await assertFails(setDoc(d('viewer', 'tela.x'), v));
});

test('densidade: configuração e áreas salvas são do editor; a equipe lê', async () => {
  await seedCompany();
  const cfg = { cellM: 400, factor: 1.5, weights: { shop: 35 }, off: [], levels: { media: 80, alta: 250, muitoAlta: 600 }, opacity: 0.4, radiusM: 300, from: 7, to: 22, updatedAt: serverTimestamp(), by: 'editor' };
  const c = (who, id = 'padrao') => doc(as(who), `companies/${CID}/densidadeConfig/${id}`);
  await assertSucceeds(setDoc(c('editor'), cfg));
  await assertSucceeds(getDoc(c('viewer')));
  await assertFails(setDoc(c('viewer'), cfg));
  await assertFails(setDoc(c('editor'), { ...cfg, cellM: 300 }));
  await assertFails(setDoc(c('editor'), { ...cfg, factor: 20 }));
  await assertFails(setDoc(c('editor', 'outra'), cfg));
  const a = (who, id = 'a1') => doc(as(who), `companies/${CID}/densidadeAreas/${id}`);
  const area = { name: 'Centro', bbox: [-8.08, -34.92, -8.04, -34.88], snapshot: { util: 1000 }, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), by: 'editor' };
  await assertSucceeds(setDoc(a('editor'), area));
  await assertSucceeds(getDoc(a('viewer')));
  await assertFails(setDoc(a('viewer', 'a2'), area));
  await assertFails(setDoc(a('editor', 'a3'), { ...area, name: '' }));
  await assertFails(deleteDoc(a('viewer')));
  await assertSucceeds(deleteDoc(a('editor')));
});

test('densidade por tela: a equipe guarda o resumo de cada tela', async () => {
  await seedCompany();
  const d = (who, id = 'scr1') => doc(as(who), `companies/${CID}/densidadeTelas/${id}`);
  const v = { kind: 'fixa', place: { lat: -8.06, lng: -34.9, source: 'unidade' }, perDay: { util: 1000, sab: 800, dom: 500 }, peakHour: 18, peakPph: 120, radiusM: 300, at: serverTimestamp() };
  await assertSucceeds(setDoc(d('viewer'), v));
  await assertSucceeds(setDoc(d('viewer', 'scr2'), { kind: 'veiculo', days: [{ date: '2026-12-06', km: 30, people: 5000 }], avgPeople: 5000, avgKm: 30, perDay: {}, at: serverTimestamp() }));
  await assertSucceeds(getDoc(d('editor')));
  await assertFails(getDoc(d('x')));
  await assertFails(setDoc(d('viewer'), { ...v, kind: 'outro' }));
  await assertFails(setDoc(d('viewer'), { ...v, extra: 1 }));
  await assertFails(setDoc(d('viewer'), { ...v, days: new Array(15).fill({}) }));
});

test('lote 1: roleta, cupons, sorteio, placar, meta, encomendas e visitantes', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `companies/${CID}/wheels/w1`), { title: 'Roleta', prizes: [{ label: 'A', weight: 1 }], open: true });
    await setDoc(doc(db, `companies/${CID}/coupons/VX-AAAA-AA`), { code: 'VX-AAAA-AA', label: 'A', status: 'active' });
    await setDoc(doc(db, `companies/${CID}/raffles/r1`), { title: 'Sorteio', allowJoin: true, state: { phase: 'idle' } });
    await setDoc(doc(db, `companies/${CID}/raffles/r2`), { title: 'Fechado', allowJoin: false });
    await setDoc(doc(db, `companies/${CID}/visitorDesks/d1`), { title: 'Recepção', open: true });
  });
  // Roleta: público lê; só editor configura; ninguém grava "last" pelo cliente sem ser editor.
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/wheels/w1`)));
  await assertFails(updateDoc(doc(as('viewer'), `companies/${CID}/wheels/w1`), { title: 'x' }));
  await assertSucceeds(updateDoc(doc(as('editor'), `companies/${CID}/wheels/w1`), { title: 'Nova', updatedAt: serverTimestamp() }));
  // Cupom: equipe dá baixa só mudando a situação; ninguém cria pelo cliente (só admin).
  await assertSucceeds(updateDoc(doc(as('viewer'), `companies/${CID}/coupons/VX-AAAA-AA`), { status: 'redeemed', redeemedAt: serverTimestamp(), redeemedBy: 'Caixa' }));
  await assertFails(updateDoc(doc(as('viewer'), `companies/${CID}/coupons/VX-AAAA-AA`), { label: 'Prêmio maior' }));
  await assertFails(setDoc(doc(as('editor'), `companies/${CID}/coupons/VX-BBBB-BB`), { code: 'VX-BBBB-BB', status: 'active' }));
  await assertFails(getDoc(doc(as('u9'), `companies/${CID}/coupons/VX-AAAA-AA`)));
  // Sorteio: inscrição com o próprio uid, uma vez; fechado não aceita; quem apresenta muda o estado.
  await assertSucceeds(setDoc(doc(as('p1'), `companies/${CID}/raffles/r1/entries/p1`), { name: 'Ana', at: serverTimestamp() }));
  await assertFails(setDoc(doc(as('p1'), `companies/${CID}/raffles/r1/entries/p2`), { name: 'Outro', at: serverTimestamp() }));
  await assertFails(setDoc(doc(as('p3'), `companies/${CID}/raffles/r2/entries/p3`), { name: 'Bia', at: serverTimestamp() }));
  await assertFails(setDoc(doc(as('p4'), `companies/${CID}/raffles/r1/entries/p4`), { name: 'B', at: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('viewer'), `companies/${CID}/raffles/r1`), { state: { phase: 'drawing', winner: 'Ana' }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('viewer'), `companies/${CID}/raffles/r1`), { title: 'x' }));
  // Placar e meta: qualquer membro atualiza; meta só com número.
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/scoreboards/s1`), { scoreA: 0, scoreB: 0 }));
  await assertSucceeds(updateDoc(doc(as('viewer'), `companies/${CID}/scoreboards/s1`), { scoreA: 1 }));
  await assertSucceeds(setDoc(doc(as('editor'), `companies/${CID}/goals/g1`), { current: 0, target: 100 }));
  await assertSucceeds(updateDoc(doc(as('viewer'), `companies/${CID}/goals/g1`), { current: 50 }));
  await assertFails(updateDoc(doc(as('viewer'), `companies/${CID}/goals/g1`), { current: 'muito' }));
  await assertFails(getDoc(doc(as('u9'), `companies/${CID}/goals/g1`)));
  // Encomendas: portaria (visualizador) registra e dá baixa; campos limitados.
  await assertSucceeds(setDoc(doc(as('viewer'), `companies/${CID}/parcels/p1`), { unit: '302', name: 'Ana', carrier: 'Correios', status: 'waiting', at: serverTimestamp(), by: 'Porteiro' }));
  await assertSucceeds(updateDoc(doc(as('viewer'), `companies/${CID}/parcels/p1`), { status: 'picked', pickedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as('viewer'), `companies/${CID}/parcels/p2`), { unit: '', status: 'waiting' }));
  await assertFails(setDoc(doc(as('u9'), `companies/${CID}/parcels/p3`), { unit: '101', status: 'waiting' }));
  // Visitantes: check-in com o dia e o próprio uid, uma vez por dia; ponto fechado não aceita.
  const v = { name: 'Mariana', company: 'X', host: 'Paulo', day: '2026-12-08', deskId: 'd1', at: serverTimestamp() };
  await assertSucceeds(setDoc(doc(as('vis1'), `companies/${CID}/visitors/2026-12-08_vis1`), v));
  await assertFails(setDoc(doc(as('vis1'), `companies/${CID}/visitors/2026-12-08_vis1`), v));
  await assertFails(setDoc(doc(as('vis2'), `companies/${CID}/visitors/2026-12-08_outro`), v));
  await assertFails(getDoc(doc(as('vis1'), `companies/${CID}/visitors/2026-12-08_vis1`)));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), `companies/${CID}/visitorDesks/d1`), { open: false }));
  await assertFails(setDoc(doc(as('vis3'), `companies/${CID}/visitors/2026-12-08_vis3`), v));
});

test('lote 2: campanhas de cupom, pesquisa relâmpago, moldura e baixa pelo GerenciaAI', async () => {
  await seedCompany();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `companies/${CID}/couponCampaigns/k1`), { title: 'Promo', offer: '10%', issued: 5, open: true });
    await setDoc(doc(db, `companies/${CID}/pulses/p1`), { question: 'Como foi?', open: true });
    await setDoc(doc(db, `companies/${CID}/coupons/VX-CCCC-CC`), { code: 'VX-CCCC-CC', status: 'active' });
  });
  await assertSucceeds(getDoc(doc(anon(), `companies/${CID}/couponCampaigns/k1`)));
  await assertSucceeds(updateDoc(doc(as('editor'), `companies/${CID}/couponCampaigns/k1`), { offer: '15%', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('editor'), `companies/${CID}/couponCampaigns/k1`), { issued: 0 }));
  // Pesquisa relâmpago: voto + placar no mesmo lote; uma vez por dia.
  const vote = (u, option, patch = {}) => {
    const db = as(u);
    const b = writeBatch(db);
    b.set(doc(db, `companies/${CID}/pulses/p1/votes/2026-12-08_${u}`), { option, day: '2026-12-08', at: serverTimestamp() });
    b.set(doc(db, `companies/${CID}/pulseTallies/p1_2026-12-08`), { pulseId: 'p1', day: '2026-12-08', o0: 0, o1: 0, o2: 0, total: 0, ...patch }, { merge: false });
    return b.commit();
  };
  await assertSucceeds(vote('a1', 2, { o2: 1, total: 1 }));
  await assertFails(vote('a1', 2, { o2: 2, total: 2 })); // mesmo aparelho no mesmo dia
  await assertSucceeds(vote('a2', 0, { o0: 1, o2: 1, total: 2 }));
  await assertFails(vote('a3', 1, { o0: 0, o1: 2, o2: 1, total: 3 })); // tira de uma opção para pôr noutra
  await assertFails(vote('a4', 1, { o0: 1, o1: 5, o2: 1, total: 7 })); // soma mais de 1
  // Moldura no mural.
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `companies/${CID}/commentBoards/b1`), { title: 'Fotos', question: '', open: true, kind: 'photos' }));
  await assertSucceeds(updateDoc(doc(as('editor'), `companies/${CID}/commentBoards/b1`), { frameUrl: 'https://x/m/f.png', title: 'Fotos', question: '', open: true }));
  // Cupom: o caixa (GerenciaAI, aparelho de integração) dá baixa.
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'devices/ger1'), { companyId: CID, kind: 'integration', targetId: 'ger1' }));
  await assertSucceeds(getDoc(doc(as('ger1'), `companies/${CID}/coupons/VX-CCCC-CC`)));
  await assertSucceeds(updateDoc(doc(as('ger1'), `companies/${CID}/coupons/VX-CCCC-CC`), { status: 'redeemed', redeemedAt: serverTimestamp(), redeemedBy: 'Caixa 1' }));
});
