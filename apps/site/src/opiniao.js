// Pesquisa relâmpago: /opiniao?e={empresa}&p={pesquisa}. Uma resposta por aparelho por dia; o voto e o
// placar do dia entram no mesmo lote (as regras conferem que o total subiu 1).
import { writeBatch, doc, serverTimestamp, increment } from 'firebase/firestore/lite';
import { params, demo, $, show, validId, user, closed, fail, readPublic, firebase, dayKey } from './publico.js';

const cid = params.get('e') || '';
const pid = params.get('p') || '';
const FACES = [['😞', 'Ruim'], ['😐', 'Normal'], ['😀', 'Ótima']];
const mine = () => `vx-opiniao:${cid}:${pid}:${dayKey()}`;

async function vote(i) {
  $('[data-error]').hidden = true;
  try {
    if (!demo) {
      const u = await user();
      const { db } = firebase();
      const day = dayKey();
      const b = writeBatch(db);
      b.set(doc(db, 'companies', cid, 'pulses', pid, 'votes', `${day}_${u.uid}`), { option: i, day, at: serverTimestamp() });
      b.set(doc(db, 'companies', cid, 'pulseTallies', `${pid}_${day}`), { pulseId: pid, day, [`o${i}`]: increment(1), total: increment(1) }, { merge: true });
      await b.commit();
    }
    try { localStorage.setItem(mine(), String(i)); } catch { /* sem storage */ }
    show('done');
  } catch (err) {
    if (err.code === 'permission-denied') { try { localStorage.setItem(mine(), '?'); } catch { /* */ } return show('done'); }
    fail('Não foi possível enviar. Confira a internet e tente de novo.');
  }
}

async function load() {
  let p;
  if (demo) p = { question: 'Como foi seu atendimento hoje?', thanks: 'Obrigado pela opinião!', companyName: 'Clínica Boa Saúde', open: true };
  else {
    if (!validId(cid) || !validId(pid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da TV.', 'Link incompleto');
    try { p = await readPublic(cid, 'pulses', pid); } catch { return closed('Não foi possível abrir. Confira a internet.', 'Sem conexão'); }
    if (!p) return closed('Esta pesquisa não existe mais.', 'Pesquisa encerrada');
  }
  $('[data-store]').textContent = p.companyName || 'Pesquisa';
  $('[data-title]').textContent = p.question || 'Como foi sua experiência hoje?';
  $('[data-thanks]').textContent = p.thanks || 'Obrigado pela opinião!';
  if (p.open === false) return closed('Esta pesquisa está encerrada.', 'Pesquisa encerrada');
  if (localStorage.getItem(mine())) return show('done');
  $('[data-faces]').replaceChildren(...FACES.map(([e, l], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    const s = document.createElement('span'); s.textContent = e;
    b.append(s, l);
    b.addEventListener('click', () => vote(i));
    return b;
  }));
  if (!demo) user().catch(() => {});
  show('form');
}

load();
