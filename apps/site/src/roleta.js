// Página pública da roleta: /roleta?e={empresa}&r={roleta}. O giro é decidido no servidor
// (POST /v1/x/roleta/…), que gera o cupom e manda a TV girar.
import { params, demo, SERVER, $, show, validId, user, closed, fail, readPublic } from './publico.js';

const cid = params.get('e') || '';
const rid = params.get('r') || '';
const form = $('[data-form]');
let wheel = null;
const mine = () => `vx-roleta:${cid}:${rid}:${new Date().toDateString()}`;

function done(r) {
  $('[data-won-title]').textContent = r.coupon ? 'Você ganhou!' : 'Resultado';
  $('[data-won]').textContent = r.label;
  if (r.coupon) {
    $('[data-coupon]').hidden = false;
    $('[data-code]').textContent = r.coupon;
    $('[data-valid]').textContent = r.validUntil ? `Vale até ${new Date(r.validUntil).toLocaleDateString('pt-BR')}` : '';
  }
  show('done');
}

async function load() {
  if (demo) wheel = { title: 'Gire a roleta da Boa Massa', companyName: 'Padaria Boa Massa', open: true, prizes: [{ label: '10% de desconto', color: '#E6A817' }, { label: 'Café grátis', color: '#2D64A8' }, { label: 'Não foi dessa vez', color: '#E0483E' }] };
  else {
    if (!validId(cid) || !validId(rid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da TV.', 'Link incompleto');
    try { wheel = await readPublic(cid, 'wheels', rid); } catch { return closed('Não foi possível abrir a roleta. Confira a internet.', 'Sem conexão'); }
    if (!wheel) return closed('Esta roleta não existe mais.', 'Roleta encerrada');
  }
  $('[data-store]').textContent = wheel.companyName || 'Roleta';
  $('[data-title]').textContent = wheel.title || 'Gire a roleta';
  document.title = `${wheel.title || 'Roleta'} | ${wheel.companyName || 'Vértice'}`;
  if (wheel.open === false) return closed('A roleta está fechada agora.', 'Roleta fechada');
  $('[data-prizes]').replaceChildren(...(wheel.prizes || []).map((p) => { const li = document.createElement('li'); li.textContent = p.label; li.style.background = p.color || '#2D64A8'; return li; }));
  try { const prev = JSON.parse(localStorage.getItem(mine()) || 'null'); if (prev) return done(prev); } catch { /* sem storage */ }
  if (!demo) user().catch(() => {});
  show('form');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = String(new FormData(form).get('name') || '').trim();
  if (name.length < 2) return fail('Escreva seu nome.');
  const btn = form.querySelector('button');
  btn.disabled = true; btn.textContent = 'Girando…'; $('[data-error]').hidden = true;
  try {
    let r;
    if (demo) r = { idx: 1, label: 'Café grátis', coupon: 'VX-7KQ2-M9', validUntil: Date.now() + 7 * 864e5 };
    else {
      const token = await (await user()).getIdToken();
      const res = await fetch(`${SERVER}/v1/x/roleta/${encodeURIComponent(cid)}/${encodeURIComponent(rid)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || 'Não deu certo agora. Tente de novo.');
    }
    try { localStorage.setItem(mine(), JSON.stringify(r)); } catch { /* sem storage */ }
    // A TV leva uns segundos girando: mostra o resultado no celular junto com ela.
    setTimeout(() => done(r), demo ? 300 : 6500);
    btn.textContent = 'Olhe para a TV…';
  } catch (err) {
    fail(err.message);
    btn.disabled = false; btn.textContent = 'Girar a roleta';
  }
});

load();
