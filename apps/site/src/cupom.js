// Cupom por QR: /cupom?e={empresa}&c={campanha}. O servidor emite um código único por aparelho.
import { params, demo, SERVER, $, show, validId, user, closed, fail, readPublic } from './publico.js';

const cid = params.get('e') || '';
const kid = params.get('c') || '';
const form = $('[data-form]');
const mine = () => `vx-cupom:${cid}:${kid}`;

function done(r) {
  $('[data-won]').textContent = r.offer;
  $('[data-code]').textContent = r.code;
  $('[data-valid]').textContent = r.validUntil ? `Vale até ${new Date(r.validUntil).toLocaleDateString('pt-BR')}` : '';
  show('done');
}

async function load() {
  let k;
  if (demo) k = { title: 'Ganhe um cupom', offer: '10% OFF no bolo de rolo', terms: 'Válido por 7 dias. Um cupom por pessoa.', companyName: 'Padaria Boa Massa', open: true };
  else {
    if (!validId(cid) || !validId(kid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da TV.', 'Link incompleto');
    try { k = await readPublic(cid, 'couponCampaigns', kid); } catch { return closed('Não foi possível abrir a promoção. Confira a internet.', 'Sem conexão'); }
    if (!k) return closed('Esta promoção não existe mais.', 'Promoção encerrada');
  }
  $('[data-store]').textContent = k.companyName || 'Cupom';
  $('[data-title]').textContent = k.title || 'Ganhe um cupom';
  $('[data-offer]').textContent = k.offer || '';
  $('[data-terms]').textContent = k.terms || 'Um cupom por pessoa.';
  try { const prev = JSON.parse(localStorage.getItem(mine()) || 'null'); if (prev) return done(prev); } catch { /* sem storage */ }
  if (k.open === false) return closed('Esta promoção está encerrada.', 'Promoção encerrada');
  if (!demo) user().catch(() => {});
  show('form');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = form.querySelector('button');
  btn.disabled = true; btn.textContent = 'Gerando…';
  try {
    let r;
    if (demo) r = { code: 'VX-8TQ4-ZN', offer: '10% OFF no bolo de rolo', validUntil: Date.now() + 7 * 864e5 };
    else {
      const token = await (await user()).getIdToken();
      const res = await fetch(`${SERVER}/v1/x/cupom/${encodeURIComponent(cid)}/${encodeURIComponent(kid)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: String(new FormData(form).get('name') || '') }) });
      r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || 'Não deu certo agora. Tente de novo.');
    }
    try { localStorage.setItem(mine(), JSON.stringify(r)); } catch { /* sem storage */ }
    done(r);
  } catch (err) {
    fail(err.message);
    btn.disabled = false; btn.textContent = 'Pegar meu cupom';
  }
});

load();
